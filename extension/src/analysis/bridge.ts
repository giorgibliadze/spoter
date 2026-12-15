import { withTimeout } from "~/utils/diagnostics";
import type { WorkerRequest, WorkerResponse } from "~/types";
type Request = WorkerRequest extends infer T
  ? T extends WorkerRequest
    ? Omit<T, "id">
    : never
  : never;
export class AnalysisBridge {
  private frame: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private initializing: Promise<void> | null = null;
  private id = 0;
  private generation = 0;
  private pending = new Map<
    number,
    {
      resolve: (response: WorkerResponse) => void;
      reject: (error: Error) => void;
      progress: (
        status: string,
        detail?: WorkerResponse["vlmProgress"],
      ) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private init() {
    const generation = this.generation;
    return (this.initializing ??= (async () => {
      const { token } = await withTimeout(
        chrome.runtime.sendMessage({ type: "TOKEN" }),
        15000,
        "Chrome კავშირის დრო ამოიწურა.",
      );
      if (generation !== this.generation)
        throw new DOMException("ანალიზი გაუქმდა.", "AbortError");
      if (!token) throw new Error("ანალიზის კავშირი ვერ შეიქმნა.");
      const frame = document.createElement("iframe");
      this.frame = frame;
      frame.src = chrome.runtime.getURL("src/analysis/runner.html");
      frame.title = "ადგილობრივი ანალიზის პროცესი";
      frame.setAttribute("aria-hidden", "true");
      frame.style.cssText =
        "position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0;pointer-events:none;";
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("ანალიზის პროცესი არ პასუხობს.")),
          15000,
        );
        frame.onload = () => {
          const channel = new MessageChannel();
          this.port = channel.port1;
          this.port.onmessage = (e) => {
            if (e.data.ready) {
              clearTimeout(timeout);
              resolve();
              return;
            }
            const response = e.data as WorkerResponse;
            const item = this.pending.get(response.id);
            if (!item) {
              if (response.error && !response.id)
                this.fail(new Error(response.error));
              return;
            }
            if (response.vlmProgress) {
              item.progress(response.vlmProgress.stage, response.vlmProgress);
              return;
            }
            if (response.status) {
              item.progress(response.status);
              return;
            }
            clearTimeout(item.timer);
            this.pending.delete(response.id);
            if (response.error) item.reject(new Error(response.error));
            else item.resolve(response);
          };
          this.port.start();
          frame.contentWindow!.postMessage(
            { type: "SIGHTLINES_CONNECT", token },
            new URL(frame.src).origin,
            [channel.port2],
          );
        };
        frame.onerror = () => {
          clearTimeout(timeout);
          reject(new Error("ადგილობრივი პროცესი ვერ ჩაიტვირთა."));
        };
        document.documentElement.append(frame);
      });
    })());
  }
  async request(
    payload: Request,
    progress: (
      status: string,
      detail?: WorkerResponse["vlmProgress"],
    ) => void = () => {},
  ): Promise<WorkerResponse> {
    const generation = this.generation;
    try {
      await this.init();
    } catch (error) {
      if ("bitmap" in payload) payload.bitmap.close();
      if (payload.type === "matching") {
        payload.game.close();
        payload.candidate.close();
      }
      if (generation === this.generation) {
        this.frame?.remove();
        this.port?.close();
        this.port = null;
        this.frame = null;
        this.initializing = null;
      }
      throw error;
    }
    if (generation !== this.generation) {
      if ("bitmap" in payload) payload.bitmap.close();
      if (payload.type === "matching") {
        payload.game.close();
        payload.candidate.close();
      }
      throw new DOMException("ანალიზი გაუქმდა.", "AbortError");
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.fail(
            new Error("ანალიზის დრო ამოიწურა. გამოიყენეთ ხელით კორექცია."),
          );
        },
        payload.type === "local-vlm" ? 600000 : 90000,
      );
      this.pending.set(id, { resolve, reject, progress, timer });
      try {
        this.port!.postMessage(
          { ...payload, id },
          "bitmap" in payload
            ? [payload.bitmap]
            : payload.type === "matching"
              ? [payload.game, payload.candidate]
              : [],
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(
          error instanceof Error
            ? error
            : new Error("Worker შეტყობინება ვერ გაიგზავნა."),
        );
      }
    });
  }
  private fail(error: Error) {
    console.error("[SPOTER-AI] Worker communication error", error);
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(error);
    }
    this.pending.clear();
    this.port?.postMessage({ type: "cancel" });
  }
  cancel() {
    this.generation++;
    const active = this.pending.size > 0;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(new DOMException("ანალიზი გაუქმდა.", "AbortError"));
    }
    this.pending.clear();
    if (active) this.port?.postMessage({ type: "cancel" });
  }
  dispose() {
    this.cancel();
    this.port?.close();
    this.frame?.remove();
    this.port = null;
    this.frame = null;
    this.initializing = null;
  }
}
