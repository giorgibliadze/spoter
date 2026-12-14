import { unzip } from "fflate";
import { parseMime, decodePart } from "@/lib/image-processing/mhtml";
import { locateOriginal } from "./extract";
const MAX = 120 * 1024 * 1024;
export async function expandFiles(files: File[]): Promise<File[]> {
  const result: File[] = [];
  let total = 0;
  for (const file of files) {
    if (file.size > MAX) throw new Error("ფაილი აღემატება 120 მბ-ს.");
    if (!/\.zip$/i.test(file.name)) {
      result.push(file);
      total += file.size;
      continue;
    }
    const entries = await new Promise<Record<string, Uint8Array>>(
      (resolve, reject) => {
        let bytes = 0,
          count = 0;
        file
          .arrayBuffer()
          .then((buffer) =>
            unzip(
              new Uint8Array(buffer),
              {
                filter: (entry) => {
                  if (
                    /(^|\/)\.\.|^[\\/]|^[a-z]:/i.test(entry.name) ||
                    entry.name.includes("\\")
                  )
                    throw new Error("ZIP შეიცავს არავალიდურ გზას.");
                  if (
                    !/\.(html?|txt|mhtml|mht|jpe?g|png|webp)$/i.test(entry.name)
                  )
                    return false;
                  bytes += entry.originalSize;
                  count++;
                  if (total + bytes > MAX || result.length + count > 250)
                    throw new Error("ZIP აღემატება 120 მბ-ს ან 250 ფაილს.");
                  return true;
                },
              },
              (error, data) => (error ? reject(error) : resolve(data)),
            ),
          )
          .catch(reject);
      },
    );
    for (const [name, bytes] of Object.entries(entries)) {
      total += bytes.byteLength;
      result.push(
        new File([bytes as BlobPart], name.split("/").pop()!, {
          type: /\.webp$/i.test(name)
            ? "image/webp"
            : /\.png$/i.test(name)
              ? "image/png"
              : /\.jpe?g$/i.test(name)
                ? "image/jpeg"
                : "text/plain",
        }),
      );
    }
  }
  if (total > MAX || result.length > 250)
    throw new Error("პაკეტი აღემატება 120 მბ-ს ან 250 ფაილს.");
  return result;
}
/** Select the raster without asking the answer extractor to interpret the document. */
export function originalFromArchive(raw: string): {
  html: string;
  blob: Blob;
  source: string;
} {
  const parts = parseMime(raw);
  const htmlPart = parts.find(
    (p) =>
      /^text\/html/i.test(p.headers["content-type"] ?? "") &&
      locateOriginal(new TextDecoder().decode(decodePart(p))),
  );
  if (!htmlPart) throw new Error("არქივში ორიგინალი ფოტო ვერ მოიძებნა.");
  const html = new TextDecoder().decode(decodePart(htmlPart));
  const source = locateOriginal(html)!.source;
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(source)) {
    const [header, data] = source.split(",");
    return {
      html,
      source,
      blob: new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
        type: header.slice(5, header.indexOf(";")),
      }),
    };
  }
  const base =
    htmlPart.headers["content-location"] ?? "https://archive.invalid/";
  const part = parts.find((p) => {
    if (!/^image\/(jpeg|png|webp)/i.test(p.headers["content-type"] ?? ""))
      return false;
    if (
      "cid:" + (p.headers["content-id"] ?? "").replace(/[<>]/g, "") ===
      source
    )
      return true;
    try {
      return (
        new URL(p.headers["content-location"] ?? "", base).href ===
        new URL(source, base).href
      );
    } catch {
      return false;
    }
  });
  if (!part)
    throw new Error("MHTML-ში შესაბამისი ორიგინალი რესურსი ვერ მოიძებნა.");
  return {
    html,
    source,
    blob: new Blob([decodePart(part) as BlobPart], {
      type: part.headers["content-type"].split(";")[0],
    }),
  };
}
