import { withTimeout } from "~/utils/diagnostics";
import { clippedRect } from "~/overlay/geometry";
export function activePhotograph(): {
  image: HTMLImageElement;
  frame: HTMLElement;
} | null {
  const images = document.querySelectorAll<HTMLImageElement>(
    '[data-testid="game-image-plane"] img,.game-image-plane img',
  );
  for (const image of images) {
    if (
      image.closest(
        '[data-testid="game-revealed-ball"], [data-testid="game-aim-lens-clip"]',
      )
    )
      continue;
    const frame = image.closest<HTMLElement>(
      '[data-testid="game-image-frame"]',
    );
    if (
      !frame ||
      !image.complete ||
      !image.naturalWidth ||
      !image.naturalHeight
    )
      continue;
    const r = image.getBoundingClientRect(),
      f = frame.getBoundingClientRect();
    if (
      r.width > 0 &&
      r.height > 0 &&
      f.width > 0 &&
      f.height > 0 &&
      visible(image) &&
      clippedRect(r, f, { width: innerWidth, height: innerHeight })
    )
      return { image, frame };
  }
  return null;
}
export function visible(element: Element) {
  if (typeof element.checkVisibility === "function")
    return element.checkVisibility({
      checkOpacity: true,
      checkVisibilityCSS: true,
    });
  const r = element.getBoundingClientRect(),
    style = getComputedStyle(element);
  return (
    r.width > 0 &&
    r.height > 0 &&
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0"
  );
}
/** Validation-only DOM reader: never imported by the inference worker. */
export function revealedElement(frame: HTMLElement) {
  const el = frame.querySelector<HTMLElement>(
    '[data-testid="game-revealed-ball"]',
  );
  return el && visible(el) ? el : null;
}
export function actualCenter(
  element: HTMLElement,
  width: number,
  height: number,
) {
  const percent = (v: string) =>
    /^\d+(\.\d+)?%$/.test(v.trim()) ? parseFloat(v) / 100 : null;
  const x = percent(element.style.left),
    y = percent(element.style.top);
  return x !== null && y !== null && x >= 0 && x < 1 && y >= 0 && y < 1
    ? { x: x * width, y: y * height }
    : null;
}
export async function raster(
  image: HTMLImageElement,
): Promise<{ blob: Blob; hash: string }> {
  if (image.naturalWidth * image.naturalHeight > 40_000_000)
    throw new Error(
      "ფოტო აღემატება 40 მეგაპიქსელს. გამოიყენეთ ხელით მონიშვნა.",
    );
  const url = image.currentSrc || image.src;
  let blob: Blob;
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    blob = await (
      await fetch(url, { signal: AbortSignal.timeout(20000) })
    ).blob();
  } else {
    const response = await chrome.runtime.sendMessage({ type: "RASTER", url });
    if (!response?.ok || !Array.isArray(response.bytes))
      throw new Error(
        "ორიგინალი ფოტო ვერ იკითხება. ხელით მონიშვნა ხელმისაწვდომია.",
      );
    blob = new Blob([new Uint8Array(response.bytes)], { type: response.mime });
  }
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
      (v, i) => header[i] === v,
    ),
    jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255,
    webp =
      new TextDecoder().decode(header.slice(0, 4)) === "RIFF" &&
      new TextDecoder().decode(header.slice(8, 12)) === "WEBP";
  if (!png && !jpeg && !webp)
    throw new Error("ორიგინალის რასტრული ფორმატი არ არის მხარდაჭერილი.");
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  return { blob, hash };
}

/** Bounds both automatic and manually selected-face decoding, closing late bitmaps. */
export function decodeRaster(blob: Blob): Promise<ImageBitmap> {
  let expired = false;
  const decoding = createImageBitmap(blob).then((bitmap) => {
    if (expired) {
      bitmap.close();
      throw new Error("ფოტოს გაშიფვრის დრო ამოიწურა.");
    }
    return bitmap;
  });
  return withTimeout(decoding, 10000, "ფოტოს გაშიფვრის დრო ამოიწურა.", () => {
    expired = true;
  });
}
