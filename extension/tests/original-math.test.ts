import { it, expect } from "vitest";
import {
  fitTransform,
  manualRegistration,
  inverse,
  multiply,
  transform,
  identity,
} from "~/original-image/homography";
import { transferCenter } from "~/original-image/coordinateMapping";
import { combinedPrediction } from "~/original-image/predictionFusion";
import {
  publicImageUrl,
  searchProviders,
} from "~/original-image/searchProviders";
import type { Matrix, Correspondence, Candidate } from "~/original-image/types";
const point = { x: 734.25, y: 318.75 },
  size = { width: 1600, height: 1066 };
const pairs = (h: Matrix): Correspondence[] =>
  [
    { x: 10, y: 20 },
    { x: 900, y: 15 },
    { x: 850, y: 600 },
    { x: 20, y: 650 },
    { x: 450, y: 300 },
    { x: 750, y: 450 },
  ].map((candidate) => ({ candidate, game: transform(h, candidate)! }));
it("preserves projective floating-point precision and inverse mappings", () => {
  const h: Matrix = [1.2, 0.04, 25, -0.02, 0.9, 71, 0.00003, -0.00002, 1];
  const p = transform(inverse(h)!, transform(h, point)!)!;
  expect(p.x).toBeCloseTo(point.x, 9);
  expect(p.y).toBeCloseTo(point.y, 9);
  const product = multiply(h, inverse(h)!);
  product.forEach((v, i) => expect(v).toBeCloseTo(identity[i], 9));
});
it("fits two-point similarity and three-point affine without scaling by DOM size", () => {
  for (const [mode, h, count] of [
    ["similarity", [1.1, -0.2, 80, 0.2, 1.1, 40, 0, 0, 1], 2],
    ["affine", [1.3, 0.15, 55, -0.03, 0.7, 61, 0, 0, 1], 3],
  ] as const) {
    const p = pairs([...h] as Matrix).slice(0, count),
      fit = fitTransform(p, mode),
      actual = transform([...h] as Matrix, point)!,
      found = transform(fit, point)!;
    expect(found.x).toBeCloseTo(actual.x, 7);
    expect(found.y).toBeCloseTo(actual.y, 7);
  }
});
it("fits cropped/mirrored/projective coordinates from four+ correspondences", () => {
  for (const h of [
    [1, 0, 210, 0, 1, 120, 0, 0, 1],
    [-1, 0, 1599, 0, 1, 0, 0, 0, 1],
    [1.1, 0.03, 35, -0.04, 0.92, 70, 0.00004, -0.00002, 1],
  ] as Matrix[]) {
    const fit = fitTransform(pairs(h), "homography"),
      a = transform(fit, point)!,
      b = transform(h, point)!;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
  }
});
it("rejects coincident/collinear points and horizon/nonfinite/out-of-bounds centers", () => {
  expect(() =>
    fitTransform(
      [
        { candidate: { x: 1, y: 1 }, game: { x: 2, y: 2 } },
        { candidate: { x: 1, y: 1 }, game: { x: 3, y: 3 } },
      ],
      "similarity",
    ),
  ).toThrow();
  expect(() =>
    transferCenter([1, 0, 0, 0, 1, 0, 0, 0, 0], point, size),
  ).toThrow();
  expect(() => transferCenter(identity, { x: Infinity, y: 2 }, size)).toThrow();
  expect(() => transferCenter(identity, { x: 1600, y: 2 }, size)).toThrow();
});
it("rejects correspondence outliers without fitting known answers", () => {
  const h: Matrix = [1.1, 0.03, 35, -0.04, 0.92, 70, 0.00004, -0.00002, 1],
    p = pairs(h);
  p.push({ candidate: { x: 350, y: 350 }, game: { x: 1200, y: 10 } });
  const fit = manualRegistration(p, "homography"),
    a = transform(fit.matrix, point)!,
    b = transform(h, point)!;
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1);
  expect(fit.inliers).toBe(6);
});
it("never averages AI with a weak or unconfirmed original", () => {
  const ai = { x: 400, y: 500 },
    other = { x: 700, y: 250 };
  const candidate = {
    registration: { verified: false },
    selectedBall: { confirmed: true, gameCenter: other },
  } as Candidate;
  expect(combinedPrediction(ai, candidate).center).toEqual(ai);
  candidate.registration!.verified = true;
  candidate.selectedBall!.confirmed = false;
  expect(combinedPrediction(ai, candidate).center).toEqual(ai);
  candidate.selectedBall!.confirmed = true;
  expect(combinedPrediction(ai, candidate).center).toEqual(other);
});
it("only offers manual providers and secure public-URL candidates", () => {
  expect(
    searchProviders.every(
      (p) => p.mode === "manual" && p.url.startsWith("https://"),
    ),
  ).toBe(true);
  expect(publicImageUrl("javascript:alert(1)")).toBeNull();
  expect(publicImageUrl("https://user:password@example.org/a.jpg")).toBeNull();
  expect(publicImageUrl("https://example.org/photo.webp")).not.toBeNull();
});

it("propagates local geometric and source-click uncertainty without claiming confidence", async () => {
  const { coordinateUncertainty } =
    await import("~/original-image/coordinateMapping");
  const value = coordinateUncertainty(
    [2, 0, 0, 0, 2, 0, 0, 0, 1],
    { x: 10, y: 20 },
    1,
    0.5,
  )!;
  expect(value).toBeCloseTo(Math.sqrt(3));
});
it("validates untrusted numeric registration contracts", async () => {
  const { validateRegistration } =
    await import("~/original-image/featureMatching");
  expect(() =>
    validateRegistration({ verified: true, method: "SIFT", reason: "ok" }),
  ).toThrow();
  expect(() =>
    validateRegistration({
      verified: false,
      method: "SIFT",
      reason: "bad",
      matrix: [1, 0, 0, 0, NaN, 0, 0, 0, 1],
    }),
  ).toThrow();
  expect(
    validateRegistration({
      verified: false,
      method: "SIFT",
      reason: "no match",
    }).verified,
  ).toBe(false);
});
