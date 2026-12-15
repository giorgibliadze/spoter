import type { Player, Size } from "~/types";
import type { SearchVariation, Matrix } from "./types";
import { identity } from "./homography";
import { hashBlob } from "./imageExtractor";
export async function variations(
  blob: Blob,
  size: Size,
  players: Player[],
): Promise<SearchVariation[]> {
  const bitmap = await createImageBitmap(blob),
    result: SearchVariation[] = [];
  const boxes = players
    .map((p) => {
      const points = [p.origin, ...(p.landmarks ?? [])];
      const x = Math.max(0, Math.min(...points.map((p) => p.x)) - 50),
        y = Math.max(0, Math.min(...points.map((p) => p.y)) - 50);
      return {
        x,
        y,
        width: Math.min(
          size.width - x,
          Math.max(...points.map((p) => p.x)) - x + 50,
        ),
        height: Math.min(
          size.height - y,
          Math.max(...points.map((p) => p.y)) - y + 50,
        ),
      };
    })
    .filter((b) => b.width > 1 && b.height > 1);
  const regions = [
    { id: "full", name: "სრული ორიგინალი", x: 0, y: 0, ...size, mirror: false },
    { id: "mirror", name: "სარკული ფოტო", x: 0, y: 0, ...size, mirror: true },
  ];
  if (boxes.length) {
    const x = Math.min(...boxes.map((b) => b.x)),
      y = Math.min(...boxes.map((b) => b.y));
    regions.push({
      id: "players",
      name: "ყველა მოთამაშე",
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
      height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
      mirror: false,
    });
    boxes.forEach((b, i) =>
      regions.push({
        id: `player-${i}`,
        name: `მოთამაშე ${i + 1}`,
        ...b,
        mirror: false,
      }),
    );
  }
  const top = boxes.length
    ? Math.min(...boxes.map((b) => b.y))
    : size.height * 0.5;
  if (top > 30)
    regions.push({
      id: "stadium",
      name: "სტადიონის/ფონის დეტალები",
      x: 0,
      y: 0,
      width: size.width,
      height: top,
      mirror: false,
    });
  regions.push({
    id: "background",
    name: "ფონის მარცხენა რეგიონი",
    x: 0,
    y: 0,
    width: Math.max(40, size.width * 0.3),
    height: size.height * 0.65,
    mirror: false,
  });
  try {
    for (const r of regions) {
      const scale = Math.min(1, 1200 / Math.max(r.width, r.height)),
        width = Math.max(1, Math.round(r.width * scale)),
        height = Math.max(1, Math.round(r.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      if (r.mirror) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(bitmap, r.x, r.y, r.width, r.height, 0, 0, width, height);
      const file = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) =>
            b ? resolve(b) : reject(new Error("ფოტოს ვარიანტი ვერ შეიქმნა")),
          "image/jpeg",
          0.85,
        ),
      );
      const sx = r.width / width,
        sy = r.height / height;
      const toGame: Matrix = r.mirror
        ? [
            -sx,
            0,
            r.x + r.width - 0.5 * sx - 0.5,
            0,
            sy,
            r.y + 0.5 * sy - 0.5,
            0,
            0,
            1,
          ]
        : [sx, 0, r.x + 0.5 * sx - 0.5, 0, sy, r.y + 0.5 * sy - 0.5, 0, 0, 1];
      result.push({
        id: r.id,
        name: r.name,
        blob: file,
        url: URL.createObjectURL(file),
        size: { width, height },
        toGame,
        hash: await hashBlob(file),
      });
    }
  } finally {
    bitmap.close();
  }
  return result;
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
