import { activePhotograph, raster } from "~/content/photograph";
export async function imageExtractor() {
  const photo = activePhotograph();
  if (!photo) throw new Error("თამაშის ფოტო ვერ მოიძებნა");
  const { blob, hash } = await raster(photo.image);
  return {
    blob,
    hash,
    url: photo.image.currentSrc || photo.image.src,
    size: {
      width: photo.image.naturalWidth,
      height: photo.image.naturalHeight,
    },
    aspectRatio: photo.image.naturalWidth / photo.image.naturalHeight,
  };
}
export async function base64(blob: Blob) {
  let s = "";
  for (const b of new Uint8Array(await blob.arrayBuffer()))
    s += String.fromCharCode(b);
  return btoa(s);
}
export function fromBase64(value: string, type = "image/png") {
  const raw = atob(value),
    data = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  return new Blob([data], { type });
}
export async function hashBlob(blob: Blob) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
