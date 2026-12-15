import type { Point } from "~/types";
import type { Matrix, Correspondence } from "./types";
export const identity: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function transform(h: Matrix, p: Point): Point | null {
  const z = h[6] * p.x + h[7] * p.y + h[8];
  if (!Number.isFinite(z) || Math.abs(z) < 1e-10) return null;
  const q = {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / z,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / z,
  };
  return Number.isFinite(q.x) && Number.isFinite(q.y) ? q : null;
}
export function multiply(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 9 }, (_, i) =>
    [0, 1, 2].reduce(
      (s, k) => s + a[Math.floor(i / 3) * 3 + k] * b[k * 3 + (i % 3)],
      0,
    ),
  ) as Matrix;
}
export function inverse(a: Matrix): Matrix | null {
  const [a0, b, c, d, e, f, g, h, i] = a,
    det = a0 * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a0 * i - c * g,
    c * d - a0 * f,
    d * h - e * g,
    b * g - a0 * h,
    a0 * e - b * d,
  ].map((v) => v / det) as Matrix;
}
function solve(rows: number[][], values: number[]) {
  const n = rows[0].length,
    a = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) =>
        rows.reduce((s, r, k) => s + r[i] * (j === n ? values[k] : r[j]), 0),
      ),
    );
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++)
      if (Math.abs(a[j][i]) > Math.abs(a[best][i])) best = j;
    [a[i], a[best]] = [a[best], a[i]];
    if (Math.abs(a[i][i]) < 1e-10)
      throw new Error("შესაბამისი წერტილები დეგენერირებულია");
    const d = a[i][i];
    for (let k = i; k <= n; k++) a[i][k] /= d;
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const f = a[j][i];
        for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k];
      }
  }
  return a.map((row) => row[n]);
}
function normalization(points: Point[]): Matrix {
  const x = points.reduce((s, p) => s + p.x, 0) / points.length,
    y = points.reduce((s, p) => s + p.y, 0) / points.length;
  const mean =
    points.reduce((s, p) => s + Math.hypot(p.x - x, p.y - y), 0) /
    points.length;
  if (mean < 1e-8) throw new Error("წერტილები ემთხვევა");
  const s = Math.SQRT2 / mean;
  return [s, 0, -s * x, 0, s, -s * y, 0, 0, 1];
}
export function fitTransform(
  pairs: Correspondence[],
  mode: "similarity" | "affine" | "homography",
): Matrix {
  const required = mode === "similarity" ? 2 : mode === "affine" ? 3 : 4;
  if (pairs.length < required)
    throw new Error(`საჭიროა მინიმუმ ${required} შესაბამისობა`);
  if (
    pairs.some((p) =>
      [p.game.x, p.game.y, p.candidate.x, p.candidate.y].some(
        (v) => !Number.isFinite(v),
      ),
    )
  )
    throw new Error("არავალიდური წერტილი");
  const ns = normalization(pairs.map((p) => p.candidate)),
    nd = normalization(pairs.map((p) => p.game)),
    rows: number[][] = [],
    values: number[] = [];
  for (const pair of pairs) {
    const { x, y } = transform(ns, pair.candidate)!,
      q = transform(nd, pair.game)!;
    if (mode === "similarity") {
      rows.push([x, -y, 1, 0], [y, x, 0, 1]);
      values.push(q.x, q.y);
    } else if (mode === "affine") {
      rows.push([x, y, 1, 0, 0, 0], [0, 0, 0, x, y, 1]);
      values.push(q.x, q.y);
    } else {
      rows.push(
        [x, y, 1, 0, 0, 0, -q.x * x, -q.x * y],
        [0, 0, 0, x, y, 1, -q.y * x, -q.y * y],
      );
      values.push(q.x, q.y);
    }
  }
  const v = solve(rows, values),
    h: Matrix =
      mode === "similarity"
        ? [v[0], -v[1], v[2], v[1], v[0], v[3], 0, 0, 1]
        : mode === "affine"
          ? ([...v, 0, 0, 1] as Matrix)
          : ([...v, 1] as Matrix);
  const result = multiply(inverse(nd)!, multiply(h, ns)),
    scale = result[8];
  if (Math.abs(scale) < 1e-10) throw new Error("არასტაბილური გარდაქმნა");
  return result.map((v) => v / scale) as Matrix;
}
export function manualRegistration(
  pairs: Correspondence[],
  mode: "similarity" | "affine" | "homography",
) {
  const count = mode === "similarity" ? 2 : mode === "affine" ? 3 : 4;
  let selected = pairs;
  if (pairs.length > count) {
    let best: Correspondence[] = [];
    for (let k = 0; k < Math.min(250, pairs.length * 20); k++) {
      const sample: Correspondence[] = [];
      for (let j = 0; j < count; j++) {
        const p = pairs[(k * (j * 2 + 1) + j * j) % pairs.length];
        if (!sample.includes(p)) sample.push(p);
      }
      if (sample.length < count) continue;
      try {
        const h = fitTransform(sample, mode),
          group = pairs.filter((p) => {
            const q = transform(h, p.candidate);
            return q && Math.hypot(q.x - p.game.x, q.y - p.game.y) <= 4;
          });
        if (group.length > best.length) best = group;
      } catch {}
    }
    if (best.length >= count) selected = best;
  }
  const matrix = fitTransform(selected, mode),
    errors = selected
      .map((p) => {
        const q = transform(matrix, p.candidate)!;
        return Math.hypot(q.x - p.game.x, q.y - p.game.y);
      })
      .sort((a, b) => a - b);
  return {
    matrix,
    medianError: errors[Math.floor(errors.length / 2)],
    inliers: selected.length,
    matches: pairs.length,
  };
}
