# Sightlines Chrome Extension · ბურთის ცენტრი

A Manifest V3 extension that runs on `https://spoter.ge/*` and `https://www.spoter.ge/*`. It finds the visible original game photograph, performs local MediaPipe inference, and draws source-coordinate predictions over the native photograph. The existing Next.js application remains available.

Intersection-free action hypotheses, 8px/2px spatial search, local IndexedDB feedback and measured regressions are documented in [the Georgian action/spatial report](ACTION-SPATIAL-REPORT-ka.md). The primary crosshair is unchanged; the existing diagnostic section now shows calculated Georgian pose/action details. Improvements are experimental and benchmark results are mixed.

## Install the production build

The build has already generated:

- **Load unpacked directory:** `/Users/macbook/Desktop/spoter/extension/dist`
- **ZIP:** `/Users/macbook/Desktop/spoter/extension/sightlines-extension.zip`

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `extension/dist` directory, which directly contains `manifest.json`.
4. Open or refresh `https://spoter.ge/practice`.
5. Pin the extension using Chrome's Extensions menu if desired. Its toolbar icon opens the real packaged popup.

To install from the ZIP elsewhere, extract it into a directory and select that extracted directory with **Load unpacked**. A ZIP is a transport archive, not a Chrome Web Store signed CRX.

The browser-only fallback needs no development server, open Next.js tab, Python process, paid API key or remotely hosted executable code. The optional Gaze-LLE scene model uses the local Python service described in [gaze-service/README.md](gaze-service/README.md). Original game image assets are read from the permitted Spoter hosts without authentication cookies. Models, WASM, JavaScript, UI and icons are included in the build.

## Exact terminal commands

Node.js 22.12+ (Node 24 recommended), from this repository checkout:

```sh
cd /Users/macbook/Desktop/spoter/extension
npm install
npm run typecheck
npm test
npm run build
```

`npm test` builds a current production artifact first, then runs unit/package tests. Build output is `dist/`; the same build regenerates `sightlines-extension.zip` with `manifest.json` at the ZIP root.

For extension development:

```sh
cd /Users/macbook/Desktop/spoter/extension
npm run dev
```

Load `extension/dist` as unpacked while Vite is running. After stopping development, run `npm run build` to regenerate the independent production folder and ZIP. The development command uses Vite/CRXJS tooling; the production artifact does not use that server.

Root shortcuts:

```sh
cd /Users/macbook/Desktop/spoter
npm run extension:dev
npm run extension:build
npm run extension:test
```

The extension has its own package manifest, lockfile, TypeScript configuration and dependencies. Its Vite and TypeScript aliases reuse the repository's framework-independent algorithms. The root app's dependencies do not need to be installed to build the extension; shared source files must remain present in the checkout. An isolated build was verified with only those shared source files and the extension dependency tree.

Browser tests:

```sh
cd /Users/macbook/Desktop/spoter/extension
npx playwright install chromium # first setup only, if not already installed
npm run test:e2e
```

The test command rebuilds production first and launches the actual unpacked extension in Playwright's bundled Chromium with a persistent profile. It uses the real Chrome extension APIs and real packaged MediaPipe models. Fixtures are served through intercepted HTTPS Spoter URLs, with sanitized source structure and test-owned native-control counters; original uploaded scripts are not executed.

## Operation

**Automatic mode** is the default. Image loading, SPA updates, source replacements and remounts are observed. The panel reports actual processing stages, player count, heuristic quality and elapsed time. Two supported projected head orientations now produce a clearly labeled approximate, low-reliability center; parallel or missing directions produce an explicit insufficient-evidence result. Optional Gaze-LLE produces independent scene attention maps and a shared-attention hypothesis when their support regions overlap. Iris geometry is measured independently but is never converted to arbitrary uncalibrated angles. Two detected bodies do not imply two usable gaze estimates.

**Hybrid mode** preserves detected players and permits correction. Use **ხელით კორექტირება** to take ownership of drawing gestures. Enable/disable individual players, change weights, angles and uncertainty, or move origins, targets and visible face landmarks. Head pose remains distinct from eye gaze.

**Manual mode** filters out uncorrected automatic rays and allows two-click creation of any number of player rays: first the eyes, then the viewing direction. Drag handles to revise them. The shared solver updates the center immediately; expensive uncertainty sampling runs in the worker after a short debounce. Escape ends correction; Ctrl/Cmd+Z undoes corrections. **გასუფთავება** clears the current overlay without repeatedly triggering automatic inference.

The red dot is **4 CSS pixels** by default, with a **24 CSS-pixel crosshair**, an 18-pixel thin white ring and an original X/Y label. Marker geometry and colors are configurable. These are screen-space marker sizes, not a claimed physical ball diameter. Heatmap and uncertainty layers are optional. The uncertainty region has the same assumed-angle interpretation as the web application, not calibrated empirical coverage.

The panel is draggable, collapsible and hideable. If hidden, restore it from the popup's **მცურავი პანელი** switch. Settings persist in `chrome.storage.local`, including mode, automatic analysis, layers, marker sizes/colors, sampling and panel location.

## Integration and architecture

- `src/content`: active-image observation, native source extraction, state, manual gestures and practice boundary.
- `src/components`: Georgian Shadow DOM floating panel and controls.
- `src/popup`: actual Chrome action popup, settings and practice JSON export.
- `src/background`: extension settings writes, bounded public-image reads, authenticated local bridge handshake and practice storage.
- `src/analysis`: hidden packaged extension-origin worker host and transferable MessageChannel bridge.
- `src/workers`: local inference and Monte Carlo prediction worker.
- `src/prediction`: angular evidence regions, scene-model heatmap fusion and shared manual-ray algorithms.
- `src/vision`: multi-scale face recovery, per-eye measurements and canonical 3D head transforms.
- `gaze-service`: optional loopback FastAPI/PyTorch Gaze-LLE service, source/weight setup, tests and licenses.
- `src/overlay`: clipped Canvas rendering and original-pixel ↔ viewport transforms.
- `public/models`, `public/wasm`: packaged inference assets; `models/manifest.json` records hashes.

The hidden frame contains only the extension's worker host. It contains neither the website nor the Next.js application and is not a separate user-facing frontend. A one-use background-issued token authenticates its MessageChannel initialization. It keeps inference under the extension's own Manifest V3 CSP instead of using a page-origin blob worker. The dedicated worker receives only the original bitmap and prediction settings, or manually corrected player rays. Reveal metadata is never part of its message contract.

The canvas is always `pointer-events: none`. Only explicit correction mode captures pointer/click gestures within the visible image, excluding native buttons/links/inputs and the extension's own controls. Wheel events remain native. The extension never dispatches selection clicks, modifies the site's pins, places a bet/selection, or calls a submission endpoint.

For each source point:

```text
screenX = imageRect.left + originalX / naturalWidth  × imageRect.width
screenY = imageRect.top  + originalY / naturalHeight × imageRect.height
```

The inverse is used for manual gestures. Canvas backing resolution uses devicePixelRatio separately. Rendering clips to the intersection of the image, game frame and viewport, preserving source positions when an image is partly outside the frame. Zoom/pan/resize update only overlay geometry. Existing image edits remain intact when panned or scrolled fully out of view. Fullscreen reparents only the visual overlay host; the inference frame remains stable.

MutationObserver detects source/DOM changes; ResizeObserver and requestAnimationFrame track geometry. There is no interval-based photograph polling. Source blobs and detected results use bounded eight-entry caches. Model tasks stay cached in an idle inference worker; stale active work is terminated when its inputs are replaced. Settings changes and manual edits invalidate stale replies. Temporary bitmaps are closed, and observers, handlers, frames and workers are released on disposal.

## Reused application functionality

See [project reuse audit](../docs/extension-project-audit.md). The extension directly imports:

- MediaPipe tiled face detection, face crop landmarks/irises, pose detection and overlapping body crops from `src/lib/computer-vision/analyze.ts`.
- Existing eye/head geometry from `src/lib/gaze-estimation/index.ts` and shared automatic evidence selection in `rays.ts`.
- The existing robust weighted least-squares solver, ray validation, parallel rejection, Monte Carlo sampling and heatmap from `src/lib/prediction/index.ts`.
- Vector/angle operations from `src/lib/geometry/index.ts` and error measurement from `src/lib/calibration/index.ts`.

The shared analyzer's model roots are now configurable while retaining the original Next.js defaults. Existing automatic ray selection was factored into a shared helper without changing its filters or mathematics. OpenCV.js and ONNX Runtime are not loaded because the reused working pipeline does not require them. There is no invented image-forensic module.

## Practice validation

Enable **ვარჯიშის შედეგის შემოწმება** to compare against a visible `[data-testid="game-revealed-ball"]` result. At the first visible reveal, the extension freezes the last valid pre-reveal prediction and its timestamp. It then reads only the revealed container's percentage center for evaluation:

```text
actualX = leftPercentage / 100 × naturalWidth
actualY = topPercentage  / 100 × naturalHeight
```

Connector endpoints, user-selected pins and decorative overlay image dimensions are not prediction inputs. A green actual marker and yellow error line are optional evaluation overlays. Signed X/Y, Euclidean and diagonal-normalized errors are stored with source image hash, dimensions, timestamps, player count, method and heuristic quality. The popup exports JSON. At most 500 comparisons are kept to bound local storage.

If the answer was already visible before any valid prediction, no pre-reveal result is invented or scored. Manual/hybrid results are labeled separately. Repeated photos share a hash and must be grouped when preparing independent calibration data. The extension does not automatically fit or apply a correction from these records; the existing web dataset's training/holdout protocol remains separate. No unvalidated calibration is silently applied to the marker.

## Packaged model provenance

These are the existing application's public MediaPipe float16 v1 assets, included locally:

- `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`
- `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`
- `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`

WASM/loader JavaScript is copied from the extension's pinned `@mediapipe/tasks-vision@0.10.32` installation. Both SIMD and non-SIMD runtimes are packaged. Source code licenses/notices are in `dist/licenses`. Builds do not fetch remote executable code or models. The selector parser used by CRXJS build tooling is overridden to the patched `css-what` 8.1 series; package audit and production build passed with that override.

## Verification and practical limits

Verified:

- Production Manifest V3 folder and ZIP with all required model/runtime resources.
- Extension TypeScript and 27 unit/package/mathematical tests.
- Seven real unpacked-Chromium workflows, including real optional Gaze-LLE inference and per-face crop recovery: actual local inference; popup persistence/manual marker/native-control passthrough; zoom/pan/devicePixelRatio/fullscreen synchronization; pre-reveal validation; SPA photo replacement/remount/hide/disable/reset.
- A read-only live public `https://spoter.ge/practice` smoke test: extension injection, original 1600 × 1066 image acquisition, packaged model initialization, two detected players and zero page errors. No native selection was clicked or submitted. Broader control tests use fixtures rather than authenticated/paid live games.
- Existing Next.js TypeScript, 63 automated tests (including the full-upload regression), 11 production browser tests and production build.

Head pose is estimated from canonical facial transformation matrices with a virtual-camera assumption, not a calibrated physical camera. Per-eye iris geometry has explicit original-pixel and consistency checks. No calibrated iris-to-gaze mapping is claimed. The optional dedicated Gaze-LLE model uses the full original scene and head regions; attention maps and display coordinates are not calibrated accuracy percentages. Neither shared attention nor exact ball position is guaranteed. The latest per-image measurements, errors and failure cases are in [ANALYSIS-REPORT.md](ANALYSIS-REPORT.md).

A single photo does not establish ball trajectory, jump velocity or physical ball diameter. Body/arm geometry is descriptive context; it is not a separately weighted target vote on top of a scene model that already sees it. Forensic ball reconstruction, a calibrated eye tracker and adaptive calibration are not implemented. Inference stays on the device, including the optional Python service. No remote model inference API is used.

Current integration assumes Spoter's supplied axis-aligned image-plane/frame DOM and object-fill image behavior. Changes to site selectors, rotated/skewed imagery or letterboxed image content would need an adapter. Public raster reads are limited to the permitted hosts' `/assets/` JPG/PNG/WEBP resources, 8 MB per resource and 40 megapixels; inaccessible/CORS-protected/unsupported originals fall back to manual tools. Browser/driver limitations affecting WASM or offscreen image processing are reported visibly. Practice history belongs to Chrome extension storage and is not automatically synchronized with the Next.js IndexedDB dataset.

Relevant platform references: [CRXJS](https://crxjs.dev/), [Chrome extension CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy), [Playwright extension testing](https://playwright.dev/docs/chrome-extensions).

### Updated analysis engine

The extension now includes multi-scale face/profile recovery, 3D head-pose matrices, angular attention fusion, diagnostic overlays, and manual face-region inference. See [the implementation and measured accuracy report](ANALYSIS-REPORT.md) for root causes, test results and limitations. Start the optional local service, then reproduce the blind comparison with `npm run evaluate`; its browser harness is test-only and excluded from the installable bundle. Reload the extension and Spoter tab after replacing `dist/`.

### Original Image Search & Matching Engine

Open **ორიგინალი ფოტოს ძიება** in the existing floating panel. It automatically extracts the current original raster when opened. Manual provider handoffs, exported search variations, local candidates, browser-worker comparison, numeric point alignment, manual ball transfer and independent layers work without paid APIs. Optional local OpenCV/YOLOX runs on port 8766; enable it in the popup. Search API credentials remain on that service. See [the measured implementation report](ORIGINAL-IMAGE-REPORT.md) and [service setup](original-service/README.md). Existing AI/gaze functionality remains independent.

The calculation pipeline repair, request deadlines, unified outcomes, diagnostic-copy tools and exact SVG marker regression results are documented in [PIPELINE-FIX-REPORT.md](PIPELINE-FIX-REPORT.md).

## Browser-only multimodal AI

Open **უფასო ბრაუზერის AI** and click **უფასო AI ანალიზი**. Florence-2 is the tested scene/object default; SmolVLM-256M is available experimentally. Both run through bundled Transformers.js/ONNX Runtime Web, with WebGPU and WASM paths. Model weights download once and cache locally; photographs are not uploaded. No backend, Python, Ollama, API key or development server is needed. The tested models did not establish reliable missing-ball localization, so invalid coordinates are rejected and the existing local estimate remains explicitly labeled. See [actual compatibility tests, model selection and limitations](LOCAL-VLM-REPORT.md).
