"""Pinned upstream Gaze-LLE with local-only, weights_only checkpoint loading."""
import hashlib
import os
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL_NAME = "gazelle_dinov2_vitb14"
MODELS = (MODEL_NAME, MODEL_NAME + "_inout")
GAZELLE_REV = "2d78f9f3bd2a5db360354954ec1a4c526ee8ab55"
DINO_REV = "7764ea0f912e53c92e82eb78a2a1631e92725fc8"

@lru_cache(maxsize=2)
def load_model(name=MODEL_NAME):
    if name not in MODELS:
        raise ValueError("Unsupported model")
    import torch
    from torch import nn
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    sys.path.insert(0, str(ROOT / "vendor/gazelle"))
    import gazelle.backbone as backbone

    def local_backbone(self, name):
        nn.Module.__init__(self)
        if name != "dinov2_vitb14":
            raise ValueError("Unsupported backbone")
        self.model = torch.hub.load(str(ROOT / "vendor/dinov2"), name,
                                    source="local", pretrained=False)
        weights = torch.load(ROOT / "models/dinov2_vitb14_pretrain.pth",
                             map_location="cpu", weights_only=True)
        self.model.load_state_dict(weights, strict=True)
    # Replace upstream's network-loading constructor, preserving its architecture,
    # transform and forward path. Inference never fetches code or weights.
    backbone.DinoV2Backbone.__init__ = local_backbone
    from gazelle.model import get_gazelle_model
    model, transform = get_gazelle_model(name)
    checkpoint = torch.load(ROOT / "models" / (name + ".pt"),
                            map_location="cpu", weights_only=True)
    expected = {k for k in model.state_dict() if not k.startswith("backbone")}
    if set(checkpoint) != expected:
        raise ValueError("Gaze-LLE checkpoint keys do not match the pinned architecture")
    state = model.state_dict()
    state.update(checkpoint)
    model.load_state_dict(state, strict=True)
    model.eval()
    return model, transform

def infer(image, heads, name=MODEL_NAME):
    import torch
    model, transform = load_model(name)
    boxes = [tuple(head["box"]) for head in heads]
    with torch.inference_mode():
        result = model({"images": transform(image).unsqueeze(0), "bboxes": [boxes]})
    maps = result["heatmap"][0].detach().cpu()
    inout = result["inout"][0].detach().cpu() if result["inout"] is not None else None
    return [{"id": head["id"], "heatmap": maps[i].reshape(-1).tolist(),
             "inFrame": float(inout[i]) if inout is not None else None, "model": name}
            for i, head in enumerate(heads)]
