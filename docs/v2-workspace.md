# Kindred Paths v2 — Workspace & AI interaction contract

> The editor stores completed per-card conversations separately from collection chats.
> Both are accessible from Chats. Saving a card remains explicit.
> See [the hosting proposal](v2-hosting.md) for a possible AWS migration.


Status: **implemented and verified on `v2-editor` (2026-09-15), critic 8.6/10.**
The current wire contract is `packages/shared/src/workspace.ts`; the implementation and
review evidence are recorded in `v2-editor-implementation.md`. This document preserves
the product intent and describes the implemented protocol below.

## 1. Persistent workspace

The collection/page, card editors, and AI conversations have independent lifetimes.
Navigating between search results, card pages, and sets keeps drafts and chats available.

- Click a card to open its editor. The logo returns to the gallery. Multiple editors
  share one draft per card, with tabs for switching and a single-card composer.
- Select toggles a temporary selection across gallery searches. Start chat creates
  a full-screen collection chat with those IDs in one transaction. Change cards
  reopens the picker. Done checks the scope revision. Cancel leaves it untouched.
- Chats lists both kinds of conversations by activity. New Chat starts a collection
  chat with no cards. The first message also starts a short title request. A manual
  collection chat title takes precedence. Closing the view preserves the chat.
- **Save is explicit.** Manual and accepted AI edits both create drafts. Keep full-card
  snapshot undo/redo and coalesce rapid typing. Closing a view must not silently discard
  an unsaved draft.

## 2. AI context and permissions

The selection means **the main cards this chat is about**, and bounds which existing
cards it may modify. Inclusion is not a request to change every selected card.

| Context | Availability and use |
|---|---|
| Main cards | Always available with IDs and version/draft status. Conversation focus and eligibility for editing; modify only what the user's task calls for |
| Current results-page query | Supplied with each message when on results; absent otherwise. Use only when the user refers to the search/results. It never automatically expands edit scope |
| Set design documents/notes | Discoverable for the sets represented by the main cards; load relevant contents on demand |
| Other collection cards | Freely searchable and readable for research, comparison, mechanics, and references. Reading or displaying a card never grants edit permission |

- The first message captures main-card membership. Browsing or opening editors does
  not change it. Explicitly selecting search results resolves to card IDs at that time;
  it is not a subscription to a changing query.
- Keep the **current page query** distinct from any historical starting query. Each
  request records its actual card IDs, versions, and page context. Later navigation or
  selection changes do not retarget a request already running.
- The assistant can discover/read set notes itself when useful. During migration these
  may live under `collection/design/<SET>/`; the destination is architecture §8's set
  notes. Identify loaded documents in the conversation. Reference contents do not
  expand permissions or by themselves authorize editing the notes.
- Existing-card edits and soft-deletes are allowed **only within that chat's main
  cards**. Enforce this in application operations, not just assistant instructions.
  To modify a discovered reference, have the user attach it first.
- User-driven membership changes affect future requests and appear as context events.
  Re-check eligibility before accepting an outstanding proposal: removing a card while
  a request runs must not allow a later silent edit to it.
- Creation is a separate allowed operation. The application assigns a fresh identity;
  creation cannot overwrite an existing card ID. A created draft joins its originating
  chat automatically and becomes eligible for later edits there.
- Cards can belong to several chats. Proposals/conversations are independent; saved
  cards and current drafts are shared, so conflict checks span all chats.

## 3. Card action lifecycle

Distinguish **Proposed → applied to draft → saved**, with rejected, conflicted, and
cancelled outcomes where relevant. A proposal must not be presented as a saved change.

### Create

Create a full valid card draft with a stable application-assigned ID. Attach it to
the originating chat when the draft is created. Show **Created here** and **Unsaved**
as separate facts: origin persists after Save; the unsaved indicator clears.

Keep origin metadata in workspace/action history without introducing new card tags
or changing the existing JSON format. Explicit Save persists the card. Discarding an
unpersisted creation creates no file; removing a saved creation uses soft-delete.

### Edit

Both chats accept a field patch list or a complete redesign with its original CID.
New cards carry complete data without a CID. Validate the candidate against the
source snapshot and the domain rules. Send a bounded copy of a rejected answer
and its validation error back once for correction. Reject out-of-scope targets.
Only a single small field edit in card chat's Change mode can apply immediately.
Redesigns, Options and collection proposals wait for review. Each accepted change
creates one undoable draft edit. Show exactly which
cards changed, deriving before/after comparisons from full snapshots. Unchanged main
cards remain attached without an edited marker. Apply accepted changes to the shared
draft/history and save explicitly. Multi-card proposals have an affected-card review.

### Soft-delete and restore

The existing persisted convention is **`tags.deleted = true`**, not `tags.delete`.
Preserve the JSON file and its other card data.

- A deletion proposal alone does not change membership. Applying the deletion to a
  draft removes the card from the originating chat's active selection and leaves a
  compact **Pending deletion** entry with its card link and Restore action.
- Explicit Save persists the tag; only then show **Deleted by this chat**. An empty
  selection must not hide unsaved deletion work or the action needed to save it.
- Creation/deletion may automatically change their originating chat's membership:
  these are explicit exceptions to normal stable selection.
- Other chats containing the card receive a notice and retain a reference to it.
  Pending deletion participates in conflict checks. Saved deleted cards are excluded
  from active mutation targets until restored.
- Restore recovers the prior tag state and re-attaches the card to the originating
  chat where appropriate, with a history event. Do not silently repopulate every other
  chat's active selection.

## 4. Unsaved drafts and concurrent changes

The assistant knows whether main cards have unsaved drafts. Reading/discussing one
does not require interrupting the user. A proposal that would overwrite unsaved work
pauses for review of the affected card, identifying the current draft and the version
used for the proposal. Offer to keep the draft or regenerate using it. Supplying a
draft to the AI is explicit. Materialize field patches against that captured version, and
never silently overwrite or merge a stale result.

Check versions when accepting proposals **and when saving to disk**. Manual edits,
another chat, the CLI, or another process may change a card during generation/review.
A check only at request start is insufficient. Unaffected cards in a multi-card
proposal may proceed separately with their individual statuses visible.

## 5. Assistant-to-frontend contract

The assistant returns validated `{ blocks, actions }`. Blocks are `text`, `card_link`
(CID, optional label), or `card_preview` (CID). Actions are `edit` (CID with either field patches or a complete card),
`create` (full card without CID), or `delete` (CID), each with a reason. The backend
assigns action IDs, validates scope, and records before/after snapshots and base versions.
The application owns action status, routes, images, comparisons, and controls.
Draft and saved references open the editor. Static exports keep read-only card pages.

A persisted chat message links to those recorded action IDs. Membership changes are
application-generated context messages, and each user message records its captured main
cards, versions, draft revisions, query, and whether current drafts were supplied. Prior
actions/statuses accompany the conversation history on subsequent model requests.
Retries with the same request ID cannot duplicate a message or a creation.

No model-authored HTML or executable UI is accepted. The frontend displays typed blocks
and derives changes from recorded actions, never prose claiming that something was saved.

## 6. Recent changes, Git, and undo (recommended behavior)

Use the collection's Git repository for a card-level **Recent changes** view showing
new/untracked, modified, and soft-deleted cards compared with the last commit. Include
card names/previews and JSON/domain comparisons. This does not restore the retired
general Git sync/branch/commit UI.

Git supplies a durable baseline; chat attribution lives in backend action history with
origin, affected IDs, before/after snapshots and versions. Chats can be closed and reopened
without erasing their history. The initial local implementation retains this history.

Recommended distinct actions:

- **Undo this change:** restore that action's prior state, checking for later work on
  the same card. Preserve uncommitted edits that predate the action.
- **Revert to last commit:** explicitly choose the card's Git baseline, preview what
  will be lost, and stage the restored content as a draft for explicit Save.

For example, if a user edited rules text before a chat renamed the card, undoing the
rename should retain the rules edit; restoring the whole file from Git would erase
both. When later changes make restoration unsafe, show a conflict. Chat undo must not
use a repository-wide reset/checkout.

New cards have no prior Git version. Undoing an unsaved creation can discard its draft;
removing a saved creation uses soft-delete. Undoing a soft-delete restores the prior
tag state and the appropriate chat selection/history entry.

## 7. Implementation boundaries

The single-card composer sends the current draft, its baseline and up to 12 earlier
exchanges from the active card conversation. Chats can restore a thread on reload.
Collection chats persist and can opt into draft context. Both composers can use
Scryfall search. Returned sources accompany the answer. The outgoing message
captures its model before generation so the next model can change independently.

The local workspace is an atomically written JSON document in
`KP_WORKSPACE_DIR/<collection-hash>/workspace.json` (default `.workspace/`), separate from
card JSON and the disposable render cache. No database is required. Domain operations are
plain Node-callable `getWorkspace`, `applyWorkspaceCommand`, `sendChatMessage`, and
`getRecentChanges`; thin HTTP routes adapt them for the UI. The editor route calls
`askAboutCard`, which wraps the stateless `requestEditorAI` operation. It saves
completed exchanges and sources in `card-threads/<thread-id>.json` beside
`workspace.json`. An applied option is recorded separately from the draft command.
Each append checks the card ID and turn count again after inference. Resuming a
thread supplies its history without granting undo or apply controls on old turns.
Static exports omit mutation UI.
