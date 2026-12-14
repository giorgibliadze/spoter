import {
  analyzeBitmap as oldAnalyze,
  configureVisionAssets as oldConfigure,
} from "@/lib/computer-vision/analyze";
import { analyzeBitmap, configureVisionAssets } from "~/vision/analyze";
import { automaticPrediction } from "~/prediction/automatic";
import { automaticRays } from "@/lib/gaze-estimation/rays";
import { predict } from "@/lib/prediction";
const assets = {
  modelsBase: location.origin + "/models",
  wasmBase: location.origin + "/wasm",
};
oldConfigure(assets);
configureVisionAssets(assets);
self.onmessage = async (e) => {
  const { id, bitmap, legacy } = e.data,
    size = { width: bitmap.width, height: bitmap.height },
    start = performance.now();
  try {
    const detected = await (legacy ? oldAnalyze : analyzeBitmap)(bitmap);
    let result;
    if (legacy) {
      const { gaze, head } = automaticRays(detected);
      let prediction = predict(gaze, size, 1000, true),
        method = "iris + least squares";
      if (!prediction.center) {
        prediction = predict(head, size, 1000, true);
        method = "2D head heuristic + least squares";
      }
      result = {
        players: detected,
        prediction,
        source: prediction.center ? method : "insufficient",
      };
    } else result = automaticPrediction(detected, size, 1000, true);
    self.postMessage({
      id,
      result: {
        analysis: result,
        size,
        players: detected.length,
        faces: legacy
          ? detected.filter((p) => p.yaw !== undefined).length
          : result.players.filter((p) => "faceBox" in p && p.faceBox).length,
        validDirections: result.prediction.used.length,
        eyeGazeDirections: result.players.filter(
          (p) => "gazeValid" in p && p.gazeValid,
        ).length,
        center: result.prediction.center,
        method: result.source,
        reason: result.prediction.reason ?? null,
        ms: performance.now() - start,
        observations: result.players.map((p) => ({
          origin: p.origin,
          target: p.target,
          yaw: p.yaw,
          pitch: p.pitch,
          quality: p.quality,
          eyes: "eyes" in p ? p.eyes : null,
          faceBox: "faceBox" in p ? p.faceBox : null,
          runs: "refinementRuns" in p ? p.refinementRuns : null,
          method: "detectionMethod" in p ? p.detectionMethod : null,
        })),
      },
    });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
