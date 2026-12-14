import { parse } from "parse5";
import {
  attribute,
  findNode,
  type HtmlNode,
} from "@/lib/image-processing/reference";
import type { CompletedPractice } from "./types";
import type { Size } from "@/types";
const style = (n: HtmlNode, key: string) =>
  new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*([^;]+)`, "i")
    .exec(attribute(n, "style") ?? "")?.[1]
    .trim();
const percentage = (n: HtmlNode, key: string) => {
  const value = style(n, key);
  if (!value || !/^\d+(?:\.\d+)?%$/.test(value)) return null;
  const number = parseFloat(value) / 100;
  return Number.isFinite(number) ? number : null;
};
export function assetIdentifier(source: string): string {
  if (source.startsWith("data:")) return "";
  try {
    return decodeURIComponent(
      new URL(source, "https://local.invalid/").pathname.split("/").pop() ?? "",
    );
  } catch {
    return "";
  }
}
export function locateOriginal(
  html: string,
): { source: string; declaredSize: Size | null } | null {
  const root = parse(html) as HtmlNode;
  const plane = findNode(
    root,
    (n) =>
      attribute(n, "data-testid") === "game-image-plane" ||
      attribute(n, "id") === "game-image-plane" ||
      (attribute(n, "class") ?? "").split(/\s+/).includes("game-image-plane"),
  );
  if (!plane) return null;
  const img = findNode(
    plane,
    (n) => n.nodeName === "img" && !!attribute(n, "src"),
  );
  const source = img && attribute(img, "src");
  if (!source) return null;
  const ratio = /^(\d+)\s*\/\s*(\d+)$/.exec(style(plane, "aspect-ratio") ?? "");
  const declaredSize =
    ratio && Number(ratio[1]) > 0 && Number(ratio[2]) > 0
      ? { width: Number(ratio[1]), height: Number(ratio[2]) }
      : null;
  return { source, declaredSize };
}
/** Answer extraction. Only the importer/evaluator calls this after freezing an image-only run. */
export function extractCompleted(html: string): CompletedPractice {
  const original = locateOriginal(html);
  if (!original) throw new Error("ორიგინალი ფოტოს ბმული ვერ მოიძებნა.");
  const root = parse(html) as HtmlNode;
  const reveal = findNode(
    root,
    (n) => attribute(n, "data-testid") === "game-revealed-ball",
  );
  if (!reveal) throw new Error("ფაილში დასრულებული ვარჯიშის პასუხი არ არის.");
  const x = percentage(reveal, "left"),
    y = percentage(reveal, "top");
  if (x === null || y === null || x >= 1 || y >= 1)
    throw new Error("გამჟღავნებული ცენტრის პროცენტები არასწორია.");
  const plane =
    findNode(root, (n) => attribute(n, "data-testid") === "game-pin-plane") ??
    root;
  const pins = new Map<
    string,
    { id: string; normalized: { x: number; y: number } }
  >();
  const stack = [plane];
  while (stack.length) {
    const n = stack.pop()!;
    const match = /^game-(?:locked-)?pin-marker-(draft-pin-[\w-]+)$/.exec(
      attribute(n, "data-testid") ?? "",
    );
    if (match) {
      const px = percentage(n, "left"),
        py = percentage(n, "top");
      if (px !== null && py !== null && px < 1 && py < 1) {
        const previous = pins.get(match[1]);
        if (
          previous &&
          (Math.abs(previous.normalized.x - px) > 1e-8 ||
            Math.abs(previous.normalized.y - py) > 1e-8)
        )
          throw new Error("ერთსა და იმავე ნიშნულს სხვადასხვა კოორდინატი აქვს.");
        pins.set(match[1], { id: match[1], normalized: { x: px, y: py } });
      }
    }
    if (n.childNodes) stack.push(...n.childNodes);
  }
  const widthRatio = percentage(reveal, "width");
  const heightRatio = percentage(reveal, "height");
  const square = (attribute(reveal, "class") ?? "")
    .split(/\s+/)
    .includes("aspect-square");
  const decoration = findNode(
    reveal,
    (n) => attribute(n, "data-testid") === "game-revealed-ball-image",
  );
  const nativeWidth = Number(decoration && attribute(decoration, "width")),
    nativeHeight = Number(decoration && attribute(decoration, "height"));
  const imageNative =
    nativeWidth > 0 && nativeHeight > 0
      ? { width: nativeWidth, height: nativeHeight }
      : null;
  // aspect-square refers to a CSS square: original-pixel height equals original-pixel width,
  // not the same percentage of a non-square photograph. Resolve using decoded size later.

  return {
    ...original,
    assetId: assetIdentifier(original.source),
    normalized: { x, y },
    overlay: {
      widthRatio,
      heightRatio,
      square,
      imageNative,
      unit: "image-relative-overlay",
    },
    pins: [...pins.values()].sort((a, b) =>
      a.id.localeCompare(b.id, undefined, { numeric: true }),
    ),
  };
}
export function materialize(completed: CompletedPractice, size: Size) {
  if (
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  )
    throw new Error("ფოტოს ორიგინალი ზომა უცნობია.");
  const actual = {
    x: completed.normalized.x * size.width,
    y: completed.normalized.y * size.height,
  };
  const pins = completed.pins.map((p) => {
    const point = {
      x: p.normalized.x * size.width,
      y: p.normalized.y * size.height,
    };
    return {
      ...p,
      point,
      distance: Math.hypot(point.x - actual.x, point.y - actual.y),
    };
  });
  const nearest =
    [...pins].sort((a, b) => a.distance - b.distance)[0]?.id ?? null;
  const width =
    completed.overlay.widthRatio === null
      ? null
      : completed.overlay.widthRatio * size.width;
  const height =
    completed.overlay.heightRatio === null
      ? completed.overlay.square
        ? width
        : null
      : completed.overlay.heightRatio * size.height;
  return {
    actual,
    pins,
    nearest,
    overlay: { ...completed.overlay, width, height },
  };
}
