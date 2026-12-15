import { spatialPrediction } from "./spatial/engine";
import { describePrediction } from "./result";
import type { AnalysisResult, Player, Point, Prediction, Size } from "~/types";
export type GazeMap = {
  id: string;
  heatmap: number[];
  inFrame: number | null;
  model: string;
};
export function validateMaps(raw: unknown, ids: string[]): GazeMap[] {
  if (!raw || typeof raw !== "object")
    throw new Error("მზერის სერვისის პასუხი არავალიდურია");
  const data = raw as { grid?: number; players?: GazeMap[] };
  if (
    data.grid !== 64 ||
    !Array.isArray(data.players) ||
    data.players.length !== ids.length
  )
    throw new Error("მზერის რუკის ზომა არავალიდურია");
  const seen = new Set<string>();
  for (const p of data.players) {
    if (
      !ids.includes(p.id) ||
      seen.has(p.id) ||
      !Array.isArray(p.heatmap) ||
      p.heatmap.length !== 4096 ||
      p.heatmap.some((v) => !Number.isFinite(v) || v < 0 || v > 1) ||
      !(
        p.inFrame === null ||
        (Number.isFinite(p.inFrame) && p.inFrame >= 0 && p.inFrame <= 1)
      ) ||
      !["gazelle_dinov2_vitb14", "gazelle_dinov2_vitb14_inout"].includes(
        p.model,
      )
    )
      throw new Error("მზერის რუკის მონაცემები არავალიდურია");
    seen.add(p.id);
  }
  return data.players;
}
const peak = (values: number[]) =>
  values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
export function mapPoint(map: number[], size: Size): Point {
  const index = peak(map),
    x = index % 64,
    y = Math.floor(index / 64);
  // Sub-cell quadratic interpolation is display refinement, not added model detail.
  const refine = (a: number, b: number, c: number) => {
    const d = a - 2 * b + c;
    return Math.abs(d) > 1e-12
      ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d)))
      : 0;
  };
  const dx =
    x > 0 && x < 63 ? refine(map[index - 1], map[index], map[index + 1]) : 0;
  const dy =
    y > 0 && y < 63 ? refine(map[index - 64], map[index], map[index + 64]) : 0;
  return {
    x: ((x + 0.5 + dx) * size.width) / 64,
    y: ((y + 0.5 + dy) * size.height) / 64,
  };
}
/** 68% normalized map mass is a descriptive support region, not calibrated confidence. */
function supportSet(map: number[]) {
  const total = map.reduce((n, v) => n + v, 0);
  let sum = 0;
  const selected = new Set<number>();
  for (const { v, i } of map
    .map((v, i) => ({ v, i }))
    .sort((a, b) => b.v - a.v)) {
    if (v <= 0) break;
    selected.add(i);
    sum += v;
    if (sum >= total * 0.68) break;
  }
  return selected;
}
export function fuseGazeMaps(
  base: AnalysisResult,
  maps: GazeMap[],
  size: Size,
): AnalysisResult {
  const players = base.players.map((p) => {
    const m = maps.find((m) => m.id === p.id);
    if (!m) return p;
    const point = mapPoint(m.heatmap, size);
    return {
      ...p,
      modelAttention: {
        heatmap: m.heatmap,
        inFrame: m.inFrame,
        model: m.model,
      },
      automaticTarget: point,
      target: point,
      enabled: m.inFrame === null || m.inFrame >= 0.5,
      quality:
        "Gaze-LLE · სცენის ყურადღების შეფასება; სიზუსტე არაკალიბრირებულია",
    };
  });
  const active = maps.filter(
    (m) =>
      (m.inFrame === null || m.inFrame >= 0.5) && m.heatmap.some((v) => v > 0),
  );
  const grid = 64,
    heatmap = new Array(4096).fill(0) as number[];
  // One neural observation per person. No multiplication of correlated iris,
  // pose, shoulders and scene cues: Gaze-LLE already sees the complete scene.
  for (let i = 0; i < 4096; i++)
    heatmap[i] = active.length
      ? Math.exp(
          active.reduce(
            (n, m) => n + Math.log(Math.max(1e-12, m.heatmap[i])),
            0,
          ) / active.length,
        )
      : 0;
  const regions = active.map((m) => supportSet(m.heatmap));
  const overlap =
    regions.length >= 2 &&
    [...regions[0]].some((i) => regions.every((r) => r.has(i)));
  const center = overlap ? mapPoint(heatmap, size) : null;
  const peaks = heatmap.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v),
    alternatives: Point[] = [];
  for (const p of peaks) {
    const point = {
      x: (((p.i % 64) + 0.5) * size.width) / 64,
      y: ((Math.floor(p.i / 64) + 0.5) * size.height) / 64,
    };
    if (!p.v || alternatives.length >= 2) break;
    if (
      (!center ||
        Math.hypot(point.x - center.x, point.y - center.y) >
          Math.hypot(size.width, size.height) * 0.08) &&
      alternatives.every(
        (a) =>
          Math.hypot(point.x - a.x, point.y - a.y) >
          Math.hypot(size.width, size.height) * 0.08,
      )
    )
      alternatives.push(point);
  }
  let radius = 0;
  if (center) {
    const support = supportSet(heatmap);
    radius = Math.max(
      ...[...support].map((i) =>
        Math.hypot(
          (((i % 64) + 0.5) * size.width) / 64 - center.x,
          ((Math.floor(i / 64) + 0.5) * size.height) / 64 - center.y,
        ),
      ),
    );
  }
  const prediction: Prediction = {
    center,
    radius,
    alternatives,
    heatmap,
    grid,
    validSamples: 0,
    attemptedSamples: 0,
    used: active.map((m) => m.id),
    rejected: maps.filter((m) => !active.includes(m)).map((m) => m.id),
    reliability: "low",
    residual: 0,
    reason: center ? undefined : "few",
  };
  const hasIndependentBody =
    (base.prediction.spatial?.familyReliability.interaction ?? 0) > 0;
  if (!center && base.prediction.center && hasIndependentBody)
    return {
      ...base,
      players,
      serviceNote:
        active.length < 2
          ? "Gaze-LLE: ორი ვალიდური რუკა არ არის; შენარჩუნებულია მიმართულებებზე დაფუძნებული შეფასება."
          : "Gaze-LLE: საერთო ყურადღება არ დასტურდება; გამოყენებულია მიმართულებების მიახლოებითი შეფასება.",
    };
  const result: AnalysisResult = {
    ...base,
    players,
    detected: players,
    prediction: describePrediction(prediction, players, size, "heatmap", 0, [
      "Neural scene attention; uncalibrated. No head/body double voting.",
    ]),
    source: "model",
    serviceNote: center
      ? "Gaze-LLE · საერთო ყურადღების ჰიპოთეზა; ინდივიდუალური რუკები გადაამოწმეთ"
      : active.length < 2
        ? "სცენაში მზერის ორი ვალიდური რუკა არ არის"
        : "მოთამაშეთა ყურადღების არეები არ ემთხვევა — ერთობლივი ცენტრი არ დასტურდება",
  };
  if (base.players.some((p) => p.source === "manual" && p.enabled))
    return { ...base, players };
  if (!hasIndependentBody) return result;
  return spatialPrediction(
    result,
    size,
    base.prediction.spatial?.forensics,
    base.prediction.spatial?.calibration,
  );
}
export function headRequests(players: Player[], size: Size) {
  return players
    .filter((p) => p.headBox || p.faceBox)
    .slice(0, 10)
    .map((p) => {
      const b = (p.faceBox ?? p.headBox)!,
        pad = Math.max(b.width, b.height) * 0.15;
      return {
        id: p.id,
        box: [
          Math.max(0, (b.x - pad) / size.width),
          Math.max(0, (b.y - pad) / size.height),
          Math.min(1, (b.x + b.width + pad) / size.width),
          Math.min(1, (b.y + b.height + pad) / size.height),
        ],
      };
    });
}
