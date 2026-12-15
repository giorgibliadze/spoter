import type { Similarity } from "./types";
function gray(image: ImageBitmap, n: number) {
  const c = new OffscreenCanvas(n, n),
    ctx = c.getContext("2d")!;
  ctx.drawImage(image, 0, 0, n, n);
  const p = ctx.getImageData(0, 0, n, n).data;
  return Array.from(
    { length: n * n },
    (_, i) => 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2],
  );
}
function phash(image: ImageBitmap) {
  const g = gray(image, 32),
    values: number[] = [];
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++)
          sum +=
            g[y * 32 + x] *
            Math.cos((Math.PI * (2 * x + 1) * u) / 64) *
            Math.cos((Math.PI * (2 * y + 1) * v) / 64);
      values.push(sum);
    }
  const median = [...values.slice(1)].sort((a, b) => a - b)[31];
  return values.slice(1).map((v) => v > median);
}
function dhash(image: ImageBitmap) {
  const g = gray(image, 9);
  return Array.from(
    { length: 64 },
    (_, i) =>
      g[Math.floor(i / 8) * 9 + (i % 8)] >
      g[Math.floor(i / 8) * 9 + (i % 8) + 1],
  );
}
function hist(image: ImageBitmap) {
  const c = new OffscreenCanvas(64, 64),
    ctx = c.getContext("2d")!;
  ctx.drawImage(image, 0, 0, 64, 64);
  const p = ctx.getImageData(0, 0, 64, 64).data,
    h = new Array(48).fill(0) as number[];
  for (let i = 0; i < p.length; i += 4)
    for (let ch = 0; ch < 3; ch++) h[ch * 16 + (p[i + ch] >> 4)]++;
  return h;
}
export function imageSimilarity(a: ImageBitmap, b: ImageBitmap): Similarity {
  const pa = phash(a),
    pb = phash(b),
    da = dhash(a),
    db = dhash(b),
    ha = hist(a),
    hb = hist(b);
  return {
    pHash: pa.filter((v, i) => v !== pb[i]).length,
    dHash: da.filter((v, i) => v !== db[i]).length,
    histogram:
      ha.reduce((s, v, i) => s + Math.min(v, hb[i]), 0) / (64 * 64 * 3),
  };
}
