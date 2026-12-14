"""Explicit setup only: downloads pinned source and official weights; no runtime download."""
import hashlib
import json
import subprocess
import urllib.request
import ssl
import certifi
import shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parent
REPOS = {"gazelle": ("https://github.com/fkryan/gazelle.git", "2d78f9f3bd2a5db360354954ec1a4c526ee8ab55"),
         "dinov2": ("https://github.com/facebookresearch/dinov2.git", "7764ea0f912e53c92e82eb78a2a1631e92725fc8")}
URLS = {"gazelle_dinov2_vitb14.pt": "https://github.com/fkryan/gazelle/releases/download/v1.0.0/gazelle_dinov2_vitb14.pt",
"gazelle_dinov2_vitb14_inout.pt": "https://github.com/fkryan/gazelle/releases/download/v1.0.0/gazelle_dinov2_vitb14_inout.pt",
        "dinov2_vitb14_pretrain.pth": "https://dl.fbaipublicfiles.com/dinov2/dinov2_vitb14/dinov2_vitb14_pretrain.pth"}
if __name__ == "__main__":
    for name, (url, rev) in REPOS.items():
        folder = ROOT / "vendor" / name
        if not folder.exists():
            subprocess.run(["git", "clone", "--no-checkout", url, str(folder)], check=True)
        subprocess.run(["git", "-C", str(folder), "checkout", "--detach", rev], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    # Python 3.9 on Intel macOS: postpone upstream's Python 3.10 union annotations.
    # Numerical/model code is unchanged. Applied after checking out the pinned source.
    for source in (ROOT / "vendor/dinov2/dinov2").rglob("*.py"):
        content = source.read_text()
        if "from __future__ import annotations" not in content:
            source.write_text("from __future__ import annotations\n" + content)
    (ROOT / "models").mkdir(exist_ok=True)
    manifest = []
    pinned = json.loads((ROOT / "model-manifest.json").read_text()) if (ROOT / "model-manifest.json").exists() else []
    for name, url in URLS.items():
        path = ROOT / "models" / name
        if not path.exists():
            temporary = path.with_suffix(".download")
            with urllib.request.urlopen(url, context=ssl.create_default_context(cafile=certifi.where())) as response, temporary.open("wb") as output:
                shutil.copyfileobj(response, output)
            temporary.replace(path)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        expected = next((m["sha256"] for m in pinned if m["file"] == name), None)
        if expected and digest != expected:
            raise RuntimeError("Checkpoint hash mismatch: " + name)
        manifest.append({"file": name, "url": url, "sha256": digest, "bytes": path.stat().st_size})
    (ROOT / "model-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("Pinned source and verified weights ready. Start: .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765")
