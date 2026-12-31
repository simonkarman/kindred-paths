# V2 editor implementation record

## Current editor

On `v2-editor`, selecting a card opens a thumbnail index beside the active face
and its fields. Searching for the back name selects the back face. A display-sized
canvas smooths small text while the renderer lab exposes the original pixels.
Saved PNGs and static exports use the shared browser driver in pinned Chromium.

The earlier Node baseline has been superseded. On macOS, the new renderer matched
V1 in 12 sampled text regions. Golden Angel retains the translucent V2 frame,
Golden Plains has slightly different label positions, and V2 keeps square PNG corners.
The whole-image regression and independent V1 text checks run in `npm run test:golden`.

## Earlier implementation notes

The following measurements and review scores describe the original three stages
(`bee94fe`, `d384033`, `0878680`) before the index and Chromium changes.

The collection is protected throughout this work. Browser/dev sessions and mutation tests
use `/private/tmp/kindred-v2-editor-fixture`; a SHA-256 baseline covers all original card,
symbol, and design files. The existing untracked collection files belong to the user.
No golden generation or golden report writing runs against the original collection.

## 1. Browser renderer

Implementation:

- A Node-free `@kindred-paths/renderer/cardconjurer/browser` export, with pure draft projection
  and resolved set metadata. Incomplete text can preview without relaxing save validation.
- The same full driver and text bindings serve Node and browser hosts. Node resolves its
  render date and set metadata at the boundary.
- One browser session per displayed face, plus at most one replacement while rebuilding.
  Structural changes preserve the visible last image until the replacement is ready.
  Revision gates reject superseded results; disposal aborts pending work and removes iframes.
- Warm text edits redraw and copy canvases directly, without network, a fixed debounce, or
  PNG encoding. Frame/geometry-dependent changes rebuild conservatively, including land
  rules, hybrid/color changes, token text-box changes, Vehicles and planeswalker geometry.
- Native browser fonts, images, dynamically loaded scripts, and planeswalker overlays settle
  before publication. All asynchronous phases are bounded; failures support retry.
  CardConjurer's delayed UI redraw callbacks are disabled in managed sessions.
- Dedicated asset/bootstrap/context core functions and thin routes. Asset reads use an
  allowlist and real-path containment. The embedded engine gets its own in-memory settings;
  it never clears or changes the application's localStorage.
- `LiveCardPreview` is reusable by manual and AI draft edits. Modal/transform render both
  faces; adventure renders its real combined face. Each face exposes its own update status.
  `/renderer-lab` provides an isolated light-theme host and snapshot/rebuild diagnostics.
- Next's dependency snapshot cache no longer treats rebuilt workspace packages as immutable
  installed packages. Before this fix, development could continue serving an old renderer.

Verification:

- 57 canonical faces rendered before and after the shared-driver extraction: every PNG
  is byte-identical. Baselines and comparisons are outside the collection.
- 17 renderer unit tests pass; two direct Node resource tests pass without Next initialization.
- Missing-art and blocked-bootstrap browser tests pass: the previous image remains visible,
  timeout is reported, Retry recovers, and only one live session remains.
- Full browser corpus: 50 cards / 57 faces pass warm-versus-fresh pixel comparison;
  26 clearing cases, dense text growth/clear across layouts, all seven dual-face P/T
  updates, hybrid mana, P/T removal, and newly loaded bold/italic glyphs also pass.
  Comparisons permit only one RGB level of browser compositing rounding; larger differences fail.
- Thirty dense-rules timing samples per layout: normal p95 35.0 ms, modal 66.7 ms,
  transform 51.3 ms. Rapid superseding edits, storage isolation and iframe disposal pass.
- TypeScript, focused ESLint, direct core tests and `git diff --check` pass.
- Static export passes against the copied fixture (three cards / four rendered faces);
  dynamic API routes are restored after export and the exported renderer lab is inert.
- Original collection baseline: all 1,031 card/symbol/design files remain unchanged.
- Critic review: **8.7/10** overall. Look/feel 8.5, API simplicity 9.0,
  AI render compatibility 8.8, simplicity 8.5, compactness 8.5.
  The review identified unbounded waits, stale status, a Node config default, and font/asset
  races; all were fixed and retested. The critic independently checked the 57 Node PNGs.

Reproducible commands (start the web server against a copied fixture first):

```sh
npm run build:packages
KP_COLLECTION_PATH=/private/tmp/kindred-v2-editor-fixture KP_CACHE_DIR=/private/tmp/kp-v2-editor-cache npm run dev:web -- --hostname 127.0.0.1 --port 4205
npm test -w @kindred-paths/renderer
npm run test:core
KP_TEST_URL=http://127.0.0.1:4205 npm run test:browser-renderer
KP_TEST_URL=http://127.0.0.1:4205 node scripts/test-preview-recovery.mjs
npm run test:golden
```

The current canonical regression runs pinned Chromium with the stored collection PNGs and a fixed render date.
Browser integration writes screenshots/results to `/private/tmp/kp-browser-renderer` by default.
Cold startup/layout rebuilds are outside the sub-100ms warm-edit target. Measurements describe
this machine and browser; they are not a guarantee for every device.
Browser timings use input-to-two-animation-frames as a conservative presentation estimate.
Faces publish independently with their own status; a two-face rebuild is not an atomic swap.
The classifier intentionally rebuilds uncertain geometry, including planeswalker/land rules.

## 2. Standalone editor

Implemented in isolation at `/editor`:

- One controlled `CardEditor` with reusable top tabs, hidden for a single editor. Light navy,
  white and muted-gold styling follows the existing app. Both rendered faces remain visible;
  a fixed face switcher and scrollable form keep face context available in small windows.
- One isomorphic `updateDraft` contract implements manual edits, AI patches, conversions,
  all 16 property reverts, snapshot undo/redo, and draft rebasing. Displaced data is recovered
  when appropriate without overwriting newer authored values. Draft-only stash/history never
  enter card JSON. Validation is strict on Save but partial text remains editable/renderable.
- Rules retain all five block types, ordering, custom YAML mechanic reminders, normalization,
  loyalty syntax and notation. Compact mana, type/subtype and typed-tag editors open on demand.
  Details preserves artwork references, settings, focus, font overrides and plain collector number.
- Cmd/Ctrl+K uses a shared command registry for property focus, direct layout/rarity changes,
  all reverts, face navigation, history, create/clone, inspection, comparison and soft deletion.
  Cmd/Ctrl+S saves; text editing and the AI prompt retain normal keyboard behavior.
- Explicit version-checked `saveCard` and `readVersionedCard` core functions; routes only parse
  requests and serialize results. Atomic writes and a recoverable advisory writer lock prevent
  partial files and serialize app writers. Existing card filenames and artwork files stay in place.
  Save conflicts preserve the draft and provide saved/draft comparison and deliberate rebasing.
- Isolated multiple drafts survive navigation/reload using collection-scoped browser recovery.
  Close offers Save, Discard or Keep editing. Set integration has optional advisory query context
  and create/clone/save hooks; the legacy blueprint/slot UI is not rebuilt here.
- Transient `requestEditorAI` accepts a current draft and returns typed field suggestions;
  simple text changes need no whole-card replacement. Change and Suggest options share the
  composer. Captured revisions prevent stale application, and Undo cannot erase later edits.
  No prompt, option or response is persisted by this operation.
- A real Anthropic provider adapter supports collection-wide read tools and on-demand set
  documents. Configuration is server-side (`ANTHROPIC_API_KEY`, optional `KP_AI_MODEL`).
  Transport/tool behavior is tested with injected responses, not a live paid model request.

Parity disposition follows `v2-card-editor.md` §7: core editing, conversions/reverts, validation,
preview and basic art metadata are implemented. Collector assistance is intentionally removed;
art generation/prompt-building is deferred to its redesign. Real set-slot assignment and full
set-fit diagnostics remain future set integration. Persistent chats and Git recent changes are
Stage 3. This is not a claim that every old surrounding application page has been ported.

Verification so far: 20 direct core tests, TypeScript and focused ESLint; headed browser
acceptance for keyboard/focus, transitions, minimum preview sizes, both faces, transient/stale
AI, navigation recovery, tabs, explicit create/save/soft-delete and external-save comparison.
Original files are not saved by browser tests: mutations are confined to new fixture clones.
Headed complete-editor timing: 30 dense-rule samples per layout, normal p95 **93.6 ms**,
modal **42.8 ms**, transform **41.7 ms**. This includes form state updates and two animation
frames after publication. Dense normal text initially exceeded the target: memoizing projection
removed duplicate renders of the previous draft, memoizing card-picker options removed repeated
React work, and settled warm updates now draw once with a bounded private text-metric cache.
Newly loaded images/fonts still trigger a second draw. This measurement predates the move to canonical Chromium rendering.

Critic: **8.7/10**; UI 8.7, API 8.8, AI 8.5, simplicity 8.6, compactness 8.7.
Final checks:

- Fresh browser corpus passes: 50 cards / 57 faces, 26 clearing cases, dependent face fields,
  dense growth/clearing, hybrid mana and P/T removal. Renderer-lab p95 is 44.5 ms or less.
- Headed editor behavioral regression passes after memoization and the warm-draw change.
- The font test was corrected to use CardConjurer's actual `{bold}` notation; `{b}` is a black
  mana symbol. A fresh plain-rules baseline tests introduction of bold and italic glyphs.
- The text-metric cache additionally keys alignment/baseline and bypasses loading fonts.
- TypeScript, ESLint, 17 renderer unit tests and 20 direct core tests pass.
- All 1,031 original collection files still match the SHA-256 baseline.
- Corrected cold bold/italic and field-change regression passes; renderer-lab p95 34.1 ms.
- Static export passes in 37.1 seconds (three fixture cards / four faces); API routes restore.


## 3. Workspace

Implementation:

- A persistent shell keeps collection navigation, editor drafts and chats independent. Editors
  and chats reuse the same minimal top tabs, hidden when only one is open. New chats show only
  selected thumbnails and a composer until a conversation starts. Existing selections change
  through an explicit Done/Cancel flow. Light surfaces, navy controls and restrained gold follow
  the reference. Compact windows prioritize an editor or expanded conversation without losing either.
- Shared drafts/history and full chats live in `.workspace/<collection-hash>/workspace.json`,
  configurable with `KP_WORKSPACE_DIR`, outside both collection files and disposable render caches.
  Atomic writes and the advisory writer lock serialize backend operations. Chat requests release
  the lock during inference, support simultaneous chats, and record interrupted requests for retry.
- `getWorkspace`, `applyWorkspaceCommand`, `sendChatMessage`, and `getRecentChanges` are plain
  backend-callable functions. Routes adapt their typed contracts. The same `updateDraft` reducer
  powers immediate browser feedback and persisted edits. Long typing batches are bounded, stale
  snapshots are rejected, and concurrent changes require comparison rather than silent rebasing.
- Persistent AI requests capture stable main-card IDs, versions, draft revisions, and the actual
  current search query as reference-only context. Collection-wide read tools and on-demand set
  documents remain available. Backend checks enforce main-card edit/delete scope at request,
  proposal acceptance and Save. Dirty/stale cards produce explicit conflicts.
- Typed text/card-link/card-preview blocks accompany recorded edit/create/delete proposals.
  Existing edits use field patches; creations receive fresh app-assigned IDs. Accepted creations
  join their originating chat and retain a Created here badge. Soft-deletes use `tags.deleted`,
  leave files intact, and retain Pending deletion/Restore controls even with an empty selection.
  Generic editor undo/redo also reconciles deletion status and originating membership, while
  preserving later explicit membership choices. Prior action outcomes accompany later AI turns.
- Manual edits and AI acceptance change drafts. Only Save changes card files. Recent changes
  compares cards against Git HEAD; reverting loads a draft with revision/HEAD checks. Chat undo
  checks for later edits and never performs repository-wide reset/checkout operations.
- Local unsynced typing remains available for comparison/download after conflicts. Composer
  text is persisted backend-side, with browser recovery during transport/debounce windows.
  Saved image URLs incorporate content/version keys, so collection/detail/thumbnail views refresh.

Verification:

- 32 direct core tests pass, covering scopes, captured context and prior action history,
  dirty/external conflicts, idempotent requests, parallel chats, interrupted requests,
  creation/deletion/restore, revision checks, Git baselines and snapshot ordering.
- Both headed browser scripts pass against an optimized production build. They exercise
  collection navigation with persistent editors/chats, minimal gathering, shared tab behavior,
  per-chat selection with Done/Cancel, typed proposals and explicit Save boundaries.
- Fault injection verifies 211 continuous typing commands arrive as batches of 200 and 11,
  another writer cannot overwrite local work, typing during conflict resolution survives,
  pre-debounce reload recovers text, and a failed request after chat unmount/remount preserves
  both the old request and the new prompt. AI creation, live draft images, Save, soft-delete,
  generic editor Undo/Redo, Restore and refreshed saved images are also exercised.
- Desktop and 700×720 compact screenshots were visually checked. Both faces and the fixed
  face switcher remain available; compact conversation expansion retains hidden editor drafts.
- Production testing caught a card-route static-to-dynamic error hidden by development mode.
  Card routes now explicitly render dynamically; static export temporarily excludes that config
  and restores it with API routes. The static header has its own Suspense boundary so card HTML
  stays prerendered. Production browser logs contain no application runtime errors.
- TypeScript, full web ESLint, shared/script ESLint and `git diff --check` pass.
- Critic score: **8.6/10** — UI 8.6, API 8.8, AI 8.7, implementation simplicity 8.4,
  compactness 8.5. Iterations fixed unstable selection restoration, stale draft polling,
  typing during recovery, overlong batches, prompt-loss races and stale saved images.
  Accepted after the final static export/restoration check.
- Static export passes in **21.0 seconds** (three cards / four faces). All 14 API/card-layout
  files are restored byte-for-byte, and all three card HTML files contain prerendered card
  headings. A stalled incremental build was retried using a fresh generated `.next` directory;
  the interrupted attempt also restored all source files correctly.
- All **1,031 original collection files** still match the pre-work SHA-256 baseline;
  no file in the original `collection/` was changed.

Reproduction uses the isolated fixture server and `scripts/test-workspace.mjs`, followed by
`scripts/test-workspace-resilience.mjs` with `node --import ./scripts/register-typescript.mjs`.
Scripts assert the fixture collection identity before mutation. Screenshots and JSON results
are written to `/private/tmp/kp-workspace-ui/`.

Limitations: this is a local single-user workspace with revision checks across browser windows,
not a hosted multi-user collaboration service. History retention/compaction and a database are
not introduced. Live external AI was not invoked; the real provider transport/tool handling and
core integration were tested with injected responses. Art-generation redesign and set-slot
integration remain the intentionally deferred work described in Stage 2.
