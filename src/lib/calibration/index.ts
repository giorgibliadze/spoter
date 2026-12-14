import type { Point, PracticeRecord, Size } from "@/types";
import { median } from "@/lib/prediction";
export function errorMetrics(predicted: Point, actual: Point, size: Size) {
  const dx = predicted.x - actual.x,
    dy = predicted.y - actual.y,
    error = Math.hypot(dx, dy);
  return {
    dx,
    dy,
    error,
    normalizedError: error / Math.hypot(size.width, size.height),
  };
}
export function bias(records: PracticeRecord[], size: Size): Point {
  const training = records.filter((r) => r.split === "calibration");
  return training.length
    ? {
        x:
          (training.reduce(
            (s, r) => s + (r.rawPredicted.x - r.actual.x) / r.dimensions.width,
            0,
          ) /
            training.length) *
          size.width,
        y:
          (training.reduce(
            (s, r) => s + (r.rawPredicted.y - r.actual.y) / r.dimensions.height,
            0,
          ) /
            training.length) *
          size.height,
      }
    : { x: 0, y: 0 };
}
export function statistics(records: PracticeRecord[], tolerance: number) {
  if (!records.length) return null;
  return {
    count: records.length,
    mean: records.reduce((s, r) => s + r.error, 0) / records.length,
    median: median(records.map((r) => r.error)),
    dx: records.reduce((s, r) => s + r.dx, 0) / records.length,
    dy: records.reduce((s, r) => s + r.dy, 0) / records.length,
    within: records.filter((r) => r.error <= tolerance).length,
  };
}
