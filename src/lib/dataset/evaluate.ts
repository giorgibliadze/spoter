import type {
  Asset,
  BlindRun,
  Calibration,
  DatasetSession,
  ModuleId,
} from "./types";
import { errorMetrics } from "@/lib/calibration";
import { inside } from "@/lib/geometry";
export const moduleNames: Record<ModuleId, string> = {
  gaze: "თვალის მზერა",
  head: "თავის ორიენტაცია",
  body: "სხეულის პოზა",
  hands: "ხელის მიმართულება",
  forensics: "გამოსახულების კვალი",
  combined: "კომბინირებული შეფასება",
};
export function evaluateRun(
  run: BlindRun | undefined,
  session: DatasetSession,
) {
  if (
    !run ||
    !run.eligible ||
    run.completedAt > (session.firstExposedAt ?? session.importedAt) ||
    !session.actual ||
    !session.size ||
    session.conflict
  )
    return null;
  return run.modules.map((module) => {
    const metric = module.center
      ? errorMetrics(module.center, session.actual!, session.size!)
      : null;
    const candidates = module.center
      ? [module.center, ...module.candidates]
      : [];
    const ranks = candidates
      .map((p, index) => ({
        rank: index + 1,
        error: Math.hypot(p.x - session.actual!.x, p.y - session.actual!.y),
      }))
      .sort((a, b) => a.error - b.error);
    return {
      ...module,
      metric,
      bestRank: ranks[0]?.rank ?? null,
      bestError: ranks[0]?.error ?? null,
    };
  });
}
export function calibrationProposal(
  photos: Asset[],
  rows: DatasetSession[],
  predictions: BlindRun[],
  previous: Calibration[],
): Omit<Calibration, "id" | "date"> {
  const usedEvaluation = new Set(previous.flatMap((c) => c.evaluationHashes));
  const usedGroups = new Set(previous.flatMap((c) => c.groups));
  const eligible = photos.flatMap((asset) => {
    if (
      photos.some(
        (other) =>
          other.hash !== asset.hash &&
          other.identifiers.some((id) => asset.identifiers.includes(id)),
      )
    )
      return [];
    const labels = rows.filter(
      (s) => s.imageHash === asset.hash && !s.conflict && s.actual && s.size,
    );
    const run = predictions.find(
      (r) => r.imageHash === asset.hash && r.eligible,
    );
    const center = run?.modules.find((m) => m.id === "combined")?.center;
    if (
      !labels.length ||
      !center ||
      run!.completedAt > (labels[0].firstExposedAt ?? labels[0].importedAt)
    )
      return [];
    return [{ asset, session: labels[0], center }];
  });
  // A matching asset identifier is grouped as the same photograph even if re-encoded bytes differ.
  const grouping = new Map<string, typeof eligible>();
  for (const row of eligible) {
    const key = row.asset.identifiers[0] ?? row.asset.hash;
    grouping.set(key, [...(grouping.get(key) ?? []), row]);
  }
  const unique = [...grouping.values()].filter((g) => g.length === 1).flat();
  const training = unique.filter(
    (r) =>
      r.asset.split === "training" &&
      !r.asset.identifiers.some((id) => usedGroups.has(id)),
  );
  const evaluation = unique.filter(
    (r) =>
      r.asset.split === "evaluation" &&
      !usedEvaluation.has(r.asset.hash) &&
      !r.asset.identifiers.some((id) => usedGroups.has(id)),
  );
  if (training.length < 20 || evaluation.length < 10)
    throw new Error(
      `საჭიროა მინიმუმ 20 დამოუკიდებელი სასწავლო და 10 ახალი შეფასების ფოტო ვალიდური ბრმა პროგნოზით. ახლა: ${training.length} / ${evaluation.length}.`,
    );
  const bias = {
    x:
      training.reduce(
        (sum, r) =>
          sum + (r.center.x - r.session.actual!.x) / r.asset.size.width,
        0,
      ) / training.length,
    y:
      training.reduce(
        (sum, r) =>
          sum + (r.center.y - r.session.actual!.y) / r.asset.size.height,
        0,
      ) / training.length,
  };
  let before = 0,
    after = 0,
    valid = true;
  for (const row of evaluation) {
    const corrected = {
      x: row.center.x - bias.x * row.asset.size.width,
      y: row.center.y - bias.y * row.asset.size.height,
    };
    valid &&= inside(corrected, row.asset.size);
    before += errorMetrics(
      row.center,
      row.session.actual!,
      row.asset.size,
    ).normalizedError;
    after += errorMetrics(
      corrected,
      row.session.actual!,
      row.asset.size,
    ).normalizedError;
  }
  before /= evaluation.length;
  after /= evaluation.length;
  const accepted = valid && after < before;
  return {
    trainingHashes: training.map((r) => r.asset.hash),
    evaluationHashes: evaluation.map((r) => r.asset.hash),
    groups: [...training, ...evaluation].flatMap((r) =>
      r.asset.identifiers.length ? r.asset.identifiers : [r.asset.hash],
    ),
    bias,
    before,
    after,
    accepted,
    reason: accepted
      ? "დამოუკიდებელ შეფასებაზე საშუალო შეცდომა შემცირდა."
      : "კორექცია არ მიიღება: შეფასება არ გაუმჯობესდა ან ცენტრი საზღვრებს გასცდა.",
  };
}
