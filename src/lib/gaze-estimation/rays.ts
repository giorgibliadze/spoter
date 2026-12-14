import type { Player } from "@/types";
/** Shared automatic evidence selection; head pose remains distinct from eye gaze. */
export function automaticRays(players: Player[]) {
  const gaze = players
    .filter(
      (p) =>
        p.source === "ai" &&
        p.weight >= 0.3 &&
        p.uncertainty <= 25 &&
        p.yaw !== undefined,
    )
    .map((p) => ({ ...p, enabled: true }));
  const head = players
    .filter((p) => p.yaw !== undefined && p.pitch !== undefined)
    .map((p) => {
      const x = p.yaw! / 90,
        y = p.pitch! / 90,
        len = Math.hypot(x, y);
      return {
        ...p,
        enabled: len > 0.05,
        weight: 0.15,
        uncertainty: 40,
        target: {
          x: p.origin.x + (x / Math.max(len, 0.001)) * 180,
          y: p.origin.y + (y / Math.max(len, 0.001)) * 180,
        },
      };
    });
  return { gaze, head };
}
