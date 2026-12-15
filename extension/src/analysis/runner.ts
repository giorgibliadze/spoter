import type { WorkerRequest, WorkerResponse } from "~/types";
import { isSiteUrl } from "~/utils/security";
let connected = false;
let worker: Worker | null = null;
let activeId = 0;
let matchingWorker: Worker | null = null;
let vlmWorker: Worker | null = null;
window.addEventListener("message", async (event) => {
  if (
    connected ||
    event.source !== parent ||
    !isSiteUrl(event.origin) ||
    event.data?.type !== "SIGHTLINES_CONNECT" ||
    typeof event.data.token !== "string" ||
    !event.ports[0]
  )
    return;
  const verified = await chrome.runtime.sendMessage({
    type: "CONSUME_TOKEN",
    token: event.data.token,
  });
  if (!verified?.ok || connected) return;
  connected = true;
  const port = event.ports[0];
  const start = () => {
    worker ??= new Worker(
      new URL("../workers/analysis.worker.ts", import.meta.url),
    );
    worker.onmessage = (e: MessageEvent<WorkerResponse>) =>
      port.postMessage(e.data);
    worker.onerror = (event) => {
      console.error(
        "[SPOTER-AI] Worker initialization error",
        event.message,
        event.filename,
        event.lineno,
      );
      port.postMessage({
        error: "ადგილობრივი ანალიზის პროცესი ვერ ჩაიტვირთა.",
      });
      worker?.terminate();
      worker = null;
    };
  };
  port.onmessage = (e: MessageEvent<WorkerRequest | { type: "cancel" }>) => {
    if (e.data.type === "cancel") {
      worker?.terminate();
      worker = null;
      matchingWorker?.terminate();
      matchingWorker = null;
      vlmWorker?.terminate();
      vlmWorker = null;
      return;
    }
    try {
      activeId = e.data.id;
      if (e.data.type === "local-vlm") {
        vlmWorker ??= new Worker(
          new URL("../workers/localVlm.worker.ts", import.meta.url),
        );
        vlmWorker.onmessage = (event) => port.postMessage(event.data);
        vlmWorker.onerror = (event) => {
          port.postMessage({
            id: activeId,
            error: `ადგილობრივი VLM პროცესი ვერ ჩაიტვირთა: ${event.message}`,
          });
          vlmWorker?.terminate();
          vlmWorker = null;
        };
        vlmWorker.postMessage(e.data, [e.data.bitmap]);
        return;
      }
      if (e.data.type === "matching") {
        matchingWorker ??= new Worker(
          new URL("../workers/imageMatching.worker.ts", import.meta.url),
        );
        matchingWorker.onmessage = (event) => port.postMessage(event.data);
        matchingWorker.onerror = () =>
          port.postMessage({
            id: activeId,
            error: "შედარების პროცესი ვერ შესრულდა",
          });
        matchingWorker.postMessage(e.data, [e.data.game, e.data.candidate]);
        return;
      }
      start();
      worker!.postMessage(e.data, "bitmap" in e.data ? [e.data.bitmap] : []);
    } catch {
      port.postMessage({
        id: "id" in e.data ? e.data.id : 0,
        error: "ანალიზის პროცესი მიუწვდომელია.",
      });
    }
  };
  port.start();
  port.postMessage({ ready: true });
});
