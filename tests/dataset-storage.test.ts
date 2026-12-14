import { beforeEach, describe, it, expect, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { importDataset } from "@/lib/dataset/importer";
import * as db from "@/lib/dataset/storage";
vi.mock("@/lib/image-processing/import", () => ({
  decodeImage: async () => ({ naturalWidth: 1600, naturalHeight: 1066 }),
}));
const html = readFileSync(
  new URL("./fixtures/spoter/completed-five-pins.html", import.meta.url),
  "utf8",
);
const file = () => new File([html], "completed.txt");
const photo = () =>
  new File(
    [
      readFileSync(
        new URL(
          "./fixtures/spoter/practice-game-4-CqH9KIBQ.webp",
          import.meta.url,
        ),
      ),
    ],
    "practice-game-4-CqH9KIBQ.webp",
    { type: "image/webp" },
  );
let requests: Record<string, unknown>[] = [];
beforeEach(() => {
  requests = [];
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 1600,
    height: 1066,
    close: () => {},
  }));
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror = null;
      terminate() {}
      postMessage(message: Record<string, unknown>) {
        requests.push(message);
        void db.sessions().then((rows) => {
          expect(rows).toHaveLength(0);
          this.onmessage?.({
            data: {
              result: { modules: [], players: [], modelVersion: "test-only" },
            },
          });
        });
      }
    },
  );
});
describe("persistent dataset invariants", () => {
  it("persists the raster and freezes image-only output before labeling", async () => {
    const report = await importDataset([file(), photo()], () => {});
    expect(report.some((r) => r.status === "imported")).toBe(true);
    const assets = await db.assets(),
      runs = await db.runs(),
      sessions = await db.sessions();
    expect(assets).toHaveLength(1);
    expect(await assets[0].blob.arrayBuffer()).toEqual(
      await photo().arrayBuffer(),
    );
    expect(runs).toHaveLength(1);
    expect(runs[0].eligible).toBe(true);
    expect(runs[0].completedAt <= sessions[0].importedAt).toBe(true);
    expect(sessions[0].pins).toHaveLength(5);
    expect(sessions[0].nearest).toBe("draft-pin-4");
    expect(Object.keys(requests[0])).toEqual(["bitmap"]);
  });
  it("does not overwrite the frozen blind run or duplicate images and sessions", async () => {
    await importDataset([photo(), file()], () => {});
    const run = (await db.runs())[0];
    await db.put("runs", {
      ...run,
      modelVersion: "overwritten",
      eligible: false,
    });
    expect((await db.runs())[0].modelVersion).toBe("test-only");
    const report = await importDataset([photo(), file()], () => {});
    expect(report.some((r) => r.status === "duplicate")).toBe(true);
    expect(await db.assets()).toHaveLength(1);
    expect(await db.sessions()).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });
  it("matches a previously uploaded original by asset identifier", async () => {
    await importDataset([photo()], () => {});
    await importDataset([file()], () => {});
    expect((await db.sessions())[0].imageHash).toBe(
      (await db.assets())[0].hash,
    );
    expect(requests).toHaveLength(1);
  });
  it("retains a missing-image label but never retroactively calls a late image prediction blind", async () => {
    await importDataset([file()], () => {});
    expect((await db.sessions())[0].size).toBeNull();
    expect(await db.runs()).toHaveLength(0);
    await importDataset([photo()], () => {});
    expect((await db.sessions())[0].actual?.x).toBeCloseTo(850.4);
    expect(await db.runs()).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });
  it("never sends a decorative answer raster from a batch to prediction", async () => {
    await importDataset(
      [
        file(),
        photo(),
        new File(["answer"], "practice-revealed-ball-uQZSbwRj.webp"),
      ],
      () => {},
    );
    expect(requests).toHaveLength(1);
    expect(await db.assets()).toHaveLength(1);
  });
  it("marks contradictory labels on one image as conflicts", async () => {
    await importDataset([photo(), file()], () => {});
    await importDataset(
      [
        new File(
          [html.replace("left: 53.15%", "left: 54.15%")],
          "conflict.html",
        ),
      ],
      () => {},
    );
    expect(await db.assets()).toHaveLength(1);
    expect(await db.sessions()).toHaveLength(2);
    expect((await db.sessions()).every((s) => s.conflict)).toBe(true);
  });
});
