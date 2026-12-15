import { base64 } from "./imageExtractor";
export class OriginalService {
  private ids = new Set<string>();
  async request(
    action: "register" | "difference" | "balls" | "search" | "fetch" | "health",
    payload: Record<string, unknown> = {},
  ) {
    const id = crypto.randomUUID();
    this.ids.add(id);
    try {
      const result = await chrome.runtime.sendMessage({
        type: "ORIGINAL_JOB",
        id,
        action,
        payload,
      });
      if (!result?.ok)
        throw new Error(
          result?.error ?? "ორიგინალის ლოკალური სერვისი მიუწვდომელია",
        );
      return result.data;
    } finally {
      this.ids.delete(id);
    }
  }
  async images(game: Blob, candidate: Blob) {
    return { game: await base64(game), candidate: await base64(candidate) };
  }
  cancel() {
    for (const id of this.ids)
      void chrome.runtime
        .sendMessage({ type: "ORIGINAL_CANCEL", id })
        .catch(() => {});
    this.ids.clear();
  }
}
