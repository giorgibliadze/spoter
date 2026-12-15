"""Real COCO sports-ball inference, with optional difference-contour refinement."""
from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np
from registration import project,fit_circle

@lru_cache(maxsize=1)
def detector():
    import sys
    sys.path.insert(0, str(Path(__file__).parent/'vendor'))
    from yolox import YoloX
    return YoloX(str(Path(__file__).parent/'models/yolox_s.onnx'), confThreshold=.35)


def detect(image):
    h, w = image.shape[:2]
    ratio = min(640/w, 640/h)
    resized = cv2.resize(cv2.cvtColor(image,cv2.COLOR_BGR2RGB), (int(w*ratio), int(h*ratio)))
    padded = np.full((640, 640, 3), 114, np.float32)
    padded[:resized.shape[0], :resized.shape[1]] = resized
    result = detector().infer(padded)
    balls = []
    for row in result:
        if int(row[5]) != 32:  # COCO sports ball; not a photo/answer lookup
            continue
        x, y, bw, bh = row[:4]/ratio
        if bw <= 0 or bh <= 0:
            continue
        balls.append({'candidateCenter': {'x': float(x+bw/2), 'y': float(y+bh/2)},
                      'box': {'x': float(x), 'y': float(y), 'width': float(bw), 'height': float(bh)},
                      'score': float(row[4]), 'class': 'sports ball',
                      'method': 'YOLOX bounding-box center; no segmentation', 'confirmed': False})
    return balls


def verify_balls(game, candidate, registration, balls):
    from registration import difference, similarity
    h = np.array(registration['matrix']).reshape(3, 3)
    diff, normalized, mask, changed = difference(game, candidate, h)
    for ball in balls:
        b = ball['box']
        center = project(h, [[ball['candidateCenter']['x'], ball['candidateCenter']['y']]])[0]
        radius = max(b['width'], b['height'])/2
        edge = project(h, [[ball['candidateCenter']['x']+radius, ball['candidateCenter']['y']]])[0]
        r = max(4, np.linalg.norm(edge-center))
        x, y = center
        region = np.zeros(game.shape[:2], np.uint8)
        cv2.circle(region, (round(x), round(y)), round(r*1.5), 255, -1)
        annulus = np.zeros_like(region)
        cv2.circle(annulus, (round(x), round(y)), round(r*2.8), 255, -1)
        cv2.circle(annulus, (round(x), round(y)), round(r*1.3), 0, -1)
        annulus = cv2.bitwise_and(annulus, mask)
        local, _ = similarity(game, normalized, annulus)
        support = cv2.bitwise_and(changed, region)
        contours, _ = cv2.findContours(support, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        if contours:
            contour = max(contours, key=cv2.contourArea)
            if len(contour) >= 5 and cv2.contourArea(contour) > 12:
                fitted, axes, angle = cv2.fitEllipse(contour)
                if min(axes) > 2 and max(axes) < r*4 and np.linalg.norm(np.array(fitted)-center) < r:
                    center = np.array(fitted)
                    inverse = np.linalg.inv(h)
                    source = project(inverse, [center])[0]
                    ball['candidateCenter'] = {'x': float(source[0]), 'y': float(source[1])}
                    ball['method'] = 'ellipse center on registered difference contour (segmentation-derived, verify identity)'
                    if min(axes)/max(axes)>.8:
                        circle=fit_circle(contour)
                        if circle:
                            center=np.array(circle[0]);source=project(inverse,[center])[0]
                            ball['candidateCenter']={'x':float(source[0]),'y':float(source[1])}
                            ball['method']='least-squares circle center on registered difference contour' 
                    ball['axes'] = list(map(float, axes))
        ball['gameCenter'] = {'x': float(center[0]), 'y': float(center[1])}
        ball['localAlignment'] = local
        ball['differencePixels'] = int(np.count_nonzero(support))
        ball['confirmed'] = bool(registration.get('verified') and local >= .8 and ball['differencePixels'] >= 12 and np.all(np.isfinite(center)) and 0<=center[0]<game.shape[1] and 0<=center[1]<game.shape[0])
        ball['uncertainty'] = float(max(registration.get('p95Error', 0), 1)+(r*.1 if 'axes' in ball else r*.25))
        ball['uncertaintyNote'] = 'geometric/contour scale estimate, not calibrated probability'
    return balls
