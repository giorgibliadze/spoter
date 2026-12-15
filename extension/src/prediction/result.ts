import type {
  AnalysisResult,
  Player,
  Prediction,
  PredictionResult,
  Size,
} from "~/types";
export const methodNames: Record<PredictionResult["method"], string> = {
  spatial: "სივრცითი მტკიცებულებების შერწყმა",
  browser_vlm: "ბრაუზერის VLM",
  eye_gaze: "თვალის მზერა",
  head_pose: "თავის მიმართულება",
  hybrid: "მზერა და თავის მიმართულება",
  heatmap: "მიმართულებების სითბური რუკა",
  manual: "ხელით მონიშნული მიმართულებები",
  none: "მონაცემები არასაკმარისია",
};
export function validCoordinate(
  p: { x: number; y: number } | null | undefined,
  size: Size,
): p is { x: number; y: number } {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0 &&
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < size.width &&
    p.y < size.height
  );
}
export const validDirection = (p: Player) =>
  Number.isFinite(p.origin.x) &&
  Number.isFinite(p.origin.y) &&
  Number.isFinite(p.target.x) &&
  Number.isFinite(p.target.y) &&
  Math.hypot(p.target.x - p.origin.x, p.target.y - p.origin.y) > 1e-3;
export function describePrediction(
  prediction: Prediction,
  players: Player[],
  size: Size,
  method: PredictionResult["method"],
  processingTime = 0,
  diagnostics: string[] = [],
): Prediction {
  const invalid =
    prediction.center !== null && !validCoordinate(prediction.center, size);
  const center = invalid ? null : prediction.center;
  const broad =
    prediction.radius > Math.hypot(size.width, size.height) * 0.15 ||
    prediction.alternatives.length > 0 ||
    prediction.reason === "outside";
  const approximate =
    broad ||
    (method !== "manual" &&
      (method !== "eye_gaze" || prediction.reliability === "low"));
  const status: PredictionResult["status"] = invalid
    ? "error"
    : !center
      ? "insufficient_data"
      : approximate
        ? "approximate"
        : "success";
  const reason = {
    few: "საჭიროა სულ მცირე ორი ვალიდური მიმართულება.",
    parallel: "მიმართულებები პარალელურია; მდებარეობა ცალსახად ვერ დგინდება.",
    behind: "საერთო მიმართულების მტკიცებულება არასაკმარისია.",
    outside: "მაქსიმუმი ფოტოს საზღვართანაა; სამიზნე შესაძლოა კადრს მიღმა იყოს.",
  };
  const message = invalid
    ? "გამოთვლამ არავალიდური კოორდინატები დააბრუნა."
    : !center
      ? reason[prediction.reason ?? "few"]
      : status === "approximate"
        ? `მიახლოებითი შეფასება · ${methodNames[method]} · დაბალი სანდოობა.${prediction.reason === "outside" ? " მაქსიმუმი საზღვართანაა; სამიზნე შესაძლოა კადრს მიღმა იყოს." : ""}${broad ? " ფართო ან არაერთმნიშვნელოვანი არე — გადაამოწმეთ ხელით." : ""}`
        : `კოორდინატები გამოთვლილია · ${methodNames[method]}`;
  const result: PredictionResult = {
    status,
    x: center?.x ?? null,
    y: center?.y ?? null,
    method,
    detectedPlayers: players.length,
    detectedFaces: players.filter((p) => p.faceBox).length,
    validGazes: players.filter(
      (p) => !p.directionDisabled && p.gazeValid && validDirection(p),
    ).length,
    validHeadPoses: players.filter(
      (p) =>
        !p.directionDisabled &&
        p.poseDirection &&
        Number.isFinite(p.poseDirection.x) &&
        Number.isFinite(p.poseDirection.y) &&
        Math.hypot(p.poseDirection.x, p.poseDirection.y) > 1e-3,
    ).length,
    reliability: center
      ? approximate
        ? "low"
        : prediction.reliability
      : "unknown",
    processingTime,
    message,
    diagnostics: [
      ...diagnostics,
      `used=${prediction.used.length}; rejected=${prediction.rejected.length}; radius=${prediction.radius.toFixed(2)}`,
      ...(prediction.reason ? [`geometry=${prediction.reason}`] : []),
      ...(broad
        ? ["Broad or ambiguous support; uncertainty is not calibrated."]
        : []),
    ],
  };
  return {
    ...prediction,
    center,
    reliability: result.reliability === "unknown" ? "low" : result.reliability,
    result,
  };
}
export function requireAnalysisResult(
  value: AnalysisResult | undefined,
): AnalysisResult {
  if (
    !value ||
    !Array.isArray(value.players) ||
    !Array.isArray(value.detected) ||
    !value.prediction ||
    !(
      value.prediction.center === null ||
      (typeof value.prediction.center === "object" &&
        typeof value.prediction.center.x === "number" &&
        typeof value.prediction.center.y === "number")
    ) ||
    !Array.isArray(value.prediction.heatmap)
  )
    throw new Error(
      "ანალიზის პროცესმა სრული შედეგი არ დააბრუნა. სცადეთ ხელახლა.",
    );
  return value;
}
