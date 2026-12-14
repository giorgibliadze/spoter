import type { Landmark, Player, Point } from "@/types";
import { distance } from "@/lib/geometry";
const mid = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
export function faceEstimate(
  landmarks: Landmark[],
  faceWidth: number,
): Pick<
  Player,
  | "origin"
  | "target"
  | "uncertainty"
  | "weight"
  | "quality"
  | "yaw"
  | "pitch"
  | "roll"
  | "enabled"
> {
  const get = (name: string) => landmarks.find((p) => p.name === name)!;
  const lo = get("eye-left-outer"),
    li = get("eye-left-inner"),
    ri = get("eye-right-inner"),
    ro = get("eye-right-outer"),
    nose = get("nose");
  const left = mid(lo, li),
    right = mid(ri, ro),
    origin = mid(left, right);
  const eyeSpan = Math.max(1, distance(left, right));
  const roll = (Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI;
  const yaw = Math.max(-80, Math.min(80, ((nose.x - origin.x) / eyeSpan) * 90));
  const pitch = Math.max(
    -70,
    Math.min(70, ((nose.y - origin.y) / eyeSpan - 0.45) * 90),
  );
  const il = get("iris-left"),
    ir = get("iris-right");
  const irisVisible =
    !!il &&
    !!ir &&
    faceWidth >= 80 &&
    distance(lo, li) >= 12 &&
    distance(ri, ro) >= 12;
  const dx = irisVisible
    ? ((il.x - left.x) / Math.max(1, distance(lo, li)) +
        (ir.x - right.x) / Math.max(1, distance(ri, ro))) /
      2
    : 0;
  const dy = irisVisible ? (il.y - left.y + (ir.y - right.y)) / eyeSpan : 0;
  // Iris displacement is an uncalibrated 2-D cue, never equivalent to head pose or a measured 3-D gaze.
  const meaningful = irisVisible && Math.hypot(dx, dy) > 0.045;
  const v = meaningful ? { x: dx, y: dy } : { x: yaw / 90, y: pitch / 90 };
  const len = Math.hypot(v.x, v.y);
  const dir = len > 0.02 ? { x: v.x / len, y: v.y / len } : { x: 0, y: -1 };
  return {
    origin,
    target: { x: origin.x + dir.x * 180, y: origin.y + dir.y * 180 },
    yaw,
    pitch,
    roll,
    uncertainty: meaningful ? 22 : 40,
    weight: meaningful ? Math.min(0.55, faceWidth / 400) : 0.15,
    enabled: false,
    quality: meaningful
      ? "ირისის მიახლოებითი მიმართულება; გადაამოწმეთ"
      : "მზერა არასანდოა — მონიშნეთ მიმართულება ხელით",
  };
}
