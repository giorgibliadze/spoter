"use client";
import { decodeImage } from "@/lib/image-processing/import";
import { assetIdentifier } from "./extract";
import * as db from "./storage";
import type { Asset, BlindResult, BlindRun } from "./types";
import { inside } from "@/lib/geometry";
export async function registerOriginal(
  blob: Blob,
  name: string,
  source?: string,
  exposed = false,
): Promise<Asset> {
  const hash = await db.hashBlob(blob),
    existing = (await db.assets()).find((a) => a.hash === hash);
  const identifier = assetIdentifier(source ?? name);
  const pending = (await db.sessions()).some((s) => s.assetId === identifier);
  if (existing) {
    const asset = {
      ...existing,
      names: [...new Set([...existing.names, name])],
      identifiers: [
        ...new Set([...existing.identifiers, identifier].filter(Boolean)),
      ],
      exposedAt:
        existing.exposedAt ??
        (exposed || pending ? new Date().toISOString() : null),
    };
    await db.put("assets", asset);
    return asset;
  }
  const image = await decodeImage(blob);
  const asset: Asset = {
    hash,
    blob,
    size: { width: image.naturalWidth, height: image.naturalHeight },
    identifiers: identifier ? [identifier] : [],
    names: [name],
    createdAt: new Date().toISOString(),
    exposedAt: exposed || pending ? new Date().toISOString() : null,
    split: parseInt(hash.slice(0, 2), 16) % 5 === 0 ? "evaluation" : "training",
  };
  await db.put("assets", asset);
  return asset;
}
const inFlight = new Map<string, Promise<BlindRun | null>>();
export async function ensureBlind(
  asset: Asset,
  progress: (message: string) => void = () => {},
): Promise<BlindRun | null> {
  const pending = inFlight.get(asset.hash);
  if (pending) return pending;
  const operation = (async () => {
    const existing = (await db.runs()).find((r) => r.imageHash === asset.hash);
    if (existing) return existing;
    const current =
      (await db.assets()).find((a) => a.hash === asset.hash) ?? asset;
    if (current.exposedAt) return null;
    const startedAt = new Date().toISOString();
    const image = await decodeImage(current.blob);
    const bitmap = await createImageBitmap(image);
    const result = await new Promise<BlindResult>((resolve) => {
      let worker: Worker | undefined;
      const failure = () => {
        worker?.terminate();
        resolve({
          players: [],
          modules: [],
          modelVersion: "mediapipe-0.10.32-blind-v1",
          failure: "ავტომატური ბრმა ანალიზი მიუწვდომელია.",
        });
      };
      const timeout = setTimeout(failure, 90000);
      try {
        worker = new Worker(
          new URL("../../workers/blind.worker.ts", import.meta.url),
        );
        worker.onmessage = (e) => {
          if (e.data.status) {
            progress(e.data.status);
            return;
          }
          clearTimeout(timeout);
          worker?.terminate();
          if (e.data.result) resolve(e.data.result);
          else
            resolve({
              players: [],
              modules: [],
              modelVersion: "mediapipe-0.10.32-blind-v1",
              failure: e.data.failure,
            });
        };
        worker.onerror = () => {
          clearTimeout(timeout);
          failure();
        };
        worker.postMessage({ bitmap }, [bitmap]);
      } catch {
        bitmap.close();
        clearTimeout(timeout);
        failure();
      }
    });
    const latest =
      (await db.assets()).find((a) => a.hash === asset.hash) ?? current;
    const completedAt = new Date().toISOString();
    const run: BlindRun = {
      ...result,
      id: asset.hash,
      imageHash: asset.hash,
      startedAt,
      completedAt,
      eligible: !latest.exposedAt,
      calibrated: null,
    };
    const correction = (await db.calibrations())
      .filter(
        (c) =>
          c.accepted &&
          !c.invalidatedAt &&
          !c.groups.some((g) => asset.identifiers.includes(g)) &&
          !c.trainingHashes.includes(asset.hash) &&
          !c.evaluationHashes.includes(asset.hash),
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const center = result.modules.find((m) => m.id === "combined")?.center;
    if (correction && center) {
      const point = {
        x: center.x - correction.bias.x * asset.size.width,
        y: center.y - correction.bias.y * asset.size.height,
      };
      if (inside(point, asset.size)) {
        run.calibrated = point;
        run.calibrationId = correction.id;
      }
    }
    const frozen = (await db.runs()).find((r) => r.imageHash === asset.hash);
    if (frozen) return frozen;
    await db.put("runs", run);
    return run;
  })();
  inFlight.set(asset.hash, operation);
  try {
    return await operation;
  } finally {
    inFlight.delete(asset.hash);
  }
}
