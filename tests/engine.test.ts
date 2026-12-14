import { describe, it, expect } from "vitest";
import {
  changeAngle,
  fitView,
  inside,
  moveControl,
  rayIntersection,
  toImage,
  toScreen,
  zoomAt,
} from "@/lib/geometry";
import { predict, solve, weightedIntersection } from "@/lib/prediction";
import { bias, errorMetrics, statistics } from "@/lib/calibration";
import type { Player, PracticeRecord } from "@/types";
const size = { width: 1600, height: 1066 };
const ray = (
  id: string,
  x: number,
  y: number,
  tx: number,
  ty: number,
  weight = 1,
): Player => ({
  id,
  name: id,
  color: "#22d3ee",
  origin: { x, y },
  target: { x: tx, y: ty },
  enabled: true,
  weight,
  uncertainty: 3,
  source: "manual",
});
const pair = [ray("a", 200, 800, 800, 200), ray("b", 1400, 800, 800, 200)];
describe("original-image coordinate transforms", () => {
  it("round trips through zoom and pan", () => {
    const v = { x: -303, y: 90, scale: 2.75 },
      p = { x: 1599, y: 1065 };
    expect(toImage(toScreen(p, v), v)).toEqual(p);
  });
  it("keeps image anchor fixed on zoom", () => {
    const v = fitView(size, { width: 900, height: 600 }),
      anchor = { x: 400, y: 200 },
      p = toImage(anchor, v);
    expect(toImage(anchor, zoomAt(v, anchor, 3)).x).toBeCloseTo(p.x);
    expect(toImage(anchor, zoomAt(v, anchor, 3)).y).toBeCloseTo(p.y);
  });
  it("preserves aspect ratio when viewport resizes", () => {
    for (const viewport of [
      { width: 900, height: 600 },
      { width: 400, height: 800 },
    ]) {
      const v = fitView(size, viewport);
      const p = { x: 1400.5, y: 1000 };
      expect(toImage(toScreen(p, v), v).x).toBeCloseTo(p.x);
      expect((size.width * v.scale) / (size.height * v.scale)).toBeCloseTo(
        1600 / 1066,
      );
    }
  });
  it("uses half-open pixel boundaries", () => {
    expect(inside({ x: 1600, y: 10 }, size)).toBe(false);
    expect(inside({ x: 1599.99, y: 1065.99 }, size)).toBe(true);
  });
});
describe("directional intersections", () => {
  it("intersects two forward rays", () => {
    expect(rayIntersection(...(pair as [Player, Player]))).toEqual({
      x: 800,
      y: 200,
    });
  });
  it("solves a weighted intersection", () => {
    const result = weightedIntersection(pair);
    expect(result?.x).toBeCloseTo(800);
    expect(result?.y).toBeCloseTo(200);
  });
  it("weights noisy observations", () => {
    const extra = ray("c", 100, 400, 800, 350, 0.001);
    const c = weightedIntersection([...pair, extra])!;
    expect(Math.hypot(c.x - 800, c.y - 200)).toBeLessThan(1);
  });
  it("rejects parallel and near-parallel rays", () => {
    expect(
      solve([ray("a", 0, 0, 100, 100), ray("b", 20, 0, 120, 100)], size).reason,
    ).toBe("parallel");
    expect(
      solve([ray("a", 0, 0, 100, 100), ray("b", 20, 0, 120, 100.001)], size)
        .reason,
    ).toBe("parallel");
  });
  it("rejects backward intersection", () => {
    expect(
      solve(
        pair.map((p) => ({
          ...p,
          target: {
            x: p.origin.x * 2 - p.target.x,
            y: p.origin.y * 2 - p.target.y,
          },
        })),
        size,
      ).reason,
    ).toBe("behind");
  });
  it("rejects an outside intersection", () => {
    expect(
      solve([ray("a", 0, 100, 100, 100), ray("b", 100, 200, 1700, 100)], size)
        .reason,
    ).toBe("outside");
  });
  it("requires two usable enabled rays", () => {
    expect(solve([pair[0], { ...pair[1], enabled: false }], size).reason).toBe(
      "few",
    );
    expect(
      solve([pair[0], { ...pair[1], weight: NaN }], size).center,
    ).toBeNull();
  });
  it("rejects a strong geometric outlier", () => {
    const third = ray("c", 800, 1000, 800, 200),
      bad = ray("outlier", 100, 50, 200, 50, 0.5);
    const result = solve([...pair, third, bad], size);
    expect(result.center?.x).toBeCloseTo(800);
    expect(result.center?.y).toBeCloseTo(200);
    expect(result.rejected).toContain("outlier");
  });
  it("recalculates after manual control editing", () => {
    const edited = moveControl(pair[1], "target", { x: 800, y: 400 });
    expect(solve([pair[0], edited], size).center?.y).not.toBeCloseTo(200);
    expect(pair[1].target.y).toBe(200);
  });
  it("keeps the origin fixed when changing angle", () => {
    const changed = changeAngle(pair[0], -90);
    expect(changed.origin).toEqual(pair[0].origin);
    expect(changed.target.x).toBeCloseTo(pair[0].origin.x);
  });
  it("samples angular uncertainty around the calculated intersection", () => {
    let seed = 42;
    const rng = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return (seed + 0.5) / 4294967296;
    };
    const p = predict(pair, size, 5000, true, rng);
    expect(p.center?.x).toBeCloseTo(800);
    expect(p.radius).toBeGreaterThan(0);
    expect(p.validSamples).toBeGreaterThan(4000);
    expect(p.heatmap.reduce((a, b) => a + b, 0)).toBe(p.validSamples);
    expect(p.attemptedSamples).toBe(5000);
  });
});
describe("practice measurement", () => {
  it("calculates pixel and diagonal-normalized error", () => {
    const m = errorMetrics(
      { x: 30, y: 40 },
      { x: 0, y: 0 },
      { width: 300, height: 400 },
    );
    expect(m.error).toBe(50);
    expect(m.normalizedError).toBe(0.1);
  });
  it("learns bias from calibration only", () => {
    const r = {
      split: "calibration",
      rawPredicted: { x: 20, y: 30 },
      actual: { x: 10, y: 10 },
      dimensions: { width: 100, height: 100 },
    } as PracticeRecord;
    expect(
      bias(
        [r, { ...r, split: "evaluation", rawPredicted: { x: 1000, y: 1000 } }],
        { width: 200, height: 200 },
      ),
    ).toEqual({ x: 20, y: 40 });
  });
  it("computes mean, median, bias, and threshold count", () => {
    expect(
      statistics(
        [
          { error: 10, dx: 2, dy: 3 },
          { error: 30, dx: 4, dy: 5 },
        ] as PracticeRecord[],
        20,
      ),
    ).toEqual({ count: 2, mean: 20, median: 20, dx: 3, dy: 4, within: 1 });
  });
});
