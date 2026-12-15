# Optional original-image matching service

The Chrome extension's new **ორიგინალი ფოტოს ძიება** section works with local files and manual point alignment without this service. This optional FastAPI service adds OpenCV registration, advanced differences, real YOLOX sports-ball inference, public-image fetching and credentialed SerpApi search. It is independent of the existing gaze service on port 8765.

## On this computer

The isolated environment and verified model have already been installed. The service runs on `127.0.0.1:8766`. To restart later:

```sh
cd /Users/macbook/Desktop/spoter/extension/original-service
./start.sh
```

Reload `extension/dist` in `chrome://extensions`, reload Spoter and enable **ორიგინალის შედარების ლოკალური სერვისი** in the toolbar popup. Open **ორიგინალი ფოტოს ძიება** on the existing floating panel. Its opening extracts the original raster and prepares search variations; it does not upload to a search provider.

## Fresh installation

Tested with Python 3.9.6 on Intel macOS, OpenCV 4.11.0, NumPy 1.26.4. Other platforms need compatible binary wheels.

```sh
cd extension/original-service
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python setup.py
./start.sh
```

The upstream Apache-licensed YOLOX adapter and license are in `vendor/`. Setup explicitly downloads the official OpenCV Zoo ONNX weights, verifies SHA-256 `c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063`, and records `model-manifest.json`. Inference uses OpenCV DNN, RGB float32 letterboxing to 640×640, COCO's sports-ball class, and NMS. It does not download code or models at runtime. Model scores are not calibrated accuracy probabilities.

## Optional API search

No key is configured by default. To use the implemented SerpApi Google Lens adapter, supply your own key **only in the server environment**:

```sh
export SERPAPI_API_KEY='your-key'
./start.sh
```

Do not put the key in extension source, settings, screenshots or the installable ZIP. Enable **SerpApi ავტომატური API ძიება** in the panel, select variations, and click **ორიგინალის მოძებნა**. Only this explicit action uploads selected JPEG variations. The implementation uses the documented `/image` multipart upload (maximum 500 KB), then `/search.json?engine=google_lens&image_id=…`. The extension deduplicates repeated variation hashes within a session. Provider quotas, billing and availability depend on your account. No paid request was made during implementation; the adapter's HTTP contract was tested with an explicitly identified unit-test stub, not fabricated user results.

Without credentials, Google Lens, Yandex Images, TinEye and Bing buttons open their manual search interfaces. Export a selected variation and upload it there yourself. There is no restricted-results scraping or provider-access bypass.

## Processing

`POST /v1/register`: original game/candidate raster bytes, SIFT/AKAZE/ORB, KNN/Lowe ratio filtering, unique feature matches, normal/mirrored candidate trials, RANSAC homography, original-pixel reprojection errors, inlier ratio/coverage and photometric checks. Optional player regions check for foreground changes that background-only matching can miss.

`POST /v1/difference`: warp candidate to game coordinates, mask overlap, normalize per-channel brightness/contrast, local SSIM, absolute difference, noise suppression, morphology, connected contours, fitted circle/ellipse regions. A difference region is not automatically a ball.

`POST /v1/balls`: actual generic sports-ball detector; optional registration/difference verification and local annular alignment checks. If contour support is usable, refine with a least-squares circle or ellipse; otherwise explicitly retain a bounding-box center. Rugby/specific sport classification and segmentation models are not supplied. Manual ball correction remains available. Clear football detection succeeded in testing; grayscale/cutout basketball samples were missed and are recorded.

`POST /v1/fetch`: explicitly requested public HTTPS image, DNS-pinned TLS, every redirect revalidated, no credentials/cookies, private/special addresses refused. Raster decoding rejects HTML/SVG and accepts JPG, PNG and WEBP. `POST /v1/search` uses only the documented credentialed provider API.

`GET /health`: readiness, available methods/model and whether a search key is configured; never the key itself.

Only original pixels/head-body region geometry are accepted. Unknown fields, including answer coordinates, are rejected. No filesystem paths or completed HTML are accepted. No images are stored by the service. It binds only to loopback and accepts extension origins. Bounds: 8 MiB per raster, 12 MP for matching, 24 MB request bodies. Operations are serialized. Aborting a Chrome request prevents stale result delivery; an already-running OpenCV/provider operation may finish.

A verified planar match is not proof of the same instant or of the official game answer. Similar consecutive frames, local deformation, watermarks, heavy edits, featureless regions and ambiguous/multiple balls still need human review.

## Validation

```sh
.venv/bin/python -m unittest discover -s . -p 'test_*.py'
cd ..
npm test
LOCAL_GAZE_TEST=1 LOCAL_ORIGINAL_TEST=1 npm run test:e2e
```

`registration-results.json` records measured controlled transfer errors and model outcomes. The optional positive football check uses `BALL_MODEL_TEST_IMAGE_PATH` (the development machine's downloaded test photo is in `/private/tmp/sightlines-soccer-sample.jpg`). Tests explicitly distinguish real inference, synthetic differences and mocked API contracts.

See [../ORIGINAL-IMAGE-REPORT.md](../ORIGINAL-IMAGE-REPORT.md) for provider references, measured accuracy and limitations. Browser models/WASM remain in the Chrome ZIP; this Python environment and ONNX weight are separate.
