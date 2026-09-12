# Kindred Paths v2 — Workspace & AI interaction contract

> Implementation contract (2026-09-12): UI domain operations also exist as plain backend-callable functions.
> Persistent workspace chats and their scope/history live on the backend. Editor-local AI requests are
> transient by default and may return typed field patches or several text options for one field;
> whole-card replacement is optional, not required. This supersedes whole-card-only or undecided
> chat-persistence passages below. Saving card files remains explicit.


Status: **design direction from the September 2026 layout discussion; implementation
pending.** This refines the editor/AI sections of `v2-architecture.md`. Product behavior
is recorded below; response-protocol fields and history mechanics are implementation
proposals, not shipped functionality.

## 1. Persistent workspace

The collection/page, card editors, and AI conversations have independent lifetimes.
Navigating between search results, card pages, and sets keeps drafts and chats available.

- Click a card image to open its page; use **Edit** to open its editor; use a checkbox
  to include it in the current chat's selection.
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
  A non-modal side editor is the initial direction; a floating variant remains an option.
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

Exchange complete cards/candidates with the AI. Validate schema and domain invariants
before applying; request a corrected full card if validation fails. Show exactly which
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
draft to the AI is explicit; the new result is still a complete card. Never silently
overwrite or merge a stale whole-card result.

Check versions when accepting proposals **and when saving to disk**. Manual edits,
another chat, the CLI, or another process may change a card during generation/review.
A check only at request start is insufficient. Unaffected cards in a multi-card
proposal may proceed separately with their individual statuses visible.

## 5. Assistant-to-frontend contract (proposed)

Use validated structured blocks and recorded action results alongside prose. Do not
parse natural-language text to discover card references or infer mutation success.

| Block | Frontend behavior |
|---|---|
| `text` | Render the assistant's explanation |
| `card_link` | Render an application-owned link resolving a card ID |
| `card_preview` | Show the identified card face/version and link to its page |
| `change_set` | Show a recorded action group, affected cards, status, comparison, and actions |
| `context_event` | Show application-recorded membership changes, including creation/deletion |

Illustrative shape; field names are not yet an implementation commitment:

```json
{
  "blocks": [
    { "type": "text", "text": "This card is a useful comparison." },
    { "type": "card_preview", "cid": "reference-card-id", "face": 0, "version": "saved" },
    { "type": "card_link", "cid": "another-card-id" },
    { "type": "change_set", "actionId": "recorded-action-id" }
  ]
}
```

Typed mutation operations carry full cards, base versions, chat identity, and action
IDs. The application validates permissions/content and records outcomes. Change-set
status and controls resolve from those records, never an unsupported model claim that
it saved/deleted something. Retrying an action must not apply it twice or duplicate a
created card.

The frontend owns routes, image URLs, comparisons, and action controls. A preview of
a draft/proposal must show that version rather than an older saved image. Arbitrary
executable UI/raw HTML and an AI patch language are unnecessary.

## 6. Recent changes, Git, and undo (recommended behavior)

Use the collection's Git repository for a card-level **Recent changes** view showing
new/untracked, modified, and soft-deleted cards compared with the last commit. Include
card names/previews and JSON/domain comparisons. This does not restore the retired
general Git sync/branch/commit UI.

Git supplies a durable baseline, but cannot alone attribute uncommitted changes to
individual chats. Keep action history with chat origin, affected IDs, before/after
full snapshots, versions, and persistence status. History storage and retention remain
implementation decisions.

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

The editor can first be designed and implemented in isolation using the proposed
`docs/v2-card-editor.md` plan. Its single-card AI composer operates on an explicitly
supplied current draft; it does not require persistent workspace chats. Later integration
must reuse the same draft/action semantics and apply the broader conflict/context
rules above.

This document adds no runtime functionality. Implement through v2 core operations
and routes, preserving pure Node core modules, whole-card exchange, canonical server
renders, and `<DynamicOnly>` static-export compatibility. The final protocol and
workspace/history storage require implementation design; no database, custom patch
language, or new card JSON fields are mandated here.
