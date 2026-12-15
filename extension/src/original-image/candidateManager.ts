import type { Candidate } from "./types";
import { hashBlob } from "./imageExtractor";
export class CandidateManager {
  private rows: Candidate[] = [];
  private closed = false;
  all() {
    return [...this.rows].sort(
      (a, b) =>
        Number(!!b.registration?.verified) -
          Number(!!a.registration?.verified) ||
        (b.registration?.inliers ?? 0) - (a.registration?.inliers ?? 0) ||
        (b.registration?.ssim ?? 0) - (a.registration?.ssim ?? 0) ||
        (a.similarity?.pHash ?? 64) - (b.similarity?.pHash ?? 64),
    );
  }
  async add(
    blob: Blob,
    name: string,
    metadata: Partial<Candidate> = {},
  ): Promise<Candidate> {
    if (blob.size > 8 * 1024 * 1024)
      throw new Error("კანდიდატი აღემატება 8 მბ-ს");
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
        (v, i) => header[i] === v,
      ),
      jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255,
      webp =
        new TextDecoder().decode(header.slice(0, 4)) === "RIFF" &&
        new TextDecoder().decode(header.slice(8, 12)) === "WEBP";
    if (!png && !jpeg && !webp)
      throw new Error("მხარდაჭერილია მხოლოდ JPG, PNG და WEBP");
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    if (size.width * size.height > 12_000_000)
      throw new Error("კანდიდატი აღემატება 12 მეგაპიქსელს");
    const hash = await hashBlob(blob),
      old = this.rows.find((r) => r.hash === hash);
    if (old) return old;
    if (this.rows.length >= 20)
      throw new Error("ერთ სესიაში მაქსიმუმ 20 კანდიდატია");
    if (this.closed)
      throw new DOMException("კანდიდატის იმპორტი გაუქმდა", "AbortError");
    const row: Candidate = {
      ...metadata,
      id: crypto.randomUUID(),
      name,
      blob,
      url: URL.createObjectURL(blob),
      size,
      hash,
      status: "კანდიდატი დამატებულია",
    };
    this.rows = [...this.rows, row];
    return row;
  }
  update(id: string, patch: Partial<Candidate>) {
    this.rows = this.rows.map((row) =>
      row.id === id ? { ...row, ...patch } : row,
    );
  }
  remove(id: string) {
    const row = this.rows.find((r) => r.id === id);
    if (row?.url) URL.revokeObjectURL(row.url);
    this.rows = this.rows.filter((r) => r.id !== id);
  }
  dispose() {
    this.closed = true;
    this.clear();
  }
  clear() {
    for (const row of this.rows) if (row.url) URL.revokeObjectURL(row.url);
    this.rows = [];
  }
}
