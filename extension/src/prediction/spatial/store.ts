import type { BlindSnapshot, Feedback } from "./types";
import type { Point } from "~/types";
import {
  evaluateSnapshot,
  learnCalibration,
  summarizeFeedback,
} from "./feedback";
/** Imported by the extension service worker only: IndexedDB belongs to chrome-extension://,
 * never to the game page. No HTML, revealed coordinates or feedback enters inference. */
const database = "sightlines-spatial-v1";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(database, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("blind", { keyPath: "hash" });
      r.result.createObjectStore("feedback", { keyPath: "snapshot.hash" });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode),
        request = fn(tx);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Aborted"));
    });
  } finally {
    db.close();
  }
}
export async function saveBlind(snapshot: BlindSnapshot) {
  if (
    !snapshot ||
    !snapshot.hash ||
    snapshot.hash.length > 128 ||
    !snapshot.id ||
    !Number.isFinite(Date.parse(snapshot.at)) ||
    Date.parse(snapshot.at) > Date.now() + 1000 ||
    !Number.isFinite(snapshot.final?.x) ||
    !Number.isFinite(snapshot.final?.y) ||
    snapshot.final.x < 0 ||
    snapshot.final.y < 0 ||
    snapshot.final.x >= snapshot.size.width ||
    snapshot.final.y >= snapshot.size.height ||
    JSON.stringify(snapshot).length > 3000000
  )
    throw new Error("Invalid blind snapshot");
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["blind", "feedback"], "readwrite");
      const feedback = tx.objectStore("feedback").get(snapshot.hash);
      feedback.onsuccess = () => {
        if (feedback.result) return;
        const store = tx.objectStore("blind"),
          old = store.get(snapshot.hash);
        old.onsuccess = () => {
          if (
            !old.result ||
            Date.parse(old.result.at) < Date.parse(snapshot.at)
          )
            store.put(structuredClone(snapshot));
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function recordReveal(
  hash: string,
  actual: Point,
  revealedAt: string,
) {
  const db = await open();
  try {
    return await new Promise<Feedback | undefined>((resolve, reject) => {
      const tx = db.transaction(["blind", "feedback"], "readwrite");
      const store = tx.objectStore("feedback"),
        existing = store.get(hash);
      let result: Feedback | undefined;
      existing.onsuccess = () => {
        if (existing.result) {
          result = existing.result;
          return;
        }
        const blind = tx.objectStore("blind").get(hash);
        blind.onsuccess = () => {
          if (!blind.result) return;
          try {
            result = evaluateSnapshot(blind.result, actual, revealedAt);
            store.put(result);
          } catch {
            tx.abort();
          }
        };
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Reveal rejected"));
    });
  } finally {
    db.close();
  }
}
export const listFeedback = () =>
  transact<Feedback[]>(["feedback"], "readonly", (tx) =>
    tx.objectStore("feedback").getAll(),
  );
export async function calibrationFor(hash: string) {
  return learnCalibration(await listFeedback(), hash, "action-v2");
}
export async function feedbackSummary() {
  return summarizeFeedback(await listFeedback());
}
