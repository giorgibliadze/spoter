"""Candidate -> original-game registration. No image identities or answer metadata."""
import base64
import cv2
import numpy as np


def png(image):
    ok, data = cv2.imencode('.png', image)
    if not ok:
        raise ValueError('PNG encoding failed')
    return 'data:image/png;base64,' + base64.b64encode(data).decode()


def project(h, points):
    points = np.asarray(points, np.float64).reshape(-1, 1, 2)
    return cv2.perspectiveTransform(points, h).reshape(-1, 2)


def fit_circle(contour):
    points=np.asarray(contour,dtype=np.float64).reshape(-1,2)
    if len(points)<3:return None
    matrix=np.column_stack([2*points[:,0],2*points[:,1],np.ones(len(points))])
    values=(points*points).sum(axis=1)
    solution,_,rank,_=np.linalg.lstsq(matrix,values,rcond=None)
    if rank<3:return None
    x,y,c=solution
    radius=np.sqrt(max(0,c+x*x+y*y))
    return (float(x),float(y)),float(radius)


def similarity(a, b, mask=None):
    a = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY).astype(np.float32)
    b = cv2.cvtColor(b, cv2.COLOR_BGR2GRAY).astype(np.float32)
    ma, mb = cv2.GaussianBlur(a, (11, 11), 1.5), cv2.GaussianBlur(b, (11, 11), 1.5)
    va = cv2.GaussianBlur(a*a, (11, 11), 1.5)-ma*ma
    vb = cv2.GaussianBlur(b*b, (11, 11), 1.5)-mb*mb
    cov = cv2.GaussianBlur(a*b, (11, 11), 1.5)-ma*mb
    ssim = ((2*ma*mb+6.5025)*(2*cov+58.5225))/((ma*ma+mb*mb+6.5025)*(va+vb+58.5225)+1e-6)
    valid = mask > 0 if mask is not None else np.ones(a.shape, bool)
    return float(np.mean(ssim[valid])) if np.any(valid) else 0.0, ssim


def difference(game, candidate, h):
    gh, gw = game.shape[:2]
    warped = cv2.warpPerspective(candidate, h, (gw, gh), flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(np.full(candidate.shape[:2], 255, np.uint8), h, (gw, gh))
    mask = cv2.erode(mask, np.ones((9, 9), np.uint8))
    normalized = warped.astype(np.float32)
    valid = mask > 0
    if np.count_nonzero(valid) < 100:
        raise ValueError('Insufficient overlapping pixels')
    # Robust per-channel photometric correction ignores small changed objects.
    for c in range(3):
        av, bv = normalized[:, :, c][valid], game[:, :, c][valid].astype(np.float32)
        lo, hi = np.percentile(av, [10, 90])
        blo, bhi = np.percentile(bv, [10, 90])
        gain = np.clip((bhi-blo)/max(hi-lo, 1), .5, 2)
        normalized[:, :, c] = (normalized[:, :, c]-np.median(av))*gain+np.median(bv)
    normalized = np.clip(normalized, 0, 255).astype(np.uint8)
    g = cv2.GaussianBlur(game, (3, 3), .7)
    w = cv2.GaussianBlur(normalized, (3, 3), .7)
    score, structure = similarity(g, w, mask)
    delta = np.max(cv2.absdiff(g, w), axis=2)
    noise = float(np.median(delta[valid]))
    mad = float(np.median(np.abs(delta[valid].astype(float)-noise)))
    changed = ((delta > max(22, noise+6*max(1, mad))) & (structure < .92) & valid).astype(np.uint8)*255
    changed = cv2.morphologyEx(changed, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    changed = cv2.morphologyEx(changed, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(changed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    regions = []
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < 12 or area > gw*gh*.08:
            continue
        x, y, width, height = cv2.boundingRect(contour)
        center, axes, angle = ((x+width/2, y+height/2), (width, height), 0)
        method = 'difference region; not a confirmed ball'
        if len(contour) >= 5:
            center, axes, angle = cv2.fitEllipse(contour)
            method = 'ellipse on difference contour; object identity unverified'
            if min(axes)/max(axes)>.8:
                circle=fit_circle(contour)
                if circle:
                    center,radius=circle;axes=(2*radius,2*radius)
                    method='least-squares circle on difference contour; object identity unverified' 
        elif len(contour) >= 3:
            center, radius = cv2.minEnclosingCircle(contour)
            axes = (2*radius, 2*radius)
            method = 'enclosing circle; object identity unverified'
        regions.append({'box': {'x': x, 'y': y, 'width': width, 'height': height},
                        'center': {'x': float(center[0]), 'y': float(center[1])},
                        'area': float(area), 'axes': [float(v) for v in axes], 'angle': float(angle),
                        'method': method, 'contour': contour.reshape(-1, 2).tolist()[:200]})
    rgba = cv2.cvtColor(warped, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = mask
    overlay = np.zeros((gh, gw, 4), np.uint8)
    overlay[changed > 0] = (0, 220, 255, 160)
    return {'ssim': score, 'changedFraction': float(np.count_nonzero(changed)/np.count_nonzero(valid)),
            'regions': sorted(regions, key=lambda r: r['area'], reverse=True)[:30],
            'warped': png(rgba), 'differenceOverlay': png(overlay)}, normalized, mask, changed


def register(game, candidate, method='SIFT', regions=None):
    if method not in ('SIFT', 'AKAZE', 'ORB'):
        raise ValueError('Unknown feature method')
    detector = cv2.SIFT_create(nfeatures=5000) if method == 'SIFT' else cv2.AKAZE_create() if method == 'AKAZE' else cv2.ORB_create(nfeatures=6000)
    norm = cv2.NORM_L2 if method == 'SIFT' else cv2.NORM_HAMMING
    gg = cv2.cvtColor(game, cv2.COLOR_BGR2GRAY)
    kg, dg = detector.detectAndCompute(gg, None)
    best = None
    for mirrored in (False, True):
        source = cv2.flip(candidate, 1) if mirrored else candidate
        kc, dc = detector.detectAndCompute(cv2.cvtColor(source, cv2.COLOR_BGR2GRAY), None)
        if dg is None or dc is None or len(kg) < 8 or len(kc) < 8:
            continue
        matches = cv2.BFMatcher(norm).knnMatch(dc, dg, k=2)
        good = [m for pair in matches if len(pair) == 2 for m, n in [pair] if m.distance < .75*n.distance]
        # Enforce one candidate observation per target feature.
        unique = {}
        for m in sorted(good, key=lambda m: m.distance):
            unique.setdefault(m.trainIdx, m)
        good = list(unique.values())
        if len(good) < 12:
            continue
        src = np.float64([kc[m.queryIdx].pt for m in good])
        dst = np.float64([kg[m.trainIdx].pt for m in good])
        h, inliers = cv2.findHomography(src, dst, cv2.RANSAC, 3, maxIters=4000, confidence=.999)
        if h is None or inliers is None or not np.all(np.isfinite(h)):
            continue
        inliers = inliers.ravel().astype(bool)
        n = int(np.sum(inliers))
        if n < 12:
            continue
        errors = np.linalg.norm(project(h, src[inliers])-dst[inliers], axis=1)
        coverage = cv2.contourArea(cv2.convexHull(dst[inliers].astype(np.float32)))/(game.shape[0]*game.shape[1])
        h = h @ np.array([[-1, 0, candidate.shape[1]-1], [0, 1, 0], [0, 0, 1]], float) if mirrored else h
        if abs(h[2, 2]) < 1e-10:
            continue
        h /= h[2, 2]
        if abs(np.linalg.det(h)) < 1e-10 or np.linalg.cond(h) > 1e9:
            continue
        corners = project(h, [[0, 0], [candidate.shape[1]-1, 0], [candidate.shape[1]-1, candidate.shape[0]-1], [0, candidate.shape[0]-1]])
        if not np.all(np.isfinite(corners)) or np.max(np.abs(corners)) > max(game.shape[:2])*20:
            continue
        result = {'matrix': h.ravel().tolist(), 'method': method+' + KNN/Lowe + RANSAC homography',
                  'mirrored': mirrored, 'matches': len(good), 'inliers': n,
                  'inlierRatio': n/len(good), 'coverage': float(coverage),
                  'medianError': float(np.median(errors)), 'p95Error': float(np.percentile(errors, 95)),
                  'features': dst[inliers].tolist()[::max(1, n//150)]}
        if best is None or n > best['inliers']:
            best = result
    if best is None:
        return {'verified': False, 'reason': 'სტაბილური შესაბამისი ნიშნები ვერ მოიძებნა', 'method': method}
    h = np.array(best['matrix']).reshape(3, 3)
    diff, normalized, mask, changed = difference(game, candidate, h)
    best.update(diff)
    photometric = diff['ssim'] >= .8 and diff['changedFraction'] <= .08
    foreground = []
    for r in regions or []:
        x, y = max(0, int(r['x'])), max(0, int(r['y']))
        x2, y2 = min(game.shape[1], int(r['x']+r['width'])), min(game.shape[0], int(r['y']+r['height']))
        m = mask[y:y2, x:x2]
        if m.size and np.count_nonzero(m) > 100:
            s, _ = similarity(game[y:y2, x:x2], normalized[y:y2, x:x2], m)
            foreground.append(s)
    if foreground and min(foreground) < .7:
        photometric = False
    best['foregroundSimilarity'] = foreground
    best['verified'] = bool(best['inlierRatio'] >= .3 and best['coverage'] >= .03 and best['medianError'] < 3.5 and photometric)
    best['reason'] = 'გეომეტრია და ხილული ტექსტურა ემთხვევა; ბურთი ცალკე გადაამოწმეთ' if best['verified'] else 'გეომეტრია ან ტექსტურა არასაკმარისია; შესაძლოა სხვა კადრია'
    return best
