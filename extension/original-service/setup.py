"""Explicit model setup; runtime never downloads executable code or weights."""
import hashlib
import json
import ssl
import urllib.request
import certifi
from pathlib import Path
ROOT=Path(__file__).resolve().parent
URL='https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/object_detection_yolox/object_detection_yolox_2022nov.onnx'
SHA='c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063'
if __name__=='__main__':
    path=ROOT/'models/yolox_s.onnx';path.parent.mkdir(exist_ok=True)
    if not path.exists():
        with urllib.request.urlopen(URL,context=ssl.create_default_context(cafile=certifi.where())) as response,path.with_suffix('.download').open('wb') as output:
            import shutil
            shutil.copyfileobj(response,output)
        path.with_suffix('.download').replace(path)
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    if digest!=SHA:raise RuntimeError('YOLOX model hash mismatch')
    (ROOT/'model-manifest.json').write_text(json.dumps({'file':'yolox_s.onnx','sha256':SHA,'bytes':path.stat().st_size,'url':URL,'license':'Apache-2.0; see vendor/LICENSE'},indent=2)+'\n')
    print('YOLOX weights verified. Start ./start.sh; optional SERPAPI_API_KEY stays in the server environment.')
