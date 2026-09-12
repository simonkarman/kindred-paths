# V2 editor implementation record

Branch: `v2-editor`. Delivery order: browser renderer, standalone editor, workspace.
Each stage is reviewed independently and must score at least 8.5/10 before its commit
and the start of the next stage. This record tracks implementation evidence, not just intentions.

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
pnpm build:packages
KP_COLLECTION_PATH=/private/tmp/kindred-v2-editor-fixture KP_CACHE_DIR=/private/tmp/kp-v2-editor-cache pnpm dev:web --hostname 127.0.0.1 --port 4205
pnpm --filter @kindred-paths/renderer test
pnpm test:core
KP_TEST_URL=http://127.0.0.1:4205 pnpm test:browser-renderer
KP_TEST_URL=http://127.0.0.1:4205 node scripts/test-preview-recovery.mjs
KP_COLLECTION_PATH=/private/tmp/kindred-v2-editor-fixture KP_NODE_BASELINE=/private/tmp/kp-node-before node scripts/test-node-renderer-regression.mjs
```

Canonical regression requires the pre-change PNG baseline and the matching `KP_RENDER_DATE`.
Browser integration writes screenshots/results to `/private/tmp/kp-browser-renderer` by default.
Cold startup/layout rebuilds are outside the sub-100ms warm-edit target. Measurements describe
this machine and browser; they are not a guarantee for every device.
Browser timings use input-to-two-animation-frames as a conservative presentation estimate.
Faces publish independently with their own status; a two-face rebuild is not an atomic swap.
The classifier intentionally rebuilds uncertain geometry, including planeswalker/land rules.

## 2. Standalone editor

Pending renderer acceptance. Explicit Save, shared transitions/reverts/history, keyboard
commands, compact structured fields, and transient AI field suggestions are the next stage.

## 3. Workspace

Pending editor acceptance. Persistent backend chats with bounded edit scope, shared drafts,
multiple editor/chat tabs, compact selection gathering, and collection browsing are the final stage.
