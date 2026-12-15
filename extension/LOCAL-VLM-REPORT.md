# Browser-only multimodal inference — verified results

2026-12-15. The existing extension now includes **უფასო AI ანალიზი**. It runs Transformers.js and ONNX Runtime Web in an extension-owned worker, uses WebGPU when supported, and supports WASM. It does not need a backend, Python, Ollama, an API key, API credits, a subscription, or a running development server. No OpenAI API integration was implemented or key created.

**Important result:** actual local inference works, but the tested lightweight models did not produce a trustworthy missing-ball center on the supplied practice photograph. The UI reports that limitation. Florence-2 supplies useful scene/object evidence; existing local head/pose geometry remains the clearly labeled ball-center fallback. No model response, random coordinate, or known answer is fabricated to make the feature appear accurate.

## Model investigation and selection

Public ONNX manifests were inspected, including immutable revision IDs and actual graph sizes. These are download sizes, not claims about total inference memory.

| Model | Actual ONNX availability / size | Browser evaluation and decision |
|---|---|---|
| SmolVLM-256M | Official `HuggingFaceTB/SmolVLM-256M-Instruct`; q8 assets/configs approximately 264.25 MB; fp32 GPU assets/configs approximately 1.033 GB | Actual Chrome MV3 inference completed on WASM and WebGPU. General visual questions and independent face crops run, but its coordinate JSON was unusable. Available as an experimental option. |
| Florence-2-base-ft | `onnx-community/Florence-2-base-ft`; q8 approximately 278.74 MB; documented mixed GPU profile approximately 360.94 MB | Actual MV3 WASM and WebGPU inference completed. It generated scene captions and localized existing people/faces. It does not directly reconstruct a removed ball. Selected as the smaller, more useful default for scene context. |
| SmolVLM-500M | Official ONNX files inspected at `753c1752602b5e739af7a7fa6947a635051897a3`; q8 graphs alone total 511,314,996 bytes | Investigated, not shipped or benchmarked. A larger sibling is not evidence of calibrated missing-ball localization. |
| Qwen2.5-VL-3B | Public `onnx-community/Qwen2.5-VL-3B-Instruct-ONNX` revision `c1511d390484a0fb77ac8fbee7277e46b859f1e3`; q4 graphs/external data total approximately 3.084 GB before tokenizer/configs | ONNX availability confirmed. Not a drop-in supported architecture in the pinned, verified Transformers.js 3.8.1 runtime. Its substantially larger memory/download requirements make it unsuitable as this extension's lightweight default. No browser-inference success is claimed for Qwen. |

Sources: [SmolVLM model and capability documentation](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct), [official 500M variant](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct), [Florence ONNX model and tasks](https://huggingface.co/onnx-community/Florence-2-base-ft), [Qwen ONNX repository](https://huggingface.co/onnx-community/Qwen2.5-VL-3B-Instruct-ONNX).

The shipped model revisions are:

- SmolVLM: `d039ab0d4b9311b617e8ffec1d06c8464364aeb3`.
- Florence: `e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f`.

## Precision and browser compatibility findings

Real WebGPU testing caught an important failure: loading every graph with q8 produced corrupted SmolVLM language and an empty Florence caption on the test machine. A successful ONNX session initialization alone did not establish correct inference. This configuration was rejected.

The shipped GPU profiles follow the projects' examples:

- SmolVLM WebGPU: fp32, as used by the [official browser demo](https://huggingface.co/spaces/HuggingFaceTB/SmolVLM-256M-Instruct-WebGPU/tree/main).
- Florence WebGPU: fp16 embeddings/vision encoder plus q4 encoder/decoder, following the [per-module precision guide](https://huggingface.co/docs/transformers.js/guides/dtypes).
- WASM: q8; tested with real outputs for both models. A single WASM thread avoids requiring cross-origin isolation or a backend to set COOP/COEP headers.

Both GPU profiles completed actual inference in Chrome for Testing 160. ONNX Runtime may assign some operators to CPU; WebGPU provider selection does not mean that every operation runs on GPU. GPU initialization failures fall back to WASM. GPU errors during inference also trigger one explicit WASM retry with a fresh worker and fresh original-image bitmap. Manual CPU selection remains available.

Model libraries and executable runtime code are bundled locally. MV3 retains `script-src 'self' 'wasm-unsafe-eval'` and `worker-src 'self'`; remote JavaScript or WASM is not loaded. The browser tutorials describe the underlying local execution model: [Transformers.js](https://huggingface.co/docs/transformers.js/index), [WebGPU](https://huggingface.co/docs/transformers.js/guides/webgpu), [ONNX Runtime Web deployment](https://onnxruntime.ai/docs/tutorials/web/deploy.html).

A measured snapshot during fp32 loading showed approximately **2,633 MiB summed RSS across the isolated Chrome test processes**. Shared pages may be counted more than once; this is not a peak VRAM measurement or a universal minimum. Model graph sizes are a lower bound, since tensors, activation buffers, KV caches, browser processes and local MediaPipe models also occupy memory. Several GB of available memory are advisable for the GPU option. Resource/adapter failures produce explicit errors or the smaller WASM fallback. Older/other devices have not all been benchmarked.

## Original pixels, privacy and caching

The new button extracts only the original raster from `[data-testid="game-image-plane"] img`. It does not capture the browser viewport, page UI, crosshair, game markers, revealed answers, connector endpoints, selections or HTML. The worker receives a bitmap and original-coordinate face rectangles, not the source filename or game identifier.

The new path runs its own local MediaPipe analysis and does **not** invoke the existing optional Gaze-LLE/Python service, original-image backend or any external inference endpoint. Existing optional tools are preserved for compatibility and remain separate.

Network access in the VLM worker permits only GET downloads of model data from allowlisted immutable Hugging Face revision paths, plus the extension's own runtime assets. Requests omit credentials and referrers. No image or prompt is uploaded. HTTPS redirects can deliver public model bytes from Hugging Face's CDN. The actual browser test observed GET-only traffic and checked the allowed origins.

Weights/configs are stored in extension-origin Cache Storage. `unlimitedStorage` supports large local assets. Each model/precision variant downloads once, then is reused; browser cache removal or extension uninstall naturally removes this guarantee. Inference-result caching uses the original-pixel SHA-256, model revision, pipeline version and requested backend. It stores no photograph. GPU and CPU cache identities differ, so selecting CPU does not merely replay a GPU result. Stored results are bounded to 12 entries.

The first click needs internet for the selected weights. The model loader, progress display, and inference do not require `npm run dev`. Once cached, inference can run without model-host access on an available original photograph. The test deleted inference results, recreated the page/worker, blocked model downloads, and successfully reran Florence from cached weights. This verifies weight-cache reuse rather than just replaying cached coordinates.

## Multimodal evidence and marker behavior

SmolVLM analyzes the full image and independently examines up to two actual face crops. Crop rectangles are clamped and recorded in original coordinates. Crop descriptions are not converted into invented gaze vectors. Florence performs detailed captioning and object detection, mapping its decoded boxes back to original image dimensions.

The existing eye measurements, head orientation, body-pose observations and angular heatmap remain available. Florence person/face boxes can validate local participants; they are not treated as missing-ball boxes or new independent gaze votes. A visible object's center is never substituted for the absent ball. No uncalibrated coordinate averaging is used.

If a VLM returns a finite explicit normalized center, it is converted with `x * originalWidth`, `y * originalHeight`, labeled experimental/low reliability, and can supply the primary marker when no reliable/manual geometric estimate exists. Malformed output, prose, numeric strings, invalid ranges and insufficient-data answers are rejected. Reliable/manual geometry is preserved. Without a usable VLM center, the UI explicitly says that the displayed marker is the local geometric fallback.

The existing red SVG crosshair renders the selected primary center, stays constant in screen size, survives panel collapse and disabled debug overlays, follows native zoom/pan/resize/fullscreen transforms, and clears on a different photograph. No new arbitrary offsets are added.

The Georgian section includes model/backend choices, download bytes/progress, loading/inference status, backend and WebGPU availability, processing duration, raw real model output, face observations/object labels, separate VLM/local coordinates, reliability, and cancellation. Duplicate concurrent requests are prevented; the VLM worker has a 10-minute request deadline. Cancellation or photo replacement terminates work and does not leave loading stuck.

## Actual inference measurements

The saved [LOCAL-VLM-RESULTS.json](LOCAL-VLM-RESULTS.json) contains actual generated text, object boxes, model revision, backend, durations and sanitized request paths. Inputs were the clean supplied practice photograph. No correct answer or previous guess appeared in the prompt.

| Actual run | Result | Elapsed time |
|---|---|---:|
| SmolVLM fp32 WebGPU, full scene + two face crops | Coherent face responses, but unusable coordinate object (`status: "in"`, string zeros); rejected | 170.24 s, including cold loading/download |
| SmolVLM q8 WASM, same clean image/crops | Generated an unrelated status structure, no usable primary coordinate; rejected | 70.79 s, including loading/download |
| Florence mixed-precision WebGPU, caption + object detection | Correctly described two men; localized two faces and two men; no missing-ball center claimed | 71.26 s, including cold loading/download |
| Florence mixed-precision WebGPU after page/worker recreation with model downloads blocked | Inference completed using cached weights; no additional model requests | 22.50 s |

Earlier real q8 WASM Florence evaluation also generated existing-object boxes and a scene caption. Its caption incorrectly said three men, illustrating that a generated description is not ground truth. The mixed GPU caption correctly said two; neither result establishes ball localization accuracy. The all-q8 GPU corruption is documented above and is not a shipped precision choice.

The existing local estimate on this photograph remained approximately `(1006.82, 649.51)` with low reliability. It is an existing head-pose hypothesis, not a VLM prediction. There is no VLM ball-error score to report because no valid VLM center was produced. This is a one-photograph compatibility/failure evaluation, not an unseen-data accuracy benchmark. No superiority or reliable missing-ball accuracy is claimed.

## Verification

- TypeScript checks and the production extension build pass.
- 56 unit tests pass, including pinned model URLs, strict spatial parsing, no fabricated centers, fusion and existing geometry/security tests.
- 9 browser-only regression/control workflows pass, covering existing models/tools, exact crosshair alignment, practice validation, original-image matching, model failure/recovery, and new download cancellation/photo replacement.
- The opt-in actual VLM workflow passed genuine WebGPU/WASM inference, result caching, GET-only request checks and offline weight-cache reuse. Model output is real; no responses are stubbed. Test fixtures replace only the Spoter page/original photograph, not neural inference.
- Optional Python-service tests were not invoked for this task. No backend is required for the new feature.
- Production packaging verifies the local ORT `.mjs`/`.wasm` files and license files in `dist/` and the installable ZIP. Installed dependency audit reported zero vulnerabilities after updating Node-only transitive dependencies.

The current Chrome test harness loads unpacked extensions using the browser-level DevTools API in disposable test profiles. This is test-only; normal installation uses Chrome's standard **Load unpacked** interface and needs no special flags.

## Build and use

Development/build commands:

```sh
cd extension
npm ci --ignore-scripts
npm run typecheck
npm run build
npx vitest run
npx playwright test
```

The optional long-running real-model test downloads authentic public weights and performs actual local inference:

```sh
LOCAL_VLM_TEST=1 npx playwright test tests/e2e/local-vlm.spec.ts
```

For installation, extract `sightlines-extension.zip` or load `extension/dist/` at `chrome://extensions` with Developer mode enabled. Reload the extension and refresh Spoter after replacing a previous build. Open **უფასო ბრაუზერის AI**, choose the model/backend, then click **უფასო AI ანალიზი**. Florence-2 is the default; SmolVLM is an experimental alternative. Expect the initial download and model loading to take time. No terminal process, API configuration or backend startup is needed after installation.
