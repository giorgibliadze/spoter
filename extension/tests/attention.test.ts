import { it, expect } from "vitest";
import { attentionPrediction, angularSupport } from "~/prediction/attention";
import { inverseCropPoint, matrixPose, overlap } from "~/vision/pose";
import type { Player } from "~/types";
const size = { width: 1600, height: 1066 };
const ray = (
  id: string,
  x: number,
  y: number,
  tx: number,
  ty: number,
): Player => ({
  id,
  name: id,
  origin: { x, y },
  target: { x: tx, y: ty },
  weight: 1,
  uncertainty: 8,
  enabled: true,
  source: "manual",
  color: "#fff",
});
it("angular support rejects behind and zero distance, and is scale invariant", () => {
  const p = ray("a", 100, 100, 200, 100);
  expect(angularSupport(p, { x: 300, y: 100 })).toBe(1);
  expect(angularSupport(p, { x: 0, y: 100 })).toBe(0);
  expect(angularSupport(p, p.origin)).toBe(0);
  expect(angularSupport(p, { x: 200, y: 110 })).toBeCloseTo(
    angularSupport(p, { x: 1100, y: 200 }),
  );
});
it("refines a non-grid shared target with three independent rays", () => {
  const p = { x: 713.21, y: 349.73 };
  const r = [
    ray("a", 100, 800, p.x, p.y),
    ray("b", 1400, 700, p.x, p.y),
    ray("c", 900, 80, p.x, p.y),
  ];
  const result = attentionPrediction(r, size, 100, false);
  expect(result.center?.x).toBeCloseTo(p.x, 2);
  expect(result.center?.y).toBeCloseTo(p.y, 2);
  expect(result.heatmap).toHaveLength(4096);
  expect(result.radius).toBeGreaterThan(0);
});
it("does not locate a center on a parallel evidence ridge", () => {
  const r = attentionPrediction(
    [ray("a", 200, 800, 400, 600), ray("b", 400, 800, 600, 600)],
    size,
    100,
  );
  expect(r.center).toBeNull();
  expect(r.reason).toBe("parallel");
});
it("rejects invalid observations and a lone valid ray", () => {
  const a = ray("a", 10, 20, 200, 300),
    b = ray("b", Infinity, 20, 300, 10),
    c = ray("c", 400, 300, NaN, 10);
  expect(attentionPrediction([a, b, c], size, 100).center).toBeNull();
});
it("restores mirrored and rotated crop coordinates", () => {
  const box = { x: 100, y: 200, width: 80, height: 80 };
  expect(inverseCropPoint({ x: 0.75, y: 0.25 }, box, true)).toEqual({
    x: 120,
    y: 220,
  });
  const p = inverseCropPoint({ x: 0.75, y: 0.5 }, box, false, Math.PI / 2);
  expect(p.x).toBeCloseTo(140);
  expect(p.y).toBeCloseTo(220);
  expect(overlap(box, box)).toBe(1);
});
it("projects 3D normals with explicit screen axis signs and reflection", () => {
  const a = Math.PI / 4,
    m = [
      Math.cos(a),
      0,
      -Math.sin(a),
      0,
      0,
      1,
      0,
      0,
      Math.sin(a),
      0,
      Math.cos(a),
      0,
      0,
      0,
      0,
      1,
    ];
  expect(matrixPose(m)?.direction?.x).toBeCloseTo(1);
  expect(matrixPose(m, true)?.direction?.x).toBeCloseTo(-1);
  const up = [
    1,
    0,
    0,
    0,
    0,
    Math.cos(a),
    -Math.sin(a),
    0,
    0,
    Math.sin(a),
    Math.cos(a),
    0,
    0,
    0,
    0,
    1,
  ];
  expect(matrixPose(up)?.direction?.y).toBeCloseTo(-1);
  expect(matrixPose(new Array(16).fill(0))).toBeNull();
  expect(matrixPose([NaN])).toBeNull();
});
it("weak contradictory observations cannot outweigh two agreeing rays", () => {
  const a = ray("a", 100, 800, 800, 200),
    b = ray("b", 1400, 800, 800, 200),
    c = ray("c", 800, 900, 800, 1000);
  c.weight = 0.01;
  const result = attentionPrediction([a, b, c], size, 100, true);
  expect(result.center?.x).toBeCloseTo(800, 1);
  expect(result.center?.y).toBeCloseTo(200, 1);
  expect(result.rejected).toContain("c");
});
it("searches directional evidence when the exact intersection is outside and flags the boundary", () => {
  const a = ray("a", 960, 788, 850, 646),
    b = ray("b", 761, 678, 606, 587);
  a.uncertainty = b.uncertainty = 40;
  a.weight = b.weight = 0.18;
  const result = attentionPrediction([a, b], size, 100);
  expect(result.center).not.toBeNull();
  expect(result.center!.x).toBeGreaterThanOrEqual(0);
  expect(angularSupport(a, result.center!)).toBeGreaterThan(Math.exp(-2));
  expect(angularSupport(b, result.center!)).toBeGreaterThan(Math.exp(-2));
  expect(result.heatmap).toHaveLength(4096);
  expect(result.reason).toBe("outside");
});
