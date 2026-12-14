import type { WorkerRequest, WorkerResponse } from "~/types";
import { isSiteUrl } from "~/utils/security";
let connected = false;
let worker: Worker | null = null;
let activeId = 0;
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
    worker.onerror = () => {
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
      return;
    }
    try {
      activeId = e.data.id;
      start();
      worker!.postMessage(
        e.data,
        e.data.type === "analyze" ? [e.data.bitmap] : [],
      );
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
