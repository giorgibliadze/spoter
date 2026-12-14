import type { Asset, BlindRun, DatasetSession, Calibration } from "./types";
const stores = ["assets", "runs", "sessions", "calibrations"] as const;
type Store = (typeof stores)[number];
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("ai-ball-dataset", 1);
    request.onupgradeneeded = () => {
      for (const name of stores)
        request.result.createObjectStore(name, {
          keyPath: name === "assets" ? "hash" : "id",
        });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function all<T>(name: Store): Promise<T[]> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(name, "readonly"),
      r = t.objectStore(name).getAll();
    r.onsuccess = () => resolve(r.result);
    t.oncomplete = () => d.close();
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}
export async function put(
  name: Store,
  value: Asset | BlindRun | DatasetSession | Calibration,
) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction(name, "readwrite");
    const write =
      name === "runs"
        ? t.objectStore(name).add(value)
        : t.objectStore(name).put(value);
    if (name === "runs")
      write.onerror = (event) => {
        if (write.error?.name === "ConstraintError") {
          event.preventDefault();
          event.stopPropagation();
        }
      };
    t.oncomplete = () => {
      d.close();
      window.dispatchEvent(new Event("dataset-updated"));
      resolve();
    };
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}
export async function removeSession(id: string) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction("sessions", "readwrite");
    t.objectStore("sessions").delete(id);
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
export const assets = () => all<Asset>("assets");
export const sessions = () => all<DatasetSession>("sessions");
export const runs = () => all<BlindRun>("runs");
export const calibrations = () => all<Calibration>("calibrations");
export async function hashBlob(blob: Blob) {
  return hex(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
}
export const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
export const hashText = (value: string) => hashBlob(new Blob([value]));
export async function changeSplit(hash: string, split: Asset["split"]) {
  const history = await calibrations();
  if (
    history.some((c) =>
      [...c.trainingHashes, ...c.evaluationHashes].includes(hash),
    )
  )
    throw new Error("ამ ფოტოს ჯგუფი გამოყენებულ კალიბრაციაში დაფიქსირებულია.");
  const current = (await assets()).find((a) => a.hash === hash);
  if (current) await put("assets", { ...current, split });
}
