"use client";
import { expandFiles, originalFromArchive } from "./archive";
import {
  assetIdentifier,
  extractCompleted,
  locateOriginal,
  materialize,
} from "./extract";
import { ensureBlind, registerOriginal } from "./blind";
import * as db from "./storage";
import type { Asset, DatasetSession, CompletedPractice } from "./types";
import { bundledOriginal } from "./originals";
import { evaluateRun } from "./evaluate";
import { errorMetrics } from "@/lib/calibration";
import { localizedError } from "@/utils/errors";
export type ImportReport = {
  name: string;
  status: "imported" | "duplicate" | "pending" | "error" | "image";
  message: string;
};
function embedded(source: string) {
  if (!/^data:image\/(png|jpeg|webp);base64,/i.test(source)) return null;
  const [header, data] = source.split(",");
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
    type: header.slice(5, header.indexOf(";")),
  });
}
function sessionBase(
  completed: CompletedPractice,
  fileName: string,
  id: string,
): DatasetSession {
  return {
    id,
    assetId: completed.assetId,
    source: completed.source.startsWith("data:")
      ? completed.source.slice(0, completed.source.indexOf(",")) + ",[embedded]"
      : completed.source,
    fileName,
    importedAt: new Date().toISOString(),
    normalized: completed.normalized,
    importedNormalized: completed.normalized,
    actual: null,
    size: null,
    overlay: { ...completed.overlay, width: null, height: null },
    pins: [],
    pinRatios: completed.pins,
    nearest: null,
    imageHash: null,
    conflict: false,
    corrections: [],
  };
}
export async function associate(
  session: DatasetSession,
  asset: Asset,
): Promise<DatasetSession> {
  const data = materialize(
    {
      source: session.source,
      assetId: session.assetId,
      declaredSize: null,
      normalized: session.normalized,
      overlay: session.overlay,
      pins: session.pinRatios,
    },
    asset.size,
  );
  const result = {
    ...session,
    ...data,
    imageHash: asset.hash,
    size: asset.size,
  };
  const others = (await db.sessions()).filter(
    (s) => s.imageHash === asset.hash && s.id !== session.id,
  );
  const firstExposedAt = [
    asset.exposedAt,
    session.firstExposedAt,
    session.importedAt,
    ...others.map((s) => s.firstExposedAt ?? s.importedAt),
  ]
    .filter((v): v is string => !!v)
    .sort()[0];
  result.firstExposedAt = firstExposedAt;
  result.conflict = others.some(
    (s) =>
      Math.hypot(
        s.normalized.x - result.normalized.x,
        s.normalized.y - result.normalized.y,
      ) > 1e-6,
  );
  for (const other of others)
    await db.put("sessions", {
      ...other,
      firstExposedAt,
      conflict: result.conflict,
      evaluation: result.conflict ? undefined : other.evaluation,
    });
  if (result.conflict)
    for (const calibration of await db.calibrations())
      if (
        [
          ...calibration.trainingHashes,
          ...calibration.evaluationHashes,
        ].includes(asset.hash) &&
        !calibration.invalidatedAt
      )
        await db.put("calibrations", {
          ...calibration,
          invalidatedAt: new Date().toISOString(),
          invalidReason: "ფოტოს შემოტანილი პასუხები ერთმანეთს ეწინააღმდეგება.",
        });
  const run = (await db.runs()).find((r) => r.imageHash === asset.hash);
  const metrics = evaluateRun(run, result);
  if (result.manualPrediction)
    result.manualError = errorMetrics(
      result.manualPrediction,
      result.actual!,
      asset.size,
    );
  result.evaluation =
    run && metrics
      ? {
          runId: run.id,
          date: new Date().toISOString(),
          moduleErrors: metrics
            .filter((m) => m.metric)
            .map((m) => ({ module: m.id, ...m.metric!, bestRank: m.bestRank })),
          ...(run.calibrated
            ? {
                calibratedError: errorMetrics(
                  run.calibrated,
                  result.actual!,
                  asset.size,
                ).error,
              }
            : {}),
        }
      : undefined;
  await db.put("assets", {
    ...asset,
    exposedAt: firstExposedAt,
  });
  await db.put("sessions", result);
  return result;
}
export async function importDataset(
  files: File[],
  progress: (message: string) => void,
): Promise<ImportReport[]> {
  const expanded = await expandFiles(files);
  const report: ImportReport[] = [];
  const photos = expanded.filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name));
  const documents = expanded.filter((f) =>
    /\.(html?|txt|mhtml|mht)$/i.test(f.name),
  );
  // Preparation reads only the original image-plane resource; no answer extractor is invoked.
  const prepared: {
    file: File;
    html: string;
    source: string;
    blob: Blob | null;
    asset?: Asset;
  }[] = [];
  for (const file of documents) {
    try {
      let html = await file.text(),
        blob: Blob | null = null;
      let source: string;
      if (/\.(mhtml|mht)$/i.test(file.name)) {
        const archive = originalFromArchive(html);
        html = archive.html;
        source = archive.source;
        blob = archive.blob;
      } else {
        const original = locateOriginal(html);
        if (!original) throw new Error("ფაილში ფოტოს სიბრტყე ვერ მოიძებნა.");
        source = original.source;
        blob = embedded(source);
      }
      prepared.push({ file, html, source, blob });
    } catch (e) {
      report.push({
        name: file.name,
        status: "error",
        message: localizedError(e, "დოკუმენტი ვერ დამუშავდა."),
      });
    }
  }
  const wanted = new Set(
    prepared.map((p) => assetIdentifier(p.source)).filter(Boolean),
  );
  // Phase 1: only original raster resources, never decorative reveal images, are sent for analysis.
  for (const file of photos) {
    if (documents.length && !wanted.has(file.name)) {
      report.push({
        name: file.name,
        status: "image",
        message:
          "დამხმარე რესურსი გამოტოვებულია; ფოტოს მთავარ სიბრტყეს არ ემთხვევა.",
      });
      continue;
    }
    try {
      progress(`ორიგინალი ფოტო: ${file.name}`);
      const asset = await registerOriginal(file, file.name);
      await ensureBlind(asset, progress);
      report.push({
        name: file.name,
        status: "image",
        message:
          "ორიგინალი ფოტო შენახულია; ანალიზის ხელმისაწვდომობა დაფიქსირებულია.",
      });
    } catch (e) {
      report.push({
        name: file.name,
        status: "error",
        message: localizedError(e, "ფოტოს შენახვა ვერ მოხერხდა."),
      });
    }
  }
  for (const item of prepared) {
    try {
      if (item.blob)
        item.asset = await registerOriginal(
          item.blob,
          assetIdentifier(item.source) || item.file.name,
          item.source,
        );
      else {
        const matching = (await db.assets()).filter((a) =>
          a.identifiers.includes(assetIdentifier(item.source)),
        );
        if (matching.length > 1)
          throw new Error(
            "ფოტოს იდენტიფიკატორი რამდენიმე ჰეშს ემთხვევა. გამოიყენეთ თვითკმარი MHTML.",
          );
        item.asset = matching[0];
        if (!item.asset) {
          const cached = await bundledOriginal(item.source);
          if (cached) {
            item.asset = await registerOriginal(
              cached,
              assetIdentifier(item.source),
              item.source,
            );
            report.push({
              name: assetIdentifier(item.source),
              status: "image",
              message:
                "ორიგინალი ფოტო ადგილობრივ ბიბლიოთეკაში მოიძებნა და მისი ჰეში გადამოწმდა.",
            });
          }
        }
      }
      if (item.asset) await ensureBlind(item.asset, progress);
    } catch (e) {
      item.asset = undefined;
      report.push({
        name: item.file.name,
        status: "error",
        message: localizedError(e, "ორიგინალის ანალიზი ვერ შესრულდა."),
      });
    }
  }
  for (const item of prepared) {
    const { file, html, asset } = item;
    try {
      progress(`სესიის დამუშავება: ${file.name}`);
      // Phase 2: only now extract the answer, pins and overlay. They never enter a worker request.
      const completed = extractCompleted(html);
      if (asset && !completed.assetId) completed.assetId = asset.hash;
      const id = await db.hashText(
        JSON.stringify({
          assetId: completed.assetId,
          normalized: completed.normalized,
          pins: completed.pins,
        }),
      );
      if ((await db.sessions()).some((s) => s.id === id)) {
        report.push({
          name: file.name,
          status: "duplicate",
          message: "იდენტური დასრულებული სესია უკვე შენახულია.",
        });
        continue;
      }
      let session = sessionBase(completed, file.name, id);
      if (asset) {
        session = await associate(session, asset);
        report.push({
          name: file.name,
          status: "imported",
          message: `პასუხი ამოცნობილია; ნიშნულები: ${session.pins.length}.`,
        });
      } else {
        await db.put("sessions", session);
        report.push({
          name: file.name,
          status: "pending",
          message: `პასუხი შენახულია; აკლია ორიგინალი ფოტო: ${completed.assetId}. პიქსელური ზომა ჯერ დაუდასტურებელია.`,
        });
      }
    } catch (e) {
      report.push({
        name: file.name,
        status: "error",
        message: localizedError(e, "დოკუმენტი ვერ დამუშავდა."),
      });
    }
  }
  // Resolve older pending labels, retaining their earlier exposure date. Late predictions are not blind.
  for (const pending of (await db.sessions()).filter((s) => !s.imageHash)) {
    const matching = (await db.assets()).filter((a) =>
      a.identifiers.includes(pending.assetId),
    );
    if (matching.length === 1) await associate(pending, matching[0]);
  }
  if (!expanded.length)
    report.push({
      name: "ZIP",
      status: "error",
      message: "მხარდაჭერილი სესია ან ფოტო ვერ მოიძებნა.",
    });
  return report;
}

export async function deleteSession(id: string) {
  const row = (await db.sessions()).find((s) => s.id === id);
  await db.removeSession(id);
  if (row?.imageHash) {
    const remaining = (await db.sessions()).filter(
      (s) => s.imageHash === row.imageHash,
    );
    const conflict = remaining.some((a) =>
      remaining.some(
        (b) =>
          Math.hypot(
            a.normalized.x - b.normalized.x,
            a.normalized.y - b.normalized.y,
          ) > 1e-6,
      ),
    );
    for (const current of remaining)
      await db.put("sessions", { ...current, conflict });
  }
}
