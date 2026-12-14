import type { Point, Size, View, Player } from "@/types";
export const add = (a: Point, b: Point): Point => ({
  x: a.x + b.x,
  y: a.y + b.y,
});
export const sub = (a: Point, b: Point): Point => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
export const mul = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const length = (a: Point) => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point) => length(sub(a, b));
export const unit = (a: Point): Point =>
  length(a) > 1e-8 ? mul(a, 1 / length(a)) : { x: 0, y: 0 };
export const direction = (p: Player) => unit(sub(p.target, p.origin));
export const inside = (p: Point, s: Size) =>
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.y >= 0 &&
  p.x < s.width &&
  p.y < s.height;
export const toScreen = (p: Point, v: View): Point => ({
  x: p.x * v.scale + v.x,
  y: p.y * v.scale + v.y,
});
export const toImage = (p: Point, v: View): Point => ({
  x: (p.x - v.x) / v.scale,
  y: (p.y - v.y) / v.scale,
});
export function fitView(image: Size, viewport: Size): View {
  const scale = Math.min(
    (viewport.width - 48) / image.width,
    (viewport.height - 48) / image.height,
  );
  return {
    scale: Math.max(0.001, scale),
    x: (viewport.width - image.width * scale) / 2,
    y: (viewport.height - image.height * scale) / 2,
  };
}
export function zoomAt(v: View, p: Point, factor: number): View {
  const scale = Math.max(0.01, Math.min(32, v.scale * factor));
  const anchor = toImage(p, v);
  return { scale, x: p.x - anchor.x * scale, y: p.y - anchor.y * scale };
}
export function rayIntersection(a: Player, b: Player): Point | null {
  const u = direction(a),
    v = direction(b),
    d = cross(u, v);
  if (Math.abs(d) < 1e-5) return null;
  const delta = sub(b.origin, a.origin),
    t = cross(delta, v) / d,
    s = cross(delta, u) / d;
  return t >= 0 && s >= 0 ? add(a.origin, mul(u, t)) : null;
}
export function changeAngle(p: Player, degrees: number): Player {
  const r = (degrees * Math.PI) / 180,
    n = Math.max(30, distance(p.origin, p.target));
  return {
    ...p,
    target: add(p.origin, { x: Math.cos(r) * n, y: Math.sin(r) * n }),
  };
}
export function moveControl(
  p: Player,
  key: "origin" | "target",
  point: Point,
): Player {
  return { ...p, [key]: point };
}
