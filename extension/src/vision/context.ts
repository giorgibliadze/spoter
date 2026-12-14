import type { Player, Point } from "~/types";
/** Descriptive single-frame geometry, never an independent target vote. */
export function sceneContext(player: Player): string {
  const get = (name: string) => player.landmarks?.find((l) => l.name === name);
  const angle = (a: Point, b: Point) =>
    ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toFixed(1);
  const mid = (a: Point, b: Point) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const ls = get("shoulder-left"),
    rs = get("shoulder-right"),
    lh = get("hip-left"),
    rh = get("hip-right"),
    chin = get("chin");
  const parts: string[] = [];
  if (ls && rs) {
    const neck = mid(ls, rs);
    parts.push(`კისრის პროექცია: ${angle(neck, player.origin)}°`);
    if (lh && rh)
      parts.push(`ტორსის ღერძის პროექცია: ${angle(mid(lh, rh), neck)}°`);
  }
  if (chin)
    parts.push(`ნიკაპის პროექცია თვალიდან: ${angle(player.origin, chin)}°`);
  for (const side of ["left", "right"]) {
    const elbow = get("elbow-" + side),
      wrist = get("wrist-" + side);
    if (elbow && wrist)
      parts.push(
        `${side === "left" ? "მარცხენა" : "მარჯვენა"} წინამხარი: ${angle(elbow, wrist)}°`,
      );
  }
  return parts.join("; ");
}
