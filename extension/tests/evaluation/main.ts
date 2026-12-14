import { fuseGazeMaps, headRequests, mapPoint } from "~/prediction/gaze-map";
import type { AnalysisResult, Size } from "~/types";
import type { GazeMap } from "~/prediction/gaze-map";
Object.assign(window, {
  headRequests,
  mapPoint,
  fusePrediction: (base: AnalysisResult, maps: GazeMap[], size: Size) =>
    fuseGazeMaps(base, maps, size),
});
const worker = new Worker(new URL("./worker.ts", import.meta.url));
let next = 0;
(
  window as unknown as {
    evaluatePhoto: (url: string, legacy: boolean) => Promise<unknown>;
  }
).evaluatePhoto = async (url, legacy) => {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob()),
    id = ++next;
  return new Promise((resolve, reject) => {
    const handler = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      worker.removeEventListener("message", handler);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result);
    };
    worker.addEventListener("message", handler);
    worker.postMessage({ id, bitmap, legacy }, [bitmap]);
  });
};
