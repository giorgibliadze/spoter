import type { Player, Point, Size } from "~/types";
import type { Measurements } from "./action-types";
export const separation = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
export const slope = (a: Point, b: Point) =>
  (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
function joint(a: Point, b: Point, c: Point) {
  const d = separation(a, b) * separation(c, b);
  return d > 1e-6
    ? (Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / d,
          ),
        ),
      ) *
        180) /
        Math.PI
    : null;
}
/** Only visible in-frame observations; MediaPipe may extrapolate cropped feet outside the image. */
export function measurePlayer(p: Player, size: Size): Measurements {
  const points: Record<string, Point> = {},
    values: Record<string, number> = {},
    unavailable: string[] = [];
  for (const l of p.landmarks ?? [])
    if (
      (l.visibility ?? 1) >= 0.5 &&
      Number.isFinite(l.x) &&
      Number.isFinite(l.y) &&
      l.x >= 0 &&
      l.y >= 0 &&
      l.x < size.width &&
      l.y < size.height
    )
      points[l.name] = { x: l.x, y: l.y };
  const pair = (a: string, b: string) =>
    points[a] && points[b] ? midpoint(points[a], points[b]) : null;
  const shoulders = pair("shoulder-left", "shoulder-right"),
    hips = pair("hip-left", "hip-right");
  if (shoulders) points.shoulders = shoulders;
  if (hips) points.hips = hips;
  let scale: number | null = null;
  if (shoulders) {
    const width = separation(points["shoulder-left"], points["shoulder-right"]);
    if (width > 4) {
      values.shoulderWidth = width;
      scale = width;
    }
    values.shoulderSlope = slope(
      points["shoulder-left"],
      points["shoulder-right"],
    );
  }
  if (hips) values.hipSlope = slope(points["hip-left"], points["hip-right"]);
  if (hips && shoulders) {
    values.torsoLength = separation(hips, shoulders);
    values.spineAngle = slope(hips, shoulders);
    values.torsoLean =
      (Math.atan2(shoulders.x - hips.x, hips.y - shoulders.y) * 180) / Math.PI;
    values.shoulderHipScreenRotation = values.shoulderSlope - values.hipSlope;
    points.massProxy = midpoint(hips, shoulders);
    if (!scale && values.torsoLength > 4) scale = values.torsoLength;
  }
  if (
    !scale &&
    p.faceBox &&
    p.faceBox.width > 4 &&
    Number.isFinite(p.faceBox.width)
  ) {
    scale = p.faceBox.width;
    values.headWidth = p.faceBox.width;
  }
  const head =
    points.nose ??
    (Number.isFinite(p.origin.x) &&
    Number.isFinite(p.origin.y) &&
    p.origin.x >= 0 &&
    p.origin.x < size.width &&
    p.origin.y >= 0 &&
    p.origin.y < size.height
      ? p.origin
      : null);
  if (head) points.head = head;
  if (head && shoulders) {
    values.neckExtension = separation(head, shoulders);
    values.neckInclination = slope(shoulders, head);
  }
  if (points.chin && head) values.chinInclination = slope(head, points.chin);
  for (const k of ["pitch", "yaw", "roll"] as const)
    if (Number.isFinite(p[k])) values[k] = p[k]!;
  for (const side of ["left", "right"]) {
    const s = points["shoulder-" + side],
      e = points["elbow-" + side],
      w = points["wrist-" + side],
      h = points["hip-" + side],
      k = points["knee-" + side],
      a = points["ankle-" + side],
      foot = points["foot-" + side],
      heel = points["heel-" + side],
      index = points["index-" + side];
    const angle = (
      name: string,
      a: Point | undefined,
      b: Point | undefined,
      c: Point | undefined,
    ) => {
      if (a && b && c) {
        const v = joint(a, b, c);
        if (v !== null) values[name + "-" + side] = v;
      } else unavailable.push(name + "-" + side);
    };
    angle("elbow", s, e, w);
    angle("knee", h, k, a);
    angle("hip", s, h, k);
    angle("ankle", k, a, foot);
    if (s && e && w) {
      const length = separation(s, e) + separation(e, w);
      if (length > 1)
        values["armExtension-" + side] = separation(s, w) / length;
      values["forearmSlope-" + side] = slope(e, w);
    }
    if (w && index && separation(w, index) > 1)
      values["wristDirection-" + side] = slope(w, index);
    else unavailable.push("wristDirection-" + side);
    if (w && shoulders && scale)
      values["handHeight-" + side] = (shoulders.y - w.y) / scale;
    if (s && shoulders && head && scale)
      values["shoulderElevation-" + side] = (head.y - s.y) / scale;
    if (heel && foot && scale)
      values["heelRise-" + side] = (foot.y - heel.y) / scale; // Screen position, never ground contact.
  }
  if (points["wrist-left"] && points["wrist-right"] && scale)
    values.handSeparation =
      separation(points["wrist-left"], points["wrist-right"]) / scale;
  if (points["ankle-left"] && points["ankle-right"] && scale) {
    values.footSeparation =
      separation(points["ankle-left"], points["ankle-right"]) / scale;
    values.footHeightAsymmetry =
      (points["ankle-left"].y - points["ankle-right"].y) / scale;
    if (points.massProxy)
      values.balanceOffset =
        (points.massProxy.x -
          midpoint(points["ankle-left"], points["ankle-right"]).x) /
        scale;
  }
  if (values["knee-left"] !== undefined && values["knee-right"] !== undefined)
    values.kneeAsymmetry = Math.abs(values["knee-left"] - values["knee-right"]);
  if (scale) {
    values.bodyScale = scale;
    if (values.neckExtension !== undefined)
      values.normalizedNeckExtension = values.neckExtension / scale;
  }
  const names = [
    "shoulder-left",
    "shoulder-right",
    "elbow-left",
    "elbow-right",
    "wrist-left",
    "wrist-right",
    "hip-left",
    "hip-right",
    "knee-left",
    "knee-right",
    "ankle-left",
    "ankle-right",
  ];
  for (const name of names) if (!points[name]) unavailable.push(name);
  unavailable.push(
    "true-3D-lean",
    "ground-contact",
    "palm-open-closed",
    "true-mass-center",
    "velocity",
  );
  return {
    points,
    values,
    scale,
    quality: names.filter((n) => points[n]).length / names.length,
    unavailable,
  };
}
