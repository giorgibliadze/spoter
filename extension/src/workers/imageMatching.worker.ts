import type { MatchingRequest, MatchingResult } from "~/original-image/types";
import { imageSimilarity } from "~/original-image/imageSimilarity";
import { inverse, transform } from "~/original-image/homography";
async function encode(canvas: OffscreenCanvas) {
  let s = "";
  for (const b of new Uint8Array(
    await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
  ))
    s += String.fromCharCode(b);
  return "data:image/png;base64," + btoa(s);
}
self.onmessage = async (e: MessageEvent<MatchingRequest>) => {
  const r = e.data;
  try {
    const result: MatchingResult = {
      similarity: imageSimilarity(r.game, r.candidate),
    };
    if (r.matrix) {
      const h = inverse(r.matrix);
      if (!h) throw new Error("გარდაქმნა არაინვერტირებადია");
      const source = new OffscreenCanvas(r.candidate.width, r.candidate.height),
        sctx = source.getContext("2d")!;
      sctx.drawImage(r.candidate, 0, 0);
      const pixels = sctx.getImageData(0, 0, source.width, source.height).data;
      const c = new OffscreenCanvas(r.game.width, r.game.height),
        ctx = c.getContext("2d")!,
        warped = ctx.createImageData(c.width, c.height);
      const g = new OffscreenCanvas(c.width, c.height),
        gc = g.getContext("2d")!;
      gc.drawImage(r.game, 0, 0);
      const gp = gc.getImageData(0, 0, c.width, c.height).data;
      const diff = new OffscreenCanvas(c.width, c.height),
        dc = diff.getContext("2d")!,
        dp = dc.createImageData(c.width, c.height);
      let count = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        syy = 0,
        sxy = 0;
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const p = transform(h, { x, y });
          if (
            !p ||
            p.x < 0 ||
            p.y < 0 ||
            p.x >= source.width - 1 ||
            p.y >= source.height - 1
          )
            continue;
          const xx = Math.floor(p.x),
            yy = Math.floor(p.y),
            u = p.x - xx,
            v = p.y - yy,
            index = (y * c.width + x) * 4;
          let delta = 0,
            al = 0,
            bl = 0;
          for (let ch = 0; ch < 3; ch++) {
            const value =
              (1 - v) *
                ((1 - u) * pixels[(yy * source.width + xx) * 4 + ch] +
                  u * pixels[(yy * source.width + xx + 1) * 4 + ch]) +
              v *
                ((1 - u) * pixels[((yy + 1) * source.width + xx) * 4 + ch] +
                  u * pixels[((yy + 1) * source.width + xx + 1) * 4 + ch]);
            warped.data[index + ch] = value;
            delta = Math.max(delta, Math.abs(value - gp[index + ch]));
            al += value / 3;
            bl += gp[index + ch] / 3;
          }
          warped.data[index + 3] = 255;
          if (delta > 30) {
            dp.data[index] = 255;
            dp.data[index + 1] = 220;
            dp.data[index + 3] = 150;
          }
          count++;
          sx += al;
          sy += bl;
          sxx += al * al;
          syy += bl * bl;
          sxy += al * bl;
        }
      if (count) {
        const a = sx / count,
          b = sy / count;
        result.ssim =
          ((2 * a * b + 6.5025) * (2 * (sxy / count - a * b) + 58.5225)) /
          ((a * a + b * b + 6.5025) *
            (sxx / count - a * a + syy / count - b * b + 58.5225));
      }
      ctx.putImageData(warped, 0, 0);
      dc.putImageData(dp, 0, 0);
      result.warped = await encode(c);
      result.differenceOverlay = await encode(diff);
    }
    self.postMessage({ id: r.id, matching: result });
  } catch (error) {
    self.postMessage({
      id: r.id,
      error:
        error instanceof Error
          ? error.message
          : "ფოტოების შედარება ვერ შესრულდა",
    });
  } finally {
    r.game.close();
    r.candidate.close();
  }
};
