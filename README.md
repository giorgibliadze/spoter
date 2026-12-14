# AI Ball Predictor · ბურთის პროგნოზი

Independent, local-first Next.js application for estimating the possible center of a digitally removed football or rugby ball from player viewing directions. All application interface text is Georgian. No account, database server, or paid API is required.

## Run

Node.js 22.12+ (Node 24 recommended):

```sh
npm install
npm run models
npm run dev
```

Open http://localhost:3000. `npm run models` copies the installed MediaPipe WASM runtime and downloads three public Google model assets into `public/models`. Models are already present in this workspace. The command is idempotent; remove a model file before running it again to redownload it. Without models, the complete manual workflow works and automatic analysis reports a visible error. The lockfile pins compatible dependencies; use `npm ci` for reproducible installations.

```sh
npm run typecheck
npm test
npm run build # uses the supported Webpack production compiler
npm start
npx playwright install chromium # if Chromium is not already installed
npm run test:e2e
```

## Workflow

1. Select/drop a JPG, PNG, WEBP, MHTML archive, or paste an image with Ctrl/Cmd+V. For external-image HTML snapshots (including pasted `.txt`), select/drop one HTML document and its exact matching local raster together. Original decoded dimensions are preserved. Limits: 120 MB file and 100 megapixels decoded image.
2. In manual mode, click a player's eye midpoint, then a second point along their viewing direction. Repeat for at least two players. There are no predefined player positions or predicted coordinates.
3. Select a player to change its weight, direction angle, and angular uncertainty. Drag the origin/target or detected landmark handles. Disable lines individually. Undo/redo includes corrections and clears.
4. Inspect the geometric center, residual-based heuristic reliability, simulated uncertainty region, and alternative sampled regions. Zoom/pan/resize never alter source coordinates.
5. In practice, enter the revealed actual center and save a calibration or evaluation record. History supports JSON import/export, deletion, error statistics, error distribution, and performance over time.
6. Optionally enable bias correction in settings. Only calibration records are used to learn the normalized X/Y bias. Corrections are applied consistently to displayed centers, overlays, and newly saved practice results. Original uncorrected predictions and applied bias remain in the record.

Mouse wheel zooms around the pointer, Space-drag pans, Escape cancels an unfinished ray, Delete removes the selected player, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes. Toolbar controls fit, fullscreen, magnifier, original-image comparison, and layer visibility/opacity. Ball diameter changes only the displayed circle, never the center.

## Archive import and technical references

The supplied HTML snapshots and `Sightlines.zip` have now been inspected as inert references. Both snapshots declare the same 1600 × 1066 scene rendered at 1000 × 666.25 CSS pixels. The exact public WebP they reference is stored as a local test fixture; the ZIP is a browser extension with no image resource. See [the technical reference analysis](docs/spoter-reference-analysis.md) for transform equations, crosshair behavior, revealed-center derivation, and fixture provenance.

The importer uses `parse5`, a pure HTML parser with no DOM browsing context. It locates `game-image-plane` by data-testid, class, or ID, then an image `src` or inline CSS `background-image`, and matches that reference against MIME `Content-Location` or `Content-ID`. MIME boundaries, nested multipart bodies, folded headers, base64, and quoted-printable are supported. It never executes scripts, mounts uploaded HTML, reads account cookies, or fetches external image URLs. Standalone HTML works with embedded base64 raster images or an exact locally selected companion. Archives using external stylesheets to define the plane, `srcset` without `src`, proprietary encodings, or a different plane structure may need another adapter.

If a snapshot contains a revealed ball marker, normalized center metadata is retained separately from the image. It does not initialize any players or prediction. Only the practice page offers an explicit action to apply those values as actual coordinates, with an indication that displayed percentages may have been rounded. History stores the actual-coordinate source. Neither the saved aim nor the reveal is provided to the prediction workers.

Canvas coordinates have origin at the original image's upper-left. X increases rightward and Y downward. Transform: `screen = original × scale + translation`; inverse: `(screen − translation) / scale`. Coordinates are continuous pixel positions in `[0,width) × [0,height)`, and normalized X/Y are divided by image width/height. Rendering accounts for devicePixelRatio separately. Synthetic coordinate fixtures and the supplied scene's real 1600 × 1066 raster test this coordinate contract; synthetic fixtures contain no claimed AI result.

## Real computer vision and its limits

`@mediapipe/tasks-vision` loads only in a browser worker. Face detection runs on overlapping original-resolution tiles; detections are deduplicated and enlarged face crops are passed to Face Landmarker. Eye corners, eye midpoints, iris centers (when returned), nose, and chin are retained in source-image coordinates. Pose Landmarker runs with up to eight poses per region on a reduced image and overlapping vertical crops for wide high-resolution frames, with shoulder, elbow, wrist, hip, knee, and ankle landmarks mapped back to original pixels. Low-visibility pose landmarks are excluded. Relative shoulder tilt and raised arms are described. Face and body detections are associated spatially; this association may need correction in crowded scenes.

**This is not calibrated eye tracking.** Yaw/pitch/roll are approximate geometric face cues, not solvePnP camera-calibrated rotations. Iris displacement supplies an uncalibrated 2-D direction cue only when face/eye pixel resolution is sufficient. Landmark availability and resolution cannot prove actual iris visibility or remove occlusion error. Tiny/occluded faces and near-centered irises are labeled unreliable. Head pose is never treated as measured eye gaze. All automatic rays start excluded and must be reviewed, redirected, and explicitly enabled. Body-only players also start excluded. Automatic landmarks can be moved in correction mode; editing facial landmarks recomputes geometric cues. Moving a landmark cannot recover absent photographic information.

A single photograph does not establish jumping velocity, 3-D gaze, exact ball center, trajectory, or depth. Body posture supplies visible context, not a ball-location constraint. Reflected eyes, motion blur, profile faces, helmets, tiny players, and players looking at different objects can make automatic output unusable. Unlimited manual rays remain available when models or detection fail. OpenCV.js is deliberately not loaded: the implemented landmark and linear-algebra operations do not require another large WASM runtime. The application does not claim camera calibration or an OpenCV solvePnP implementation.

Models are cached for the lifetime of the vision worker. New images cancel stale analysis, cancellation terminates the worker, and unmount terminates workers and releases model/WASM resources. Transferred bitmaps are closed. Prediction has a separate worker with stale-result protection and a short edit debounce. Heatmap sampling defaults to 5,000 and is configurable up to 50,000. Rendering is scheduled with requestAnimationFrame; pointer interaction uses CSS pixels while output stays in original pixels. This is a local browser tool, not a validated production computer-vision measurement system; test target browsers and real photographs before relying on it.

## Mathematical model

For ray origin `o`, normalized direction `d`, and weight `w`, the normal equations sum `w(I − ddᵀ)` and `w(I − ddᵀ)o`. The solution minimizes weighted squared perpendicular distances. A determinant/trace threshold rejects near-parallel geometry. Disabled, degenerate, nonfinite, or invalid-origin rays are excluded. Candidate points must lie forward of every included ray and within the image. Optional robust consensus tests pair-generated candidates and refits the highest-weight compatible group, using each ray's angular uncertainty as its distance tolerance. Incompatible enabled rays are reported as excluded.

Monte Carlo perturbs each included viewing angle using an independent normal distribution whose standard deviation is the user-selected angular uncertainty. Invalid/backward/out-of-image intersections are discarded. The heatmap is a 64 × 64 histogram of accepted solutions. The displayed radius is the 68th percentile distance from the primary least-squares center **conditional on valid samples and the assumed angular-noise model**. It is not an empirically calibrated coverage interval. Alternative locations are separated high-count histogram bins, not independently validated competing hypotheses. Heuristic reliability reflects angular separation, input weights, number of rays, and sample survival; there are no fabricated confidence percentages.

## Practice methodology and privacy

Practice stores dimensions, raw and corrected predictions, actual center, pixel and diagonal-normalized error, signed X/Y errors, angles, weights, angular uncertainties, settings, split, and UTC timestamp in IndexedDB. UI dates use Georgian formatting and the Asia/Tbilisi timezone. Mean and median pixel error, signed bias, threshold counts, distribution, and chronological bars are descriptive statistics. Compare like-sized photographs when interpreting pixel errors. Calibration and evaluation records remain separate. The app cannot know whether the same photograph has been reuploaded or entered in both groups; users must avoid overlap and retain an independent evaluation set. Bias correction should be fixed before evaluating a held-out set. Historical records retain the settings and bias actually used at prediction time and are not retroactively rewritten.

Import validates shape, bounds, numerical values and recomputes stored error fields. Same record IDs are upserted in one transaction. Browser storage can be cleared, blocked, or unavailable in private mode; export important records. Photographs are not persisted and disappear on full page reload. Next.js serves the UI and local model files, with no image-upload endpoint. No Spoter account, cookies, or private endpoints are accessed. MediaPipe upstream library privacy and licensing terms apply; see https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker and the installed package notices.

## Structure

- `src/components/editor`: canvas rendering, transforms, editing tools
- `src/components/dashboard`: Georgian navigation, player controls, analysis/results
- `src/lib/geometry`, `prediction`, `gaze-estimation`, `calibration`: framework-independent mathematics
- `src/lib/image-processing`: safe HTML/MHTML/raster import
- `src/lib/storage`: IndexedDB and history validation
- `src/workers`: prediction and real MediaPipe analysis
- `src/stores`, `hooks`, `types`: application state and shared contracts
- `src/app/practice`, `history`, `settings`: practice, performance and configuration
- `tests`: numerical/import unit tests and real browser workflows

## Validation scope

Unit tests cover coordinate round trips, pointer-anchored zoom, resize consistency, forward/weighted intersections, parallel/near-parallel rejection, image boundaries, invalid inputs, robust outliers, manual edits, sampling, errors, bias separation, and inert MIME extraction. Browser tests cover image upload, drawing rays with a common endpoint, prediction, zoom invariance, undo/redo, practice persistence, export, responsive navigation, and actual model execution against a blank image with no invented detections. Additional tests cover both supplied HTML structures, exact companion-image selection, original-pixel coordinate consistency, real-model execution on the sports photograph, and opt-in reveal evaluation. No calibrated accuracy claim is made on this photograph or an unseen sports dataset.

An optional real-face integration test can be run with `VISION_TEST_IMAGE_PATH=/absolute/path/portrait.jpg npm run test:e2e`. During implementation this was exercised with the public MediaPipe portrait at `https://storage.googleapis.com/mediapipe-assets/portrait.jpg`; the portrait is not bundled and is separate from the supplied sports photograph.

Verification: TypeScript checks, 39 unit tests, 7 Chromium browser tests (including the optional public portrait), and an optimized production build. Coverage includes the supplied real sports photograph, both HTML structures, local paired import and opt-in revealed-center evaluation; see `tests/reference.test.ts`, `tests/e2e/workflow.spec.ts`, and the technical analysis linked above. The default Turbopack production CSS subprocess was blocked by this execution environment, so `npm run build` explicitly uses `next build --webpack`. Development uses Next.js defaults.

## Practice Dataset Importer

Open `/dataset` (**სასწავლო მონაცემები**) for batch HTML, pasted HTML `.txt`, MHTML/MHT and ZIP import. The importer saves original photographs in IndexedDB, deduplicates SHA-256 image hashes, derives revealed centers and pin errors, and freezes image-only model results before reading answers. The two provided practice originals are cached locally with verified hashes, so the supplied completed HTML snapshots can be imported directly. Other sessions require a matching saved/local original or a self-contained MHTML.

The dataset includes visual prediction/actual comparison, per-module evaluation, candidate ranking, manual correction audit, searchable records and metadata export. Unavailable/unreliable AI capabilities remain explicitly unscored. Adaptive calibration is gated on 20 independent training and 10 fresh evaluation photographs; accepted corrections are versioned and applied only to future unseen images. The existing manual editor and practice history remain available.

See [Practice Dataset Importer](docs/practice-dataset-importer.md) for the exact five-pin regression, storage schema, data-leakage boundary, original-image matching, ZIP limits and calibration methodology.

## Chrome Extension

The installable Manifest V3 extension is in [`extension/`](extension/README.md). It runs directly on Spoter pages with locally packaged models, a floating Georgian control panel, automatic/hybrid/manual analysis, precise Canvas markers and optional pre-reveal practice validation. The existing Next.js application remains available.

```sh
cd extension
npm install
npm run build
```

Load `extension/dist` through `chrome://extensions` → Developer mode → Load unpacked. The build also creates `extension/sightlines-extension.zip`. Root shortcuts are `npm run extension:dev`, `npm run extension:build`, and `npm run extension:test`. See the [reuse audit](docs/extension-project-audit.md) for shared algorithms and preserved application behavior.
