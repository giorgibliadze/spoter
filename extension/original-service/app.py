import asyncio
import base64
import io
import os
import time
import re
import cv2
import numpy as np
from PIL import Image, ImageOps
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, List, Dict, Literal
from registration import register, difference, png
from balls import detect, verify_balls
from network import public_image, search

app = FastAPI(title='Sightlines original-image matching')
app.add_middleware(CORSMiddleware, allow_origin_regex=r'chrome-extension://[a-p]{32}',allow_methods=['POST','GET'],allow_headers=['Content-Type'])
lock = asyncio.Lock()

@app.middleware('http')
async def boundaries(request:Request, call_next):
    host=request.headers.get('host','').split(':')[0]
    origin=request.headers.get('origin','')
    if host not in ('127.0.0.1','testserver') or (origin and not re.fullmatch(r'chrome-extension://[a-p]{32}',origin)):
        return JSONResponse({'detail':'Loopback extension requests only'},403)
    data=bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data)>24_000_000:
            return JSONResponse({'detail':'Payload too large'},413)
    request._body=bytes(data)
    return await call_next(request)

class Input(BaseModel):
    model_config=ConfigDict(extra='forbid')
    game:Optional[str]=Field(default=None,max_length=11_200_000)
    candidate:Optional[str]=Field(default=None,max_length=11_200_000)
    image:Optional[str]=Field(default=None,max_length=11_200_000)
    url:Optional[str]=Field(default=None,max_length=4000)
    method:Literal['SIFT','ORB','AKAZE']='SIFT'
    matrix:Optional[List[float]]=None
    regions:List[Dict[str,float]]=Field(default_factory=list,max_length=20)


def decode(encoded):
    if not encoded:raise ValueError('Original image bytes are required')
    data=base64.b64decode(encoded,validate=True)
    if len(data)>8*1024*1024:raise ValueError('Image exceeds 8 MiB')
    with Image.open(io.BytesIO(data)) as image:
        if image.format not in ('JPEG','PNG','WEBP') or image.width*image.height>12_000_000:raise ValueError('Unsupported raster or image exceeds 12 MP')
        rgb=np.asarray(ImageOps.exif_transpose(image).convert('RGB'))
    return cv2.cvtColor(rgb,cv2.COLOR_RGB2BGR)

@app.get('/health')
def health():
    from pathlib import Path
    return {'ready':True,'opencv':cv2.__version__,'methods':['SIFT','AKAZE','ORB'],'ballModelAvailable':(Path(__file__).parent/'models/yolox_s.onnx').exists(),'searchConfigured':bool(os.environ.get('SERPAPI_API_KEY'))}


def work(action,p):
    if action=='fetch':
        data=public_image(p.url or '')
        image=decode(base64.b64encode(data).decode())
        return {'bytes':base64.b64encode(data).decode(),'size':{'width':image.shape[1],'height':image.shape[0]}}
    if action=='search':
        data=base64.b64decode(p.image or '',validate=True)
        decode(p.image)
        return {'results':search(data)}
    game=decode(p.game) if p.game else None
    candidate=decode(p.candidate)
    if action=='register':return register(game,candidate,p.method,p.regions)
    if action=='difference':
        if not p.matrix or len(p.matrix)!=9 or not np.all(np.isfinite(p.matrix)):raise ValueError('Invalid transformation')
        result,*_=difference(game,candidate,np.array(p.matrix).reshape(3,3));return result
    if action=='balls':
        balls=detect(candidate)
        if p.matrix and game is not None:
            registration=register(game,candidate,p.method,p.regions)
            if registration.get('matrix'):balls=verify_balls(game,candidate,registration,balls)
        return {'balls':balls,'model':'OpenCV Zoo YOLOX-s COCO sports ball'}
    raise ValueError('Unsupported operation')

@app.post('/v1/{action}')
async def operate(action:str,payload:Input):
    if action not in ('register','difference','balls','fetch','search'):raise HTTPException(404,'Unknown operation')
    if lock.locked():raise HTTPException(429,'Another image operation is still running')
    async with lock:
        start=time.perf_counter()
        try:result=await run_in_threadpool(work,action,payload)
        except Exception as error:
            # Never expose credential-bearing HTTP exception URLs.
            message=str(error) if isinstance(error,ValueError) else 'Image operation failed; check local service logs'
            raise HTTPException(422,message) from None
    return {**result,'milliseconds':(time.perf_counter()-start)*1000}
