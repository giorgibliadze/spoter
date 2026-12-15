import type { Forensics } from "./types";
/** Pixel statistics work on decoded WebP, PNG or JPEG. They are NOT an inpainting detector.
 * Local robust comparisons, edge rejection and two independent residuals are required.
 * Repeated patches alone are common in stadiums and are never accepted as removal evidence. */
export function inspectPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  grid = 32,
): Forensics {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++)
    gray[i] =
      0.2126 * rgba[4 * i] +
      0.7152 * rgba[4 * i + 1] +
      0.0722 * rgba[4 * i + 2];
  const stats: Forensics["statistics"] = [],
    signatures: number[][] = [];
  for (let gy = 0; gy < grid; gy++)
    for (let gx = 0; gx < grid; gx++) {
      const hist = new Float64Array(16),
        signature = new Array(16).fill(0),
        counts = new Array(16).fill(0);
      let n = 0,
        noise = 0,
        gradient = 0;
      const x0 = Math.floor((gx * width) / grid),
        x1 = Math.floor(((gx + 1) * width) / grid),
        y0 = Math.floor((gy * height) / grid),
        y1 = Math.floor(((gy + 1) * height) / grid);
      for (let y = Math.max(1, y0); y < Math.min(height - 1, y1); y++)
        for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x++) {
          const i = y * width + x,
            v = gray[i],
            bin = Math.min(15, Math.floor(v / 16));
          hist[bin]++;
          n++;
          noise += Math.abs(
            4 * v -
              gray[i - 1] -
              gray[i + 1] -
              gray[i - width] -
              gray[i + width],
          );
          gradient += Math.hypot(
            gray[i + 1] - gray[i - 1],
            gray[i + width] - gray[i - width],
          );
          const j =
            Math.min(3, Math.floor(((y - y0) * 4) / Math.max(1, y1 - y0))) * 4 +
            Math.min(3, Math.floor(((x - x0) * 4) / Math.max(1, x1 - x0)));
          signature[j] += v;
          counts[j]++;
        }
      const entropy = Array.from(hist).reduce(
        (s, c) =>
          c ? s - (c / Math.max(n, 1)) * Math.log2(c / Math.max(n, 1)) : s,
        0,
      );
      stats.push({
        entropy,
        noise: noise / Math.max(1, n),
        gradient: gradient / Math.max(1, n),
        repeats: 0,
      });
      signatures.push(signature.map((v, j) => v / Math.max(1, counts[j])));
    }
  // Quantized signatures shortlist copy/move-like blocks, then verify actual patch residual.
  const buckets = new Map<string, number[]>();
  signatures.forEach((s, i) => {
    const k = s.map((v) => Math.round(v / 12)).join(",");
    const bucket = buckets.get(k) ?? [];
    for (const j of bucket.slice(0, 12))
      if (
        Math.hypot(
          (i % grid) - (j % grid),
          Math.floor(i / grid) - Math.floor(j / grid),
        ) > 3 &&
        stats[i].entropy > 1.5
      ) {
        const error =
          s.reduce((sum, v, k) => sum + Math.abs(v - signatures[j][k]), 0) / 16;
        let pixelResidual = 0;
        for (let sy = 0; sy < 8; sy++)
          for (let sx = 0; sx < 8; sx++) {
            const sample = (block: number) => {
              const x = Math.min(
                width - 1,
                Math.floor((((block % grid) + (sx + 0.5) / 8) * width) / grid),
              );
              const y = Math.min(
                height - 1,
                Math.floor(
                  ((Math.floor(block / grid) + (sy + 0.5) / 8) * height) / grid,
                ),
              );
              return gray[y * width + x];
            };
            pixelResidual += Math.abs(sample(i) - sample(j));
          }
        if (error < 2 && pixelResidual / 64 < 2) {
          stats[i].repeats++;
          stats[j].repeats++;
        }
      }
    bucket.push(i);
    buckets.set(k, bucket);
  });
  const median = (a: number[]) =>
    a.sort((a, b) => a - b)[Math.floor(a.length / 2)] ?? 0;
  const values = stats.map((s, i) => {
    const x = i % grid,
      y = Math.floor(i / grid);
    if (x < 2 || y < 2 || x >= grid - 2 || y >= grid - 2) return 0;
    const neighbors = [];
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === 2)
          neighbors.push(stats[(y + dy) * grid + x + dx]);
    const noise = median(neighbors.map((v) => v.noise)),
      entropy = median(neighbors.map((v) => v.entropy)),
      gradient = median(neighbors.map((v) => v.gradient));
    // Suppress both flat skies and strong natural edges. Quantization is a common confounder.
    if (noise < 3 || gradient < 4 || s.gradient > gradient * 1.8 || entropy < 1)
      return 0;
    const residual = Math.max(0, (noise - s.noise) / noise),
      blur = Math.max(0, (gradient - s.gradient) / gradient),
      discontinuity = Math.max(0, (entropy - s.entropy) / Math.max(entropy, 1));
    return residual > 0.55 && blur > 0.45 && discontinuity > 0.25
      ? residual * blur * discontinuity
      : 0;
  });
  const count = values.filter((v) => v > 0).length;
  let fingerprint = "";
  for (let gy = 0; gy < 8; gy++)
    for (let gx = 0; gx < 8; gx += 4) {
      let nibble = 0;
      for (let bit = 0; bit < 4; bit++) {
        const y = Math.min(height - 1, Math.floor(((gy + 0.5) * height) / 8)),
          x = Math.min(width - 1, Math.floor(((gx + bit) * width) / 9)),
          next = Math.min(width - 1, Math.floor(((gx + bit + 1) * width) / 9));
        nibble =
          (nibble << 1) |
          (gray[y * width + x] > gray[y * width + next] ? 1 : 0);
      }
      fingerprint += nibble.toString(16);
    }
  return {
    fingerprint,
    grid,
    values,
    statistics: stats,
    reliability:
      count > 0 && count < grid * grid * 0.03 ? Math.max(...values) : 0,
    notes: [
      "Decoded-pixel Laplacian noise, entropy, gradients, blur and pixel-verified coarse repeated-patch signatures; no JPEG ELA.",
      "Compression, defocus, repeated architecture and occlusion can mimic removal. No trained inpainting localization model; anomalies require independent spatial support.",
      `Accepted anomaly blocks: ${count}; repeat matches: ${stats.reduce((s, v) => s + v.repeats, 0)}.`,
    ],
  };
}
export function bitmapForensics(bitmap: ImageBitmap): Forensics {
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height)),
    w = Math.max(32, Math.round(bitmap.width * scale)),
    h = Math.max(32, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h),
    ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  return inspectPixels(ctx.getImageData(0, 0, w, h).data, w, h);
}
