import type { Player, Point } from "~/types";
const unit = (p: Point) => {
  const n = Math.hypot(p.x, p.y);
  return Number.isFinite(n) && n > 1e-3 ? { x: p.x / n, y: p.y / n } : null;
};
/** Projected ear-to-nose orientation, only when visible head geometry supports it.
 * Shoulders/arms alone never manufacture an eye gaze or an independent voter. */
export function landmarkHeadDirection(player: Player): Point | null {
  const get = (name: string) =>
    player.landmarks?.find(
      (p) =>
        p.name === name &&
        (p.visibility ?? 1) >= 0.5 &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.y),
    );
  const left = get("ear-left"),
    right = get("ear-right"),
    nose = get("nose") ?? player.origin;
  if (!left || !right || !nose) return null;
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  const d = {
    x: nose.x - (left.x + right.x) / 2,
    y: nose.y - (left.y + right.y) / 2,
  };
  if (span < 4 || Math.hypot(d.x, d.y) < Math.max(2, span * 0.08)) return null;
  return unit(d);
}
/** A bounded contextual modifier of the same person's head observation.
 * Correlated body landmarks do not count toward the two-observer requirement. */
export function bodySupport(player: Player, candidate: Point): number {
  const get = (name: string) =>
    player.landmarks?.find(
      (p) => p.name === name && (p.visibility ?? 1) >= 0.5,
    );
  const ls = get("shoulder-left"),
    rs = get("shoulder-right");
  const cues: Point[] = [];
  if (ls && rs) {
    const neck = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    const head = get("nose") ?? player.origin;
    cues.push({ x: head.x - neck.x, y: head.y - neck.y });
  }
  const chin = get("chin");
  if (chin)
    cues.push({ x: player.origin.x - chin.x, y: player.origin.y - chin.y });
  for (const side of ["left", "right"]) {
    const elbow = get(`elbow-${side}`),
      wrist = get(`wrist-${side}`);
    if (elbow && wrist && ls && rs && wrist.y < Math.min(ls.y, rs.y))
      cues.push({ x: wrist.x - elbow.x, y: wrist.y - elbow.y });
  }
  const d = unit({
    x: candidate.x - player.origin.x,
    y: candidate.y - player.origin.y,
  });
  const normalized = cues.map(unit).filter((p): p is Point => p !== null);
  if (!d || !normalized.length) return 1;
  return (
    0.9 +
    (0.1 *
      normalized.reduce((n, c) => n + Math.max(0, d.x * c.x + d.y * c.y), 0)) /
      normalized.length
  );
}
