import { automaticRays } from "@/lib/gaze-estimation/rays";
import { attentionPrediction as predict } from "./attention";
import { describePrediction, validDirection } from "./result";
import { landmarkHeadDirection } from "./evidence";
import type { AnalysisResult, Player, Size, PredictionResult } from "~/types";
export function automaticPrediction(
  detected: Player[],
  size: Size,
  samples: number,
  robust: boolean,
): AnalysisResult {
  const available = detected.filter((p) => !p.directionDisabled);
  const legacy = automaticRays(available);
  const gaze = available
    .filter((p) => p.gazeValid === true && validDirection(p))
    .map((p) => ({ ...p, enabled: true }));
  for (const p of legacy.gaze)
    if (
      !gaze.some((q) => q.id === p.id) &&
      !available.find((q) => q.id === p.id)?.detectionMethod
    )
      gaze.push(p);
  const manual = available.filter(
    (p) => p.source === "manual" && p.enabled && validDirection(p),
  );
  const head = available
    .filter((p) => p.source !== "manual")
    .flatMap((p) => {
      const d = p.poseDirection ?? landmarkHeadDirection(p);
      const n = d ? Math.hypot(d.x, d.y) : 0;
      if (d && Number.isFinite(n) && n > 1e-3)
        return [
          {
            ...p,
            poseDirection: { x: d.x / n, y: d.y / n },
            enabled: true,
            weight: Math.min(0.18, p.weight || 0.18),
            uncertainty: 40,
            target: {
              x: p.origin.x + (d.x / n) * 180,
              y: p.origin.y + (d.y / n) * 180,
            },
          },
        ];
      return p.detectionMethod
        ? []
        : legacy.head.filter((q) => q.id === p.id && validDirection(q));
    });
  let rays = [
    ...manual,
    ...gaze.filter((p) => !manual.some((q) => q.id === p.id)),
  ];
  let prediction = predict(rays, size, samples, robust);
  let source: AnalysisResult["source"] = manual.length ? "manual" : "gaze";
  let method: PredictionResult["method"] = manual.length
    ? "manual"
    : "eye_gaze";
  if (!prediction.center || manual.length) {
    rays = [...rays, ...head.filter((p) => !rays.some((q) => q.id === p.id))];
    prediction = predict(rays, size, samples, robust);
    const mixed =
      (gaze.length > 0 || manual.length > 0) &&
      head.some((p) => rays.some((q) => q.id === p.id));
    source = mixed
      ? "hybrid"
      : manual.length
        ? "manual"
        : head.length
          ? "head"
          : "insufficient";
    method = mixed
      ? "hybrid"
      : manual.length
        ? "manual"
        : head.length
          ? "head_pose"
          : "none";
    if (head.length) prediction = { ...prediction, reliability: "low" };
  }
  const players = detected.map((p) => {
    const selected = rays.find((r) => r.id === p.id);
    return selected
      ? {
          ...selected,
          quality:
            source === "head"
              ? "თავის მიმართულების მიახლოებითი შეფასება — დაბალი სანდოობა"
              : selected.quality,
        }
      : p;
  });
  prediction = describePrediction(prediction, players, size, method, 0, [
    `eye=${gaze.length}; head=${head.length}; manual=${manual.length}`,
    "Iris positions are not calibrated gaze vectors; head/body evidence is approximate.",
  ]);
  return { players, prediction, source, detected };
}
