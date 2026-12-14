import { it, expect } from "vitest";
import { measureEye, compareEyeRuns } from "~/vision/eyes";
import {
  fuseGazeMaps,
  headRequests,
  validateMaps,
  mapPoint,
} from "~/prediction/gaze-map";
import { automaticPrediction } from "~/prediction/automatic";
import type { Point, Player } from "~/types";
const points = () => {
  const p = new Array(478).fill(null).map(() => ({ x: 0, y: 0 }));
  for (const [i, x, y] of [
    [33, 10, 20],
    [133, 30, 20],
    [159, 20, 17],
    [145, 20, 23],
    [468, 21, 20],
    [469, 19, 20],
    [470, 21, 18],
    [471, 23, 20],
    [472, 21, 22],
    [362, 40, 20],
    [263, 44, 20],
    [386, 42, 19.8],
    [374, 42, 20.2],
    [473, 42, 20],
    [474, 41.5, 20],
    [475, 42, 19.5],
    [476, 42.5, 20],
    [477, 42, 20.5],
  ])
    p[i] = { x, y };
  return p;
};
it("measures each eye independently without inventing a gaze angle", () => {
  const p = points(),
    left = measureEye(p, "left"),
    right = measureEye(p, "right");
  expect(left.usable).toBe(true);
  expect(left.u).toBeCloseTo(0.05);
  expect(left.v).toBeCloseTo(0);
  expect(right.usable).toBe(false);
  expect(right.reasons.join(" ")).toContain("მცირეა");
  expect(left).not.toHaveProperty("direction");
});
it("normalizes iris displacement in a roll-corrected eye basis", () => {
  const p = points(),
    r = p.map(({ x, y }) => ({ x: 100 - y, y: x }));
  expect(measureEye(r, "left").u).toBeCloseTo(measureEye(p, "left").u!);
});
it("reports absent iris and collapsed eye geometry precisely", () => {
  const p = points();
  p.length = 468;
  expect(measureEye(p, "left").reasons[0]).toContain("აკლია");
  const q = points();
  q[133] = q[33];
  expect(measureEye(q, "left").reasons[0]).toContain("ემთხვევა");
});
it("rejects unstable repeated iris geometry and a single unverified run", () => {
  const eye = measureEye(points(), "left");
  expect(compareEyeRuns([eye])?.usable).toBe(false);
  expect(
    compareEyeRuns([
      eye,
      { ...eye, u: 0.5 },
      { ...eye, u: -0.5 },
    ])?.reasons.join(" "),
  ).toContain("არასტაბილურია");
});
const size = { width: 1600, height: 1066 };
const player = (id: string): Player => ({
  id,
  name: id,
  origin: { x: 100, y: 700 },
  target: { x: 500, y: 200 },
  enabled: false,
  weight: 0.18,
  uncertainty: 40,
  source: "ai",
  color: "#22d3ee",
  faceBox: { x: 80, y: 670, width: 50, height: 65 },
  detectionMethod: "test",
  poseDirection: { x: 1, y: -1 },
});
const heat = (x: number, y: number) =>
  Array.from({ length: 4096 }, (_, i) =>
    Math.exp(-(((i % 64) - x) ** 2 + (Math.floor(i / 64) - y) ** 2) / 4),
  );
const model = "gazelle_dinov2_vitb14_inout";
it("fuses original-scene maps without using head rays twice", () => {
  const p = [player("a"), player("b")],
    base = automaticPrediction(p, size, 100, true);
  const result = fuseGazeMaps(
    base,
    p.map((p) => ({ id: p.id, heatmap: heat(30, 20), inFrame: 0.9, model })),
    size,
  );
  expect(result.source).toBe("model");
  expect(result.prediction.center).toEqual(mapPoint(heat(30, 20), size));
  expect(result.players.every((p) => !p.gazeValid)).toBe(true);
  expect(result.prediction.attemptedSamples).toBe(0);
  expect(result.prediction.reliability).toBe("low");
});
it("does not assume separated attention maps refer to a shared ball", () => {
  const p = [player("a"), player("b")],
    base = automaticPrediction(p, size, 100, true);
  const result = fuseGazeMaps(
    base,
    [
      { id: "a", heatmap: heat(5, 5), inFrame: 0.9, model },
      { id: "b", heatmap: heat(55, 55), inFrame: 0.9, model },
    ],
    size,
  );
  expect(result.prediction.center).toBeNull();
  expect(result.serviceNote).toContain("არ ემთხვევა");
});
it("excludes out-of-frame attention and rejects nonfinite/mismatched service maps", () => {
  const p = [player("a"), player("b")],
    base = automaticPrediction(p, size, 100, true);
  expect(
    fuseGazeMaps(
      base,
      p.map((p) => ({ id: p.id, heatmap: heat(30, 20), inFrame: 0.1, model })),
      size,
    ).prediction.center,
  ).toBeNull();
  expect(() =>
    validateMaps(
      {
        grid: 64,
        players: [{ id: "evil", heatmap: heat(3, 3), inFrame: 1, model }],
      },
      ["a"],
    ),
  ).toThrow();
  const bad = heat(3, 3);
  bad[2] = NaN;
  expect(() =>
    validateMaps(
      { grid: 64, players: [{ id: "a", heatmap: bad, inFrame: 1, model }] },
      ["a"],
    ),
  ).toThrow();
});
it("head requests contain only IDs and normalized image regions", () => {
  const result = headRequests([player("a")], size)[0];
  expect(Object.keys(result).sort()).toEqual(["box", "id"]);
  expect(result.box.every((v) => v >= 0 && v <= 1)).toBe(true);
});
