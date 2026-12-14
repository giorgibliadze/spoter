import type { Player, Point, Prediction, Size } from "@/types";
import {
  add,
  direction,
  distance,
  dot,
  inside,
  length,
  mul,
  sub,
} from "@/lib/geometry";
export function weightedIntersection(players: Player[]): Point | null {
  let a = 0,
    b = 0,
    c = 0,
    x = 0,
    y = 0;
  for (const p of players) {
    const d = direction(p),
      w = p.weight;
    if (w <= 0 || length(d) < 0.5) continue;
    const aa = 1 - d.x * d.x,
      bb = -d.x * d.y,
      cc = 1 - d.y * d.y;
    a += w * aa;
    b += w * bb;
    c += w * cc;
    x += w * (aa * p.origin.x + bb * p.origin.y);
    y += w * (bb * p.origin.x + cc * p.origin.y);
  }
  const det = a * c - b * b;
  if (det < 1e-5 * (a + c) ** 2) return null;
  return { x: (c * x - b * y) / det, y: (a * y - b * x) / det };
}
const residual = (p: Player, c: Point) =>
  Math.abs(
    (c.x - p.origin.x) * direction(p).y - (c.y - p.origin.y) * direction(p).x,
  );
const forward = (p: Player, c: Point) =>
  dot(sub(c, p.origin), direction(p)) >= 0;
const median = (v: number[]) => {
  const a = [...v].sort((a, b) => a - b);
  return a.length % 2
    ? a[(a.length - 1) / 2]
    : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};
export function solve(
  players: Player[],
  size: Size,
  robust = true,
): Prediction {
  const valid = players.filter(
    (p) =>
      p.enabled &&
      Number.isFinite(p.weight) &&
      p.weight > 0 &&
      inside(p.origin, size) &&
      Number.isFinite(p.target.x) &&
      Number.isFinite(p.target.y) &&
      distance(p.origin, p.target) > 1e-3,
  );
  const base: Prediction = {
    center: null,
    radius: 0,
    alternatives: [],
    heatmap: [],
    grid: 64,
    validSamples: 0,
    attemptedSamples: 0,
    used: [],
    rejected: [],
    reliability: "low",
    residual: 0,
  };
  if (valid.length < 2) return { ...base, reason: "few" };
  let selected = valid,
    c = weightedIntersection(valid);
  if (robust && valid.length > 2) {
    let best: Player[] = [];
    let score = -1;
    for (let i = 0; i < valid.length; i++)
      for (let j = i + 1; j < valid.length; j++) {
        const candidate = weightedIntersection([valid[i], valid[j]]);
        if (!candidate || !inside(candidate, size)) continue;
        const group = valid.filter(
          (p) =>
            forward(p, candidate) &&
            residual(p, candidate) <=
              Math.max(
                5,
                distance(p.origin, candidate) *
                  Math.sin((p.uncertainty * Math.PI) / 180) *
                  1.5,
              ),
        );
        const s = group.reduce((n, p) => n + p.weight, 0);
        if (group.length >= 2 && s > score) {
          best = group;
          score = s;
        }
      }
    if (best.length >= 2) {
      selected = best;
      c = weightedIntersection(best);
    }
  }
  if (!c) return { ...base, reason: "parallel" };
  if (selected.some((p) => !forward(p, c!)))
    return { ...base, reason: "behind" };
  if (!inside(c, size)) return { ...base, reason: "outside" };
  const rms = Math.sqrt(
    selected.reduce((s, p) => s + p.weight * residual(p, c!) ** 2, 0) /
      selected.reduce((s, p) => s + p.weight, 0),
  );
  const spread = Math.max(
    ...selected.flatMap((a) =>
      selected.map((b) =>
        Math.abs(
          direction(a).x * direction(b).y - direction(a).y * direction(b).x,
        ),
      ),
    ),
  );
  const quality = selected.reduce((s, p) => s + p.weight, 0) / selected.length;
  return {
    ...base,
    center: c,
    used: selected.map((p) => p.id),
    rejected: valid.filter((p) => !selected.includes(p)).map((p) => p.id),
    residual: rms,
    reliability:
      spread > 0.5 && quality > 0.65 && selected.length >= 3
        ? "high"
        : spread > 0.2 && quality > 0.3
          ? "medium"
          : "low",
  };
}
function gaussian(random: () => number) {
  return (
    Math.sqrt(-2 * Math.log(Math.max(1e-12, random()))) *
    Math.cos(2 * Math.PI * random())
  );
}
export function predict(
  players: Player[],
  size: Size,
  samples = 5000,
  robust = true,
  random: () => number = Math.random,
): Prediction {
  const result = solve(players, size, robust);
  if (!result.center) return result;
  const selected = players.filter((p) => result.used.includes(p.id));
  const points: Point[] = [];
  const heat = new Array(result.grid ** 2).fill(0) as number[];
  const count = Math.max(100, Math.min(50000, Math.round(samples)));
  for (let i = 0; i < count; i++) {
    const perturbed = selected.map((p) => {
      const d = direction(p),
        a =
          Math.atan2(d.y, d.x) +
          (gaussian(random) * p.uncertainty * Math.PI) / 180;
      return {
        ...p,
        target: add(p.origin, { x: Math.cos(a) * 100, y: Math.sin(a) * 100 }),
      };
    });
    const c = weightedIntersection(perturbed);
    if (!c || !inside(c, size) || perturbed.some((p) => !forward(p, c)))
      continue;
    points.push(c);
    heat[
      Math.min(result.grid - 1, Math.floor((c.y / size.height) * result.grid)) *
        result.grid +
        Math.min(result.grid - 1, Math.floor((c.x / size.width) * result.grid))
    ]++;
  }
  const distances = points
    .map((p) => distance(p, result.center!))
    .sort((a, b) => a - b);
  const peaks = heat
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value);
  const alternatives: Point[] = [];
  for (const peak of peaks) {
    if (!peak.value || alternatives.length >= 3) break;
    const p = {
      x: (((peak.index % result.grid) + 0.5) * size.width) / result.grid,
      y:
        ((Math.floor(peak.index / result.grid) + 0.5) * size.height) /
        result.grid,
    };
    if (
      distance(p, result.center) > (size.width / result.grid) * 2 &&
      alternatives.every((a) => distance(a, p) > (size.width / result.grid) * 3)
    )
      alternatives.push(p);
  }
  return {
    ...result,
    radius: distances.length
      ? distances[Math.floor((distances.length - 1) * 0.68)]
      : 0,
    heatmap: heat,
    validSamples: points.length,
    attemptedSamples: count,
    alternatives,
    reliability: points.length < count * 0.25 ? "low" : result.reliability,
  };
}
export { median };
