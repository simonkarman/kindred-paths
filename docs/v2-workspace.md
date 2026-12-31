# Kindred Paths v2 — Workspace & AI interaction contract

> Implementation contract (2026-09-12): UI domain operations also exist as plain backend-callable functions.
> Persistent workspace chats and their scope/history live on the backend. Editor-local AI requests are
> transient by default and may return typed field patches or several text options for one field;
> whole-card replacement is optional, not required. This supersedes whole-card-only or undecided
> chat-persistence passages below. Saving card files remains explicit.


Status: **implemented and verified on `v2-editor` (2026-09-15), critic 8.6/10.**
The current wire contract is `packages/shared/src/workspace.ts`; the implementation and
review evidence are recorded in `v2-editor-implementation.md`. This document preserves
the product intent and describes the implemented protocol below.

## 1. Persistent workspace

The collection/page, card editors, and AI conversations have independent lifetimes.
Navigating between search results, card pages, and sets keeps drafts and chats available.

- Card images and direct links open the editor. During selection, click an image
  or checkbox to toggle membership in that chat. The logo returns to the gallery.
- Editors and chats share minimal tabs at the top of their respective panels. The
  active white tab joins the content below; inactive gray tabs sit apart from it.
  Hide the whole strip when only one tab exists. New-chat/editor actions stay available.
- Multiple card drafts and chats can stay open. There is **one current editor draft
  per card** in the workspace, shared by all views. AI candidates are separate proposals.
- New chats start in **gathering** mode: show grid checkboxes, selected thumbnails, and
  a compact composer without an empty conversation panel. The first message captures
  the selection. Afterward, **Change cards** explicitly restores checkboxes, with Done
  and Cancel. Each chat retains its own cards and unfinished message.
- Collapsed chat stays compact. Opening an editor and expanding chat are independent.
  Expand either conversation to full screen. Escape closes the topmost dialog.
- Mockups stay light, following the navy header, pale collection background, white
  panels, thin borders, and restrained gold accents of the reference.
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

Exchange typed field patches with the AI for edits; new cards carry complete card data
without a CID. Validate schema and domain invariants before applying; request a corrected
response if validation fails. Show exactly which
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
(CID, optional label), or `card_preview` (CID). Actions are `edit` (CID and field patches),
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
exchanges from the page’s per-card conversation. Reloading clears those exchanges.
Collection chats persist and can opt into draft context. Both composers can use
Scryfall search. Returned sources accompany the answer. The outgoing message
captures its model before generation so the next model can change independently.

The local workspace is an atomically written JSON document in
`KP_WORKSPACE_DIR/<collection-hash>/workspace.json` (default `.workspace/`), separate from
card JSON and the disposable render cache. No database is required. Domain operations are
plain Node-callable `getWorkspace`, `applyWorkspaceCommand`, `sendChatMessage`, and
`getRecentChanges`; thin HTTP routes adapt them for the UI. Transient `requestEditorAI`
remains independent and does not persist prompts/options. Static exports omit mutation UI.

On compact screens an open editor collapses conversation history; expanding the conversation
hides the editor panel while retaining its backend draft. The toolbar reopens the editors.
