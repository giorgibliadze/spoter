import { similarFingerprint } from "./duplicates";
import { candidateScore } from "./feedback";
import type { Player, Size, Point, AnalysisResult } from "~/types";
import { describePrediction } from "../result";
import type {
  EvidenceMap,
  Candidate,
  Forensics,
  Calibration,
  SpatialResult,
  Family,
} from "./types";
import { buildActionScene, evaluateLayer } from "./scene";
import { searchPhotograph } from "./search";
export { bodyEvidence } from "./previous";
const grid = 48,
  clamp = (v: number) => Math.max(0, Math.min(1, v));
export function spatialPrediction(
  legacy: AnalysisResult,
  size: Size,
  forensics?: Forensics,
  calibration?: Calibration,
): AnalysisResult {
  const started = performance.now();
  if (legacy.players.some((p) => p.source === "manual" && p.enabled))
    return legacy;
  if (!(size.width > 0 && size.height > 0)) return legacy;
  const scene = buildActionScene(legacy.players, size),
    players = new Map(legacy.players.map((p) => [p.id, p]));
  const at = (i: number): Point => ({
    x: (((i % grid) + 0.5) * size.width) / grid,
    y: ((Math.floor(i / grid) + 0.5) * size.height) / grid,
  });
  const layerValue = (layer: (typeof scene.layers)[number], point: Point) => {
    if (layer.name === "neural-attention") {
      const m = players.get(layer.player!)?.modelAttention;
      return (
        m?.heatmap[
          Math.min(63, Math.floor((point.y / size.height) * 64)) * 64 +
            Math.min(63, Math.floor((point.x / size.width) * 64))
        ] ?? 0
      );
    }
    return evaluateLayer(layer, point);
  };
  const maps: EvidenceMap[] = scene.layers.map((layer) => ({
    name: layer.name + ":" + layer.player,
    family: layer.family,
    reliability: layer.available ? layer.quality : 0,
    values: layer.available
      ? Array.from({ length: grid * grid }, (_, i) =>
          clamp(layerValue(layer, at(i))),
        )
      : [],
    notes: [
      ...layer.measurements,
      layer.failure ?? "",
      `target=${layer.target}; uncertainty=${layer.uncertainty.toFixed(2)}; kind=${layer.kind}`,
    ],
  }));
  const personSupport = (
    layers: typeof scene.layers,
    p: Point,
    quality: number,
  ) => {
    const motion = layers.filter((l) => l.name.startsWith("movement:"));
    const other = layers.filter((l) => !l.name.startsWith("movement:"));
    const observed = other.reduce(
      (best, l) => Math.max(best, (layerValue(l, p) * l.quality) / quality),
      0,
    );
    const motionValue = motion.length
      ? motion.reduce(
          (sum, l) => sum + (layerValue(l, p) * l.quality) / quality,
          0,
        ) / motion.length
      : 0;
    return Math.max(observed, motionValue);
  };
  const live = scene.layers.filter(
    (l) => l.available && l.quality > 0 && l.target === "current",
  );
  type FamilyEvaluator = {
    name: Family;
    value: (p: Point) => number;
    reliability: number;
  };
  const families: FamilyEvaluator[] = [];
  for (const family of ["attention", "interaction"] as const) {
    const grouped = new Map<string, typeof live>();
    for (const layer of live.filter((l) => l.family === family)) {
      const id = layer.player!;
      const group = grouped.get(id) ?? [];
      group.push(layer);
      grouped.set(id, group);
    }
    if (!grouped.size) continue;
    const groups = [...grouped.entries()].map(([id, layers]) => ({
      layers,
      influence: Math.max(
        0,
        scene.players.find((p) => p.player === id)?.influence ?? 0,
      ),
      quality: Math.max(...layers.map((l) => l.quality)),
    }));
    // Face-only observations still contribute angular attention; not fabricated body quality.
    for (const g of groups) if (!g.influence) g.influence = g.quality;
    const total = groups.reduce((s, g) => s + g.influence * g.quality, 0);
    if (!total) continue;
    const value = (p: Point) =>
      groups.reduce(
        (sum, g) =>
          sum + g.influence * g.quality * personSupport(g.layers, p, g.quality),
        0,
      ) / total;
    const values = Array.from({ length: grid * grid }, (_, i) => value(at(i))),
      sum = values.reduce((s, v) => s + v, 0);
    const entropy = sum
      ? values.reduce(
          (s, v) => (v ? s - (v / sum) * Math.log(v / sum) : s),
          0,
        ) / Math.log(values.length)
      : 1;
    const quality =
      groups.reduce((s, g) => s + g.quality * g.influence, 0) /
      groups.reduce((s, g) => s + g.influence, 0);
    families.push({
      name: family,
      value,
      reliability: quality * Math.sqrt(Math.max(0, 1 - entropy)),
    });
  }
  if (forensics?.reliability) {
    const value = (p: Point) =>
      forensics.values[
        Math.min(
          forensics.grid - 1,
          Math.floor((p.y / size.height) * forensics.grid),
        ) *
          forensics.grid +
          Math.min(
            forensics.grid - 1,
            Math.floor((p.x / size.width) * forensics.grid),
          )
      ] ?? 0;
    families.push({
      name: "forensics",
      value,
      reliability: forensics.reliability,
    });
    maps.push({
      name: "forensics",
      family: "forensics",
      reliability: forensics.reliability,
      values: Array.from({ length: grid * grid }, (_, i) => value(at(i))),
      notes: forensics.notes,
    });
  } else
    maps.push({
      name: "forensics",
      family: "forensics",
      reliability: 0,
      values: [],
      notes: [
        "არასაკმარისი ინფორმაცია: სანდო პიქსელური ანომალია არ გამოვლინდა.",
      ],
    });
  const familyReliability = Object.fromEntries(
    families.map((f) => [f.name, f.reliability]),
  );
  // v1 history cannot silently calibrate a changed feature/search pipeline.
  const profile =
    calibration?.pipeline === "action-v2" &&
    !calibration.fingerprints?.some((f) =>
      similarFingerprint(f, forensics?.fingerprint),
    )
      ? calibration
      : undefined;
  const score = (p: Point) => {
    let sum = 0,
      total = 0;
    for (const f of families) {
      if (
        f.name === "forensics" &&
        !families.some((g) => g.name !== "forensics" && g.value(p) > 0.5)
      )
        continue;
      const w = f.reliability;
      sum += w * f.value(p);
      total += w;
    }
    return total ? sum / total : 0;
  };
  const candidates: Candidate[] = [];
  const add = (method: string, p: Point) => {
    if (p.x < 0 || p.y < 0 || p.x >= size.width || p.y >= size.height) return;
    candidates.push({
      method,
      point: p,
      score: score(p),
      support: Object.fromEntries(families.map((f) => [f.name, f.value(p)])),
    });
  };
  if (legacy.prediction.center)
    add("legacy-attention", legacy.prediction.center);
  // A single supported family/player is sufficient. An intersection is NEVER required.
  const usable = families.some(
    (f) => f.name !== "forensics" && f.reliability > 0,
  );
  const search = usable
    ? searchPhotograph(
        size,
        score,
        legacy.prediction.center ? [legacy.prediction.center] : [],
      )
    : { peaks: [], evaluations: 0 };
  for (const peak of search.peaks) add("combined", peak.point);
  // Independent family maxima are diagnostic candidates, not forced final coordinates.
  for (const f of families) {
    if (!f.reliability) continue;
    let best: Point | null = null,
      value = 0;
    for (let i = 0; i < grid * grid; i++) {
      const p = at(i),
        v = f.value(p);
      if (v > value) {
        value = v;
        best = p;
      }
    }
    if (best) add(f.name, best);
  }
  if (profile)
    for (const c of candidates)
      c.score = candidateScore(c, profile.weights, familyReliability);
  candidates.sort((a, b) => b.score - a.score);
  const distinct: Candidate[] = [];
  for (const c of candidates)
    if (
      distinct.every(
        (p) =>
          Math.hypot(p.point.x - c.point.x, p.point.y - c.point.y) >
          Math.hypot(size.width, size.height) * 0.05,
      )
    )
      distinct.push(c);
  const selected = usable
    ? distinct[0]
    : candidates.find((c) => c.method === "legacy-attention");
  const center = selected?.point ?? legacy.prediction.center;
  const heatmap = Array.from({ length: grid * grid }, (_, i) => score(at(i))),
    sum = heatmap.reduce((s, v) => s + v, 0);
  // Weighted 68% support radius describes map spread, not a calibrated probability interval.
  let radius = legacy.prediction.radius;
  if (center && sum) {
    const order = heatmap
      .map((v, i) => ({
        v,
        d: Math.hypot(at(i).x - center.x, at(i).y - center.y),
      }))
      .sort((a, b) => a.d - b.d);
    let mass = 0;
    for (const q of order) {
      mass += q.v;
      if (mass >= sum * 0.68) {
        radius = q.d;
        break;
      }
    }
  }
  const spatial: SpatialResult = {
    version: 1,
    pipeline: "action-v2",
    grid,
    familyReliability,
    maps,
    candidates,
    features: scene.players.map((p) => ({
      player: p.player,
      measured: p.measurements.values,
      unavailable: p.measurements.unavailable,
      hypotheses: p.actions.map((a) => a.label),
    })),
    selected: selected?.method ?? "none",
    legacy: legacy.prediction.center,
    legacyAlternatives: legacy.prediction.alternatives,
    forensics,
    calibration: profile,
    actionScene: scene,
    search: {
      coarseStep: 8,
      refineStep: 2,
      localStep: 0.25,
      evaluations: search.evaluations,
      durationMs: performance.now() - started,
    },
    limitations: [
      ...scene.limitations,
      "68% support is an uncalibrated map spread; no measured physical trajectory.",
      profile
        ? "Weights passed disjoint historical holdout."
        : "Insufficient independent matching-pipeline data; adaptive calibration disabled.",
    ],
  };
  const prediction = { ...legacy.prediction, center, spatial };
  if (usable) {
    prediction.alternatives = distinct
      .filter((c) => c !== selected)
      .slice(0, 2)
      .map((c) => c.point);
    prediction.heatmap = heatmap;
    prediction.grid = grid;
    prediction.radius = radius;
    prediction.reliability = "low";
    prediction.used = scene.players
      .filter(
        (p) =>
          p.influence > 0 ||
          live.some((l) => l.player === p.player && l.family === "attention"),
      )
      .map((p) => p.player);
    prediction.reason =
      center &&
      (center.x < 8 ||
        center.y < 8 ||
        center.x >= size.width - 8 ||
        center.y >= size.height - 8)
        ? "outside"
        : undefined;
  }
  const described = describePrediction(
    prediction,
    legacy.players,
    size,
    usable ? "spatial" : (legacy.prediction.result?.method ?? "none"),
    0,
    [
      ...(legacy.prediction.result?.diagnostics ?? []),
      `Intersection not required; full 8px/2px search: ${search.evaluations} evaluations; selected=${spatial.selected}.`,
      ...spatial.limitations,
    ],
  );
  return {
    ...legacy,
    prediction: described,
    source: usable ? "hybrid" : legacy.source,
  };
}
