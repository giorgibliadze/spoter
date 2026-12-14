import type { Point } from "~/types";
export type EyeMeasurement = {
  side: "left" | "right";
  origin?: Point;
  iris?: Point;
  width?: number;
  aperture?: number;
  u?: number;
  v?: number;
  usable: boolean;
  reasons: string[];
  consistency?: number;
};
const finite = (p: Point | undefined): p is Point =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
/** Measurements only. No arbitrary iris-to-gaze angular mapping is applied. */
export function measureEye(
  points: Point[],
  side: "left" | "right",
): EyeMeasurement {
  const indices =
    side === "left"
      ? [33, 133, 159, 145, 468, 469, 470, 471, 472]
      : [362, 263, 386, 374, 473, 474, 475, 476, 477];
  const [a, b, top, bottom, iris, ...ring] = indices.map((i) => points[i]);
  const result: EyeMeasurement = { side, usable: false, reasons: [] };
  if (![a, b, top, bottom, iris, ...ring].every(finite))
    return {
      ...result,
      reasons: ["ირისის/ქუთუთოს წერტილები აკლია ან არავალიდურია"],
    };
  const width = Math.hypot(b.x - a.x, b.y - a.y),
    origin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (width < 1e-6) return { ...result, reasons: ["თვალის კუთხეები ემთხვევა"] };
  // Local basis removes head roll; +u always points image-right, +v image-down.
  const sign = b.x < a.x ? -1 : 1,
    ex = ((b.x - a.x) / width) * sign,
    ey = ((b.y - a.y) / width) * sign;
  const vx = -ey,
    vy = ex;
  const aperture = Math.abs((bottom.x - top.x) * vx + (bottom.y - top.y) * vy);
  const u = ((iris.x - origin.x) * ex + (iris.y - origin.y) * ey) / width;
  const lidMid = { x: (top.x + bottom.x) / 2, y: (top.y + bottom.y) / 2 };
  const v = ((iris.x - lidMid.x) * vx + (iris.y - lidMid.y) * vy) / width;
  const radius =
    ring.reduce((n, p) => n + Math.hypot(p.x - iris.x, p.y - iris.y), 0) / 4;
  Object.assign(result, { origin, iris, width, aperture, u, v });
  if (width < 8)
    result.reasons.push(
      `ორიგინალში თვალი მცირეა (${width.toFixed(2)} პქ < 8 პქ)`,
    );
  if (aperture < 1.5)
    result.reasons.push(
      `ქუთუთოს გახსნა არასაკმარისია (${aperture.toFixed(2)} პქ < 1.5 პქ)`,
    );
  if (Math.abs(u) > 0.55 || Math.abs(v) > 0.35)
    result.reasons.push("ირისი თვალის გეომეტრიას სცდება");
  if (radius < 0.5 || radius > width * 0.5)
    result.reasons.push("ირისის რგოლის გეომეტრია არასანდოა");
  result.usable = result.reasons.length === 0;
  return result;
}
export function compareEyeRuns(
  runs: EyeMeasurement[],
): EyeMeasurement | undefined {
  const available = runs.filter(
    (r) => r.origin && r.iris && r.u !== undefined && r.v !== undefined,
  );
  if (!available.length) return runs[0];
  const center = (key: "u" | "v") => {
    const v = available.map((r) => r[key]!).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const u = center("u"),
    v = center("v");
  const selected = [...available].sort(
    (a, b) =>
      Number(b.usable) - Number(a.usable) ||
      Math.hypot(a.u! - u, a.v! - v) - Math.hypot(b.u! - u, b.v! - v),
  )[0];
  const consistency = Math.sqrt(
    available.reduce((n, r) => n + (r.u! - u) ** 2 + (r.v! - v) ** 2, 0) /
      available.length,
  );
  const reasons = [...selected.reasons];
  if (available.length < 2)
    reasons.push(
      "მხოლოდ ერთი წარმატებული ინფერენსი — თანმიმდევრულობა ვერ მოწმდება",
    );
  if (consistency > 0.12)
    reasons.push(
      `ირისის მდებარეობა არასტაბილურია (${consistency.toFixed(3)} თვალის სიგანე)`,
    );
  return { ...selected, consistency, reasons, usable: reasons.length === 0 };
}
