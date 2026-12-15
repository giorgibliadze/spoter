import { runLocalVlm } from "~/local-vlm/engine";
import type { LocalVlmRequest } from "~/local-vlm/types";
let busy = false;
self.onmessage = async (e: MessageEvent<LocalVlmRequest>) => {
  const request = e.data;
  if (busy) {
    self.postMessage({
      id: request.id,
      error: "ადგილობრივი მოდელი უკვე მუშაობს.",
    });
    request.bitmap.close();
    return;
  }
  busy = true;
  try {
    self.postMessage({
      id: request.id,
      vlm: await runLocalVlm(request, (vlmProgress) =>
        self.postMessage({ id: request.id, vlmProgress }),
      ),
    });
  } catch (error) {
    request.bitmap.close();
    console.error("[SPOTER-AI] Browser VLM", error);
    self.postMessage({
      id: request.id,
      error: `ადგილობრივი მოდელი ვერ გაეშვა: ${error instanceof Error ? error.message : String(error)}`,
    });
  } finally {
    busy = false;
  }
};
