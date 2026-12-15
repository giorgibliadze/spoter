import type { AnalysisResult, Prediction, Size } from "~/types";
import type { LocalVlmResult } from "./types";
import { automaticPrediction } from "~/prediction/automatic";
import { describePrediction } from "~/prediction/result";
/** No uncalibrated averaging. Preserve reliable/manual geometry; otherwise show
 * an explicitly uncertain neural candidate, or keep the honest local fallback. */
export function combineLocalVlm(
  local: AnalysisResult,
  vlm: LocalVlmResult,
  size: Size,
): { prediction: Prediction; note: string } {
  const people = vlm.objects.filter(
    (o) =>
      /^(person|human face|man|woman|player)$/i.test(o.label) &&
      o.box.length === 4 &&
      o.box.every(Number.isFinite),
  );
  const supported = local.players.filter(
    (p) =>
      p.source === "manual" ||
      people.some(
        (o) =>
          p.origin.x >= o.box[0] &&
          p.origin.x <= o.box[2] &&
          p.origin.y >= o.box[1] &&
          p.origin.y <= o.box[3],
      ),
  );
  if (
    people.length &&
    supported.length >= 2 &&
    supported.length < local.players.length
  ) {
    const contextual = automaticPrediction(supported, size, 100, true);
    if (contextual.prediction.center)
      local = { ...local, prediction: contextual.prediction };
  }
  const p = vlm.normalized;
  const reliableLocal =
    local.prediction.center &&
    (local.prediction.result?.method === "manual" ||
      local.prediction.reliability !== "low");
  if (!p || reliableLocal)
    return {
      prediction: local.prediction,
      note: !p
        ? "VLM-მა ვალიდური ცენტრი ვერ დაადგინა; ნაჩვენებია არსებული ადგილობრივი გეომეტრიული შეფასება."
        : "შენარჩუნებულია ხელით/სანდო გეომეტრიული შეფასება; VLM შედეგი ცალკეა ნაჩვენები.",
    };
  const center = { x: p.x * size.width, y: p.y * size.height };
  const prediction = describePrediction(
    {
      ...local.prediction,
      center,
      alternatives: vlm.alternatives.map((q) => ({
        x: q.x * size.width,
        y: q.y * size.height,
      })),
      reliability: "low",
      used: [],
      rejected: [],
      reason: undefined,
    },
    local.players,
    size,
    "browser_vlm",
    vlm.duration,
    [
      "Browser VLM coordinates are uncalibrated hypotheses, not measured eye gaze.",
      ...vlm.limitations,
    ],
  );
  return {
    prediction,
    note: "ნაჩვენებია ექსპერიმენტული VLM ჰიპოთეზა · დაბალი სანდოობა; ადგილობრივი შედეგი შედარებისთვის შენარჩუნებულია.",
  };
}
