# Original Image Search & Matching Engine

Implemented as an independent module inside the existing Chrome extension. The original AI/gaze/body algorithms, popup, visual style, website controls and pre-reveal validation remain intact. No separate website was created. The updated production bundle is `dist/`; installable archive: `sightlines-extension.zip`.

## Working search providers

| Provider            | Operational integration                                                                                    | Credentials / limits                                                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Lens         | Manual upload/link interface opened by the panel; exported original and variations available               | No extension API key for manual use. No undocumented automatic Google endpoint is called.                                                                                                                                   |
| Yandex Images       | Manual image-search interface and exported variations                                                      | Manual workflow; no automatic Yandex reverse API is claimed.                                                                                                                                                                |
| TinEye              | Manual interface and exported variations                                                                   | TinEye's commercial API exists but is not integrated in this release.                                                                                                                                                       |
| Bing Visual Search  | Manual web-interface handoff                                                                               | Microsoft's Bing Search APIs retired August 11, 2025; no retired API is called.                                                                                                                                             |
| SerpApi Google Lens | Documented image upload → image ID → visual-match API adapter, candidate collection and hash deduplication | Requires your own `SERPAPI_API_KEY` on the local service. Live paid search was not tested because no credential was supplied. Contract tests use an explicit isolated stub. No fake search results appear in the extension. |

Availability/contract references checked December 14, 2026: [Google image-search help](https://support.google.com/websearch/answer/1325808), [Yandex image search](https://yandex.com/support/images/en/similar), [TinEye API information](https://help.tineye.com/article/241-can-i-use-tineye-for-commercial-purposes-or-high-volume-searching), [Microsoft retirement notice](https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement), [SerpApi image-upload contract](https://serpapi.com/google-lens-upload-an-image), [SerpApi Lens results](https://serpapi.com/google-lens-api).

Provider buttons do not scrape results or upload photographs automatically. Opening the section reads only the original Spoter raster. API uploads happen only after the user enables API mode, selects variations and clicks search. Keys stay in the server environment, never the distributed extension. No paid request was executed during implementation.

## Fully local browser features

- Detect active `[data-testid="game-image-plane"] img` and its frame; read natural dimensions, source URL, aspect ratio and original bytes, excluding overlay/screenshot pixels.
- Prepare full, mirrored, all-player, individual-player, stadium/background and left-background variations when the available observations support them. Each variation retains its inverse crop/mirror/resize matrix and content hash. Export raw original bytes or selected JPEG search variations.
- Add JPG/PNG/WEBP candidates through file upload (including multiple files), drag/drop, image paste, or a public URL when CORS permits. CORS-blocked public URLs can use the optional local fetcher. Inspect/select/remove candidates; retain source URL/page, thumbnail metadata, dimensions, hashes, status and measured similarities.
- Perceptual DCT hash, difference hash and RGB histogram intersection. These are ranking evidence, not accuracy percentages; cropped/mirrored candidates are not rejected merely because global hashes differ. Verified geometry is prioritized in the candidate list.
- Similarity fit with two points, affine fit with three non-collinear points, or normalized homography with four-plus correspondences, including outlier rejection. Correspondence dots/numbers, editable full-precision numeric coordinates and undo/removal are available. A dedicated extension-origin worker performs dense perspective resampling, overlap masking and a basic difference/SSIM comparison.
- Transparent alignment preview and opacity control. Manual ball marking and numeric correction transfer a floating-point point through the matrix, validate finite homogeneous division and image bounds, and estimate geometric/source-click spread without presenting calibrated confidence.
- Independent AI/original/combined source selection. A geometrically or explicitly manually verified original with a confirmed ball takes priority; weak/unconfirmed matches do not get averaged into AI. Existing AI remains the fallback and its practice history is not overwritten by matching results.
- Red AI, green transferred candidate, yellow differences, cyan feature points and purple combined overlays. Layers are independently toggled and use the actual image bounding rectangle for zoom/pan/resizing. Their canvases never intercept website clicks.

Candidates are session-local, capped at 20, and deduplicated by image-byte hash. They are cleared on a photograph/source change or teardown. This is not a new persistent cross-session image library. Browser matching bounds are 8 MiB per candidate and 12 MP; the existing AI limits remain separate.

## Optional local OpenCV features

The installed service on `127.0.0.1:8766` is separate from Gaze-LLE on 8765. Enable it in the existing toolbar popup. See [original-service/README.md](original-service/README.md) for setup and restart commands.

Automatic registration implements actual OpenCV **SIFT, ORB and AKAZE**, descriptor KNN matching, Lowe's ratio filtering, unique target-feature selection, normal/mirrored trials and RANSAC homography. It validates finite/conditioned geometry, inlier count/ratio, spatial hull coverage, median/p95 reprojection errors and overlap appearance. Player-region appearance checks help reject nearby frames with shifted bodies. A planar match cannot guarantee temporal identity.

Registered difference processing implements perspective warping, valid-overlap masking, robust per-channel brightness/contrast correction, Gaussian noise reduction, local SSIM and absolute differences, robust residual thresholds, morphological filtering and connected contours. Circle/ellipse fitting reports **unverified object regions** separately from learned ball detections.

Actual ball inference uses the Apache-licensed [OpenCV Zoo YOLOX-s ONNX model](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_yolox), with upstream RGB float32 letterboxing, COCO sports-ball classification and NMS. A real natural football photo produced one detection, raw model score approximately 0.948 (not a calibrated accuracy percentage). The grayscale OpenCV basketball sample and a public-domain isolated basketball were missed. Both misses are recorded; thresholds were not lowered to manufacture success.

Detected balls can be checked against a localized difference and an aligned annulus. Useful contours refine a circular ball with a least-squares circle, or a non-circular object with an ellipse. Bounding-box centers remain explicitly labelled when no contour refinement is available. Multiple ball/object candidates remain selectable. Manual correction works independently of detector success. No custom rugby, basketball or volleyball model or semantic instance-segmentation model is claimed; generic COCO recall on these sports remains unvalidated.

## Measured controlled registration accuracy

[Raw results](original-service/registration-results.json) were generated by automated tests using original practice raster texture and known transformations, not filenames or saved answers as predictors. Three interior points per transformation measured original-pixel coordinate-transfer error:

| Controlled candidate              | Median transfer error | Largest tested point error |
| --------------------------------- | --------------------: | -------------------------: |
| Identical image                   |          <0.000001 px |               <0.000001 px |
| Resized image                     |           0.215206 px |                0.215950 px |
| Cropped image                     |           0.017827 px |                0.027059 px |
| Horizontally mirrored image       |          <0.000001 px |               <0.000001 px |
| JPEG-compressed image, quality 55 |           0.015748 px |                0.018156 px |
| Moderate perspective/rotation     |           0.029810 px |                0.032139 px |

The median of these six case medians is **0.016788 pixels**, with maximum tested transfer error **0.215950 pixels**. This meets the requested sub-5-pixel controlled-registration target; it is not a claim of comparable real-world ball-location accuracy.

ORB and AKAZE were also exercised on identical images. Different photographs of the same stadium, unrelated noise and a deliberately shifted foreground region were rejected. Two synthetic changed objects (circle and non-circular ellipse) were recovered as difference regions; this is a controlled shape/difference test, not a claim that the neural model detected artificial balls.

Games 4, 5 and 6 were tested for coordinate transfer through a known mirrored-image registration. Their user-provided evaluation coordinates transferred with errors below 0.000001 pixel. **Both images still had the ball removed:** these rows validate only registration and coordinate mapping. No public unretouched originals for those games were retrieved or verified during this implementation. There is therefore no new measured official-ball prediction error from original matching. Prior gaze-engine errors are not relabelled as matching results.

Fixture source/licensing hashes: [tests/fixtures/original-matching-provenance.json](tests/fixtures/original-matching-provenance.json). The natural football test image is fetched from the public Unsplash image URL recorded in the raw results and is not bundled in the Chrome ZIP. Model weight hash and source license are in [original-service/model-manifest.json](original-service/model-manifest.json) and `original-service/vendor/LICENSE`.

## Verification and limitations

Passed strict TypeScript and production extension build, 36 unit/mathematical/package tests, 20 Python registration/protocol/model tests, and nine real unpacked-Chromium workflows across the existing AI and new matching paths. Browser checks exercise local worker comparison, manual homography/numeric refinement, exact center transfer, viewport synchronization, source-change cleanup, actual OpenCV registration, no fabricated ball on a removed-ball photo, wrong-candidate rejection and the existing real gaze-model integration. Paid API success is not included in these claims.

The module reports actual stages and measured values rather than simulated percentages. Search may fail to find an original; sites may require their own interaction or deny retrieval. A similar frame, heavy editing, moving players, watermarks, featureless areas, local non-planarity, weak ball recall or an ambiguous difference can invalidate a match. An authentic original still need not share the official game's center convention. Manual verification remains necessary. Matching and original-ball coordinates never enter the blind gaze predictor.

Reload the updated extension and Spoter tab. Basic manual workflows need no server. For automatic OpenCV operations, start `original-service/start.sh` and enable **ორიგინალის შედარების ლოკალური სერვისი** in the popup. To use paid search, configure the server environment and explicitly invoke API search from the panel.
