import type { Player } from "@/types";
import type { BlindResult, ModuleId, ModuleResult } from "./types";
import { predict } from "@/lib/prediction";
export function blindModules(
  players: Player[],
  size: { width: number; height: number },
): BlindResult {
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
  const solve = (id: ModuleId, rays: Player[]): ModuleResult => {
    const result = predict(rays, size, 5000, true);
    return {
      id,
      center: result.center,
      candidates: result.alternatives,
      observations: rays.filter((p) => p.enabled).length,
      reason: result.center
        ? "მიახლოებითი გეომეტრიული შეფასება"
        : "მიმართულებები არასაკმარისი, არასანდო ან გეომეტრიულად არავალიდურია",
    };
  };
  const g = solve("gaze", gaze),
    h = solve("head", head);
  const chosen = g.center ? g : h;
  return {
    modelVersion: "mediapipe-0.10.32-blind-v1",
    players,
    modules: [
      g,
      h,
      {
        id: "body",
        center: null,
        candidates: [],
        observations: players.filter((p) => p.posture).length,
        reason:
          "პოზა აღმოჩენილია, მაგრამ ბურთის ცენტრის დამოუკიდებელ საზომს არ იძლევა",
      },
      {
        id: "hands",
        center: null,
        candidates: [],
        observations: players.filter((p) =>
          p.landmarks?.some((l) => l.name.startsWith("wrist")),
        ).length,
        reason: "ხელის პოზიციიდან ბურთზე მიმართული სანდო სხივი არ დასტურდება",
      },
      {
        id: "forensics",
        center: null,
        candidates: [],
        observations: 0,
        reason: "გამოსახულების კვალის ვალიდირებული მოდული არ არის დანერგილი",
      },
      {
        ...chosen,
        id: "combined",
        reason: chosen.center
          ? g.center
            ? "მზერის მოდული"
            : "თავის ორიენტაციის სუსტი ევრისტიკა — მზერის გაზომვა არ არის"
          : "ბრმა პროგნოზი ვერ გამოითვლება; საჭიროა ხელით ანალიზი",
      },
    ],
  };
}
