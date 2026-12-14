# Optional local Gaze-LLE service

This service adds an actual pretrained scene gaze-target model to the existing Chrome extension. The browser-only MediaPipe/manual workflow remains available when the service is disabled or unreachable. No paid API or remote inference server is used.

## Use the installed service on this computer

The environment, pinned source and three verified checkpoint files have already been installed in this directory. To start it after a restart:

```sh
cd /Users/macbook/Desktop/spoter/extension/gaze-service
./start.sh
```

Wait for `Application startup complete`. Open the extension's toolbar popup and enable **ლოკალური Gaze-LLE სერვისი**. Chrome asks for optional loopback host access. Then run **AI ანალიზი** on the Spoter photograph. `http://127.0.0.1:8765/health` reports the initialized model.

The production extension requests no loopback permission by default. Only original raster bytes and normalized head boxes/IDs go from the extension background process to the fixed loopback endpoint. Completed HTML, game markers, answers, connector endpoints, image filenames and ground-truth metadata are not sent. The service does not save uploaded photographs or accept filesystem paths. Disable the popup option to return to browser-only analysis; head pose alone does not generate a precise center.

## Reproduce setup elsewhere

Tested with Python 3.9.6 on Intel macOS, CPU PyTorch 2.2.2, torchvision 0.17.2, timm 0.9.16. Other hardware/Python versions require compatible PyTorch wheels and are not validated by this run.

```sh
cd extension/gaze-service
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python setup.py
./start.sh
```

`requirements-lock.txt` records the tested environment including transitive versions. Setup downloads official source/checkpoints (about 354 MiB of weights), checks the manifest hashes, and pins:

- Gaze-LLE: `2d78f9f3bd2a5db360354954ec1a4c526ee8ab55`.
- DINOv2: `7764ea0f912e53c92e82eb78a2a1631e92725fc8`.

For Python 3.9, setup prepends postponed-annotation imports to the DINOv2 Python modules. This addresses Python 3.10 union type annotations; numerical/model code is unchanged. The loader replaces the upstream network-loading backbone constructor with the same architecture loaded from pinned local source and local weights. Inference performs no downloads. Checkpoints load with `weights_only=True`, exact key checks and strict state loading. Model instances are cached.

## Actual model contract

Default: **`gazelle_dinov2_vitb14`**, official GazeFollow-trained Gaze-LLE with DINOv2 ViT-B/14. Full RGB scene is normalized/resized using the upstream 448×448 transform. Per-player head boxes use `[xmin, ymin, xmax, ymax]` normalized original-image coordinates. Returned per-player maps are 64×64. This variant has **no in/out-of-frame score**, represented by `null`, not an invented confidence.

Also supported and benchmarked: **`gazelle_dinov2_vitb14_inout`**, VideoAttentionTarget variant with an in/out head. Direct API requests may select it with `model`; the extension uses the GazeFollow default. The in/out score is not a calibrated accuracy percentage. In initial tests this variant rejected attention as out of frame for the provided missing-ball images.

The service binds only to `127.0.0.1:8765`, accepts extension origins, rejects other Host/Origin values, bounds streamed payloads and images, validates 1–10 unique normalized head regions, rejects extra fields, and serializes inference. Aborting a Chrome request cancels result delivery; a running PyTorch kernel completes before another inference is accepted. The model sees body, arms, head and scene together; browser fusion does not add correlated pose/iris votes to those maps.

The original scene has an intentionally removed target, which is a domain shift for gaze-following models. Predictions remain approximate. Head boxes and small/profile face recovery can be wrong. No eye-angle calibration, guaranteed ball reconstruction or unseen accuracy claim is provided.

## Checks

```sh
.venv/bin/python -m unittest discover -s . -p 'test_*.py'
cd ..
npm run evaluate
LOCAL_GAZE_TEST=1 npm run test:e2e
```

The Python protocol tests explicitly mock only the HTTP adapter, not benchmark inference. The benchmark and optional Chrome workflow exercise the real loaded neural model. Evaluation coordinates appear only in test artifacts, after blind predictions are frozen. Games 4 and 5 are development examples. Game 6's public original was retrieved after the engine was frozen and evaluated without subsequent tuning; its substantial error is included in the report. Pretraining overlap is unknown.

See [../ANALYSIS-REPORT.md](../ANALYSIS-REPORT.md) and [../tests/evaluation/gaze-results.json](../tests/evaluation/gaze-results.json) for measurements.

## Upstream and licenses

- [Gaze-LLE repository and pretrained models](https://github.com/fkryan/gazelle), MIT source license in `licenses/Gaze-LLE-MIT.txt`.
- [DINOv2](https://github.com/facebookresearch/dinov2), Apache 2.0 source license in `licenses/DINOv2-Apache-2.0.txt`.
- Official download URLs and SHA-256 hashes are recorded in `model-manifest.json`. Review upstream model/data terms when redistributing checkpoints.

Weights, vendor checkouts and the virtual environment are separate from the installable Chrome ZIP and ignored by Git. The extension continues to package its own MediaPipe/WASM assets.
