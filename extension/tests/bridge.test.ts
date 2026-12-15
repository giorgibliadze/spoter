import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { AnalysisBridge } from "~/analysis/bridge";
class Port {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  peer!: Port;
  start() {}
  close() {}
  postMessage(data: unknown) {
    queueMicrotask(() => this.peer.onmessage?.({ data }));
  }
}
let remote: Port, bridges: AnalysisBridge[];
beforeEach(() => {
  bridges = [];
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = new Port();
      port2 = new Port();
      constructor() {
        this.port1.peer = this.port2;
        this.port2.peer = this.port1;
        remote = this.port2;
      }
    },
  );
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn(async () => ({ token: "test-only" })),
      getURL: () => "chrome-extension://fixture/runner.html",
    },
  });
  vi.stubGlobal("document", {
    createElement: () => ({
      style: { cssText: "" },
      src: "",
      setAttribute() {},
      remove() {},
      onload: null,
      contentWindow: {
        postMessage(_data: unknown, _origin: unknown, ports: Port[]) {
          ports[0].postMessage({ ready: true });
        },
      },
    }),
    documentElement: {
      append(frame: { onload: () => void }) {
        queueMicrotask(() => frame.onload());
      },
    },
  });
});
afterEach(() => {
  for (const b of bridges) b.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const setup = () => {
  const b = new AnalysisBridge();
  bridges.push(b);
  return b;
};
const request = {
  type: "automatic" as const,
  players: [],
  size: { width: 1600, height: 1066 },
  samples: 100,
  robust: true,
};
const settle = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
it("worker initialization errors preserve the actual cause instead of becoming silent cancellation", async () => {
  const b = setup(),
    pending = b.request(request);
  const check = expect(pending).rejects.toThrow("WASM unavailable");
  await settle();
  remote.postMessage({ error: "WASM unavailable" });
  await check;
});
it("a worker timeout rejects every affected request and does not leave pending promises", async () => {
  vi.useFakeTimers();
  const b = setup(),
    first = b.request(request),
    second = b.request(request);
  const checks = [
    expect(first).rejects.toThrow(),
    expect(second).rejects.toThrow(),
  ];
  await settle();
  await vi.advanceTimersByTimeAsync(90001);
  await Promise.all(checks);
});
it("progress does not complete a request; the matching terminal response does", async () => {
  const b = setup(),
    progress = vi.fn(),
    pending = b.request(request, progress);
  await settle();
  remote.postMessage({ id: 1, status: "initializing" });
  await settle();
  expect(progress).toHaveBeenCalledWith("initializing");
  remote.postMessage({ id: 1, error: "Model initialization failed" });
  await expect(pending).rejects.toThrow("Model initialization failed");
  const retry = b.request(request);
  await settle();
  remote.postMessage({ id: 2, prediction: { center: null } });
  expect((await retry).id).toBe(2);
});
it("Chrome token failures close untransferred bitmaps and allow a new handshake", async () => {
  vi.mocked(chrome.runtime.sendMessage).mockRejectedValueOnce(
    new Error("Chrome messaging unavailable"),
  );
  const b = setup(),
    close = vi.fn();
  await expect(
    b.request({
      type: "analyze",
      bitmap: { close } as unknown as ImageBitmap,
      samples: 100,
      robust: true,
    }),
  ).rejects.toThrow("Chrome messaging unavailable");
  expect(close).toHaveBeenCalledTimes(1);
  const retry = b.request(request);
  await settle();
  remote.postMessage({ id: 1, error: "visible error" });
  await expect(retry).rejects.toThrow("visible error");
});
it("an unresolved Chrome handshake times out instead of permanently loading", async () => {
  vi.useFakeTimers();
  vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(
    () => new Promise(() => {}),
  );
  const pending = setup().request(request),
    check = expect(pending).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(15001);
  await check;
});
