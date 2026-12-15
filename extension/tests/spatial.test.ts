import { describe, it, expect } from "vitest";
import "fake-indexeddb/auto";
import { automaticPrediction } from "~/prediction/automatic";
import { inspectPixels } from "~/prediction/spatial/forensics";
import { bodyEvidence } from "~/prediction/spatial/engine";
import {
  evaluateSnapshot,
  learnCalibration,
  summarizeFeedback,
} from "~/prediction/spatial/feedback";
import {
  saveBlind,
  recordReveal,
  listFeedback,
} from "~/prediction/spatial/store";
import type { BlindSnapshot } from "~/prediction/spatial/types";
import type { Player } from "~/types";
const size = { width: 1000, height: 800 };
const player = (id: string, x: number, dx: number): Player => ({
  id,
  name: id,
  color: "#fff",
  source: "ai",
  origin: { x, y: 500 },
  target: { x: x + dx, y: 100 },
  poseDirection: { x: dx, y: -400 },
  enabled: true,
  weight: 0.18,
  uncertainty: 40,
  detectionMethod: "fixture",
  landmarkQuality: 0.9,
  landmarks: [
    { name: "nose", x, y: 500 },
    { name: "shoulder-left", x: x - 70, y: 600, visibility: 0.99 },
    { name: "shoulder-right", x: x + 70, y: 600, visibility: 0.99 },
    { name: "elbow-left", x: x - 40, y: 520, visibility: 0.99 },
    { name: "elbow-right", x: x + 40, y: 520, visibility: 0.99 },
    { name: "wrist-left", x: 450, y: 450, visibility: 0.99 },
    { name: "wrist-right", x: 500, y: 450, visibility: 0.99 },
    { name: "hip-left", x: x - 50, y: 700, visibility: 0.99 },
    { name: "hip-right", x: x + 50, y: 700, visibility: 0.99 },
    { name: "knee-left", x: x - 50, y: 740, visibility: 0.99 },
    { name: "ankle-left", x: x - 60, y: 790, visibility: 0.99 },
  ],
});
const snap = (hash = "test-hash"): BlindSnapshot => ({
  id: hash + ":1",
  hash,
  manual: false,
  at: "2026-01-01T00:00:00.000Z",
  size,
  final: { x: 500, y: 400 },
  alternatives: [{ x: 490, y: 410 }],
  players: [],
});
describe("actual spatial evidence, no ground truth input", () => {
  it("changes a gaze-only intersection when independent wrist/body evidence contradicts it", () => {
    const r = automaticPrediction(
      [player("a", 350, 150), player("b", 650, -150)],
      size,
      100,
      true,
    ).prediction;
    expect(r.spatial?.maps.some((m) => m.name.startsWith("hands:"))).toBe(true);
    expect(r.spatial?.familyReliability).toHaveProperty("interaction");
    expect(r.spatial?.legacy?.y).toBeLessThan(150);
    expect(r.center!.y).toBeGreaterThan(200);
    expect(r.result?.method).toBe("spatial");
    expect(
      r.spatial?.candidates.some((c) => c.method === "legacy-attention"),
    ).toBe(true);
  });
  it("does not fabricate hands, 3D rotation or a center without visible evidence", () => {
    const r = automaticPrediction([], size, 100, true).prediction;
    expect(r.center).toBeNull();
    const p = player("a", 350, 150);
    p.landmarks = [];
    const e = bodyEvidence([p], size);
    expect(e.maps).toEqual([]);
    expect(e.features[0].measured).toEqual({});
    expect(e.features[0].unavailable).toContain("finger orientation");
  });
  it("uses reliable landmark visibility and finite coordinates", () => {
    const p = player("a", 350, 150);
    p.landmarks = p.landmarks?.map((l) => ({ ...l, visibility: 0.1 }));
    expect(bodyEvidence([p], size).maps).toEqual([]);
  });
  it("retains manual geometry exactly despite automatic scene evidence", () => {
    const a = { ...player("a", 350, 150), source: "manual" as const },
      b = { ...player("b", 650, -150), source: "manual" as const };
    const r = automaticPrediction([a, b], size, 100, true).prediction;
    expect(r.center).toEqual({ x: 500, y: 100 });
    expect(r.result?.method).toBe("manual");
  });
  it("rejects a uniform image and repetitive natural texture as forensic proof", () => {
    const pixels = new Uint8ClampedArray(128 * 128 * 4).fill(120);
    const flat = inspectPixels(pixels, 128, 128, 16);
    expect(flat.reliability).toBe(0);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const i = (y * 128 + x) * 4,
          v = x % 8 < 4 === y % 8 < 4 ? 160 : 60;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
        pixels[i + 3] = 255;
      }
    expect(inspectPixels(pixels, 128, 128, 16).reliability).toBe(0);
  });
  it("measures a synthetic noise/blur discontinuity without claiming an inpainting model", () => {
    const pixels = new Uint8ClampedArray(256 * 256 * 4);
    let seed = 7;
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const i = (y * 256 + x) * 4,
          v =
            x >= 112 && x < 144 && y >= 112 && y < 144 ? 128 : 80 + (seed % 96);
        pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
        pixels[i + 3] = 255;
      }
    const f = inspectPixels(pixels, 256, 256, 16);
    expect(Math.max(...f.values)).toBeGreaterThan(0);
    expect(f.notes.join(" ")).toContain("No trained inpainting");
  });
});
describe("blind feedback and independent calibration", () => {
  it("computes signed per-method and best-candidate errors only after reveal", () => {
    const f = evaluateSnapshot(
      snap(),
      { x: 490, y: 410 },
      "2026-01-01T00:00:01Z",
    );
    expect(f.errors.final.dx).toBe(10);
    expect(f.errors.final.dy).toBe(-10);
    expect(f.closest).toBe("alternative-1");
    expect(() =>
      evaluateSnapshot(snap(), { x: 1, y: 2 }, "2025-01-01"),
    ).toThrow();
    expect(() =>
      evaluateSnapshot(snap(), { x: NaN, y: 2 }, "2026-01-02"),
    ).toThrow();
  });
  it("counts duplicated photos once, reports signed biases, leaves small samples uncalibrated", () => {
    const f = evaluateSnapshot(snap(), { x: 490, y: 410 }, "2026-01-02");
    expect(summarizeFeedback([f, f]).images).toBe(1);
    expect(summarizeFeedback([f]).directional).toEqual({
      left: 0,
      right: 1,
      high: 1,
      low: 0,
    });
    expect(learnCalibration(Array(100).fill(f), "other")).toBeUndefined();
  });
  it("persists a genuine pre-reveal snapshot and freezes it across repeat imports", async () => {
    const s = snap("persistent-test");
    await saveBlind(s);
    await recordReveal(s.hash, { x: 490, y: 410 }, "2026-01-02");
    await saveBlind({ ...s, at: "2026-01-03", final: { x: 1, y: 2 } });
    await recordReveal(s.hash, { x: 1, y: 1 }, "2026-01-04");
    const f = (await listFeedback()).find((r) => r.snapshot.hash === s.hash)!;
    expect(f.snapshot.final).toEqual(s.final);
    expect(f.actual).toEqual({ x: 490, y: 410 });
  });
  it("rejects post-reveal snapshots rather than silently treating them as blind", async () => {
    await saveBlind({ ...snap("future"), at: "2026-01-03" });
    await expect(
      recordReveal("future", { x: 10, y: 10 }, "2026-01-02"),
    ).rejects.toThrow();
  });
});

it("learns ranking weights only with disjoint sufficient training/validation hashes and excludes the active image", () => {
  const rows = Array.from({ length: 64 }, (_, i) => {
    const s = snap("independent-" + i.toString(16).padStart(2, "0"));
    s.final = { x: 100, y: 100 };
    s.spatial = {
      version: 1,
      grid: 1,
      familyReliability: { attention: 1, interaction: 1 },
      maps: [],
      features: [],
      legacy: s.final,
      selected: "combined",
      limitations: [],
      candidates: [
        {
          method: "attention",
          point: { x: 100, y: 100 },
          score: 0.6,
          support: { attention: 1, interaction: 0.2 },
        },
        {
          method: "interaction",
          point: { x: 500, y: 400 },
          score: 0.55,
          support: { attention: 0.3, interaction: 0.8 },
        },
      ],
    };
    return evaluateSnapshot(s, { x: 500, y: 400 }, "2026-01-02");
  });
  const excluded = rows[0].snapshot.hash,
    profile = learnCalibration(rows, excluded);
  expect(profile).toBeDefined();
  expect(profile!.calibratedError).toBeLessThan(profile!.baselineError);
  expect(profile!.trainingHashes).not.toContain(excluded);
  expect(profile!.validationHashes).not.toContain(excluded);
  expect(
    profile!.trainingHashes.every(
      (h) => !profile!.validationHashes.includes(h),
    ),
  ).toBe(true);
  expect(
    learnCalibration(
      rows.map((r) => ({ ...r, actual: { x: 100, y: 100 } })),
      excluded,
    ),
  ).toBeUndefined();
});
