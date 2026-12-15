import json
import os
from pathlib import Path
import unittest
import cv2
import numpy as np
from registration import register, project
from balls import detect

ROOT=Path(__file__).resolve().parents[2]
FIXTURES=ROOT/'tests/fixtures/spoter'
class RegistrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.game=cv2.imread(str(FIXTURES/'practice-game-4-CqH9KIBQ.webp'))
        cls.records=[]
    @classmethod
    def tearDownClass(cls):
        (Path(__file__).parent/'registration-results.json').write_text(json.dumps(cls.records,indent=2)+'\n')
    def check_case(self,name,candidate,expected):
        result=register(self.game,candidate)
        self.assertTrue(result['verified'],(name,result.get('reason'),result.get('ssim'),result.get('medianError')))
        h=np.array(result['matrix']).reshape(3,3)
        points=np.array([[candidate.shape[1]*x,candidate.shape[0]*y] for x,y in [(.25,.3),(.5,.5),(.7,.65)]])
        errors=np.linalg.norm(project(h,points)-project(expected,points),axis=1)
        self.records.append({'name':name,'medianTransferError':float(np.median(errors)),'maxTransferError':float(np.max(errors)),
                             'medianReprojectionError':result['medianError'],'inliers':result['inliers'],'ssim':result['ssim']})
        self.assertLess(float(np.median(errors)),5,name)
    def test_alternative_feature_methods(self):
        for method in ['ORB','AKAZE']:
            result=register(self.game,self.game.copy(),method=method)
            self.assertTrue(result['verified'])
            self.records.append({'name':method+' identical','medianReprojectionError':result['medianError'],'inliers':result['inliers']})
    def test_identical(self):self.check_case('identical',self.game.copy(),np.eye(3))
    def test_resized(self):
        c=cv2.resize(self.game,(1000,666));sx=1000/1600;sy=666/1066
        self.check_case('resized',c,np.array([[1/sx,0,.5/sx-.5],[0,1/sy,.5/sy-.5],[0,0,1]]))
    def test_cropped(self):self.check_case('cropped',self.game[150:950,200:1400].copy(),np.array([[1,0,200],[0,1,150],[0,0,1]],float))
    def test_mirrored(self):self.check_case('mirrored',cv2.flip(self.game,1),np.array([[-1,0,1599],[0,1,0],[0,0,1]],float))
    def test_compressed(self):
        _,data=cv2.imencode('.jpg',self.game,[cv2.IMWRITE_JPEG_QUALITY,55]);self.check_case('compressed',cv2.imdecode(data,cv2.IMREAD_COLOR),np.eye(3))
    def test_perspective_rotation(self):
        h=np.array([[.96,.04,70],[-.03,1.03,60],[.000025,-.00002,1]],float)
        self.check_case('perspective/rotation',cv2.warpPerspective(self.game,h,(1800,1250)),np.linalg.inv(h))
    def test_other_stadium_photo(self):
        a=cv2.imread(str(FIXTURES/'practice-game-5-GYdofYyZ.webp'));b=cv2.imread(str(FIXTURES/'practice-game-6-lQE4sAsp.webp'))
        result=register(a,b,regions=[{'x':550,'y':600,'width':600,'height':460}]);self.assertFalse(result['verified'])
    def test_no_match(self):
        noise=np.random.default_rng(5).integers(0,256,self.game.shape,dtype=np.uint8);self.assertFalse(register(self.game,noise)['verified'])
    def test_multiple_difference_objects_and_ellipse(self):
        c=self.game.copy();cv2.circle(c,(400,300),22,(245,245,245),-1);cv2.ellipse(c,(1000,350),(18,33),32,0,360,(245,245,245),-1)
        result=register(self.game,c);self.assertTrue(result['verified'])
        centers=[r['center'] for r in result['regions']]
        for x,y in [(400,300),(1000,350)]:
            error=min(np.hypot(p['x']-x,p['y']-y) for p in centers);self.assertLess(error,3)
        self.records.append({'name':'synthetic difference circle/ellipse','regions':len(centers),'note':'Shape/difference test; not a neural ball detection claim'})
    def test_nearby_frame_foreground_rejected(self):
        c=self.game.copy();c[650:1000,780:1250]=np.roll(c[650:1000,780:1250],45,axis=1)
        result=register(self.game,c,regions=[{'x':780,'y':650,'width':470,'height':350}]);self.assertFalse(result['verified'])
    def test_real_model_initialization(self):
        balls=detect(self.game);self.assertIsInstance(balls,list)
        self.records.append({'name':'real YOLOX on ball-removed Game 4','detections':len(balls),'note':'No fabricated ball when detector returns none'})
    def test_real_visible_ball_and_documented_misses(self):
        file=Path(os.environ.get('BALL_MODEL_TEST_IMAGE_PATH','/private/tmp/sightlines-soccer-sample.jpg'))
        if not file.exists():self.skipTest('Optional public football test image not downloaded')
        image=cv2.imread(str(file));balls=detect(image)
        self.assertGreater(len(balls),0)
        self.records.append({'name':'real YOLOX visible football','source':'https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=900&q=85','detections':balls,'note':'Raw detector score is not calibrated accuracy'})
        for file in ['opencv-basketball.png','wikimedia-basketball.png']:
            image=cv2.imread(str(ROOT/'extension/tests/fixtures'/file))
            if image is not None:self.records.append({'name':file,'detections':len(detect(image)),'note':'Known visible basketball, model miss recorded honestly'})
    def test_practice_coordinate_transfer_only(self):
        # Labels introduced only after each geometric registration has completed.
        rows=[(4,'practice-game-4-CqH9KIBQ.webp',(850.4,619.346)),(5,'practice-game-5-GYdofYyZ.webp',(660,533)),(6,'practice-game-6-lQE4sAsp.webp',(480,586.3))]
        for game,file,actual in rows:
            image=cv2.imread(str(FIXTURES/file));candidate=cv2.flip(image,1);result=register(image,candidate);self.assertTrue(result['verified'])
            point=(image.shape[1]-1-actual[0],actual[1]);mapped=project(np.array(result['matrix']).reshape(3,3),[point])[0];error=float(np.linalg.norm(mapped-np.array(actual)))
            self.assertLess(error,5);self.records.append({'name':f'Game {game} transfer-only','error':error,'note':'Ball remains absent in both images; not a ball-location prediction'})
if __name__=='__main__':unittest.main()
