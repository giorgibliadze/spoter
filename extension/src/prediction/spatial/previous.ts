import { candidateScore } from "./feedback";
import type { Player, Size, Point, AnalysisResult } from "~/types";
import { describePrediction } from "../result";
import { landmarkHeadDirection } from "../evidence";
import type {
  EvidenceMap,
  BodyFeatures,
  Candidate,
  Forensics,
  Calibration,
  SpatialResult,
  Family,
} from "./types";
const grid = 48,
  clamp = (x: number) => Math.max(0, Math.min(1, x));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const gaussian = (p: Point, c: Point, sx: number, sy = sx) =>
  Math.exp(-0.5 * ((p.x - c.x) ** 2 / sx ** 2 + (p.y - c.y) ** 2 / sy ** 2));
const point = (i: number, size: Size) => ({
  x: (((i % grid) + 0.5) * size.width) / grid,
  y: ((Math.floor(i / grid) + 0.5) * size.height) / grid,
});
function map(
  name: string,
  family: EvidenceMap["family"],
  reliability: number,
  fn: (p: Point) => number,
  size: Size,
  notes: string[] = [],
): EvidenceMap {
  return {
    name,
    family,
    reliability: clamp(reliability),
    values: Array.from({ length: grid * grid }, (_, i) =>
      clamp(fn(point(i, size))),
    ),
    notes,
  };
}
export function bodyEvidence(
  players: Player[],
  size: Size,
): { maps: EvidenceMap[]; features: BodyFeatures[] } {
  const maps: EvidenceMap[] = [],
    features: BodyFeatures[] = [];
  for (const p of players.filter(
    (p) => p.source !== "manual" && !p.directionDisabled,
  )) {
    const measured: BodyFeatures["measured"] = {},
      hypotheses: string[] = [];
    const lm = (name: string) =>
      p.landmarks?.find(
        (l) =>
          l.name === name &&
          (l.visibility ?? 1) >= 0.5 &&
          Number.isFinite(l.x) &&
          Number.isFinite(l.y),
      );
    for (const name of ["yaw", "pitch", "roll"] as const)
      if (Number.isFinite(p[name])) measured[name + "Estimate"] = p[name]!;
    const sl = lm("shoulder-left"),
      sr = lm("shoulder-right"),
      hl = lm("hip-left"),
      hr = lm("hip-right"),
      nose = lm("nose"),
      chin = lm("chin");
    const shoulders = sl && sr ? mid(sl, sr) : null,
      hips = hl && hr ? mid(hl, hr) : null;
    const scale = sl && sr ? distance(sl, sr) : 0;
    const angle = (a: Point, b: Point) =>
      (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const joint = (a: Point, b: Point, c: Point) =>
      (Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) /
              (distance(a, b) * distance(c, b) || 1),
          ),
        ),
      ) *
        180) /
      Math.PI;
    if (sl && sr) measured.shoulderScreenSlope = angle(sl, sr);
    if (hl && hr) measured.hipScreenSlope = angle(hl, hr);
    if (shoulders && hips) {
      measured.torsoScreenInclination = angle(hips, shoulders);
      measured.torsoMidpoint = mid(hips, shoulders);
    }
    if (shoulders && nose)
      measured.neckScreenExtension = distance(shoulders, nose);
    if (nose && chin) measured.chinScreenInclination = angle(nose, chin);
    const wrists: Point[] = [];
    for (const side of ["left", "right"]) {
      const s = lm("shoulder-" + side),
        e = lm("elbow-" + side),
        w = lm("wrist-" + side),
        h = lm("hip-" + side),
        k = lm("knee-" + side),
        a = lm("ankle-" + side);
      if (s && e && w) {
        measured["elbowAngle-" + side] = joint(s, e, w);
        measured["armExtension-" + side] =
          distance(s, w) / (distance(s, e) + distance(e, w) || 1);
      }
      if (h && k && a) measured["kneeAngle-" + side] = joint(h, k, a);
      if (w) {
        measured["wrist-" + side] = { x: w.x, y: w.y };
        if (shoulders && scale > 8 && w.y < shoulders.y + scale * 0.5)
          wrists.push(w);
      }
      if (a) measured["ankle-" + side] = { x: a.x, y: a.y };
    }
    if (wrists.length === 2)
      measured.handSeparation = distance(wrists[0], wrists[1]);
    const al = lm("ankle-left"),
      ar = lm("ankle-right");
    if (hips && shoulders && al && ar) {
      const proxy = mid(hips, shoulders);
      measured.projectedMassProxy = proxy;
      measured.balanceScreenOffset =
        (proxy.x - mid(al, ar).x) / Math.max(scale, 1);
    }
    const visible = (p.landmarks ?? []).filter(
      (l) =>
        (l.visibility ?? 1) >= 0.5 &&
        /shoulder|elbow|wrist|hip|knee|ankle/.test(l.name),
    ).length;
    const quality = visible / 14;
    if (wrists.length && shoulders && scale > 8) {
      const c = wrists.length === 2 ? mid(wrists[0], wrists[1]) : wrists[0];
      hypotheses.push(
        "possible receiving/interception/contact volume; hand state unknown",
      );
      maps.push(
        map(
          "hands:" + p.id,
          "interaction",
          quality,
          (q) => Math.max(...wrists.map((w) => gaussian(q, w, scale * 0.65))),
          size,
          [
            "Wrist locations and arm reach; no palm/finger/open-hand classification.",
          ],
        ),
      );
      maps.push(
        map(
          "body:" + p.id,
          "interaction",
          quality,
          (q) =>
            gaussian(
              q,
              c,
              Math.max(
                scale,
                wrists.length === 2 ? distance(wrists[0], wrists[1]) : scale,
              ),
              scale,
            ),
          size,
        ),
      );
    }
    if (shoulders && nose && scale > 8) {
      // Broad envelopes, not trajectories. Both upward and downward hypotheses are retained.
      hypotheses.push(
        "direct attention / ascending / descending / preparing or reacting to contact unresolved",
      );
      const c = { x: nose.x, y: nose.y - scale };
      maps.push(
        map(
          "scene:" + p.id,
          "interaction",
          quality,
          (q) =>
            Math.max(
              gaussian(q, c, scale * 1.8, scale * 2),
              gaussian(q, nose, scale * 1.5),
            ),
          size,
          [
            "Single-frame interaction envelope; sport, velocity and reaction time unknown.",
          ],
        ),
      );
    }
    features.push({
      player: p.id,
      measured,
      hypotheses,
      unavailable: [
        "finger orientation",
        "palm orientation",
        "open/closed hands",
        "true 3D rotation",
        "true center of mass",
        "velocity",
        "reaction time",
        "camera calibration",
        "horizon/stadium geometry",
      ],
    });
  }
  return { maps, features };
}
export function spatialPrediction(
  legacy: AnalysisResult,
  size: Size,
  forensics?: Forensics,
  calibration?: Calibration,
): AnalysisResult {
  if (legacy.players.some((p) => p.source === "manual" && p.enabled))
    return legacy;
  const { maps, features } = bodyEvidence(legacy.players, size);
  const valid = legacy.players.filter(
    (p) => !p.directionDisabled && p.source !== "manual",
  );
  for (const p of valid) {
    if (
      p.modelAttention &&
      p.modelAttention.heatmap.length === 4096 &&
      (p.modelAttention.inFrame ?? 1) >= 0.5
    ) {
      const attention = p.modelAttention;
      maps.push(
        map(
          "neural:" + p.id,
          "attention",
          p.landmarkQuality ?? p.detectionConfidence ?? 0.5,
          (q) =>
            attention.heatmap[
              Math.min(63, Math.floor((q.y / size.height) * 64)) * 64 +
                Math.min(63, Math.floor((q.x / size.width) * 64))
            ] ?? 0,
          size,
          [
            "Optional existing neural attention map; correlated with this player head/gaze.",
          ],
        ),
      );
    }
    const d = p.gazeValid
      ? { x: p.target.x - p.origin.x, y: p.target.y - p.origin.y }
      : (p.poseDirection ?? landmarkHeadDirection(p));
    if (
      !d ||
      !Number.isFinite(d.x) ||
      !Number.isFinite(d.y) ||
      Math.hypot(d.x, d.y) < 1e-3
    )
      continue;
    const norm = Math.hypot(d.x, d.y),
      dx = d.x / norm,
      dy = d.y / norm;
    const quality = clamp(
      p.landmarkQuality ?? p.faceQuality ?? p.detectionConfidence ?? 0.5,
    );
    const sigma =
      (Math.max(p.gazeValid ? 15 : 40, p.uncertainty) * Math.PI) / 180;
    maps.push(
      map(
        (p.gazeValid ? "gaze:" : "head:") + p.id,
        "attention",
        quality,
        (q) => {
          const x = q.x - p.origin.x,
            y = q.y - p.origin.y,
            n = Math.hypot(x, y);
          if (n < 1) return 0;
          return Math.exp(
            -0.5 *
              (Math.atan2(Math.abs(x * dy - y * dx), x * dx + y * dy) /
                sigma) **
                2,
          );
        },
        size,
        [
          "Angular attention, allowing peripheral vision and head/eye disagreement.",
        ],
      ),
    );
  }
  if (forensics?.reliability)
    maps.push(
      map(
        "forensics",
        "forensics",
        forensics.reliability,
        (q) =>
          forensics.values[
            Math.min(
              forensics.grid - 1,
              Math.floor((q.y / size.height) * forensics.grid),
            ) *
              forensics.grid +
              Math.min(
                forensics.grid - 1,
                Math.floor((q.x / size.width) * forensics.grid),
              )
          ] ?? 0,
        size,
        forensics.notes,
      ),
    );
  // Correlated head/gaze are ONE family; hands/body/scene are ONE family. Perspective
  // scales envelopes from measured shoulder widths, never an extra independent vote.
  const families: { name: Family; values: number[]; reliability: number }[] =
    [];
  for (const name of ["attention", "interaction", "forensics"] as const) {
    const m = maps.filter((m) => m.family === name && m.reliability > 0);
    if (!m.length) continue;
    const values = Array.from({ length: grid * grid }, (_, i) => {
      // Same-person envelopes max-pool; distinct players contribute equally, no duplicate votes.
      const groups = new Map<string, number>();
      for (const e of m) {
        const id = e.name.split(":")[1] ?? e.name;
        groups.set(id, Math.max(groups.get(id) ?? 0, e.values[i]));
      }
      return [...groups.values()].reduce((s, v) => s + v, 0) / groups.size;
    });
    const sum = values.reduce((s, v) => s + v, 0),
      peak = Math.max(...values);
    const concentration = sum
      ? 1 -
        values.reduce(
          (s, v) => (v ? s - (v / sum) * Math.log(v / sum) : s),
          0,
        ) /
          Math.log(values.length)
      : 0;
    families.push({
      name,
      values,
      reliability:
        Math.max(...m.map((e) => e.reliability)) *
        Math.sqrt(Math.max(0, concentration)) *
        peak,
    });
  }
  // No additional independent family -> exact legacy fallback. Never invent a center.
  const independent = families.filter((f) => f.reliability > 0);
  const combined = Array.from({ length: grid * grid }, (_, i) => {
    const active = independent.filter(
      (f) =>
        f.name !== "forensics" ||
        independent.some((g) => g.name !== "forensics" && g.values[i] > 0.5),
    );
    if (!active.length) return 0;
    const weights = active.map((f) => f.reliability),
      total = weights.reduce((s, v) => s + v, 0);
    return active.reduce((s, f, j) => s + weights[j] * f.values[i], 0) / total;
  });
  const candidates: Candidate[] = [];
  const add = (method: string, p: Point) => {
    const i = Math.max(
      0,
      Math.min(
        grid * grid - 1,
        Math.floor((p.y / size.height) * grid) * grid +
          Math.floor((p.x / size.width) * grid),
      ),
    );
    candidates.push({
      method,
      point: p,
      score: combined[i] ?? 0,
      support: Object.fromEntries(families.map((f) => [f.name, f.values[i]])),
    });
  };
  if (legacy.prediction.center)
    add("legacy-attention", legacy.prediction.center);
  for (const f of independent)
    add(f.name, point(f.values.indexOf(Math.max(...f.values)), size));
  if (independent.length >= 2) {
    const order = combined.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
    const peaks: Point[] = [];
    for (const { i, v } of order) {
      if (v <= 0 || peaks.length >= 3) break;
      const p = point(i, size);
      if (
        peaks.every(
          (q) => distance(p, q) > Math.hypot(size.width, size.height) * 0.08,
        )
      ) {
        peaks.push(p);
        add("combined", p);
      }
    }
  }
  const familyReliability = Object.fromEntries(
    families.map((f) => [f.name, f.reliability]),
  );
  if (calibration)
    for (const c of candidates)
      c.score = candidateScore(c, calibration.weights, familyReliability);
  candidates.sort((a, b) => b.score - a.score);
  const distinct: Candidate[] = [];
  for (const c of candidates)
    if (
      distinct.every(
        (q) =>
          distance(c.point, q.point) >
          Math.hypot(size.width, size.height) * 0.05,
      )
    )
      distinct.push(c);
  const eligible =
    independent.length >= 2 &&
    independent.some((f) => f.name === "interaction") &&
    distinct[0];
  const selected = eligible
    ? distinct[0]
    : candidates.find((c) => c.method === "legacy-attention");
  const spatial: SpatialResult = {
    version: 1,
    grid,
    familyReliability,
    maps,
    candidates,
    features,
    legacy: legacy.prediction.center,
    legacyAlternatives: legacy.prediction.alternatives,
    selected: selected?.method ?? "none",
    forensics,
    calibration,
    limitations: [
      "Experimental uncalibrated spatial hypotheses, not a trained sports action classifier.",
      "Perspective uses measured player proportions only; no horizon, 3D distance or ball diameter inferred.",
      "No anatomical evidence for fingers/palms; no trained inpainting model. Static image cannot resolve motion direction.",
      calibration
        ? "Historical weights passed held-out validation."
        : "No historical weights: insufficient independent validated examples.",
    ],
  };
  const center = selected?.point ?? legacy.prediction.center;
  const prediction = { ...legacy.prediction, center, spatial };
  if (eligible) {
    prediction.alternatives = distinct
      .filter((c) => c !== selected)
      .slice(0, 2)
      .map((c) => c.point);
    prediction.heatmap = combined;
    prediction.grid = grid;
    prediction.reliability = "low";
    prediction.reason =
      center &&
      (center.x < size.width / grid ||
        center.y < size.height / grid ||
        center.x > size.width * (1 - 1 / grid) ||
        center.y > size.height * (1 - 1 / grid))
        ? "outside"
        : undefined;
    prediction.radius = Math.max(
      prediction.radius,
      Math.hypot(size.width, size.height) * 0.08,
    );
  }
  const result = describePrediction(
    prediction,
    legacy.players,
    size,
    eligible ? "spatial" : (legacy.prediction.result?.method ?? "none"),
    0,
    [
      ...(legacy.prediction.result?.diagnostics ?? []),
      `Spatial selection=${spatial.selected}; independent families=${independent.map((f) => f.name).join(",")}; gaze/head count as one family; body/hands/scene count as one family.`,
      ...spatial.limitations,
    ],
  );
  return {
    ...legacy,
    prediction: result,
    source: eligible ? "hybrid" : legacy.source,
  };
}
