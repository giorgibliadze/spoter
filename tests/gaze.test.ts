import { describe, it, expect } from "vitest";
import { faceEstimate } from "@/lib/gaze-estimation";
import type { Landmark } from "@/types";
const landmarks: Landmark[] = [
  { name: "eye-left-outer", x: 100, y: 100 },
  { name: "eye-left-inner", x: 140, y: 100 },
  { name: "eye-right-inner", x: 180, y: 100 },
  { name: "eye-right-outer", x: 220, y: 100 },
  { name: "nose", x: 160, y: 135 },
  { name: "iris-left", x: 128, y: 100 },
  { name: "iris-right", x: 208, y: 100 },
];
describe("honest and editable facial cues", () => {
  it("starts every automatic gaze excluded pending human review", () => {
    const e = faceEstimate(landmarks, 200);
    expect(e.enabled).toBe(false);
    expect(e.origin).toEqual({ x: 160, y: 100 });
    expect(e.weight).toBeLessThanOrEqual(0.55);
  });
  it("labels insufficient face resolution as unreliable", () => {
    const e = faceEstimate(landmarks, 30);
    expect(e.quality).toContain("არასანდოა");
    expect(e.uncertainty).toBe(40);
  });
  it("recalculates direction when iris control points are edited without changing head pose", () => {
    const a = faceEstimate(landmarks, 200);
    const edited = landmarks.map((p) =>
      p.name.startsWith("iris") ? { ...p, x: p.x - 16 } : p,
    );
    const b = faceEstimate(edited, 200);
    expect(a.target.x).toBeGreaterThan(a.origin.x);
    expect(b.target.x).toBeLessThan(b.origin.x);
    expect(a.yaw).toBe(b.yaw);
    expect(a.pitch).toBe(b.pitch);
  });
});
