# Spoter extension calculation pipeline repair

Updated 2026-12-14. The existing MV3 extension, Georgian panel, optional local services, manual tools, practice comparison, and original-image matching are preserved.

## Confirmed causes

1. `src/prediction/automatic.ts` calculated head-based directional evidence, then unconditionally replaced its center with `null`. This deliberately prevented the normal browser-only fallback from displaying coordinates. The face/iris code correctly does not claim that uncalibrated iris positions are reliable eye-gaze vectors; previously this left almost every ordinary photo without an eligible precise-eye result and without a usable head fallback.
2. `src/prediction/attention.ts` discarded an evidence maximum near the photograph boundary whenever the exact intersection was outside. Such cases now retain an explicitly approximate candidate if two forward directional observations support it. Boundary and broad/ambiguous support are reported. Parallel ridges still produce insufficient evidence, not a default point.
3. `Controller.analyze()` silently returned on an absent worker result and lacked a `finally` cleanup. A malformed/missing response could leave `busy` set. Chrome token acquisition also had no deadline. Worker initialization errors without a request ID were converted into cancellation, losing their actual cause. Request timeouts terminated a worker without promptly rejecting all affected requests.
4. `Controller.start()` did not notify React when no loaded game photograph was available. The panel could remain empty until a photograph was detected. It now renders immediately, and clicking analysis with no available photo produces an explicit diagnostic result.
5. Manual recalculation and automatic inference used different acceptance paths. The automatic branch also showed a head-only failure message even when a usable result existed. The calculation paths now share directional evidence selection and typed outcomes.
6. Clearing markers set practice validation to completed for the rest of the photograph. A subsequent valid pre-reveal prediction now re-enables comparison. This was reproduced by the browser regression after clearing and drawing manual rays.

No missing button listener, Zustand subscription, missing production model file, or blanket CSP problem was found. The extension uses the controller's React callback, not Zustand. Actual packaged MediaPipe models initialize successfully in Chrome.

## Why the crosshair was absent

The SVG renderer requires a valid finite primary center. The previous fallback explicitly cleared that center, so the missing marker normally followed the missing prediction rather than a rendering failure. The renderer remains independent of debug, heatmaps, gaze lines, landmarks, and reliability classification. Successful and approximate results use the same exact original-coordinate center. No screenshot or revealed answer enters inference.

The SVG uses the image bounding rect and composed CSS transforms, stays 48 CSS pixels across with a 4px red dot and 32px ring, and remains pointer-transparent above analysis layers. Native control masks and the panel's higher layer are preserved. New render diagnostics record original and viewport coordinates. Zero coordinates are accepted; nonfinite/out-of-image coordinates are rejected.

## Functional calculation paths

- Two reliable gaze vectors: weighted angular evidence, intersection seeds, and shared attention search.
- Two projected head orientations: broad evidence, returned as **approximate / low reliability** when supported.
- One reliable gaze plus another person's head orientation: reliability-weighted hybrid evidence, also approximate.
- Body assistance: visible shoulder/neck/nose/chin/raised-forearm geometry can modestly modulate the same person's head evidence. Visible ear-to-nose geometry supplies a projected head estimate when available. Body cues are not counted as extra independent players; shoulders alone do not invent a direction.
- Manual assistance: existing origin/target editing, angle correction, reset, exclusion and dragging continue to work. Two manual directions immediately compute a center, followed by worker refinement.
- Optional Gaze-LLE: scene-map fusion remains available. If it cannot confirm shared attention but a meaningful directional fallback exists, that fallback is retained with an explicit service note.

The directional search evaluates a 16-original-pixel grid, refines supported peaks at 4px and then 1px, and includes exact/least-squares intersection seeds. It requires at least two supporting observations and rejects points behind their directions. The 64x64 display heatmap and spatial uncertainty remain available. No image center, example coordinate, arbitrary image offset, or known answer is inserted as a prediction.

**Practical limit:** a head-facing estimate is not a calibrated eye gaze or a verified ball location. Small or obscured irises remain honestly uncalibrated; this repair does not invent an iris-to-angle conversion. Eye-vector/hybrid geometry is tested with isolated supplied vectors. Real browser-only photograph inference uses approximate head evidence where appropriate; optional neural scene maps remain uncalibrated too.

## Request completion, diagnostics and state

`PredictionResult` records `success`, `approximate`, `insufficient_data`, or `error`, nullable coordinates, method, detection/direction counts, reliability, processing time, message and diagnostics. This metadata travels with the prediction through the worker, controller and panel. Missing worker results throw explicit errors instead of returning silently. Generation/version guards discard old work after photo changes or manual edits.

Automatic analysis and face recovery reset loading in `finally`. Image reads have a 20-second deadline; decoding has a 10-second deadline and closes late bitmaps. Chrome token acquisition and runner handshake each have 15-second deadlines. Worker requests have a 90-second deadline and reject all requests affected by termination; optional neural-service calls have a 45-second deadline and cancel on timeout. Errors retain the latest valid same-photo marker and clearly label it as a previous estimate; clearing or changing the photograph removes it.

The panel adds the requested coordinate-copy and **დიაგნოსტიკის კოპირება** buttons and displays method, approximate reliability, technical failure and stale-result information using the existing styles. `[SPOTER-AI]` console entries trace actual image decoding, model initialization, face/body/eye/head results, valid directions, calculation, original/screen coordinates, rendering and completion. Actual exceptions are logged with their stacks. Copied reports omit image bytes, HTML, credentials, URLs and user filesystem paths.

## Files changed for this repair

Source paths below are relative to `extension/`:

- `src/content/controller.ts`: initial panel notification, guarded requests, deadlines, typed result publication, retained/stale predictions, recovery, copy actions and logging.
- `src/content/index.tsx`: startup error logging.
- `src/content/photograph.ts`: bounded raster fetch and shared bounded bitmap decoding.
- `src/prediction/automatic.ts`: gaze/head/manual/hybrid evidence selection and usable approximate fallback.
- `src/prediction/attention.ts`: 16/4/1 angular search and boundary handling.
- `src/prediction/evidence.ts`: bounded, non-independent body/head landmark assistance.
- `src/prediction/result.ts`: unified outcome generation, finite coordinate checks and worker-response validation.
- `src/prediction/gaze-map.ts`: typed neural outcomes and supported directional fallback retention.
- `src/analysis/bridge.ts`: bounded handshake, request cleanup, error propagation, bitmap cleanup and retry.
- `src/analysis/runner.ts`: worker initialization diagnostics.
- `src/workers/analysis.worker.ts`: typed prediction responses and real inference error/detection logging.
- `src/vision/analyze.ts`: actual model-initialization progress logging; no fabricated iris directions.
- `src/types/index.ts`: shared result metadata and explicit user direction exclusion.
- `src/utils/diagnostics.ts`: sanitized report collection and reusable asynchronous deadline.
- `src/components/Panel.tsx`: outcome/method/stale display, responsive no-photo action and requested copy buttons.
- `src/overlay/crosshair.ts`, `src/overlay/render.ts`: rendering diagnostics and immediate synchronization with prediction publication.

Tests changed/added: `tests/core.test.ts`, `tests/attention.test.ts`, `tests/pipeline.test.ts`, `tests/bridge.test.ts`, `tests/e2e/extension.spec.ts`, `tests/e2e/local-gaze.spec.ts`, and `tests/e2e/pipeline-errors.spec.ts`.

## Verification and installation

Run from the repository root:

```sh
npm run typecheck --prefix extension
npm run build --prefix extension
```

Run tests from `extension/`:

```sh
npx vitest run
LOCAL_GAZE_TEST=1 LOCAL_ORIGINAL_TEST=1 npx playwright test
```

The optional integration tests use the existing loopback services on ports 8765 and 8766. Test-only permissions and corrupted model bytes are applied to disposable copies, never to the shipped build.

Unit coverage: 52 passing tests, including zero iris with two heads, two gaze vectors, hybrid evidence, parallel/invalid directions, finite zero coordinates, missing worker responses, Chrome/worker failures and deadlines. The isolated geometry inputs `(400,800)+(400,-400)` and `(1200,800)+(-400,-400)` produce `(800,400)`.

Browser coverage: 10 passing workflows, including real packaged models, both analysis buttons and repeated inference, manual tools, pan/zoom/DPR/fullscreen/rotation/skew, diagnostics-off crosshair, SPA replacement, practice validation, actual local Gaze-LLE, original-image matching/OpenCV, and real corrupted-model failure/recovery. The recovery test also verifies the exact `(800,400)` dot position and both clipboard actions.

The TypeScript check and production build pass. Build/package verification checks `extension/dist/manifest.json`, model/runtime files, production JS and `extension/sightlines-extension.zip`. Load `extension/dist/` as an unpacked extension or extract the ZIP and load its contents. Reload the extension in `chrome://extensions` and refresh the Spoter tab to replace the already-running content script.
