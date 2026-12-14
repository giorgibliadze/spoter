import type { Point } from "~/types";
/** MediaPipe MatrixData is column-major; canonical +Z points out of the face.
 * Metric camera +Y is up. Convert to image coordinates (+Y down) once here.
 * This is a head orientation estimate, never a measurement of eye gaze. */
export function matrixPose(m: number[], mirrored = false, rotation = 0) {
  if (m.length !== 16 || m.some((v) => !Number.isFinite(v))) return null;
  const n = Math.hypot(m[8], m[9], m[10]);
  if (n < 1e-6) return null;
  let x = m[8] / n,
    y = -m[9] / n;
  const z = m[10] / n;
  // Undo preprocessing rotation, then reflection, in screen coordinates.
  const c = Math.cos(-rotation),
    s = Math.sin(-rotation);
  [x, y] = [c * x - s * y, s * x + c * y];
  if (mirrored) x = -x;
  const projected = Math.hypot(x, y);
  const direction: Point | undefined =
    projected > 0.12 ? { x: x / projected, y: y / projected } : undefined;
  return {
    yaw: (Math.atan2(x, z) * 180) / Math.PI,
    pitch: (Math.atan2(-y, Math.hypot(x, z)) * 180) / Math.PI,
    roll:
      (((Math.atan2(-m[1], m[0]) - rotation) * 180) / Math.PI) *
      (mirrored ? -1 : 1),
    direction,
  };
}
export function inverseCropPoint(
  p: Point,
  box: { x: number; y: number; width: number; height: number },
  mirrored = false,
  rotation = 0,
): Point {
  const x = p.x - 0.5,
    y = p.y - 0.5,
    c = Math.cos(-rotation),
    s = Math.sin(-rotation);
  let u = c * x - s * y;
  const v = s * x + c * y;
  if (mirrored) u = -u;
  return {
    x: box.x + (u + 0.5) * box.width,
    y: box.y + (v + 0.5) * box.height,
  };
}
export function overlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  const area =
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return area / Math.max(1, a.width * a.height + b.width * b.height - area);
}
