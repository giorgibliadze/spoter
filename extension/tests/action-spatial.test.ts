import { it, expect, describe } from "vitest";
import { automaticPrediction } from "~/prediction/automatic";
import { PlayerActionAnalyzer } from "~/prediction/spatial/PlayerActionAnalyzer";
import { JumpPhaseEstimator } from "~/prediction/spatial/JumpPhaseEstimator";
import { buildActionScene } from "~/prediction/spatial/scene";
import { measurePlayer } from "~/prediction/spatial/measurements";
import { searchPhotograph } from "~/prediction/spatial/search";
import { similarFingerprint } from "~/prediction/spatial/duplicates";
import {
  learnCalibration,
  evaluateSnapshot,
  summarizeFeedback,
} from "~/prediction/spatial/feedback";
import type { Player } from "~/types";
const size = { width: 800, height: 600 };
const body = (id = "a", shift = 0): Player => ({
  id,
  name: id,
  color: "#fff",
  source: "ai",
  origin: { x: 350 + shift, y: 200 },
  target: { x: 350 + shift, y: 100 },
  enabled: false,
  gazeValid: false,
  weight: 0.18,
  uncertainty: 40,
  detectionMethod: "fixture",
  landmarkQuality: 0.8,
  landmarks: [
    { name: "nose", x: 350 + shift, y: 200 },
    { name: "shoulder-left", x: 300 + shift, y: 280 },
    { name: "shoulder-right", x: 400 + shift, y: 280 },
    { name: "elbow-left", x: 280 + shift, y: 230 },
    { name: "elbow-right", x: 420 + shift, y: 230 },
    { name: "wrist-left", x: 320 + shift, y: 170 },
    { name: "wrist-right", x: 390 + shift, y: 170 },
    { name: "hip-left", x: 310 + shift, y: 430 },
    { name: "hip-right", x: 390 + shift, y: 430 },
    { name: "knee-left", x: 270 + shift, y: 480 },
    { name: "knee-right", x: 440 + shift, y: 470 },
    { name: "ankle-left", x: 330 + shift, y: 560 },
    { name: "ankle-right", x: 390 + shift, y: 555 },
  ].map((l) => ({ ...l, visibility: 0.95 })),
});
const prediction = (players: Player[]) =>
  automaticPrediction(players, size, 100, true).prediction;
describe("intersection-free production prediction", () => {
  it("uses body evidence when no face/gaze/head direction exists", () => {
    const p = body();
    p.poseDirection = undefined;
    const r = prediction([p]);
    expect(r.spatial?.legacy).toBeNull();
    expect(r.center).not.toBeNull();
    expect(r.result?.status).toBe("approximate");
    expect(r.result?.validGazes).toBe(0);
    expect(r.spatial?.search?.coarseStep).toBe(8);
    expect(r.spatial?.search?.refineStep).toBe(2);
  });
  it("supports parallel gaze directions without demanding an intersection", () => {
    const a = body(),
      b = body("b", 100);
    for (const p of [a, b]) {
      p.gazeValid = true;
      p.target = { x: p.origin.x, y: p.origin.y - 100 };
    }
    const r = prediction([a, b]);
    expect(r.spatial?.legacy).toBeNull();
    expect(r.center).not.toBeNull();
  });
  it("supports diverging gazes and preserves distinct alternatives", () => {
    const a = body(),
      b = body("b", 180);
    a.gazeValid = b.gazeValid = true;
    a.target = { x: 50, y: 50 };
    b.target = { x: 750, y: 50 };
    const r = prediction([a, b]);
    expect(r.center).not.toBeNull();
    expect(r.alternatives.length).toBeGreaterThan(0);
    for (const p of r.alternatives)
      expect(Math.hypot(p.x - r.center!.x, p.y - r.center!.y)).toBeGreaterThan(
        Math.hypot(size.width, size.height) * 0.05,
      );
  });
  it("supports one profile face, no eyes and no lower body as a broad attention hypothesis", () => {
    const p = body();
    p.landmarks = [];
    p.faceBox = { x: 320, y: 160, width: 50, height: 60 };
    p.poseDirection = { x: 1, y: -0.3 };
    const r = prediction([p]);
    expect(r.center).not.toBeNull();
    expect(r.radius).toBeGreaterThan(100);
    expect(r.result?.status).toBe("approximate");
  });
  it("missing legs do not get fabricated or prevent upper-body inference", () => {
    const p = body();
    p.landmarks = p.landmarks?.filter((l) => !/^knee|^ankle|^hip/.test(l.name));
    const r = prediction([p]);
    expect(r.center).not.toBeNull();
    const m = r.spatial!.actionScene!.players[0].measurements;
    expect(m.values["knee-left"]).toBeUndefined();
    expect(m.points["ankle-left"]).toBeUndefined();
  });
  it("missing hands do not get inferred from elbows", () => {
    const p = body();
    p.landmarks = p.landmarks?.filter((l) => !l.name.startsWith("wrist"));
    const r = prediction([p]);
    expect(r.center).not.toBeNull();
    expect(
      r.spatial!.actionScene!.layers.find((l) => l.name === "hands")?.available,
    ).toBe(false);
  });
  it("empty observations stay unavailable and never create a default center", () => {
    const p = body();
    p.landmarks = [];
    p.origin = { x: NaN, y: NaN };
    p.poseDirection = undefined;
    expect(prediction([p]).center).toBeNull();
    expect(prediction([]).center).toBeNull();
  });
});
describe("measured pose versus uncertain movement", () => {
  it("does not invent cropped foot/hand landmarks even when MediaPipe extrapolates them", () => {
    const p = body();
    p.landmarks!.push(
      { name: "foot-left", x: 300, y: 650, visibility: 0.99 },
      { name: "index-left", x: Infinity, y: 10, visibility: 0.99 },
    );
    const m = measurePlayer(p, size);
    expect(m.points["foot-left"]).toBeUndefined();
    expect(m.values["ankle-left"]).toBeUndefined();
    expect(m.values["wristDirection-left"]).toBeUndefined();
  });
  it("normalizes dimensions across identical rescaled poses", () => {
    const p = body(),
      a = measurePlayer(p, size);
    const q = {
      ...p,
      origin: { x: p.origin.x * 2, y: p.origin.y * 2 },
      landmarks: p.landmarks!.map((l) => ({ ...l, x: l.x * 2, y: l.y * 2 })),
    };
    const b = measurePlayer(q, { width: 1600, height: 1200 });
    expect(b.values["handHeight-left"]).toBeCloseTo(
      a.values["handHeight-left"],
    );
    expect(b.values["knee-left"]).toBeCloseTo(a.values["knee-left"]);
    expect(b.values.torsoLength).toBeCloseTo(a.values.torsoLength * 2);
  });
  it("keeps pre-jump and landing competing, and never declares ground contact or apex from a static frame", () => {
    const a = new PlayerActionAnalyzer().analyze(body(), size);
    const j = new JumpPhaseEstimator().estimate(a.measurements);
    expect(j.groundContact).toBe("unobserved");
    expect(j.hypotheses.some((h) => h.state === "pre-jump")).toBe(true);
    expect(j.hypotheses.some((h) => h.state === "landing")).toBe(true);
    expect(j.hypotheses.some((h) => h.state === "unknown")).toBe(true);
    expect(j.quality).toBeLessThanOrEqual(0.5);
  });
  it("separates future contact and current movement layers and keeps conflicting scenarios", () => {
    const scene = buildActionScene([body()], size),
      contact = scene.layers.find((l) => l.name === "contact-zones")!;
    expect(contact.target).toBe("anticipated");
    expect(
      scene.layers.filter((l) => l.name.startsWith("movement:") && l.available)
        .length,
    ).toBe(4);
    expect(
      scene.layers.find((l) => l.name === "movement:descending")!.kernels[0]
        .center.y,
    ).not.toBe(contact.kernels[0].center.y);
  });
  it("weights active players differently from observers rather than by visible face size", () => {
    const active = body(),
      observer = body("b", 160);
    observer.landmarks = observer.landmarks!.filter(
      (l) => !/^wrist|^elbow/.test(l.name),
    );
    observer.faceBox = { x: 100, y: 100, width: 200, height: 200 };
    const scene = buildActionScene([active, observer], size);
    expect(scene.players[0].influence).toBeGreaterThan(
      scene.players[1].influence,
    );
  });
  it("searches the full image and refines an off-player subpixel optimum, not just seed intersections", () => {
    const target = { x: 713.25, y: 84.5 };
    const r = searchPhotograph(size, (p) =>
      Math.exp(-((p.x - target.x) ** 2 + (p.y - target.y) ** 2) / 100),
    );
    expect(r.peaks[0].point.x).toBeCloseTo(target.x);
    expect(r.peaks[0].point.y).toBeCloseTo(target.y);
    expect(r.evaluations).toBeGreaterThan((size.width * size.height) / 64);
  });
  it("groups near-duplicate fingerprints and does not use an old pipeline calibration", () => {
    expect(similarFingerprint("0123456789abcdef", "0123456789abcdee")).toBe(
      true,
    );
    expect(similarFingerprint("0123456789abcdef", "fedcba9876543210")).toBe(
      false,
    );
    const r = automaticPrediction([body()], size, 100, true, undefined, {
      version: 1,
      pipeline: "old",
      excludedHash: "x",
      trainingHashes: [],
      validationHashes: [],
      weights: { attention: 100 },
      baselineError: 1,
      calibratedError: 0,
    });
    expect(r.prediction.spatial?.calibration).toBeUndefined();
  });
  it("summarizes action/phase/proximity errors only after a genuine reveal", () => {
    const r = prediction([body()]),
      s = {
        id: "x",
        hash: "hash",
        manual: false,
        at: "2026-01-01",
        size,
        final: r.center!,
        alternatives: r.alternatives,
        spatial: r.spatial,
        players: [],
      };
    const f = evaluateSnapshot(s, { x: 500, y: 250 }, "2026-01-02"),
      summary = summarizeFeedback([f, f]);
    expect(summary.images).toBe(1);
    expect(summary.groups["action:reaching-up"].images).toBe(1);
    expect(summary.groups["jump:unknown"]).toBeDefined();
    expect(summary.groups["proximity:unknown"]).toBeDefined();
    expect(
      learnCalibration(Array(50).fill(f), "different", "action-v2"),
    ).toBeUndefined();
  });
});
