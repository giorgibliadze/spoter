import type { Registration, Matrix } from "./types";
import { inverse } from "./homography";
/** Validate the numeric contract; semantic/photometric verification stays in OpenCV. */
export function validateRegistration(value: unknown): Registration {
  if (!value || typeof value !== "object")
    throw new Error("გასწორების პასუხი არავალიდურია");
  const r = value as Registration;
  if (
    typeof r.verified !== "boolean" ||
    typeof r.reason !== "string" ||
    typeof r.method !== "string"
  )
    throw new Error("გასწორების სტატუსი არავალიდურია");
  if (
    r.matrix &&
    (!Array.isArray(r.matrix) ||
      r.matrix.length !== 9 ||
      r.matrix.some((v) => !Number.isFinite(v)) ||
      !inverse(r.matrix))
  )
    throw new Error("გასწორების მატრიცა არავალიდურია");
  if (r.verified && !r.matrix)
    throw new Error("შემოწმებულ დამთხვევას მატრიცა აკლია");
  for (const key of [
    "medianError",
    "p95Error",
    "coverage",
    "inlierRatio",
    "ssim",
    "changedFraction",
  ] as const)
    if (r[key] !== undefined && !Number.isFinite(r[key]))
      throw new Error("გასწორების მეტრიკა არავალიდურია");
  if (
    r.features?.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some((v) => !Number.isFinite(v)),
    )
  )
    throw new Error("შესაბამისი ნიშნები არავალიდურია");
  return r;
}
