import { similarFingerprint } from "./duplicates";
import type { Point } from "~/types";
import type {
  BlindSnapshot,
  Feedback,
  Calibration,
  Family,
  Candidate,
} from "./types";
export function evaluateSnapshot(
  snapshot: BlindSnapshot,
  actual: Point,
  revealedAt: string,
): Feedback {
  if (
    !snapshot.hash ||
    !Number.isFinite(Date.parse(snapshot.at)) ||
    !Number.isFinite(Date.parse(revealedAt)) ||
    Date.parse(snapshot.at) >= Date.parse(revealedAt)
  )
    throw new Error("Prediction was not blind");
  if (
    ![actual.x, actual.y].every(Number.isFinite) ||
    actual.x < 0 ||
    actual.y < 0 ||
    actual.x >= snapshot.size.width ||
    actual.y >= snapshot.size.height
  )
    throw new Error("Invalid reveal");
  const points: Record<string, Point> = { final: snapshot.final };
  if (snapshot.spatial?.legacy) points.legacy = snapshot.spatial.legacy;
  if (snapshot.spatial?.previous?.center)
    points.previous = snapshot.spatial.previous.center;
  snapshot.alternatives.forEach(
    (p, i) => (points["alternative-" + (i + 1)] = p),
  );
  snapshot.spatial?.candidates.forEach(
    (c, i) => (points[c.method + ":" + i] = c.point),
  );
  const diag = Math.hypot(snapshot.size.width, snapshot.size.height);
  const errors = Object.fromEntries(
    Object.entries(points).map(([name, p]) => {
      const dx = p.x - actual.x,
        dy = p.y - actual.y,
        distance = Math.hypot(dx, dy);
      return [name, { dx, dy, distance, normalized: distance / diag }];
    }),
  );
  const nearest = (points: Point[]) =>
    points.length
      ? Math.min(
          ...points.map((p) =>
            Math.hypot(p.x - snapshot.final.x, p.y - snapshot.final.y),
          ),
        )
      : null;
  return {
    snapshot,
    actual,
    revealedAt,
    errors,
    closest: Object.keys(errors).sort(
      (a, b) => errors[a].distance - errors[b].distance,
    )[0],
    faceAttraction: snapshot.players.length
      ? (nearest(snapshot.players.map((p) => p.origin))! -
          Math.min(
            ...snapshot.players.map((p) =>
              Math.hypot(p.origin.x - actual.x, p.origin.y - actual.y),
            ),
          )) /
        diag
      : null,
    gazeAttraction: snapshot.spatial?.legacy
      ? (Math.hypot(
          snapshot.final.x - snapshot.spatial.legacy.x,
          snapshot.final.y - snapshot.spatial.legacy.y,
        ) -
          Math.hypot(
            actual.x - snapshot.spatial.legacy.x,
            actual.y - snapshot.spatial.legacy.y,
          )) /
        diag
      : null,
    faceDistance: nearest(snapshot.players.map((p) => p.origin)),
    gazeDistance: snapshot.spatial?.legacy
      ? nearest([snapshot.spatial.legacy])
      : null,
  };
}
export function summarizeFeedback(rows: Feedback[]) {
  // Repeated attempts on the same photograph are NOT independent training samples.
  const unique = [...new Map(rows.map((r) => [r.snapshot.hash, r])).values()],
    n = unique.length;
  const mean = (a: number[]) =>
    a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
  return {
    images: n,
    groups: groupedErrorSummary(unique),
    meanDx: mean(unique.map((r) => r.errors.final.dx)),
    meanDy: mean(unique.map((r) => r.errors.final.dy)),
    nearFaces: mean(
      unique
        .filter((r) => r.faceDistance !== null)
        .map(
          (r) =>
            r.faceDistance! /
            Math.hypot(r.snapshot.size.width, r.snapshot.size.height),
        ),
    ),
    nearIntersection: mean(
      unique
        .filter((r) => r.gazeDistance !== null)
        .map(
          (r) =>
            r.gazeDistance! /
            Math.hypot(r.snapshot.size.width, r.snapshot.size.height),
        ),
    ),
    faceAttraction: mean(
      unique
        .filter((r) => r.faceAttraction != null)
        .map((r) => r.faceAttraction!),
    ),
    gazeAttraction: mean(
      unique
        .filter((r) => r.gazeAttraction != null)
        .map((r) => r.gazeAttraction!),
    ),
    directional: {
      left: unique.filter((r) => r.errors.final.dx < 0).length,
      right: unique.filter((r) => r.errors.final.dx > 0).length,
      high: unique.filter((r) => r.errors.final.dy < 0).length,
      low: unique.filter((r) => r.errors.final.dy > 0).length,
    },
    note: "Proximity to faces/intersection is descriptive, not proof of a bias. Current-photo answers are excluded from calibration.",
  };
}
export function candidateScore(
  c: Candidate,
  weights: Partial<Record<Family, number>>,
  reliability: Partial<Record<Family, number>>,
): number {
  let sum = 0,
    total = 0;
  for (const name of ["attention", "interaction", "forensics"] as const) {
    if (c.support[name] === undefined) continue;
    const w = (weights[name] ?? 1) * (reliability[name] ?? 0);
    sum += w * c.support[name];
    total += w;
  }
  return total ? sum / total : 0;
}
/** Train on unique hashes, select once on train, then evaluate ONCE on disjoint holdout.
 * No coordinate offsets. Reject unless the paired held-out improvement exceeds its SE. */
export function learnCalibration(
  rows: Feedback[],
  excludedHash: string,
  pipeline?: string,
): Calibration | undefined {
  const unique = [
    ...new Map(
      rows
        .filter(
          (r) =>
            r.snapshot.hash !== excludedHash &&
            (!pipeline || r.snapshot.spatial?.pipeline === pipeline) &&
            r.snapshot.spatial &&
            r.snapshot.spatial.selected !== "manual" &&
            r.snapshot.spatial.candidates.length > 1 &&
            !r.snapshot.manual,
        )
        .map((r) => [r.snapshot.hash, r]),
    ).values(),
  ].sort((a, b) => a.snapshot.hash.localeCompare(b.snapshot.hash));
  const activeFingerprint = rows.find((r) => r.snapshot.hash === excludedHash)
    ?.snapshot.spatial?.forensics?.fingerprint;
  const grouped: Feedback[] = [];
  for (const row of unique) {
    const fp = row.snapshot.spatial?.forensics?.fingerprint;
    if (similarFingerprint(fp, activeFingerprint)) continue;
    if (
      grouped.some((r) =>
        similarFingerprint(fp, r.snapshot.spatial?.forensics?.fingerprint),
      )
    )
      continue;
    grouped.push(row);
  }
  const train = grouped.filter(
      (r) => parseInt(r.snapshot.hash.slice(-2), 16) % 4 !== 0,
    ),
    validation = grouped.filter(
      (r) => parseInt(r.snapshot.hash.slice(-2), 16) % 4 === 0,
    );
  if (train.length < 24 || validation.length < 8) return undefined;
  const error = (r: Feedback, w: Partial<Record<Family, number>>) => {
    const s = r.snapshot.spatial!,
      c = [...s.candidates].sort(
        (a, b) =>
          candidateScore(b, w, s.familyReliability) -
          candidateScore(a, w, s.familyReliability),
      )[0];
    return (
      Math.hypot(c.point.x - r.actual.x, c.point.y - r.actual.y) /
      Math.hypot(r.snapshot.size.width, r.snapshot.size.height)
    );
  };
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  let best: Partial<Record<Family, number>> = {},
    loss = mean(train.map((r) => error(r, {})));
  for (const attention of [0, 0.5, 1, 2])
    for (const interaction of [0, 0.5, 1, 2])
      for (const forensics of [0, 0.5, 1]) {
        if (!attention && !interaction && !forensics) continue;
        const w = { attention, interaction, forensics },
          v = mean(train.map((r) => error(r, w)));
        if (v < loss) {
          loss = v;
          best = w;
        }
      }
  const before = validation.map((r) => error(r, {})),
    after = validation.map((r) => error(r, best)),
    diff = before.map((v, i) => v - after[i]),
    gain = mean(diff),
    se = Math.sqrt(
      diff.reduce((s, v) => s + (v - gain) ** 2, 0) /
        (diff.length - 1) /
        diff.length,
    );
  if (!(gain > 2 * se && mean(after) < mean(before) * 0.95)) return undefined;
  return {
    version: 1,
    excludedHash,
    pipeline,
    fingerprints: grouped.flatMap((r) =>
      r.snapshot.spatial?.forensics?.fingerprint
        ? [r.snapshot.spatial.forensics.fingerprint]
        : [],
    ),
    trainingHashes: train.map((r) => r.snapshot.hash),
    validationHashes: validation.map((r) => r.snapshot.hash),
    weights: best,
    baselineError: mean(before),
    calibratedError: mean(after),
  };
}

export function groupedErrorSummary(rows: Feedback[]) {
  const groups: Record<
    string,
    {
      hashes: Set<string>;
      errors: number[];
      dx: number[];
      dy: number[];
      best: number[];
    }
  > = {};
  for (const r of rows) {
    const s = r.snapshot,
      labels = new Set<string>();
    for (const p of s.spatial?.actionScene?.players ?? []) {
      for (const a of p.actions)
        if (a.support > 0) labels.add("action:" + a.state);
      for (const a of p.jump.hypotheses)
        if (a.support > 0) labels.add("jump:" + a.state);
      for (const a of p.proximity.states)
        if (a.support > 0) labels.add("proximity:" + a.state);
    }
    for (const key of labels) {
      const g = (groups[key] ??= {
        hashes: new Set(),
        errors: [],
        dx: [],
        dy: [],
        best: [],
      });
      if (g.hashes.has(s.hash)) continue;
      g.hashes.add(s.hash);
      g.errors.push(r.errors.final.distance);
      g.dx.push(r.errors.final.dx);
      g.dy.push(r.errors.final.dy);
      g.best.push(
        Math.min(
          ...[s.final, ...s.alternatives].map((p) =>
            Math.hypot(p.x - r.actual.x, p.y - r.actual.y),
          ),
        ),
      );
      groups[key] = g;
    }
    for (const [method, error] of Object.entries(r.errors)) {
      const key = "method:" + method.split(":")[0],
        g = (groups[key] ??= {
          hashes: new Set(),
          errors: [],
          dx: [],
          dy: [],
          best: [],
        });
      if (g.hashes.has(s.hash)) continue;
      g.hashes.add(s.hash);
      g.errors.push(error.distance);
      g.dx.push(error.dx);
      g.dy.push(error.dy);
      g.best.push(error.distance);
      groups[key] = g;
    }
  }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  return Object.fromEntries(
    Object.entries(groups).map(([key, g]) => [
      key,
      {
        images: g.hashes.size,
        meanError: mean(g.errors),
        meanDx: mean(g.dx),
        meanDy: mean(g.dy),
        bestCandidateError: mean(g.best),
      },
    ]),
  );
}
