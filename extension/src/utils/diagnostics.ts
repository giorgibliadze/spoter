/** No pixels, HTML, URLs, credentials, identity labels or model payloads in reports. */
export function sanitized(value: unknown): unknown {
  if (typeof value === "string")
    return value
      .replace(/data:[^\s]+/gi, "[image]")
      .replace(/https?:\/\/[^\s]+/gi, "[url]")
      .replace(/\/(?:Users|home)\/[^\s)]+/g, "[local path]")
      .slice(0, 1200);
  if (typeof value === "number")
    return Number.isFinite(value) ? value : String(value);
  if (Array.isArray(value)) return value.slice(0, 40).map(sanitized);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !/(token|secret|password|image|bitmap|html|bytes|base64|preview|url)/i.test(
              key,
            ),
        )
        .slice(0, 40)
        .map(([k, v]) => [k, sanitized(v)]),
    );
  return value;
}
export class AnalysisDiagnostics {
  private entries: { time: string; stage: string; data: unknown }[] = [];
  start() {
    this.entries = [];
    this.log("Analysis started");
  }
  log(stage: string, data: unknown = {}) {
    this.entries.push({
      time: new Date().toISOString(),
      stage,
      data: sanitized(data),
    });
    this.entries = this.entries.slice(-100);
    console.info(`[SPOTER-AI] ${stage}`, sanitized(data));
  }
  error(error: unknown) {
    console.error("[SPOTER-AI] Technical error", error);
    this.log(
      "Technical error",
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: String(error) },
    );
  }
  report() {
    return JSON.stringify({ version: 1, entries: this.entries }, null, 2);
  }
}
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
  onTimeout: () => void = () => {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
