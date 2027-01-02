# Editor feedback

This checklist tracks the January 2 review. Checked items have implementation and local verification. Editor and chat controls are available for testing. Final arrangement awaits review.

- [x] List symbols for bundled and custom sets, scaled to text
- [x] Gallery sidebar scroll, Shift selection, hover and touch selection, select all search results and remove sort
- [x] Indent reminders with the preceding bullet and invalidate old renders
- [x] Reset in place, find all drafts and chat about open cards
- [x] View saved versions including imported Git history
- [x] Editable MCP scopes with independent read and write checks
- [x] Compact header, settings and set directory
- [x] Readable zoom and angled second rendered face
- [x] Scryfall balance review and card-specific stamp
- [ ] Choose Inline or Inspector for rarity, layout, stats, rules, art, metadata, actions and validation
- [ ] Choose Two actions or Mode switch for the wand, discussion and edits, model controls and visible context
- [ ] Apply selected editor and chat designs after review

## Using this release

- Shift-click a card to start selecting. Shift-click a second card for a range. On a phone, hold a card or tap the selection icon. Select all includes results beyond the visible page. Chat accepts up to 100 cards.
- Use Keep draft & close, then open Unsaved drafts in the header to resume. Reset keeps the tab open. Undo brings the edit back. Discard explicitly removes a draft.
- History reads the collection’s retained Git checkpoints by ID and keeps distinct pre-save snapshots from this release forward. Older uncommitted changes lost before this release cannot be reconstructed.
- In Settings → MCP keys, set a filter such as `is:public` or `set:KMR t:creature`. Blank means unrestricted. Existing keys keep their previous permissions until edited. Use complete positive filters. Scope is applied before the caller’s query, counts and pagination. Scoped editors can create matching cards and update cards only within scope. Chat archives, symbol management, attaching new art and deleting cards are unavailable through scoped keys.
- Use the scales icon, card commands or `/balance`. Card and collection chats can review. Only the card editor offers a stamp, after a Balanced verdict citing at least two distinct recent paper expansion or core-set comparisons returned by Scryfall. The window rolls over three years. Playtest before relying on a review. Marking is optional and still requires Save. Changes invalidate the mark.
- Card chat opens with the wand or ⌘J. Enter discusses. The bolt requests a draft edit. Small edits support Undo and large proposals still need review.
- Artwork has its own section. Details holds visibility and shows the creation date. Dedicated settings are hidden from Tags. A rules font size of zero removes the override. Delete retains recovery. Validation appears above the form. Copy summary is available in card commands.

## Pending design choice

Compare rarity symbols, layout warnings, direct power/toughness controls, rule insertion and movement, artwork and visibility, actions and validation. Compare two ways to expose discussion, edits, models and the cards in focus. Choose editor and chat independently.

The Inline prototype shows one-click stat pairs, a rarity menu and actions per rule. Inspector groups fields into tabs, uses stat steppers and keeps one action bar for the selected rule. Two actions gives discussion and editing separate send buttons. Mode switch sets the intent before sending. Prototype conversations are simulated.
