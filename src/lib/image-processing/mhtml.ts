export type MimePart = { headers: Record<string, string>; body: string };
function headers(raw: string) {
  const out: Record<string, string> = {};
  for (const line of raw.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0)
      out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}
export function parseMime(raw: string): MimePart[] {
  const sep = /\r?\n\r?\n/.exec(raw);
  if (!sep) return [];
  const h = headers(raw.slice(0, sep.index)),
    body = raw.slice(sep.index + sep[0].length);
  const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(
    h["content-type"] ?? "",
  );
  if (boundary) {
    return body
      .split("--" + (boundary[1] ?? boundary[2]))
      .slice(1)
      .filter((s) => !s.startsWith("--"))
      .flatMap((s) => parseMime(s.replace(/^\r?\n/, "")));
  }
  return [{ headers: h, body: body.replace(/\r?\n$/, "") }];
}
export function decodePart(part: MimePart): Uint8Array {
  const e = part.headers["content-transfer-encoding"]?.toLowerCase();
  if (e === "base64") {
    const binary = atob(part.body.replace(/\s/g, ""));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  }
  if (e === "quoted-printable") {
    const s = part.body.replace(/=\r?\n/g, "");
    const bytes: number[] = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "=" && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
        bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
        i += 2;
      } else bytes.push(s.charCodeAt(i) & 255);
    }
    return new Uint8Array(bytes);
  }
  return new TextEncoder().encode(part.body);
}
// Pure parser: no DOM, browsing context, script execution, or resource fetching.
import { parse } from "parse5";
type Node = {
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  tagName?: string;
};
export function imageReference(html: string): string | null {
  const root = parse(html) as Node;
  const attr = (n: Node, k: string) =>
    n.attrs?.find((a) => a.name === k)?.value;
  const reference = (n: Node): string | null =>
    attr(n, "src") ??
    /url\(\s*["']?([^\s"')]+)["']?\s*\)/i.exec(attr(n, "style") ?? "")?.[1] ??
    n.childNodes?.map(reference).find(Boolean) ??
    null;
  const walk = (n: Node): string | null => {
    if (
      (attr(n, "class") ?? "").split(/\s+/).includes("game-image-plane") ||
      attr(n, "id") === "game-image-plane"
    )
      return reference(n);
    return n.childNodes?.map(walk).find(Boolean) ?? null;
  };
  return walk(root);
}
function sameResource(location: string, reference: string, base: string) {
  try {
    return new URL(location, base).href === new URL(reference, base).href;
  } catch {
    return location === reference;
  }
}
export function extractMhtml(raw: string): Blob {
  const parts = parseMime(raw);
  const html = parts.find((p) =>
    /^text\/html/i.test(p.headers["content-type"] ?? ""),
  );
  if (!html) throw new Error("არქივში HTML ვერ მოიძებნა.");
  const ref = imageReference(new TextDecoder().decode(decodePart(html)));
  if (!ref)
    throw new Error("game-image-plane ელემენტში ფოტოს ბმული ვერ მოიძებნა.");
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(ref)) {
    const [head, data] = ref.split(",");
    return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
      type: head.slice(5, head.indexOf(";")),
    });
  }
  const base = html.headers["content-location"] ?? "https://archive.invalid/";
  const part = parts.find(
    (p) =>
      /^image\/(jpeg|png|webp)/i.test(p.headers["content-type"] ?? "") &&
      (sameResource(p.headers["content-location"] ?? "", ref, base) ||
        "cid:" + (p.headers["content-id"] ?? "").replace(/[<>]/g, "") === ref),
  );
  if (!part) throw new Error("ფოტოს შესაბამისი MIME რესურსი ვერ მოიძებნა.");
  return new Blob([decodePart(part) as BlobPart], {
    type: part.headers["content-type"].split(";")[0],
  });
}
