import type { PracticeRecord } from "@/types";
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("ai-ball-predictor", 1);
    r.onupgradeneeded = () =>
      r.result.createObjectStore("practice", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function records(): Promise<PracticeRecord[]> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction("practice", "readonly");
    const r = t.objectStore("practice").getAll();
    r.onsuccess = () =>
      resolve(
        (r.result as PracticeRecord[]).sort((a, b) =>
          b.date.localeCompare(a.date),
        ),
      );
    t.oncomplete = () => d.close();
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}
export async function saveRecords(rows: PracticeRecord[]) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction("practice", "readwrite");
    rows.forEach((row) => t.objectStore("practice").put(row));
    t.oncomplete = () => {
      d.close();
      resolve();
    };
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}
export async function deleteRecord(id: string) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction("practice", "readwrite");
    t.objectStore("practice").delete(id);
    t.oncomplete = () => {
      d.close();
      resolve();
    };
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}
export function validateHistory(input: unknown): PracticeRecord[] {
  if (!Array.isArray(input) || input.length > 10000)
    throw new Error("ისტორიის ფაილი არასწორია.");
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  const point = (p: unknown): p is { x: number; y: number } =>
    !!p &&
    typeof p === "object" &&
    finite((p as { x: number }).x) &&
    finite((p as { y: number }).y);
  return input.map((r: PracticeRecord) => {
    if (
      !r ||
      typeof r.id !== "string" ||
      r.id.length > 100 ||
      r.id.length === 0 ||
      typeof r.date !== "string" ||
      !Number.isFinite(Date.parse(r.date)) ||
      !r.dimensions ||
      !finite(r.dimensions.width) ||
      !finite(r.dimensions.height) ||
      r.dimensions.width <= 0 ||
      r.dimensions.height <= 0 ||
      !point(r.predicted) ||
      !point(r.actual) ||
      (r.actualSource !== undefined &&
        !["manual", "html-reveal"].includes(r.actualSource)) ||
      !point(r.rawPredicted) ||
      !point(r.biasApplied) ||
      !["calibration", "evaluation"].includes(r.split) ||
      !Array.isArray(r.players) ||
      r.players.some(
        (p) =>
          !p ||
          !finite(p.angle) ||
          !finite(p.weight) ||
          p.weight < 0 ||
          p.weight > 1 ||
          !finite(p.uncertainty) ||
          p.uncertainty <= 0 ||
          p.uncertainty > 90,
      ) ||
      !r.settings ||
      !finite(r.settings.samples) ||
      !finite(r.settings.tolerance) ||
      r.settings.samples < 100 ||
      r.settings.samples > 50000 ||
      r.settings.tolerance <= 0 ||
      !finite(r.settings.diameter) ||
      r.settings.diameter <= 0 ||
      !finite(r.settings.heatOpacity) ||
      r.settings.heatOpacity < 0 ||
      r.settings.heatOpacity > 1 ||
      typeof r.settings.robust !== "boolean" ||
      typeof r.settings.biasCorrection !== "boolean"
    )
      throw new Error("ისტორიის ჩანაწერი არასწორია.");
    for (const p of [r.predicted, r.actual, r.rawPredicted])
      if (
        p.x < 0 ||
        p.y < 0 ||
        p.x >= r.dimensions.width ||
        p.y >= r.dimensions.height
      )
        throw new Error("კოორდინატები გამოსახულების საზღვრებს სცდება.");
    const dx = r.predicted.x - r.actual.x,
      dy = r.predicted.y - r.actual.y,
      error = Math.hypot(dx, dy);
    return {
      ...r,
      dx,
      dy,
      error,
      normalizedError:
        error / Math.hypot(r.dimensions.width, r.dimensions.height),
    };
  });
}
