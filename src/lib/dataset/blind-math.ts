import { automaticRays } from "@/lib/gaze-estimation/rays";
import type { Player } from "@/types";
import type { BlindResult, ModuleId, ModuleResult } from "./types";
import { predict } from "@/lib/prediction";
export function blindModules(
  players: Player[],
  size: { width: number; height: number },
): BlindResult {
  const { gaze, head } = automaticRays(players);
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
