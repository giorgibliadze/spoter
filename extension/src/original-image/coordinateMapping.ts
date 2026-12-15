import type { Point, Size } from "~/types";
import type { Matrix } from "./types";
import { transform } from "./homography";
export function transferCenter(matrix: Matrix, point: Point, size: Size) {
  const result = transform(matrix, point);
  if (
    !result ||
    result.x < 0 ||
    result.y < 0 ||
    result.x >= size.width ||
    result.y >= size.height
  )
    throw new Error("გადატანილი ცენტრი ფოტოს საზღვრებს სცდება ან არავალიდურია");
  return result;
}

export function coordinateUncertainty(
  matrix: Matrix,
  point: Point,
  reprojectionError: number,
  sourceSigma: number,
) {
  const c = transform(matrix, point),
    x = transform(matrix, { x: point.x + 1, y: point.y }),
    y = transform(matrix, { x: point.x, y: point.y + 1 });
  if (!c || !x || !y) return null;
  const jacobian =
    (x.x - c.x) ** 2 + (x.y - c.y) ** 2 + (y.x - c.x) ** 2 + (y.y - c.y) ** 2;
  return Math.sqrt(
    Math.max(0, reprojectionError) ** 2 +
      Math.max(0, sourceSigma) ** 2 * jacobian,
  );
}
