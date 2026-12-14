// Uploaded markup is parsed as an inert tree: no DOM, script execution, or fetch.
import { parse } from "parse5";
import type { Point, Size, View } from "@/types";
export type HtmlNode = {
  attrs?: { name: string; value: string }[];
  childNodes?: HtmlNode[];
  nodeName?: string;
  value?: string;
};
export type ReferenceSnapshot = {
  imageSource: string;
  declaredSize: Size | null;
  renderedSize: Size | null;
  transform: { pan: Point; zoom: number } | null;
  aim: Point | null;
  revealed: Point | null;
};
export const attribute = (node: HtmlNode, name: string) =>
  node.attrs?.find((a) => a.name === name)?.value;
export function findNode(
  root: HtmlNode,
  predicate: (node: HtmlNode) => boolean,
): HtmlNode | null {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (predicate(node)) return node;
    if (node.childNodes)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        stack.push(node.childNodes[i]);
  }
  return null;
}
const matches = (node: HtmlNode, id: string) =>
  attribute(node, "data-testid") === id ||
  attribute(node, "id") === id ||
  (attribute(node, "class") ?? "").split(/\s+/).includes(id);
const styleValue = (node: HtmlNode, name: string) =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i")
    .exec(attribute(node, "style") ?? "")?.[1]
    .trim();
function text(node: HtmlNode): string {
  return node.value ?? (node.childNodes ?? []).map(text).join("");
}
function dimension(node: HtmlNode): Size | null {
  const value = styleValue(node, "aspect-ratio");
  const ratio = value && /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(value);
  if (!ratio) return null;
  const size = { width: Number(ratio[1]), height: Number(ratio[2]) };
  return Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0
    ? size
    : null;
}
export function inspectReference(html: string): ReferenceSnapshot | null {
  const root = parse(html) as HtmlNode;
  const plane = findNode(root, (n) => matches(n, "game-image-plane"));
  if (!plane) return null;
  const photo = findNode(
    plane,
    (n) =>
      !!attribute(n, "src") || !!/url\(/i.test(attribute(n, "style") ?? ""),
  );
  const imageSource =
    photo &&
    (attribute(photo, "src") ??
      /url\(\s*["']?([^"')]+?)["']?\s*\)/i.exec(
        attribute(photo, "style") ?? "",
      )?.[1]);
  if (!imageSource) return null;
  const frame = findNode(root, (n) => matches(n, "game-image-frame"));
  const declaredSize = dimension(plane) ?? (frame ? dimension(frame) : null);
  const cssWidth = styleValue(plane, "width"),
    cssHeight = styleValue(plane, "height");
  const renderedSize =
    cssWidth &&
    cssHeight &&
    /^\d+(\.\d+)?px$/.test(cssWidth) &&
    /^\d+(\.\d+)?px$/.test(cssHeight)
      ? { width: parseFloat(cssWidth), height: parseFloat(cssHeight) }
      : null;
  const transform = styleValue(plane, "transform");
  // Only the supplied, uniform, non-rotated transform form is understood.
  const match =
    transform &&
    /^translate3d\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*,\s*0px\s*\)\s*scale\(\s*([\d.]+)\s*\)\s*translate\(\s*-50%\s*,\s*-50%\s*\)$/.exec(
      transform,
    );
  const coordinate = (axis: string) => {
    const node = findNode(root, (n) =>
      matches(n, `game-aim-coordinate-${axis}`),
    );
    const value = node && /(-?\d+(?:\.\d+)?)/.exec(text(node));
    return value ? Number(value[1]) : null;
  };
  const x = coordinate("x"),
    y = coordinate("y");
  const reveal = findNode(plane, (n) => matches(n, "game-revealed-ball"));
  const percent = (key: string) => {
    const value = reveal && styleValue(reveal, key);
    const m = value && /^(\d+(?:\.\d+)?)%$/.exec(value);
    const n = m ? Number(m[1]) / 100 : null;
    return n !== null && n >= 0 && n < 1 ? n : null;
  };
  const rx = percent("left"),
    ry = percent("top");
  return {
    imageSource: imageSource.trim(),
    declaredSize,
    renderedSize,
    transform:
      match &&
      [match[1], match[2], match[3]].every((n) => Number.isFinite(Number(n))) &&
      Number(match[3]) > 0
        ? {
            pan: { x: Number(match[1]), y: Number(match[2]) },
            zoom: Number(match[3]),
          }
        : null,
    aim: x !== null && y !== null ? { x, y } : null,
    revealed: rx !== null && ry !== null ? { x: rx, y: ry } : null,
  };
}
export const imageReference = (html: string) =>
  inspectReference(html)?.imageSource ?? null;
/** Exact uniform transform for the supplied centered plane; frame offsets are measured separately. */
export function referenceView(
  snapshot: ReferenceSnapshot,
  frame: Size,
  frameOrigin: Point = { x: 0, y: 0 },
): View | null {
  const {
    declaredSize: original,
    renderedSize: rendered,
    transform,
  } = snapshot;
  if (!original || !rendered || !transform) return null;
  if (
    [
      original.width,
      original.height,
      rendered.width,
      rendered.height,
      frame.width,
      frame.height,
      transform.zoom,
    ].some((n) => !Number.isFinite(n) || n <= 0) ||
    [frameOrigin.x, frameOrigin.y, transform.pan.x, transform.pan.y].some(
      (n) => !Number.isFinite(n),
    )
  )
    return null;
  const sx = rendered.width / original.width,
    sy = rendered.height / original.height;
  if (Math.abs(sx - sy) > 1e-6) return null;
  const scale = sx * transform.zoom;
  return {
    scale,
    x:
      frameOrigin.x +
      frame.width / 2 +
      transform.pan.x -
      (rendered.width * transform.zoom) / 2,
    y:
      frameOrigin.y +
      frame.height / 2 +
      transform.pan.y -
      (rendered.height * transform.zoom) / 2,
  };
}
/** Evaluation metadata only. Never consumed by the gaze/prediction workers. */
export function revealedCenter(
  snapshot: ReferenceSnapshot,
  size: Size,
): Point | null {
  if (!snapshot.revealed) return null;
  if (
    snapshot.declaredSize &&
    Math.abs(
      snapshot.declaredSize.width / snapshot.declaredSize.height -
        size.width / size.height,
    ) > 1e-6
  )
    return null;
  return {
    x: snapshot.revealed.x * size.width,
    y: snapshot.revealed.y * size.height,
  };
}
