# V2 browser renderer — current state and implementation plan

> The legacy application and renderer experiments referenced below are archived in Git at `873ada0`. Run the app from `apps/web` using the [root npm commands](../README.md).

Source inspection: 2026-09-12. This is a proposed implementation plan, not a shipped
browser renderer or a new performance measurement.

## 1. What exists

| Part | State in this checkout |
| --- | --- |
| Canonical CardConjurer-in-Node renderer | Implemented in `packages/renderer/src/cardconjurer/node.ts`, registered in `src/index.ts`, used by `apps/web/src/core/render/renderer.ts` |
| Full card-to-render mapping and multi-layout driver | Implemented in `renderable.ts`, `driver.ts`, and frame helpers; substantial reusable code |
| Browser proof of concept | Implemented under `spike/renderer/`: same-origin iframe, warm text mutation, direct draw calls, canvas copy, comparison/performance/scaling harnesses |
| Production browser host/export | Missing: the package exports the Node renderer; there is no browser host adapter or browser-facing session API |
| Production text-update classifier and update driver | Missing; the full driver assumes a fresh CardConjurer instance |
| Production warm-session pool/double buffering | Missing |
| Browser asset/bootstrap integration into Next.js | Missing; current render routes return Node-generated images of saved cards |
| Editor integration with browser previews | Missing |

Comments referring to a browser host or Phase 1b being complete are not evidence that
the browser layer has shipped. The architecture describes both hosts, but only Node
is integrated into the application.

## 2. What the spike established, and what it did not

The recorded Phase 0.5 measurements are medians of 15 iterations in headless Chromium,
on a warm 2010 × 2814 canvas, using the default autoFrame path:

- Text edit/draw: approximately 0.7–1.1 ms for vanilla/dense-rules examples.
- PNG encoding: approximately 139–169 ms, already too expensive for a sub-100ms budget.
- Warm boot: approximately 208 ms; full frame changes were much slower than text edits.
- Phase 0.6 found name/rules/autofit patches matching fresh browser renders in the
  tested cases, with color/type changes diverging when patched incorrectly.
- Later dashboard work fixed missing frames, font-loading races, and pixelated preview
  copies; full renders were reported around 0.5–0.9 seconds in that prototype.

These are evidence for the mechanism, not an end-to-end UI latency guarantee. The
microbenchmark does not include React input handling, scheduling, two-face coordination,
or the final browser presentation. Near-zero canvas timings can also omit deferred
graphics work. Specialized layouts were not covered by the original performance table.

The dashboard adds **120 ms of input debounce** before its timed draw, so its displayed
~1 ms result does not mean a keystroke reaches the screen in 1 ms. Its classifier also
rebuilds on any mana-string change and otherwise patches—even type changes—so it must
not be copied as the production correctness rule.

The scaling report measures JS heap, not all native canvas/GPU memory. Its suggestion
of 6–8 sessions is provisional, especially when one edited card now needs two live
faces. A single RGBA surface at this resolution is about 21.6 MiB, and CardConjurer uses
multiple surfaces per instance.

The old spike server still points to `server/.cardconjurer`, while production now uses
the pinned clone under `packages/renderer/external/cardconjurer`. Re-run against the
current pin as part of implementation rather than assuming old reports describe it.

Sources: `spike/renderer/perf-results.md`, `perf.mjs`, `patch-results.md`,
`scale-results.md`, `dashboard.html`, `serve.mjs`.

## 3. Architecture

```text
Editor draft snapshot + revision
              |
    Pure render projection + resolved metadata/assets
              |
    Compare previous and next render plans for every affected face
              |
       +------+-------------------+
       |                          |
 Compatible warm update       Structure/assets change
       |                          |
 Update text/geometry         Build in a clean spare session
 Direct CardConjurer draw     Wait for fonts/images; composite once
       |                          |
       +------------+-------------+
                    |
       Copy current canvas to visible preview canvas
       Publish only if its draft revision is still current

Explicit Save -> card JSON -> existing Node renderer/cache for canonical images
```

The fast path does not send a request, encode a PNG, reload an iframe, or run through
CardConjurer's 500 ms input debounce. The editor owns card data/history; browser
sessions are disposable rendering caches. This internal renderer update mechanism is
independent of AI, which still exchanges whole cards rather than patches.

### Browser-safe shared code

- Add a browser-specific package entry point. The existing registry imports Node,
  native canvas, and filesystem code, and its `Renderer` result contains a `Buffer`.
  Keep that server contract; expose a separate interactive-session interface returning
  a canvas/bitmap and status/timings rather than trying to bundle the Node renderer.
- Separate pure `Card -> Renderable` derivation from metadata resolution. Currently
  `renderable.ts` imports `set-metadata.ts`, which reads the filesystem. Resolve set
  metadata and asset URLs at editor initialization/on relevant metadata changes, then
  recompute renderables locally on keystrokes. Do not add a per-keystroke metadata call.
- Pass the render date/options explicitly. `driver.ts` currently reads
  `process.env.KP_RENDER_DATE`; move environment resolution into the Node caller.
- Make frame-script loading explicitly awaitable. `CCContext.loadFrameScript` is
  synchronous today because Node executes scripts immediately. A browser host must
  await script load/evaluation before using the frame pack's handlers.
- Reuse the mature frame/layout/text behavior. Extract shared text/geometry bindings
  from the full driver so fresh rendering and warm updates apply the same typography,
  prefixes, opposite-face information and empty-value clearing. Do not rerun the full
  fresh-state driver against a dirty warm session.

### Browser host and assets

- Run the pinned CardConjurer code in a controlled same-origin iframe. Adapt the real
  iframe window/document to the existing driver context.
- Serve its scripts, fonts, frames, collection art, and custom symbols through scoped
  application routes. Account explicitly for CC's root-relative asset URLs; a prefixed
  iframe URL alone does not fix them. Verify every resource path at the current pin.
- Keep the external clone external; do not vendor frame assets into source control or
  bundle them into the read-only static export. Gate this runtime with `DynamicOnly`.
- Initialize CC settings explicitly. Do not port the demo's `localStorage.clear()`:
  a same-origin iframe shares application storage and must not erase workspace drafts.
- Preload required fonts and common mana symbols. During a clean build, suppress
  redundant image-triggered composites, await actual loads/decodes, redraw text after
  fonts are ready, then composite once. Restore callbacks in failure paths too.
- Keep offscreen renderer frames outside keyboard navigation/accessibility traversal.
  Drive scheduling from the visible application, not hidden-frame animation timers.

### Session lifecycle

Start by keeping the active card's one/two rendered faces warm plus a bounded rebuild
slot. Add a measured LRU policy for recently edited cards; do not create an unlimited
iframe per tab or treat the old 6–8 estimate as a requirement.

A session needs initialize, full-build, compatible-update, read/copy-output, and dispose
operations. The coordinator handles acquire/release, draft revisions, render status,
timeouts/errors, latest-update scheduling, and eviction. Evicting a renderer must never
discard draft/history state. Release old canvases/bitmaps/iframes promptly.

For structural changes, keep the previous displayed image while a clean session builds
the replacement, then swap. A same-origin iframe does not guarantee a separate CPU
thread: profile rebuild work for input jank. Workers are a later optimization if needed;
the current driver/CC code cannot simply be moved to a DOM-free worker unchanged.

## 4. Update classification

Classify the resulting render plan, not the name of the field the user edited.

| Edit | Expected path, subject to validated dependencies |
| --- | --- |
| Name, ordinary ability/flavor text, P/T value | Warm text update; include derived self-references and opposite-face text |
| Generic mana amount, same color/frame treatment | Warm text update |
| Subtype wording | Warm unless it changes Vehicle, land treatment, or another structural dependency |
| Mana/color, token state, type, supertype/crown, layout, borderless, P/T presence | Rebuild when the resulting frame plan changes |
| First/last token rule, basic-land rules, mana-producing land rules | May change frame/overlay choice even though edited through a text field |
| Planeswalker ability text/cost/count | Recompute geometry and text; rebuild if frame/masks/size change. Enable optimized geometry updates only after comparison tests |
| Art, set symbol, fonts, newly required glyph/symbol assets | Await required assets; outside the fully warm text latency promise |
| Non-rendering metadata | No rendering work |

Use conservative rebuilds for unproven cases, but track those cases so performance
does not silently regress to rebuilding on all rules edits. A useful plan separates
structure/assets, geometry, and text rather than relying only on the layout enum.

For two-face cards, derive both renderables from the same full draft. Changing the
back face can update front-face reverse P/T, and modal face changes can affect the
opposite face's summary/frame information. Adventure uses one session containing both
faces' text. Publish dependent preview updates consistently for a draft revision.

## 5. Scheduling and the sub-100ms goal

Target **p95 input-to-visible-preview below 100 ms for supported warm text changes** on
the supported desktop browser/device baseline, with both faces displayed. Record
p50/p95/p99 and slow cases. Specify cold boot/structural rebuild timing separately.

- Update the draft immediately and schedule rendering for the next animation frame
  from the visible parent. Coalesce intermediate input into the latest snapshot; do not
  add a fixed 100–200 ms trailing debounce.
- Allow one update at a time per session. Capture its revision and keep only the latest
  pending snapshot. A late draw/rebuild cannot overwrite newer input or another card.
- Copy via `drawImage` or a bitmap. Preserve native backing resolution initially (the
  spike already exposed a retina-quality regression from double scaling); optimize
  resolution only after visual and memory measurement. Avoid PNG/data URLs/pixel readback
  on the keystroke path.
- Instrument input, state/projection, queue delay, CC draw, canvas copy, and presentation
  separately. Use browser frame traces/screenshots where needed to validate visible
  latency; a draw promise or one animation callback alone does not prove pixels displayed.
- Re-run on the current CC pin, headed browsers, dense rules, unfamiliar symbols,
  continued typing, multiple drafts, and dependent two-face updates. Warm assets and
  cold/missing assets must be reported separately.

## 6. Consequences for the editor

The browser renderer is foundational to the intended editing feel. Build an early
vertical slice with real fields and real live preview before finalizing the UI.

- Text edits, mana changes and rule ordering update preview as the user edits; opening
  a compact control must not introduce an Apply step before visual feedback.
- Warm text updates leave the preview steady; no flashing placeholder/spinner on each
  keystroke. Slower rebuilds retain the prior image with understated pending status.
- Keep both previews and the sticky face switcher, with active-face highlighting.
- Separate save validity from renderability. Current `cardToRenderable` constructs a
  validating `Card`, which can reject incomplete typing. The draft render projection
  should support safe incomplete text without weakening Save validation or inventing
  missing card content. For structurally unrenderable states/errors, retain the last
  valid image and identify the mismatch.
- AI results, property revert, undo and layout transitions all schedule from the same
  resulting full draft; none requires its own rendering path.
- Node remains the canonical renderer. A server fallback for unsaved drafts would need
  a separate validated preview operation: the existing GET render route reads saved
  JSON by card ID and cannot preview unsaved text. It is not the per-keystroke path.

## 7. Implementation order and verification

1. **Browser integration foundation:** browser-safe entry/projection, explicit metadata
   and date inputs, awaitable script loader, scoped assets and host; full browser build
   using the existing driver. Verify ordinary and specialized layouts against clean
   browser renders and the canonical corpus.
2. **Live editing slice:** safe warm text updates, scheduling, both-face coordination,
   and visible latency instrumentation using representative real cards. This precedes
   final editor interaction design. Clear the sub-100ms warm-text acceptance gate.
3. **Complete update behavior:** expand tested classification/geometry paths, double
   buffering, bounded session reuse, memory/disposal, typography/asset failure handling.
4. **Editor implementation:** build compact fields, commands, conversion/revert/undo,
   explicit saving and AI against this live-preview contract. Persistent workspace
   integration still follows separately.

Compare patched browser output with a clean browser render after individual and long
sequences of edits, including clearing fields and reversing transitions. Cross-engine
Node/browser differences need documented visual tolerances rather than a claim of
byte-identical rasterization. Preserve existing Node golden checks when shared driver
code changes. Add lifecycle/stale-result tests and browser tests for missing fonts,
symbol loads, two faces, eviction and rapid input. Performance must include the real
visible preview, not just the drawing microbenchmark.
