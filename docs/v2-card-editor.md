# V2 card editor — proposed design and delivery plan

> Implementation contract (2026-09-12): UI domain operations also exist as plain backend-callable functions.
> Persistent workspace chats and their scope/history live on the backend. Editor-local AI requests are
> transient by default and may return typed field patches or several text options for one field;
> whole-card replacement is optional, not required. This supersedes whole-card-only or undecided
> chat-persistence passages below. Saving card files remains explicit.


Status: proposed plan following the v1 audit and September 2026 editor discussion.
This document specifies behavior; it does not claim that the editor, persistent
workspace, or AI service is implemented.

The archived inventory is in Git at `873ada0:docs/v1-card-editor-feature-inventory.md`. Architecture:
`docs/v2-architecture.md`. Later workspace integration: `docs/v2-workspace.md`.

## 1. Goal and scope

Build a compact card editor that is comfortable for sustained rules-text work,
fully operable by keyboard, and usable independently of the persistent workspace.
Manual input, command-menu actions, and AI results operate on the same card draft.
Save is explicit and saves the whole card, including all faces.

Retain v1's card-editing capabilities and data compatibility, with two deliberate
scope changes for this first editor:

- **Art generation is deferred.** Preserve existing artwork, art settings, focus,
  rendering tags, and their values on save. Keep basic artwork reference/focus editing
  in secondary controls, but do not recreate generation, prompt-building, or image
  suggestion galleries in this editor iteration.
- **Collector numbers become plain metadata.** Preserve the current number and
  schema-compatible defaults on creation; permit simple manual entry in Details.
  Omit occupancy grids, matching heuristics, auto-assignment, and uniqueness warnings.
  Identity and addressing use the card ID. This does not require changing the existing
  card-file format or naming convention.

V1 defects are tracked in the inventory and should not be reproduced as requirements.
The old blueprint language and Inspire-me page remain retired as specified by the
architecture; their relevant editing outcomes are addressed below.

## 2. Editor structure

Keep the reference's light palette: white surfaces, pale gray background and inactive
tabs, navy text/actions, thin borders, restrained gold for changed-state accents.
Use the allocated panel width rather than a fixed page-width form.

The editor has four parts:

1. **Persistent header:** card identity, unsaved/saving/error state, face switcher,
   command-menu access, Save, and a small overflow menu. Card-wide settings such as
   layout and rarity remain distinct from the active face's values.
2. **Preview region:** both rendered faces visible together, independent of the form's
   scroll position. The active face receives a subtle outline; either preview can be
   activated to focus that face's form.
3. **Scrollable editing region:** compact identity/type/mana values, then rules as the
   largest and most accessible editing area. Less-used metadata lives under Details.
4. **Compact AI composer:** available at the bottom without reserving a large empty
   conversation area. Responses/options expand on demand and can be collapsed again.

On wide panels the preview sits beside the form. On narrower panels it becomes a
short strip above the form. Both images remain visible at a reduced size; a keyboard-
accessible enlargement provides readable inspection without replacing the pair with
a flip-only viewer. Header, preview strip, and composer must leave useful space for
rules at short window heights; preview size adapts to height as well as width.

Normal cards have one image. Modal and transform have two. Adventure has one combined
render showing its main and adventure faces; preserve that real layout and make both
logical faces selectable rather than inventing a second printed side.

The face switcher stays visible while the editing region scrolls. It uses the face
names plus clear front/back or main/adventure context, and shows which face is active.
Remember focus/scroll position independently for each face.

Multiple open cards use the agreed minimal top tabs: active white tab joins the
panel, inactive gray tabs do not. Hide the entire card-tab strip for one card, while
retaining the face switcher for a two-face card. No additional tab system for field
categories. The isolated host can exercise several drafts with this same tab component
without implementing persistent navigation or the full chat workspace.

## 3. Compact properties and rules

Prefer recognizable values over permanent form labels: a name, rendered mana symbols,
type line, rarity value/symbol, P/T, or loyalty. Empty values use meaningful prompts
such as Add flavor text or Add subtype. Every control still has an accessible name;
use visible labels when the value alone is ambiguous, especially metadata and popovers.

| Surface | At rest | While editing |
| --- | --- | --- |
| Name | Card name | Inline text input |
| Mana | Rendered cost, or explicit No mana cost | Compact symbol/quantity editor with all v1 mana types, hybrids, and zero-versus-absent distinction |
| Type line | Rendered types/subtypes/supertype | Type selector, subtype chips/suggestions/reordering, legendary/basic/token controls |
| P/T or loyalty | Compact value | Numeric or star entry and existing quick presets |
| Rarity/layout | Small identifiable values | Short choice menu; direct commands also available |
| Rules | Readable ordered blocks | Inline text editing; block kind, reminder, insert, move and remove actions for the focused block |
| Details | Collapsed summary | Set, status, other typed tags, collector number, existing art references/settings/focus and rendering overrides |

Tab focus must work as well as pointer activation. A focused compact control can be
edited through normal text focus or Enter/Space. Complex controls open explicitly;
only the active property's full controls need to be expanded.

Rules retain all five v1 variants, ordering, reminder autofill, custom mechanics,
symbols/notation, self-reference, flavor formatting, and planeswalker loyalty syntax.
Block controls appear on keyboard focus as well as hover. Provide command-menu
actions for adding/changing/moving/removing blocks and autofilling reminders.
Preserve the underlying structured rules model; a single flattened textarea would
lose block-level semantics and reminder attachment.

The main Tab route follows the visible editing order through name/mana/type/stat values
and rule text blocks, then the composer. Details and block toolbars are explicit
entry points, so their numerous inner controls do not inflate the default Tab route.
Arrow keys navigate grouped choices/toolbars. Tab/Shift-Tab enter and leave them
normally; all actions remain reachable without a pointer.

## 4. Keyboard and command menu

Use one action registry for visible menus and the command menu so they have the same
availability, validation, and effects. Command search includes aliases such as
cost/mana, P/T/stats, back/secondary, and reminder/autofill.

| Input | Behavior |
| --- | --- |
| Cmd/Ctrl+K | Open the current editor's command menu |
| Cmd/Ctrl+S | Save the current card, including both faces |
| Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z | Undo/redo within the active editor; coalesce typing and preserve normal text-input behavior |
| Tab / Shift+Tab | Move between editing targets in a stable order |
| Enter / Space | Activate focused values, menu items and buttons; respect text-input editing semantics |
| Escape | Close the nearest popup/menu or expanded inspection and restore trigger focus; never discard the card draft |
| Enter in either AI input | Send the message. Cmd/Ctrl+Enter or Shift+Enter inserts a new line |

Examples of searchable commands:

- `rarity` -> focus/open rarity; `rare` -> Set rarity to rare.
- `adventure` -> Set layout to adventure, with its conversion effects identified.
- `mana` -> open the full mana editor; a complex cost is entered there.
- `rules`, `name`, `tags`, `collector number` -> reveal, scroll to and focus that field.
- `back` / `front` -> switch face; `edit back rules` -> switch and focus in one action.
- `add flavor`, `add ability`, `move rule up`, `autofill reminder` -> contextual actions.
- `revert mana`, `revert rules`, `undo`, `save`, `ask AI`, `new card`, `clone card`.

Search results name their target: Card, Front, Back, Main, Adventure, or the focused
rule block. Rarity/layout always affect the card; field commands affect the indicated
face. Capture the target when opening the command menu. Disabled commands explain
why; navigating to a currently inapplicable field must not silently change card type.

Use few default shortcuts and make less-frequent actions searchable. Bind shortcuts
only in the active editor, prevent browser defaults only for handled actions, and
restore focus predictably after every popup. The palette is an enhancement; all
features also need normal keyboard-reachable controls. During later workspace
integration the global command menu can include these same editor-scoped actions.

## 5. Drafts, automatic adjustments, revert, and validation

All edits remain unsaved until Save. Saving keeps the editor open and updates its
saved baseline; it does not reload the page or create a Git commit. A new draft uses
its initial template as a revert baseline until its first save. Saved baselines,
undo history, and Git's last commit are separate concepts.

- Keep all 16 v1 per-property revert groups, including controls for properties hidden
  by a conversion. Commands such as Revert mana must restore absence as well as values.
  Art-related groups remain available through Details where their basic fields remain.
- Show a small changed marker and an accessible revert action without permanently
  adding a row of buttons to every property. Revert to the current saved baseline;
  preview that value in the menu when useful.
- Add whole-draft snapshot undo/redo. A conversion, revert, accepted AI response, or
  selected candidate is one undoable action. Undo after Save creates a new unsaved
  state; it does not silently modify the file.
- Route manual type/layout/token changes and direct commands through one explicit
  transition function using the existing domain rules. Do not scatter repairs among
  field components.
- Preserve the v1 automatic adjustments but repair their gaps: Vehicle subtype changes
  must update P/T; leaving land must yield compatible mana; leaving planeswalker must
  restore usable subtype input and remove generated loyalty-only state appropriately;
  all layout/type combinations must be checked consistently.
- Preserve displaced face data and dependent values in draft-session state/history,
  outside card JSON. Re-expanding a removed face within that draft can recover it.
  Restore values only when compatible with the new state; distinguish generated defaults
  from user-authored content so conversion does not overwrite newer manual choices.
- Show a compact conversion summary, e.g. Removed mana cost; added color indicator.
  Displaced authored content remains recoverable, and the whole conversion has Undo.
  Do not silently erase original face/rule data without a visible account of the change.
- Revert uses the same dependency rules: where reverting one property requires other
  changes, disclose the effects and make the complete result one undo step.
- Allow incomplete input while typing. Show errors by the correct face/field and in a
  compact error count; selecting an error reveals and focuses its input.
- Preview safely renderable incomplete text while typing, independently of Save
  validation. If the draft cannot safely render or is still rebuilding, keep the last
  valid image visible and clearly marked. Never present an old image as current.
- Schema/domain validation blocks Save. Contextual set-fit feedback remains advisory.
  Do not invent new card rules merely to make the UI easier to implement.
- Save checks the disk version and reports external changes instead of overwriting
  them. Closing a dirty editor offers Save, Discard, or Keep editing.

Preview refresh uses the renderer interface and all render-relevant state, including
author/borderless changes. Build the browser live-preview slice before finalizing the
field interactions; the target is sub-100ms input-to-visible feedback for supported
warm text edits. The production Node renderer exists, but the browser host/session
layer is still missing despite working spikes. See `docs/v2-browser-renderer.md` for
the source audit and implementation sequence. Both paths must render the same current
card model and reject late/stale responses. Manual refresh,
automatic refresh control, render error/retry, and derived card explanations remain
available, with secondary controls tucked away when unnecessary.

## 6. AI in the isolated editor

Place one composer in the editor, not separate AI buttons beside every field. A small
context line makes its target explicit: This card · Current draft · Both faces, with
the active face supplied as a focus hint. The AI can read both faces; switching face
does not silently retarget an already-running request.

Two request modes are enough:

- **Change:** a direct instruction such as Make the activated ability cost one less.
  Validate the returned full card and apply it to the draft as one undoable action.
  Show exactly which faces/properties changed. Do not require a second confirmation
  for the change the user just requested, and do not save automatically.
- **Suggest options:** return several complete-card candidates with short explanations.
  Compare their relevant text/diffs and previews, choose one to apply to the draft,
  request more, or dismiss them. Nothing changes until a candidate is chosen.

Both modes receive the current draft explicitly when submitted. That authorizes the
editor-local request to work on those unsaved edits. This differs from an unrelated
workspace chat attempting to overwrite a dirty card.

Capture the draft revision at submission. If manual work, another result, or an
external change intervenes, retain the returned result as a proposal and offer
comparison or regeneration against the current draft. Re-check on candidate acceptance
and Save. Never silently replace a newer draft. An old result's Undo must also respect
later edits; standard history Undo or an explicit comparison is required in that case.

Return complete cards through the architecture's whole-card exchange. Validate them
before application; ask the AI to correct invalid results rather than silently coercing
its proposed card. Derive displayed changes from snapshots, not from the assistant's
claims. Keep cancellation, retry, error and keyboard-accessible option selection.

The current card is the only existing-card mutation target for this editor-local
request. Collection search and set notes can be exposed as read tools when available;
they never expand mutation scope. Page search context is optional in isolation and,
when supplied later, is used only when the user refers to it.

Support explicit new-card/variant creation and soft-delete/restore through the same
action contract. Creations get fresh IDs and unsaved drafts; removal uses
`tags.deleted = true` and requires explicit Save. Do not confuse an alternative proposal
for the current card with a newly created card. Multi-card selection changes and origin
markers belong to the later workspace lifecycle.

This can work with a small editor-local request service; it does not require persistent
multi-chat storage or the full workspace. A design prototype uses clearly identified
fixture responses. The real isolated editor needs a real server-side AI adapter before
its AI behavior can be considered implemented. Later, the same composer and action
results connect to workspace conversations rather than maintaining a second history
system with different save/undo semantics.

## 7. Feature parity decisions

Every inventory group has an explicit destination. Deferred integrations remain
tracked; a working isolated editor must not be described as complete application parity.

| V1 inventory group | Destination |
| --- | --- |
| Create/edit/clone; one or two faces | Keep in isolated editor/host, with explicit Save and stable IDs |
| Layout, rarity, token, types, supertype, subtypes, mana, colors, P/T, loyalty | Keep fully; compact controls and equivalent keyboard commands |
| Rules, ordering, reminders, custom mechanics, notation, planeswalker behavior | Keep fully; make the primary editing surface |
| Tags, set/status, metadata and rendering overrides | Keep typed data and editing in Details; fix reserved-field handling |
| Collector-number input | Keep simple manual metadata; omit all collector-number assistance |
| Name suggestions and whole-card AI candidates | Replace their old surfaces with Change / Suggest options in the unified composer |
| Existing art, settings, references and focus | Preserve data/rendering and basic Details editing |
| Image generation, art-setting AI, generated-image galleries and prompt-building UI | Deferred for the separate art redesign |
| All 16 revert groups and changed indicators | Keep; repair missing-value/back-face defects and add snapshot undo/redo |
| Type/layout/token auto-adjustments | Keep useful behavior; make transitions complete, visible and recoverable |
| Preview controls, all rendered faces, card explanations, frame/symbol behavior | Keep; persist preview/face context while scrolling, retain last valid image |
| Schema/domain validation | Keep and correct field/face error routing |
| Set blueprint feedback | Preserve the advisory set-fit outcome through v2 search-query diagnostics, not the retired blueprint DSL. Define an optional context input now; wire the real set flow later. Any old criterion without an equivalent remains an explicit parity gap |
| Set-slot creation/assignment | Later set integration; isolated editor exposes create/save/context hooks |
| Card-page navigation/copy/clone/flip and collection deletion | Remain surrounding app responsibilities; keep integration hooks, do not recreate whole pages inside the editor |
| Inspire-me generation sessions | Retired page; relevant card-generation/options capability moves to AI, persistent conversation history comes later |
| JSON persistence, art references, stable IDs, cache invalidation | Keep through v2 core operations; rendering must not mutate source data |
| Git commit/sync, recent changes | Keep outside editor Save; recent-change/revert integration follows the workspace contract |

## 8. Delivery sequence

### 1. Interaction design in isolation

First establish a small real browser-renderer slice: browser-safe shared mapping/driver,
same-origin assets, warm updates, two-face previews and measured input-to-visible
latency. The existing spike proves the mechanism but is not a production adapter.
Use this live slice to validate field behavior; fixture images alone cannot establish
the intended editing experience.

Build a light, interactive prototype using representative normal, Vehicle, token,
planeswalker, modal, adventure, and transform cards. Demonstrate compact/expanded
controls, keyboard navigation, command search, scroll behavior, both-face preview,
reverts/conversions, and the two AI modes using clearly marked fixtures. Exercise one
and multiple card tabs at realistic panel widths/heights. No persistent workspace or
live collection writes are needed for this step.

Review the editing experience before polishing rare controls. Key questions for the
prototype are how quickly rules can be reached, whether both faces remain useful at
small sizes, and whether the compact values are understandable without excess labels.

### 2. Implement the isolated editor

Use the prototype decisions to build the real reusable editor against the existing
domain/schema, renderer and card format. Implement draft baselines/history,
transitions, command registry, keyboard-accessible controls, error routing, and the
required minimal version-checked create/update core operations and routes. Add the
editor-local AI request service and candidate review without requiring persistent
chats. A small host can open multiple drafts and exercise save/cancel callbacks.

Build in useful slices: manual rules/fields and both-face rendering first; conversions,
revert and save next; command coverage and AI direct/candidate flows next. Accessibility
and keyboard operation are acceptance requirements for every slice, not a final pass.
The browser renderer is a foundation of this interaction model. Canonical Node rendering
remains authoritative for stored images, but does not substitute for the live-preview
acceptance gate.

### 3. Integrate after workspace foundations exist

Connect shared drafts, app navigation, editor/chat tabs, persistent conversations,
selections, query/set context, cross-chat conflicts, creation/deletion provenance, and
recent changes. Supply real set-query guidance when the set flow exists. Reuse editor
commands/history/rendering; do not implement a parallel editor during integration.

Do not finish an empty workspace merely to start this editor. Conversely, do not claim
persistent navigation, session recovery, or multi-chat conflict behavior from an isolated
prototype. All interactive routes/components must retain the architecture's
`<DynamicOnly>`/static-export separation.

## 9. Acceptance checklist

- A keyboard-only user can create/edit/clone, change every supported property, edit and
  reorder rules/subtypes, autofill reminders, revert, undo/redo, inspect errors, use AI,
  select a candidate, inspect both faces, save, and close the draft.
- Command targets are unambiguous; opening hidden properties reveals and focuses them;
  menus/popup closure restore focus, and ordinary typing/copy/paste/IME still work.
- The common path does not require tabbing through every mana quantity, tag, or rule
  action. No feature depends on hover, drag, a tiny pointer target, or an unlabeled icon.
- Both faces and the active-face switcher remain available during long-form editing
  at the intended panel sizes. Test on short windows as well as wide screens.
- Supported warm text edits reach the visible preview in under 100 ms at p95 on the
  chosen desktop browser/device baseline, including two-face dependencies. Measure
  input-to-presentation, not only CC draw time; track cold/rebuild cases separately.
- Transition tests cover all layout pairs and token/type/Vehicle/planeswalker cases,
  including round trips, displaced data, dependent properties and undo/redo. Per-field
  revert covers originally absent values and both-face art settings.
- Save is explicit, remains in place, refreshes the baseline, preserves unedited JSON
  data, and rejects a stale disk version. Invalid input never looks saved.
- AI requests use the captured draft/target; direct changes are undoable and unsaved;
  candidates remain proposals until chosen; late results cannot overwrite new typing.
- Real render parity covers every supported layout/type/frame with current metadata.
  Stale/invalid/rendering states keep a clearly identified last valid image.
- Core tests cover transitions/history/validation/save conflicts. Browser interaction
  tests cover keyboard focus, scrolling, candidate acceptance and tab isolation. Use
  existing golden-render checks for renderer changes rather than duplicating them.
- Every v1 inventory item is kept, replaced equivalently, deliberately simplified,
  deferred, or identified as a surrounding-app responsibility in the parity table.
