import { automaticRays } from "@/lib/gaze-estimation/rays";
import { predict } from "@/lib/prediction";
import type { AnalysisResult, Player, Size } from "~/types";
export function automaticPrediction(
  detected: Player[],
  size: Size,
  samples: number,
  robust: boolean,
): AnalysisResult {
  const { gaze, head } = automaticRays(detected);
  let rays = gaze;
  let prediction = predict(gaze, size, samples, robust);
  let source: AnalysisResult["source"] = "gaze";
  if (!prediction.center) {
    rays = head;
    prediction = predict(head, size, samples, robust);
    source = prediction.center ? "head" : "insufficient";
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
