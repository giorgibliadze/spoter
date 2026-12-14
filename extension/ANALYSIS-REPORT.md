# Gaze pipeline implementation and measured results

The existing MV3 architecture, Georgian panel/popup design, native website integration, original-pixel coordinate mapping, marker renderer and manual workflow are preserved. An optional local PyTorch gaze-following service is now actually integrated and tested. Accuracy is still insufficient for dependable automatic ball placement, especially on the held-out photograph.

## Why the screenshot showed zero eye gazes

The previous iris gate required a face width of at least 80 original pixels, **both** eye widths of at least 12 pixels, a minimum displacement, and a non-profile face. It also returned the first successful crop without comparing repeated inference. This was a quality/mapping problem, not missing model/WASM files or an incorrect iris index. Face Landmarker supplies 478 landmarks; iris indices 468–477 are now all inspected.

Measured on Game 4 after refinement:

- Red-shirt player: face bounds approximately 59.70 × 68.64 original pixels; eyes 11.87 and 10.14 pixels wide. These dimensions explain failure of the old 80/12-pixel gate. Both eyes now have measurable iris geometry across 12 successful inference runs.
- Profile player: face approximately 56.88 × 64.56 pixels; selected eye measurements 1.36 and 6.04 pixels wide. The smaller eye has invalid iris/ring geometry and unstable repeated estimates. Neither eye passes the conservative original-pixel measurement gates. Seven refinement runs succeeded at face landmark extraction; that does not make their iris estimates accurate.
- Game 5: four eye widths approximately 2.53, 6.89, 2.94 and 5.79 pixels; none qualifies as usable eye geometry. Some measurements are also unstable across crops.

The old code converted an uncalibrated 2D iris displacement into a normalized direction. A measured displacement is not a validated eye-to-world gaze mapping. The new code deliberately does **not** invent that mapping or inflate the gaze counter. It separately reports measured eyes, calibrated eye directions (currently unavailable), manual directions, head-pose observations and actual scene-model maps.

## Implemented refinement and diagnostics

Every supported detected face is reprocessed from original pixels with 1.25×, 1.5× and 2× contextual windows, input resolutions 256 and 384, and original/mirrored inputs: twelve planned variants. Existing rotated recovery remains available. All inverse transforms use original coordinates. Mirrored eye identities are canonicalized before comparing runs. Nearby-player observations are clustered separately; a central stable face result and per-eye consistency measurements are retained. Upsampling contributes no new visual detail or original-pixel quality credit.

Each eye is measured independently using corners, eyelids, iris center and its four ring landmarks. A roll-corrected local basis gives normalized `u/v` displacement. Missing/non-finite points, collapsed corners, tiny source eye width, insufficient aperture, invalid iris location/radius and cross-run instability produce individual Georgian reasons. These gates are engineering checks, not calibrated accuracy probabilities. Head yaw/pitch/roll remains separate; no guessed yaw/pitch compensation or arbitrary fixed iris-angle correction is used.

Diagnostic mode shows original enlarged face crops alongside annotated crops, individual eye dimensions/displacements/rejections, successful run counts and spatial spread, model method and source. Blue denotes head direction, green denotes available calibrated eye direction/iris measurements, yellow denotes model/manual attention direction, red denotes the final hypothesis. There is no green calibrated eye ray when none exists. Body-only heads remain available to the scene model even if facial landmarking fails.

Shoulder, neck, torso, chin and forearm projections are descriptive single-frame context. The full-scene neural model already sees body/arm/scene information, so these correlated cues are not counted as separate independent target votes. Motion/trajectory is not inferred from one photograph.

Manual controls retain endpoint dragging, absolute angles, weights and exclusion. New relative corrections use −90°…+90° in 0.1° steps, recalculate immediately, and can restore each player's automatic values independently. Chrome tests exercise correction, exclusion and restoration without repeating neural inference or placing native website pins.

## Models actually running

The browser retains packaged MediaPipe Face Detector, Face Landmarker and Pose Landmarker. Facial transformation matrices estimate canonical 3D head orientation with a virtual-camera assumption. Head pose alone now produces a diagnostic candidate region, **not a precise ball center**.

The optional loopback FastAPI/PyTorch service runs official pretrained **Gaze-LLE with DINOv2 ViT-B/14**:

- `gazelle_dinov2_vitb14`, trained on GazeFollow, is the extension default. It returns individual 64×64 spatial attention maps. It has no in/out head: that value is `null`.
- `gazelle_dinov2_vitb14_inout`, the VideoAttentionTarget variant, is implemented and separately benchmarked. Its predicted in-frame scores are below 0.5 on all three supplied examples, so it declines a shared in-frame result.

These are gaze-target models using the **full original scene and a head region per person**, not iris-angle trackers. Inputs use upstream 448×448 normalization/resize and normalized original-image head boxes. The extension background sends only original raster bytes and head IDs/boxes to `127.0.0.1:8765`, after an optional host-permission grant. No answer HTML, revealed coordinates, filenames, connector endpoints or ground-truth metadata enter inference.

Source revisions, licenses and SHA-256 checkpoint hashes are recorded in [gaze-service/README.md](gaze-service/README.md), [gaze-service/model-manifest.json](gaze-service/model-manifest.json) and its license directory. Runtime loads strict local weights with `weights_only=True`; it performs no downloads. Sources/weights were obtained from the [official Gaze-LLE repository](https://github.com/fkryan/gazelle) and [DINOv2 repository](https://github.com/facebookresearch/dinov2). No L2CS-Net, GazeTR or ONNX model is claimed to run.

## Shared attention

One scene-model map per person contributes to a geometric-mean map. Head/iris/body signals are not multiplied into the same model map a second time. In/out predictions, where available, exclude out-of-frame observations. Shared attention is reported only when at least two eligible maps have overlapping descriptive support regions. Individual maps are retained; common attention is an explicit hypothesis, not a claim that both people necessarily watch the ball.

Grid search, local sub-cell interpolation and spatial non-maximum suppression provide a primary hypothesis plus at most two alternatives. The original angular coarse-to-fine map and Monte Carlo engine remain available for geometric/manual workflows. Scene-map spread is descriptive normalized-map mass, **not a calibrated confidence interval**. Sub-cell decimal coordinates are display precision, not new image detail. The large Game 5/6 spread (approximately 892/904 pixels) makes their uncertainty especially clear. Low confidence remains explicit.

## Blind benchmark

Final code was frozen before first inference on Game 6. Game 6's public original was located after the implementation was complete, downloaded without revealing an overlay, and passed only as raster pixels. Its evaluation label came from the user's request and was attached after predictions were frozen. No parameters or production code were changed after inspecting its failure. This is held out from this development run; overlap with model pretraining data is unknown.

Reproduce with the service running: `cd extension && npm run evaluate`.

Records:

- [Full final results, per-eye measurements, individual maps' peaks and errors](tests/evaluation/gaze-results.json).
- [Previous head-pose runtime results](tests/evaluation/previous-head-results.json).
- [Frozen production-source fingerprints](tests/evaluation/frozen-engine.json).
- [Held-out original provenance](tests/evaluation/held-out-provenance.json).

All photographs are 1600 × 1066. Errors below are in original pixels; signed errors are prediction minus actual.

| Image / method                                     | Players / landmarked faces | Prediction X, Y   | Actual X, Y      | ΔX / ΔY             | Euclidean error |
| -------------------------------------------------- | -------------------------- | ----------------- | ---------------- | ------------------- | --------------- |
| Game 4 / user screenshot head baseline             | 2 / 2                      | 1039.810, 643.030 | 850.400, 619.346 | +189.410 / +23.684  | **190.885 px**  |
| Game 4 / previously recorded head run              | 2 / 2                      | 1025.078, 649.014 | 850.400, 619.346 | +174.678 / +29.668  | 177.179 px      |
| Game 4 / new GazeFollow shared attention           | 2 / 2                      | 978.503, 685.732  | 850.400, 619.346 | +128.103 / +66.386  | **144.283 px**  |
| Game 5 / previous head baseline                    | 2 / 2                      | No stable center  | 660, 533         | —                   | —               |
| Game 5 / new GazeFollow shared attention           | 2 / 2                      | 633.782, 648.395  | 660, 533         | −26.218 / +115.395  | **118.336 px**  |
| Game 6 / new GazeFollow shared attention, held out | 2 / 1; two head regions    | 872.267, 821.569  | 480, 586.3       | +392.267 / +235.269 | **457.411 px**  |

Refined iris geometry produces no calibrated target prediction on any image; reporting an error for that method would fabricate a mapping. Browser-only head evidence likewise declines a precise center. The VideoAttentionTarget variant declines shared attention on all three images because its in-frame eligibility fails. Conditional individual peaks are still recorded for honest comparison:

| Image            | GazeFollow individual peak errors, player order | VideoAttentionTarget individual peak errors, before in-frame rejection |
| ---------------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| Game 4           | 224.537 / 116.828 px                            | 222.509 / 110.677 px                                                   |
| Game 5           | 145.714 / 118.092 px                            | 147.743 / 146.650 px                                                   |
| Game 6, held out | 357.937 / 597.526 px                            | 311.913 / 547.982 px                                                   |

The combined method is the shared GazeFollow map, without guessed head/eye offsets. These examples establish that real inference and fusion run; they do **not** establish reliable ball accuracy. Game 4 improves against the supplied screenshot, but the held-out failure is substantial. The scene model often attends to other players instead of the removed ball. More independent labeled photographs and task-specific validation/training are needed before trusting automatic centers. No adaptive calibration was fitted to these three answers.

Local CPU timing in the final run was roughly 1–3 seconds for browser refinement, plus roughly one second for warm Gaze-LLE inference; loading the second model variant costs additional time. Exact per-run timings are in the JSON and vary with hardware/cache/load.

## Verification and use

Passed strict TypeScript, 27 unit/mathematical/package tests, six Python protocol/security tests, and seven real unpacked-Chromium workflows, including actual model inference, source-only service payload inspection, original/annotated previews, angle correction/reset/exclusion, native-control passthrough, pixel alignment through zoom/pan/DPR/fullscreen, SPA changes, and separated pre-reveal validation. Production build includes all required browser model/WASM assets. Frozen-source fingerprints were checked unchanged after held-out evaluation.

The updated installable bundle is `dist/`; archive: `sightlines-extension.zip`. Reload it in `chrome://extensions`, reload Spoter, and enable **ლოკალური Gaze-LLE სერვისი** in the toolbar popup to use the optional service. The service has been installed and started on this computer; restart later with `extension/gaze-service/start.sh`. Browser-only manual correction stays operational without it.
