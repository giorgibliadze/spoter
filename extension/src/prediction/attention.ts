import type { Player, Point, Size, Prediction } from "~/types";
import { predict, solve, weightedIntersection } from "@/lib/prediction";
import { bodySupport } from "./evidence";
import { direction, distance, inside } from "@/lib/geometry";
export function angularSupport(player: Player, p: Point) {
  const d = direction(player),
    x = p.x - player.origin.x,
    y = p.y - player.origin.y,
    n = Math.hypot(x, y);
  if (
    !Number.isFinite(n) ||
    !Number.isFinite(d.x) ||
    !Number.isFinite(d.y) ||
    !Number.isFinite(player.uncertainty) ||
    n < 1e-6 ||
    Math.hypot(d.x, d.y) < 0.5
  )
    return 0;
  const dot = (d.x * x + d.y * y) / n;
  if (dot <= 0) return 0;
  const theta = Math.atan2(Math.abs(d.x * y - d.y * x) / n, dot);
  const sigma = (Math.max(1, Math.min(60, player.uncertainty)) * Math.PI) / 180;
  return Math.exp((-theta * theta) / (2 * sigma * sigma));
}
/** Weighted angular likelihood: every candidate needs two supporting observations.
 * Caps weights; robust mode trims at most one contradictory observation (>=3 rays).
 * No image identity, answer metadata or learned corrections enter this function. */
export function attentionPrediction(
  input: Player[],
  size: Size,
  samples = 5000,
  robust = true,
): Prediction {
  const players = input.filter(
    (p) =>
      p.enabled &&
      inside(p.origin, size) &&
      Number.isFinite(p.weight) &&
      p.weight > 0 &&
      Number.isFinite(p.uncertainty) &&
      Number.isFinite(p.target.x) &&
      Number.isFinite(p.target.y) &&
      distance(p.origin, p.target) > 1e-3,
  );
  if (
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  )
    return solve([], { width: 0, height: 0 }, robust);
  const base = solve(players, size, robust),
    grid = 64,
    heatmap = new Array(grid * grid).fill(0) as number[];
  if (players.length < 2) return base;
  const score = (p: Point) => {
    const evidence = players.map((r) => ({
      s:
        angularSupport(r, p) *
        (r.source === "ai" && !r.gazeValid ? bodySupport(r, p) : 1),
      w: Math.min(0.6, r.weight),
    }));
    if (evidence.filter((e) => e.s > Math.exp(-2)).length < 2) return 0;
    if (robust && evidence.length > 2) evidence.sort((a, b) => b.s - a.s).pop();
    const w = evidence.reduce((n, e) => n + e.w, 0);
    return Math.exp(
      evidence.reduce((n, e) => n + e.w * Math.log(Math.max(1e-9, e.s)), 0) / w,
    );
  };
  for (let y = 0; y < grid; y++)
    for (let x = 0; x < grid; x++)
      heatmap[y * grid + x] = score({
        x: ((x + 0.5) * size.width) / grid,
        y: ((y + 0.5) * size.height) / grid,
      });
  const spread = Math.max(
    ...players.flatMap((a) =>
      players.map((b) => {
        const x = direction(a),
          y = direction(b);
        return Math.abs(x.x * y.y - x.y * y.x);
      }),
    ),
  );
  // Heat is still useful for parallel rays, but a long ridge is not a located center.
  if (spread < 0.08)
    return { ...base, center: null, reason: "parallel", heatmap, grid };
  const seeds: Point[] = [];
  const coarse: { p: Point; s: number }[] = [];
  // Original-pixel search, independent of the displayed canvas and Monte Carlo samples.
  for (let y = 0; y < size.height; y += 16)
    for (let x = 0; x < size.width; x += 16) {
      const p = { x, y };
      coarse.push({ p, s: score(p) });
    }
  for (const c of coarse.sort((a, b) => b.s - a.s)) {
    if (c.s < 0.05 || seeds.length >= 4) break;
    if (
      seeds.every(
        (q) => distance(c.p, q) > Math.hypot(size.width, size.height) * 0.08,
      )
    )
      seeds.push(c.p);
  }
  // Compare direct pairs and weighted least squares with the heat peaks.
  const leastSquares = weightedIntersection(players);
  if (leastSquares && inside(leastSquares, size)) seeds.push(leastSquares);
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) {
      const p = weightedIntersection([players[i], players[j]]);
      if (p && inside(p, size) && score(p) > 0.05) seeds.push(p);
    }
  const refine = (start: Point) => {
    let p = start,
      s = score(p);
    for (const [step, radius] of [
      [4, 16],
      [1, 4],
    ]) {
      const origin = p;
      for (let dy = -radius; dy <= radius; dy += step)
        for (let dx = -radius; dx <= radius; dx += step) {
          const q = { x: origin.x + dx, y: origin.y + dy };
          if (!inside(q, size)) continue;
          const next = score(q);
          if (next > s + 1e-12) {
            p = q;
            s = next;
          }
        }
    }
    return { p, s };
  };
  const candidates = seeds.map(refine).sort((a, b) => b.s - a.s);
  const best = candidates[0];
  if (!best || best.s < 0.15)
    return {
      ...base,
      center: null,
      reason: base.reason ?? "behind",
      heatmap,
      grid,
    };
  const edge = Math.min(
    best.p.x,
    size.width - best.p.x,
    best.p.y,
    size.height - best.p.y,
  );
  const boundary =
    edge < Math.max(size.width, size.height) / grid && !base.center;
  const used = players.filter((p) => angularSupport(p, best.p) > Math.exp(-2));
  if (used.length < 2)
    return { ...base, center: null, reason: "behind", heatmap, grid };
  const mc = predict(used, size, samples, false);
  // Spatial evidence radius remains available when the exact line solution is outside.
  const distances = heatmap
    .map((v, i) => ({
      w: v * v,
      d: distance(best.p, {
        x: (((i % grid) + 0.5) * size.width) / grid,
        y: ((Math.floor(i / grid) + 0.5) * size.height) / grid,
      }),
    }))
    .sort((a, b) => a.d - b.d);
  const total = distances.reduce((n, p) => n + p.w, 0);
  let cumulative = 0,
    radius = 0;
  for (const p of distances) {
    cumulative += p.w;
    if (cumulative >= total * 0.68) {
      radius = p.d;
      break;
    }
  }
  const alternatives: Point[] = [];
  for (const c of candidates.slice(1))
    if (
      c.s > best.s * 0.8 &&
      distance(c.p, best.p) > Math.hypot(size.width, size.height) * 0.08 &&
      alternatives.every(
        (p) => distance(p, c.p) > Math.hypot(size.width, size.height) * 0.08,
      )
    ) {
      alternatives.push(c.p);
      if (alternatives.length === 2) break;
    }
  return {
    ...mc,
    center: best.p,
    reason: boundary ? "outside" : undefined,
    heatmap,
    grid,
    alternatives,
    radius: Math.max(radius, mc.radius),
    used: used.map((p) => p.id),
    rejected: players.filter((p) => !used.includes(p)).map((p) => p.id),
    reliability: used.some((p) => p.source === "ai") ? "low" : mc.reliability,
  };
}
