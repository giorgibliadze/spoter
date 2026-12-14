import type { Point, Size } from "~/types";
export type Rect = { left: number; top: number; width: number; height: number };
export function imageToViewport(point: Point, image: Rect, size: Size): Point {
  return {
    x: image.left + (point.x / size.width) * image.width,
    y: image.top + (point.y / size.height) * image.height,
  };
}
export function viewportToImage(point: Point, image: Rect, size: Size): Point {
  return {
    x: ((point.x - image.left) / image.width) * size.width,
    y: ((point.y - image.top) / image.height) * size.height,
  };
}
export function clippedRect(
  image: Rect,
  frame: Rect,
  viewport: Size,
): Rect | null {
  const left = Math.max(0, image.left, frame.left),
    top = Math.max(0, image.top, frame.top),
    right = Math.min(
      viewport.width,
      image.left + image.width,
      frame.left + frame.width,
    ),
    bottom = Math.min(
      viewport.height,
      image.top + image.height,
      frame.top + frame.height,
    );
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null;
}
export const within = (point: Point, rect: Rect) =>
  point.x >= rect.left &&
  point.y >= rect.top &&
  point.x < rect.left + rect.width &&
  point.y < rect.top + rect.height;
