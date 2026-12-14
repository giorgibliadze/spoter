"""Loopback-only inference. Accepts original pixels and head boxes, never HTML/labels."""
import asyncio
import base64
import io
import time
from contextlib import asynccontextmanager
from typing import List, Literal
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, field_validator
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool
from model import load_model, infer, MODEL_NAME

Image.MAX_IMAGE_PIXELS = 40_000_000

@asynccontextmanager
async def lifespan(app):
    await run_in_threadpool(load_model)
    yield

app = FastAPI(title="Sightlines local Gaze-LLE", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origin_regex=r"chrome-extension://[a-p]{32}",
                   allow_methods=["POST", "GET"], allow_headers=["Content-Type"])
lock = asyncio.Lock()

@app.middleware("http")
async def boundaries(request: Request, call_next):
    from starlette.responses import JSONResponse
    host = request.headers.get("host", "").split(":")[0]
    origin = request.headers.get("origin", "")
    import re
    if host not in ("127.0.0.1", "testserver") or (origin and not re.fullmatch(r"chrome-extension://[a-p]{32}", origin)):
        return JSONResponse({"detail": "Loopback extension requests only"}, status_code=403)
    try:
        length = int(request.headers.get("content-length", "0"))
    except ValueError:
        return JSONResponse({"detail":"Invalid Content-Length"},status_code=400)
    if length > 12_000_000:
        return JSONResponse({"detail": "Payload too large"}, status_code=413)
    # Bound streamed bodies too; Content-Length alone is not a size guarantee.
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 12_000_000:
            return JSONResponse({"detail": "Payload too large"}, status_code=413)
    request._body = bytes(body)
    return await call_next(request)

class Head(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=100)
    box: List[float] = Field(min_length=4, max_length=4)
    @field_validator("box")
    @classmethod
    def valid_box(cls, v):
        import math
        if any(not math.isfinite(x) or x < 0 or x > 1 for x in v) or v[2] <= v[0] or v[3] <= v[1]:
            raise ValueError("Invalid normalized head box")
        return v

class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    image: str = Field(min_length=1, max_length=11_200_000)
    heads: List[Head] = Field(min_length=1, max_length=10)
    model: Literal["gazelle_dinov2_vitb14", "gazelle_dinov2_vitb14_inout"] = MODEL_NAME

@app.get("/health")
def health():
    return {"ready": True, "model": MODEL_NAME, "grid": 64, "device": "cpu"}

@app.post("/v1/predict")
async def predict(payload: Payload):
    if lock.locked():
        raise HTTPException(429, "Inference already in progress")
    try:
        data = base64.b64decode(payload.image, validate=True)
        if len(data) > 8 * 1024 * 1024:
            raise HTTPException(413, "Image exceeds 8 MiB")
        image = Image.open(io.BytesIO(data))
        if image.width * image.height > 40_000_000:
            raise HTTPException(413, "Image exceeds 40 megapixels")
        if image.format not in ("JPEG", "PNG", "WEBP"):
            raise ValueError("Unsupported raster format")
        image = ImageOps.exif_transpose(image).convert("RGB")
    except HTTPException:
        raise
    except (ValueError, UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Invalid original raster") from exc
    if len({h.id for h in payload.heads}) != len(payload.heads):
        raise HTTPException(422, "Duplicate head IDs")
    async with lock:
        started = time.perf_counter()
        try:
            maps = await run_in_threadpool(infer, image, [h.model_dump() for h in payload.heads], payload.model)
        finally:
            image.close()
    return {"model": payload.model, "grid": 64, "size": {"width": image.width, "height": image.height},
            "players": maps, "milliseconds": (time.perf_counter() - started) * 1000}
