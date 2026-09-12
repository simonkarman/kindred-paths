# V1 card editor feature inventory

Source audit: 2026-09-12, repository HEAD `849ae54`.

For the subsequent proposed v2 scope and parity decisions, see
`docs/v2-card-editor.md`. That plan simplifies collector numbers and defers art
generation at the user's request; this document continues to record the v1 baseline.

This is the baseline for the isolated v2 editor. It covers every component in `client/src/components/editor`, the shared card model and validation, preview/rendering behavior relevant to editing, and the directly connected create/clone/set/AI/save workflows. It is a source audit, not a runtime certification. Existing behavior, incomplete behavior, and future workspace requirements are distinguished below. No editor implementation was changed for this audit.

## 1. Opening, creating, and saving

- Edit an existing card, including both faces in one form and one save operation.
- Create a card from scratch. Defaults: normal layout, common rarity, collector number 1, a generated stable ID, `status: concept`, today's `createdAt`, and a creature named `New Card` costing `{1}` with 2/2 P/T and no subtypes.
- Clone an existing card. The clone gets a new ID and collector number incremented by one; other card content, artwork references, and tags are copied. There is a link back to the original card.
- Open an AI-generated card sample in create mode and edit it before adding it to the collection.
- Create/edit inside a modal in the set matrix. Creating from a slot presets the `set` tag. The editor receives inherited slot blueprints and archetype metadata.
- Saving in the set modal updates the local card list, assigns the card to the slot, saves the set changes, and closes the modal. Cancel closes it without saving the card draft.
- Standalone edit pages provide a link back to the card page; missing cards show a not-found message.
- Explicit `Save Changes` or `Create Card`; no card autosave.
- Editing requires a change from the initial card before Save is enabled.
- Creation requires every face name to differ from that layout's default face name. A clone/generated sample with non-default names can be created without renaming it again.
- Schema and domain errors disable Save. Blueprint feedback does not disable Save.
- Saving has a loading state and disables the Save button. Failures show an alert and retain the editor state.
- Successful standalone saves navigate to the saved card page. The component also supports an explicit redirect or an embedding callback.
- Cancel/Discard uses an embedding callback, explicit redirect, original card route for edit mode, or homepage for create mode. There is no discard confirmation or navigation-away protection.
- The editor displays an overall changed border, field-level changed markers, and an explanation when Save is unavailable.
- The desktop form separates card-wide and face-specific properties into two columns; smaller screens use one column.

Sources: `client/src/components/editor/card-editor.tsx`, `client/src/app/create/page.tsx`, `client/src/app/edit/[cid]/page.tsx`, `client/src/app/clone/[cid]/page.tsx`, `client/src/app/generate/card-inspiration.tsx`, `client/src/components/set-editor/set-editor.tsx`.

## 2. Card-wide properties

- **Layout:** normal, modal, adventure, transform, each with a description.
- **Rarity:** common, uncommon, rare, mythic, with rarity-colored choices.
- **Token status:** a card-wide toggle located beside the face's type selector. Token types are limited in the UI to enchantment, artifact, creature, and land.
- **Collector number:** manual positive integer entry, plus collection-aware assistance described below.
- **Tags:** arbitrary named values with string, number, and boolean types, including `set`, status, author, deletion status, and rendering-related tags.
- **Stable ID:** carried through the edit and save operation; not directly editable in the form.

### Collector-number assistance

- Show/hide an occupancy grid, scoped to the card's `set` when present, otherwise the collection.
- Exclude the current card and soft-deleted cards from occupancy data.
- Show the fetched card count and set/collection scope.
- Show occupied/free numbers, the selected number, conflicting selection, and duplicate occupancy counts.
- Hover occupied numbers to see card names and type lines for their faces.
- Click an unoccupied number to assign it to the draft.
- Auto-assign using the current primary face's rendered type line: find the existing face with the longest matching type-line prefix, then use the first free number after that card's number. If nothing matches, use the first free number starting at 1.
- Show fetching feedback and disable number entry/auto-assignment during fetching.
- Manual entry can still choose an occupied number; uniqueness is advisory, not a Save validation rule.

### Tag editing

- Collapsed summary of ordinary editable tags; expand/Edit and Hide controls.
- Add a tag, rename its key, edit its value, change its value type, or remove it.
- String text fields, numeric fields, and true/false selectors.
- Removing all tags results in absent tags.
- Type conversion retains existing numbers/booleans when already of that type; otherwise resets to 0/false. Conversion to string uses the existing value, with falsy values becoming an empty string.
- Direct value inputs for `setting`, `setting-back`, `createdAt`, `fs/*`, and `art/*` are disabled. Settings and focus have dedicated controls; existing font-size tags are preserved and consumed by rendering.
- This restriction is incomplete: reserved tag keys can still be renamed, their types changed, or the rows removed. Duplicate keys collapse into one property rather than producing an error.

Sources: `card-layout-input.tsx`, `card-rarity-input.tsx`, `card-types-input.tsx`, `card-collector-number-input.tsx`, `card-tags-input.tsx` under `client/src/components/editor`; `client/src/components/collector-number-overview.tsx`; `server/src/routes/organize.ts`.

## 3. Face-specific fields and controls

- **Face switching:** primary/secondary buttons for modal, adventure, and transform cards, repeated above and below face controls. Each face retains its own values while switching. Selecting a different layout returns editing to the primary face.
- **Name:** free text and AI name suggestions with an explanation for each suggestion.
- **Types:** enchantment, artifact, creature, land, instant, sorcery, planeswalker. Switch between single selection and multiple selection. Multiple mode shows the selected count and prevents removing the last type. Types are stored in canonical order. Returning to single mode keeps the last currently ordered type.
- **Supertypes:** none, legendary, basic. Legendary and basic share one property and are mutually exclusive. Basic is enabled only for a face whose sole type is land. Planeswalker supertype controls are disabled because legendary is required.
- **Subtypes:** free-form ordered chips; add, remove, move left/right; trim and lowercase newly entered values; avoid duplicates. Display capitalization is separate from storage.
- **Subtype suggestions:** type-specific suggestions for single-type cards, filtered by typed text and excluding existing subtypes. Creature suggestions cover races/classes; artifacts suggest equipment/vehicle, enchantments aura/curse, lands the five basic land types, spells adventure. Autocomplete shows up to eight matches and a remaining count; small suggestion sets also get quick-add buttons. Enter accepts the first visible suggestion or typed value; Escape closes suggestions.
- **Mana cost:** individual numeric quantities for generic, colorless, X, W/U/B/R/G, and all ten two-color hybrid pairs. Hybrid entries sit in an expandable section, with colored/split-color symbols. Zero/empty entries remove the component. There are separate states for no mana cost and a zero mana cost (`{}`). The mana section is hidden for lands and tokens.
- **Given colors:** independent W/U/B/R/G checkboxes when a `givenColors` array exists, including an empty array meaning colorless. Normally used for tokens and transform backs.
- **Power/toughness:** separate numeric inputs, nonnegative values, independent `*` support entered as `-1`, and paired presets 0/0 through 6/6. Empty numeric input becomes zero. The 0/0 preset is hidden on the smallest screens. This section appears only when P/T exists in state.
- **Starting loyalty:** numeric input and presets 1 through 7; section appears when loyalty exists. The input can temporarily produce zero, but planeswalker validation requires at least one.
- **Rules:** structured blocks, described next.
- **Art:** independent artwork/settings per rendered face. Modal/transform allow front and back artwork; adventure has one combined image and hides secondary-face art controls.

Sources: all `card-*-input.tsx` files in `client/src/components/editor`; `shared/src/layout.ts` and `shared/src/serialized-card-face.ts`.

## 4. Rules, formatting, and reminder text

- Ordered rule blocks with five variants: card-type reminder, keyword, ability, inline reminder, flavor.
- Add a new ability block at the top or bottom; delete a block; move blocks up/down, with boundary buttons disabled.
- Change a block's variant and edit its content.
- Keywords use a single-line field, are stored lowercase, and are displayed capitalized. Changing a block to keyword also lowercases its content.
- Other blocks use a textarea whose height grows with content length. Typed/pasted literal newlines are removed by the input; separate blocks or renderer markup provide layout.
- Inline-reminder blocks offer explicit Autofill when the immediately preceding keyword/ability has recognized reminder text. The button becomes disabled/Autofilled when the text already matches.
- Reminder definitions are loaded from the collection's YAML mechanics files, including custom mechanics.
- Reminder templates support numeric, color, and mana-cost variables, including number words and singular/plural substitution.
- For an ability, autofill joins recognized action reminders beginning with `To ` in their occurrence order. It does not silently rewrite existing reminder blocks.
- Rendered reminders get parentheses and italics; flavor uses flavor formatting; adjacent keywords combine into a comma-separated line, while reminder attachment is preserved.
- Rules accept renderer notation such as mana/tap symbols, `{-}`, `{bullet}`, `{lns}`, and formatting markup. There is no dedicated symbol or formatting toolbar.
- `~` renders as the card's name, shortened to the part before the first comma when present; rendered whitespace is normalized.
- Planeswalker loyalty abilities are ordinary ability blocks using `+N: `, `-N: `, `0: `, or `-X: `. Rendering extracts their costs into loyalty boxes and attaches following inline reminders.
- Planeswalker type-line subtype is derived from the name before the comma rather than entered as a subtype.

Sources: `client/src/components/editor/card-rules-input.tsx`, `shared/src/mechanics.ts`, `server/src/services/mechanics-service.ts`, `shared/src/card-face.ts`.

## 5. Art and AI assistance

- Manually enter or clear the art filename/path; schema accepts PNG, JPG, JPEG filenames.
- Write a multiline art setting independently from choosing the art file. Front/back use `setting` and `setting-back` tags.
- Inspect the full generated artwork prompt in the editor.
- Prompt construction incorporates face name/type, the selected setting, and type-specific information such as creature subtypes, size, keywords, rarity and colors; artifacts use material/color cues and lands use terrain/color cues.
- Prefixing the setting with `!` suppresses the generated type-specific description, while retaining the common prompt introduction/style and the custom setting.
- Request AI name suggestions, art-setting suggestions, and generated artwork independently.
- Names include reasons; settings include a title and setting text; generated art appears as an image grid. Name/setting prompts request 5–10 options; art generation defaults to four images.
- Name/setting assistance receives descriptions of both faces, the target face, and set theme metadata. This is not the proposed v2 collection-exploring chat.
- Art generation uses the current face's computed prompt. Tokens/planeswalkers request square images; other cards request landscape images.
- Selecting a suggestion updates that field in the draft and closes its panel; card persistence still requires Save.
- Suggestions are stored separately for each face while the component is mounted. Reopening shows existing suggestions without regenerating. Generate More prepends new results and preserves old ones. Panels can be closed and scrolled.
- Loading indicators/disabled generation buttons are present. Request failures are logged; there is no dedicated inline error UI for these field suggestion requests.
- Full Art Focus presets `zoom-0`, `zoom-1`, `zoom-2` are available for tokens/planeswalkers. The renderer uses different predefined crop/position values for planeswalkers and tokens. There is no free crop/drag/rotate editor.
- Generated images are written to an art suggestions directory before card Save. Saving promotes the chosen file to the main art directory; updating artwork attempts to move the replaced file back to suggestions. This also applies when a face is removed.
- No upload control, arbitrary existing-art browser, or persistent per-field suggestion-history browser is wired into this editor.

Sources: `client/src/components/editor/ai-suggestions-input.tsx`, `card-name-input.tsx`, `card-art-input.tsx`; `shared/src/card-art-prompt-creator.ts`; `server/src/services/ai-service.ts`, `card-service.ts`; `server/src/routes/suggestions.ts`.

## 6. Automatic adjustments on type, token, and layout changes

These operations run on the draft. They are not deferred until Save. Reverts use the same update pipeline. The complete current adjustment logic is in `client/src/components/editor/card-editor.tsx:74`.

| Trigger | Current automatic changes |
| --- | --- |
| Type update makes the face a creature or artifact Vehicle | Keep existing P/T, or add 2/2 when absent. |
| Type update makes the face neither a creature nor artifact Vehicle | Remove P/T. |
| Type update includes land | Remove mana cost. |
| Type update removes land from a Basic face | Clear Basic supertype. |
| Type update includes planeswalker | Force legendary; clear subtypes; retain starting loyalty or add 3; append `, Planeswalker` if the name has no comma; append `+1: Add one mana of any color.` if no recognized loyalty ability exists. The general P/T rule removes P/T. |
| Type update does not include planeswalker | Clear loyalty, strip the exact trailing `, Planeswalker` suffix, and remove recognized loyalty ability blocks. This runs on any such type update, not only when leaving planeswalker. |
| Token enabled | Force common rarity and normal layout; keep only the primary face; remove mana cost; set given colors to empty/colorless; filter types to token-compatible types, falling back to creature; run type adjustments. |
| Token disabled | Set primary mana to `{1}` unless it is a land; remove given colors. |
| Non-normal layout selected for a token | Turn token off; restore primary mana to `{1}` unless land; remove primary given colors, then apply the target layout conversion. |
| One-face card becomes two-face | Keep the primary face and append the target layout's default secondary face. |
| Two-face card becomes normal | Keep the primary face and remove the secondary face. |
| Switch to modal | Remove planeswalker types from either face, falling back to creature and running type adjustments; remove given colors on both faces; keep existing mana or supply `{1}` for nonlands; remove mana for lands. |
| Switch to adventure | If the primary face's first type is not a permanent type, replace its types with creature and run type adjustments. If the secondary face contains any permanent type, replace it with sorcery and run type adjustments. Clear secondary supertype and given colors; retain secondary mana or supply `{1}`; force its subtype to adventure. |
| Switch to transform | On either face whose first type is not a permanent type, replace types with creature and run type adjustments. Remove secondary mana; set secondary given colors to empty/colorless. |
| Switch to normal | Remove the second face; there is no additional general cleanup of the surviving primary face. |

Default secondary faces:

- Modal: `Other Side`, creature, `{2}`, 2/2, empty subtypes.
- Adventure: `Other Side`, sorcery — adventure, `{1}`.
- Transform: `Other Side`, creature, 2/2, empty subtypes, no mana cost, empty given colors.

Other input normalization: type ordering, lowercase/deduplicated new subtypes, lowercase keywords, newline removal in rule inputs, zero/empty mana-component removal, and clearing empty dedicated setting/focus tags.

These conversions are incomplete and sometimes destructive. In particular:

- Adding/removing the Vehicle subtype alone does not run P/T adjustment. Adding Vehicle to a noncreature artifact can produce a missing-P/T error without exposing a P/T input.
- Leaving land does not restore mana. Leaving planeswalker does not restore the old subtypes or remove legendary; the subtype control can remain hidden because state still contains `undefined`.
- Other old subtypes/rules are not generally cleaned up. For example, changing a creature with subtypes into an instant can leave invalid subtypes, and removing a loyalty ability can leave its inline reminder.
- Adventure/transform conversion does not remove a primary planeswalker (or every incompatible existing property), although domain validation forbids planeswalkers in those layouts.
- Changing Basic, rarity, mana, or subtypes is not a general auto-repair pass. For example, making a rare land Basic gives a validation error rather than changing rarity to common.
- Switching layouts/tokens back does not restore removed second-face data, earlier mana/colors, rarity, or discarded rules. Reverting layout can create a fresh default secondary face instead of recovering the original one.

## 7. Change markers and per-property revert

Each changed input group gets an orange marker and a Revert Changes action. Revert compares against the card supplied when opening the editor, not against Git and not against the previous keystroke. There are **16 revert groups**:

| Group | Revert scope |
| --- | --- |
| Layout | Card layout, through normal conversion logic |
| Rarity | Card rarity |
| Collector number | Card collector number |
| Tags | Entire tags object |
| Types / token | Current face's type array plus card-wide token status |
| Subtypes | Current face's complete ordered subtype array |
| Power / toughness | Both P/T values together |
| Loyalty | Current face's starting loyalty |
| Mana cost | Entire current face mana-cost object, including absence |
| Given colors | Entire current face explicit-color array, including absence |
| Rules | All current face rule blocks and their ordering |
| Supertype | Current face supertype |
| Name | Current face name |
| Art | Current face artwork reference |
| Art setting | Setting tag for the currently edited rendered face; back-face baseline bug below |
| Art focus | Card-wide `art/focus` tag |

- Revert is per group, not per individual rule, tag row, mana component, or separate power/toughness value.
- A fresh blank card has no initial-card revert baseline. Clone/sample/set-create flows can have one because they supply initial data.
- Reverting types/token/layout can change other fields via automatic adjustment.
- Some fields removed by conversions are hidden, so their own revert buttons are no longer available.
- There is no full draft undo/redo stack, action history, Git revert, or in-place Revert All in this editor. Discard exits the draft.

Current revert defects:

- P/T and loyalty revert do nothing when that property was absent on the original face; their callbacks require an initial value.
- Back-face art-setting changed detection and revert read the original/front `setting` rather than `setting-back`.
- Type changed detection uses array identity, so identical type values can still show a changed marker after an update.
- Whole-card dirty detection uses serialized JSON equality, which can treat normalization/property ordering as a change.

Sources: `client/src/components/editor/input-header.tsx`, `client/src/components/editor/card-editor.tsx:343` and `:438` onward.

## 8. Preview and rendering behavior

- Preview current unsaved card data through the server renderer without saving it to the collection.
- Automatic refresh enabled by default, with a one-second delay and stale-request protection.
- Manual Refresh Preview; optional disabling of automatic refresh.
- Rendering/loading placeholders, error message with Retry, and empty-preview guidance.
- Outdated previews are dimmed and labeled; status explains whether auto-updating or awaiting manual refresh.
- Modal/transform preview both rendered faces side by side. Adventure previews both faces in one combined card.
- Invalid cards hide the preview rather than retaining the last valid image.
- Textual explanations of each face accompany the preview: name, collector number/face, rarity, types, colors, P/T, mana, loyalty, keywords and abilities as applicable.
- Non-rendering tags are excluded from the client's refresh key; `set`, `fs/*`, and `art/*` are included. Manual refresh still requests the current full card.
- Server rendering caches by render data/art content and shares duplicate in-flight renders. Manual preview refresh can use that cache; it is not the card page's Force Rerender.
- Uncached preview renders also write a card JSON snapshot into the server preview cache. This is not a draft restore feature in the UI.
- Rendering preserves automatic frames/colors for the card's types, colors, legendary status, artifacts, Vehicles, lands, tokens, modal, adventure, transform, and planeswalker variants.
- Tokens switch between regular and textless frames based on whether rules exist. Basic lands can use a large mana symbol when they have no rules; `borderless` supports alternate frames, including textless basic lands.
- Modal frames derive the other face's type/P/T and mana information, or producible mana for lands. Transform fronts can show reverse-side P/T and backs show color indicators. Adventure renders its secondary spell inset.
- Planeswalker ability text is laid out in loyalty sections; regular/tall frame and section heights are calculated from content.
- Existing `fs/rules` numeric tags adjust rendered rules text; no dedicated font-size editor exists in this form.
- `set` controls set code/symbol, rarity-specific custom symbols, theme metadata, author defaults, and collector-number offsets. An `author` tag can override author metadata for a recognized three-character set tag.
- Collector rendering uses the set offset, four-digit number, rarity, set code, language, author, and date/year metadata.

Refresh-key defect: `borderless` and `author` affect rendering but are omitted from the client's refresh key, so changing them alone does not automatically refresh or mark the preview outdated. Manual refresh sends them.

Sources: `client/src/components/editor/card-preview.tsx`, `client/src/utils/preview-card.ts`, `server/src/routes/render.ts`, `server/src/services/render-service.ts`, `server/src/card-conjurer.ts`, `server/src/services/symbol-service.ts`, `server/src/utils/compute-planeswalker-data.ts`.

## 9. Validation and feedback

### Schema validation

- Required valid card ID, supported layout/rarity/type/supertype/rule variants, and one or two faces.
- Nonempty face name, subtype entries, and rule content; rules themselves may be absent/empty.
- Collector number is an integer of at least 1.
- Mana component quantities are nonnegative integers. The UI displays a maximum of 20, but the schema has no maximum of 20.
- P/T values are nonnegative integers or `*`; loyalty is a nonnegative integer at schema level.
- Art reference is optional but, when present, must satisfy the filename length/PNG/JPG/JPEG pattern.
- Tags contain supported primitive/undefined values; given colors use supported color names.

### Domain validation

- Face count must match layout; tokens require normal layout; all dual-face layouts prohibit planeswalkers.
- Adventure main face must be a permanent; its secondary face must be nonpermanent, have mana, have exactly the adventure subtype, and have no supertype.
- Both transform faces must be permanents; the back cannot have a mana cost.
- Basic requires land, common rarity, a single face, and non-token status.
- Tokens require common rarity, one face, a token-compatible type, no mana cost, and no `~` self-reference.
- At least one type; instant/sorcery/planeswalker cannot be combined with other types. Canonical land/creature ordering is enforced.
- Instant/sorcery subtypes are prohibited except the adventure secondary-face case.
- Creatures and artifact Vehicles require P/T; `*` power/toughness requires rules mentioning the corresponding property.
- Lands cannot have mana cost. Missing mana is allowed only for lands, tokens, and transform backs.
- Given colors must be present when there is no mana, except for lands; mana cost and given colors cannot coexist.
- Planeswalkers must be legendary, have no P/T, have positive integral loyalty, have no explicit subtypes, and have a comma-separated name.
- Planeswalker rules permit keyword/ability/inline-reminder blocks. They require one to three recognized loyalty abilities, grouped at the end and ordered by descending cost; inline reminders may follow them. `-X` is treated as the lowest cost.
- Non-planeswalkers cannot have nonzero loyalty.
- Rule text rejects curly quotes, literal em dashes and bullets, literal card-name references, uppercase stored keywords, and literal newlines in abilities. It instructs the user to use the supported notation.
- Card-type reminder must be first; flavor must be last; inline reminder must immediately follow a keyword/ability. Reminder content must omit outer parentheses because rendering supplies them.

### Blueprint feedback in set context

- Evaluate inherited blueprints with archetype metadata substitutions (`$[key]`) in scalar/array criteria.
- Blueprint properties include name, layout, rarity, token, supertype, given colors, types, subtypes, mana value, color, color identity, rules, presence of P/T, power, toughness, P/T difference, loyalty, tags, and creatable tokens extracted from rules.
- Human-readable constraint messages are attached to corresponding controls; some derived requirements are routed to mana/rules/type/P/T controls.
- Blueprint failures are advisory, while schema/domain failures block Save.
- Current blueprint face checks only examine the primary face.
- Some field routing is broken: given-color failures are reported as `tokenColors`; power/toughness/difference locations do not match the editor's expected keys. Those messages can fail to appear. Nested face schema paths also fail to match bare field names, though the global schema list still shows them.
- Domain validation stops at the first thrown error; schema validation lists its errors together.

Sources: `shared/src/serialized-card.ts`, `shared/src/serialized-card-face.ts`, `shared/src/card.ts`, `shared/src/card-face.ts`, `shared/src/set/blueprint-validator.ts`, `client/src/components/editor/card-editor.tsx:295`.

## 10. Persistence and adjacent workflows

- Save sends a complete serialized card, including both faces and tags, via create/update endpoints. Server schema/domain validation runs too; create rejects an existing ID, and update rejects a missing card.
- Save writes formatted JSON to the collection. Filenames are recomputed from card/set/collector/name information while preserving the stable ID; files can be renamed on save. Art promotion/archival is part of save.
- Client collection/card caches are invalidated after successful mutations.
- Save does not automatically create a Git commit. Collection commit/sync is a separate existing application flow.
- The card page has Edit, Clone, Flip for modal/transform, Force Rerender, and Copy ID. Face choice is reflected in a URL parameter.
- The card page exposes selectable textual properties/rules, metadata, artwork filenames, tags, producible colors, token reference text, and detected creatable tokens.
- The collection table offers deletion and immediately hides the card, restoring visibility if the request fails. The backend sets `tags.deleted = true`, retaining the JSON file. The core card editor has no dedicated Delete/Restore button; tags can be edited manually.
- Card Inspiration generates whole-card candidates from a prompt, shows searchable previews, generates additional candidates, opens a candidate in the editor, and allows returning to suggestions. Previous generation sessions can be reopened, with prompt, date, sample count, and saved samples.

Sources: `client/src/utils/api.ts`, `server/src/routes/cards.ts`, `server/src/services/card-service.ts`, `client/src/app/card/[cid]/card-view.tsx`, `client/src/components/card-explanation.tsx`, `client/src/components/overview/table-tab.tsx`, `client/src/app/generate/card-inspiration.tsx`.

## 11. Agreed additions that are not v1 parity features

Persistent draft tabs, shared minimal editor/chat tab styling, multiple concurrent AI chats, stable per-chat selections, collection-wide AI exploration, selection-scoped mutation permissions, structured AI card/change messages, dirty-draft conflict handling, AI creation/deletion provenance, and Git-backed recent-change/undo UI belong to the v2 workspace contract. V1's per-field suggestion panels do not provide those features.

The isolated v2 editor can be designed against this inventory before those workspace services exist. Parity includes collector-number assistance, structured rules/reminders, art prompting/suggestions, blueprint feedback, and conversion/revert semantics; those capabilities should not disappear just because the first visual sketch omitted them. The listed defects should be addressed deliberately rather than treated as desirable behavior to reproduce.
