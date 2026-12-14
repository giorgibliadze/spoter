import { automaticRays } from "@/lib/gaze-estimation/rays";
import { attentionPrediction as predict } from "./attention";
import type { AnalysisResult, Player, Size } from "~/types";
export function automaticPrediction(
  detected: Player[],
  size: Size,
  samples: number,
  robust: boolean,
): AnalysisResult {
  const legacy = automaticRays(detected);
  const gaze = detected
    .filter((p) => p.gazeValid === true)
    .map((p) => ({ ...p, enabled: true }));
  for (const p of legacy.gaze)
    if (
      !gaze.some((q) => q.id === p.id) &&
      !detected.find((q) => q.id === p.id)?.detectionMethod
    )
      gaze.push(p);
  const head = detected.flatMap((p) =>
    p.poseDirection
      ? [
          {
            ...p,
            enabled: true,
            weight: Math.min(0.18, p.weight || 0.18),
            uncertainty: 40,
            target: {
              x: p.origin.x + p.poseDirection.x * 180,
              y: p.origin.y + p.poseDirection.y * 180,
            },
          },
        ]
      : p.detectionMethod
        ? []
        : legacy.head.filter((q) => q.id === p.id),
  );
  let rays = gaze;
  let prediction = predict(gaze, size, samples, robust);
  let source: AnalysisResult["source"] = "gaze";
  if (!prediction.center) {
    rays = [...gaze, ...head.filter((p) => !gaze.some((q) => q.id === p.id))];
    prediction = predict(rays, size, samples, robust);
    source = rays.length ? "head" : "insufficient";
    // Head pose is contextual evidence only; it cannot justify a ball center.
    prediction = {
      ...prediction,
      alternatives: prediction.center
        ? [prediction.center, ...prediction.alternatives].slice(0, 3)
        : prediction.alternatives,
      center: null,
      reliability: "low",
    };
  }
  const players = detected.map((p) => {
    const selected = rays.find((r) => r.id === p.id);
    return selected
      ? {
          ...selected,
          quality:
            source === "head"
              ? "თავის მიმართულების სუსტი შეფასება — მზერა გადაამოწმეთ"
              : p.quality,
        }
      : p;
  });
  return { players, prediction, source, detected };
}
