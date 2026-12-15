import { it, expect, vi, afterEach } from "vitest";
import { automaticPrediction } from "~/prediction/automatic";
import {
  describePrediction,
  requireAnalysisResult,
  validCoordinate,
} from "~/prediction/result";
import { landmarkHeadDirection } from "~/prediction/evidence";
import { AnalysisDiagnostics, withTimeout } from "~/utils/diagnostics";
import type { Player } from "~/types";
const size = { width: 1600, height: 1066 };
const ray = (id: string, x: number, dx: number): Player => ({
  id,
  name: id,
  color: "#fff",
  origin: { x, y: 800 },
  target: { x: x + dx, y: 400 },
  enabled: true,
  source: "manual",
  weight: 0.8,
  uncertainty: 8,
});
const a = () => ray("a", 400, 400),
  b = () => ray("b", 1200, -400);
afterEach(() => vi.useRealTimers());
it("solves the supplied isolated geometry at (800,400) with original pixels", () => {
  const result = automaticPrediction([a(), b()], size, 100, true).prediction;
  expect(result.center?.x).toBeCloseTo(800, 6);
  expect(result.center?.y).toBeCloseTo(400, 6);
  expect(result.result?.method).toBe("manual");
  expect(result.result?.status).toBe("success");
});
it("two valid face head poses work when no iris or eye gaze exists", () => {
  const players = [a(), b()].map((p) => ({
    ...p,
    enabled: false,
    source: "ai" as const,
    gazeValid: false,
    detectionMethod: "fixture",
    faceBox: { x: p.origin.x, y: 760, width: 30, height: 40 },
    poseDirection: { x: p.target.x - p.origin.x, y: p.target.y - p.origin.y },
  }));
  const result = automaticPrediction(players, size, 100, true).prediction;
  expect(result.center).toEqual({ x: 800, y: 400 });
  expect(result.result).toMatchObject({
    status: "approximate",
    method: "head_pose",
    detectedFaces: 2,
    validGazes: 0,
    validHeadPoses: 2,
    reliability: "low",
  });
});
it("combines one verified gaze and another person's head orientation", () => {
  const left = { ...a(), source: "ai" as const, gazeValid: true };
  const right = {
    ...b(),
    source: "ai" as const,
    detectionMethod: "fixture",
    poseDirection: { x: -1, y: -1 },
    gazeValid: false,
  };
  const result = automaticPrediction([left, right], size, 100, true).prediction;
  expect(result.center).toEqual({ x: 800, y: 400 });
  expect(result.result).toMatchObject({
    status: "approximate",
    method: "hybrid",
    validGazes: 1,
    validHeadPoses: 1,
  });
});
it("uses multiple genuine gaze directions without requiring head pose", () => {
  const result = automaticPrediction(
    [a(), b()].map((p) => ({ ...p, source: "ai", gazeValid: true })),
    size,
    100,
    true,
  ).prediction;
  expect(result.center).toEqual({ x: 800, y: 400 });
  expect(result.result?.method).toBe("eye_gaze");
});
it("rejects parallel or absent directions without a default image center", () => {
  const right = { ...b(), target: { x: 1600, y: 400 } };
  expect(
    automaticPrediction([a(), right], size, 100, true).prediction.result
      ?.status,
  ).toBe("insufficient_data");
  expect(automaticPrediction([], size, 100, true).prediction.center).toBeNull();
  expect(
    automaticPrediction([{ ...a(), target: a().origin }], size, 100, true)
      .prediction.center,
  ).toBeNull();
});
it("nonfinite observations do not poison the valid pair and zero coordinates are valid", () => {
  expect(validCoordinate({ x: 0, y: 0 }, size)).toBe(true);
  expect(validCoordinate({ x: NaN, y: 0 }, size)).toBe(false);
  const result = automaticPrediction(
    [a(), b(), { ...a(), id: "bad", origin: { x: Infinity, y: 0 } }],
    size,
    100,
    true,
  ).prediction;
  expect(result.center).toEqual({ x: 800, y: 400 });
  const invalid = describePrediction(
    { ...result, center: { x: NaN, y: 0 } },
    [],
    size,
    "manual",
  );
  expect(invalid.center).toBeNull();
  expect(invalid.result?.status).toBe("error");
});
it("does not silently accept a missing worker result", () => {
  expect(() => requireAnalysisResult(undefined)).toThrow();
  expect(() => requireAnalysisResult({} as never)).toThrow();
});
it("honors explicitly disabled directions and does not invent directions from shoulders", () => {
  expect(
    automaticPrediction(
      [a(), { ...b(), directionDisabled: true }],
      size,
      100,
      true,
    ).prediction.center,
  ).toBeNull();
  expect(
    landmarkHeadDirection({
      ...a(),
      landmarks: [
        { name: "shoulder-left", x: 300, y: 900 },
        { name: "shoulder-right", x: 500, y: 900 },
      ],
    }),
  ).toBeNull();
});
it("bounds unresolved async phases and still accepts a successful retry", async () => {
  vi.useFakeTimers();
  const stuck = withTimeout(new Promise<void>(() => {}), 100, "timeout");
  const check = expect(stuck).rejects.toThrow("timeout");
  await vi.advanceTimersByTimeAsync(101);
  await check;
  await expect(
    withTimeout(Promise.resolve("ready"), 100, "timeout"),
  ).resolves.toBe("ready");
});
it("diagnostic reports exclude image data, HTML, URLs, credentials and local paths", () => {
  const log = new AnalysisDiagnostics();
  log.start();
  log.log("test", {
    html: "secret answer",
    token: "secret",
    image: "pixels",
    message: "https://example.com/private /Users/name/private.ts",
    status: "error",
  });
  const report = log.report();
  expect(report).not.toContain("secret");
  expect(report).not.toContain("pixels");
  expect(report).not.toContain("example.com");
  expect(report).not.toContain("/Users/");
  expect(report).toContain("error");
});
