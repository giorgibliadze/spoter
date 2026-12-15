import type { Point } from "~/types";
import type { Candidate } from "./types";
export function combinedPrediction(ai: Point | null, candidate?: Candidate) {
  const ball = candidate?.selectedBall,
    registration = candidate?.registration;
  if (registration?.verified && ball?.confirmed && ball.gameCenter)
    return { center: ball.gameCenter, source: "verified-original" as const };
  return { center: ai, source: "ai" as const };
}
