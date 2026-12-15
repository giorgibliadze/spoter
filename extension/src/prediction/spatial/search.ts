import type { Point, Size } from "~/types";
export type SearchPeak = { point: Point; score: number };
/** Search covers the entire photograph, regardless of rays or player positions. */
export function searchPhotograph(
  size: Size,
  score: (p: Point) => number,
  seeds: Point[] = [],
  limit = 3,
): { peaks: SearchPeak[]; evaluations: number } {
  let evaluations = 0;
  const evaluate = (p: Point) => {
    evaluations++;
    const v = score(p);
    return Number.isFinite(v) ? v : 0;
  };
  const separation = Math.hypot(size.width, size.height) * 0.08,
    coarse: SearchPeak[] = [];
  // Eight-pixel cells including the final partial cell, without silently skipping image edges.
  for (let y = 0; y < size.height; y += 8)
    for (let x = 0; x < size.width; x += 8) {
      const point = {
          x: Math.min(size.width - 1, x + 4),
          y: Math.min(size.height - 1, y + 4),
        },
        value = evaluate(point);
      if (value > 0) coarse.push({ point, score: value });
    }
  for (const point of seeds)
    if (
      point.x >= 0 &&
      point.y >= 0 &&
      point.x < size.width &&
      point.y < size.height
    )
      coarse.push({ point, score: evaluate(point) });
  coarse.sort((a, b) => b.score - a.score);
  const regions: SearchPeak[] = [];
  for (const c of coarse) {
    if (regions.length >= limit * 3) break;
    if (
      regions.every(
        (r) =>
          Math.hypot(r.point.x - c.point.x, r.point.y - c.point.y) > separation,
      )
    )
      regions.push(c);
  }
  const refined = regions
    .map((seed) => {
      let best = seed;
      for (let dy = -8; dy <= 8; dy += 2)
        for (let dx = -8; dx <= 8; dx += 2) {
          const p = { x: seed.point.x + dx, y: seed.point.y + dy };
          if (p.x < 0 || p.y < 0 || p.x >= size.width || p.y >= size.height)
            continue;
          const value = evaluate(p);
          if (value > best.score) best = { point: p, score: value };
        }
      for (let step = 1; step >= 0.25; step /= 2) {
        let moved = true,
          iterations = 0;
        while (moved && iterations++ < 12) {
          moved = false;
          const before = best;
          for (const [dx, dy] of [
            [-step, 0],
            [step, 0],
            [0, -step],
            [0, step],
            [-step, -step],
            [step, step],
            [-step, step],
            [step, -step],
          ]) {
            const p = { x: before.point.x + dx, y: before.point.y + dy };
            if (p.x < 0 || p.y < 0 || p.x >= size.width || p.y >= size.height)
              continue;
            const value = evaluate(p);
            if (value > best.score + 1e-12) {
              best = { point: p, score: value };
              moved = true;
            }
          }
        }
      }
      return best;
    })
    .sort((a, b) => b.score - a.score);
  const peaks: SearchPeak[] = [];
  for (const p of refined)
    if (
      peaks.every(
        (q) =>
          Math.hypot(p.point.x - q.point.x, p.point.y - q.point.y) > separation,
      ) &&
      peaks.length < limit
    )
      peaks.push(p);
  return { peaks, evaluations };
}
