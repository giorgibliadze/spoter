import {
  evaluateSnapshot,
  summarizeFeedback,
} from "../../src/prediction/spatial/feedback";
import { test, expect } from "@playwright/test";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { launchExtensionContext } from "./launch";
import type { BlindSnapshot } from "../../src/prediction/spatial/types";
test("production MV3 blind spatial benchmark and extension-owned IndexedDB feedback", async () => {
  test.setTimeout(240000);
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--load-extension=${resolve("dist")}`],
    viewport: { width: 1400, height: 1000 },
  });
  try {
    const fixture = resolve("../tests/fixtures/spoter"),
      files = [
        "practice-game-4-CqH9KIBQ.webp",
        "practice-game-5-GYdofYyZ.webp",
        "practice-game-6-lQE4sAsp.webp",
      ];
    const base = (
      await readFile(resolve(fixture, "before.html"), "utf8")
    ).replace(
      "</head>",
      '<style>body{margin:24px}[data-testid="game-image-frame"]{position:relative;width:1000px;height:666.25px;overflow:hidden;margin-top:40px}[data-testid="game-image-plane"]{position:absolute;top:50%;left:50%;transform-origin:top left;pointer-events:none}[data-testid="game-image-plane"]>img{width:100%;height:100%;object-fit:fill}</style></head>',
    );
    let active = files[0];
    await context.route("https://spoter.ge/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill(
        path.startsWith("/assets/")
          ? {
              contentType: "image/webp",
              body: await readFile(resolve(fixture, path.split("/").pop()!)),
            }
          : { contentType: "text/html", body: base.replace(files[0], active) },
      );
    });
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    const frozen: { file: string; snapshot: BlindSnapshot | null }[] = [];
    for (const file of files) {
      active = file;
      const hash = createHash("sha256")
        .update(await readFile(resolve(fixture, file)))
        .digest("hex");
      await page.goto("https://spoter.ge/practice");
      await expect(
        page.locator("#sightlines-extension").getByTestId("prediction-outcome"),
      ).toHaveAttribute(
        "data-status",
        /approximate|success|insufficient_data/,
        { timeout: 70000 },
      );
      const read = () =>
        sw.evaluate(async (hash) => {
          return await new Promise<BlindSnapshot | null>((resolve, reject) => {
            const r = indexedDB.open("sightlines-spatial-v1", 1);
            r.onsuccess = () => {
              const db = r.result;
              if (!db.objectStoreNames.contains("blind")) {
                db.close();
                resolve(null);
                return;
              }
              const tx = db.transaction("blind"),
                q = tx.objectStore("blind").get(hash);
              q.onsuccess = () => resolve(q.result ?? null);
              tx.oncomplete = () => db.close();
              q.onerror = () => reject(q.error);
            };
            r.onerror = () => reject(r.error);
          });
        }, hash);
      await expect
        .poll(async () => !!(await read()), { timeout: 15000 })
        .toBe(true);
      const snapshot = await read();
      expect(snapshot?.spatial?.version).toBe(1);
      expect(snapshot?.spatial?.forensics?.statistics.length).toBe(1024);
      expect(snapshot?.manual).toBe(false);
      expect(snapshot?.spatial?.pipeline).toBe("action-v2");
      expect(snapshot?.spatial?.search?.coarseStep).toBe(8);
      expect(snapshot?.spatial?.search?.refineStep).toBe(2);
      frozen.push({ file, snapshot });
      if (file === files[0]) {
        const host = page.locator("#sightlines-extension"),
          toggle = host.getByRole("checkbox", {
            name: "დიაგნოსტიკური რეჟიმი",
            exact: true,
          });
        await toggle.check();
        await expect(host.getByTestId("spatial-diagnostics")).toContainText(
          "მოთამაშის სავარაუდო მოქმედება",
        );
        await expect(host.getByTestId("spatial-diagnostics")).toContainText(
          "მიწასთან კონტაქტი",
        );
        await expect(host.getByTestId("spatial-diagnostics")).toContainText(
          "საბოლოო კოორდინატები",
        );
        await toggle.uncheck();
        await expect(host.getByTestId("prediction-center-dot")).toBeVisible();
        const runner = page
          .frames()
          .find((f) => f.url().includes("src/analysis/runner.html"))!;
        const workerFile = (await readdir("dist/assets")).find(
          (f) => f.startsWith("analysis.worker-") && f.endsWith(".js"),
        )!;
        const single = await runner.evaluate(
          async ({ workerFile, p, size }) => {
            const worker = new Worker("/assets/" + workerFile);
            try {
              return await new Promise<{
                center: unknown;
                status: string;
                legacy: unknown;
              }>((resolve, reject) => {
                const timer = setTimeout(
                  () => reject(new Error("Single-player worker timed out")),
                  15000,
                );
                worker.onmessage = (e) => {
                  if (e.data.status) return;
                  clearTimeout(timer);
                  if (e.data.error) {
                    reject(new Error(e.data.error));
                    return;
                  }
                  const r = e.data.result.prediction;
                  resolve({
                    center: r.center,
                    status: r.result.status,
                    legacy: r.spatial.legacy,
                  });
                };
                worker.onerror = (e) => reject(new Error(e.message));
                worker.postMessage({
                  id: 9001,
                  type: "automatic",
                  players: [
                    {
                      ...p,
                      name: "actual detected player",
                      source: "ai",
                      enabled: false,
                      color: "#fff",
                      weight: 0.18,
                      uncertainty: 40,
                      target: p.origin,
                      poseDirection: undefined,
                      gazeValid: false,
                    },
                  ],
                  size,
                  samples: 100,
                  robust: true,
                });
              });
            } finally {
              worker.terminate();
            }
          },
          { workerFile, p: snapshot!.players[0], size: snapshot!.size },
        );
        expect(single.legacy).toBeNull();
        expect(single.center).not.toBeNull();
        expect(single.status).toBe("approximate");
      }
    }
    // Labels exist only in the test host, introduced after ALL image-only results are frozen.
    const labels = [
      { x: 850.4, y: 619.346 },
      { x: 660, y: 533 },
      { x: 480, y: 586.3 },
    ];
    const rows = frozen.map((r, i) => {
      const s = r.snapshot,
        a = labels[i],
        d = (p: { x: number; y: number } | null | undefined) =>
          p ? Math.hypot(p.x - a.x, p.y - a.y) : null;
      return {
        file: r.file,
        players: s?.players.length,
        legacy: s?.spatial?.legacy,
        predicted: s?.final,
        actual: a,
        legacyError: d(s?.spatial?.legacy),
        previous: s?.spatial?.previous,
        previousError: d(s?.spatial?.previous?.center),
        previousBest3: s?.spatial?.previous?.center
          ? Math.min(
              ...[
                s.spatial.previous.center,
                ...s.spatial.previous.alternatives,
              ].map((p) => d(p)!),
            )
          : null,
        search: s?.spatial?.search,
        observed: s?.spatial?.actionScene?.players.map((p) => ({
          id: p.player,
          quality: p.measurements.quality,
          actions: p.actions.map((a) => a.state),
          jump: p.jump,
          proximity: p.proximity,
          role: p.role,
          influence: p.influence,
        })),
        legacyBest3: s?.spatial?.legacy
          ? Math.min(
              ...[
                s.spatial.legacy,
                ...(s.spatial.legacyAlternatives ?? []),
              ].map((p) => d(p)!),
            )
          : null,
        newError: d(s?.final),
        best3: s
          ? Math.min(...[s.final, ...s.alternatives].map((p) => d(p)!))
          : null,
        selected: s?.spatial?.selected,
        alternatives: s?.alternatives,
        forensics: s?.spatial?.forensics?.reliability,
        candidates: s?.spatial?.candidates,
        familyReliability: s?.spatial?.familyReliability,
      };
    });
    const metrics = (errors: (number | null)[]) => {
      const v = errors
        .filter((x): x is number => x !== null)
        .sort((a, b) => a - b);
      return {
        coverage: v.length / errors.length,
        failures: errors.length - v.length,
        mean: v.reduce((a, b) => a + b, 0) / v.length,
        median:
          v.length % 2
            ? v[Math.floor(v.length / 2)]
            : (v[v.length / 2 - 1] + v[v.length / 2]) / 2,
        within25: v.filter((x) => x <= 25).length / errors.length,
        within50: v.filter((x) => x <= 50).length / errors.length,
        within100: v.filter((x) => x <= 100).length / errors.length,
      };
    };
    await mkdir("audit", { recursive: true });
    await writeFile(
      "audit/spatial-benchmark.json",
      JSON.stringify(
        {
          date: new Date().toISOString(),
          split:
            "known regression photographs; NOT previously unseen validation",
          rows,
          legacy: metrics(rows.map((r) => r.legacyError)),
          legacyBest3: metrics(rows.map((r) => r.legacyBest3)),
          previousSpatial: metrics(rows.map((r) => r.previousError)),
          previousBest3: metrics(rows.map((r) => r.previousBest3)),
          spatial: metrics(rows.map((r) => r.newError)),
          best3: metrics(rows.map((r) => r.best3)),
          groupedFeedback: summarizeFeedback(
            frozen.flatMap((r, i) =>
              r.snapshot
                ? [
                    evaluateSnapshot(
                      r.snapshot,
                      labels[i],
                      new Date().toISOString(),
                    ),
                  ]
                : [],
            ),
          ),
          calibrationApplied: false,
        },
        null,
        2,
      ),
    );
    // Actual reveal through the real content-controller -> background -> IndexedDB path.
    active = files[0];
    await page.goto("https://spoter.ge/practice");
    await expect(
      page
        .locator("#sightlines-extension")
        .getByTestId("prediction-center-dot"),
    ).toBeVisible({ timeout: 70000 });
    await page.evaluate(() => {
      const el = document.createElement("div");
      el.dataset.testid = "game-revealed-ball";
      el.style.cssText =
        "position:absolute;left:53.15%;top:58.1%;width:7.15%;height:60px";
      document.querySelector('[data-testid="game-image-frame"]')!.append(el);
    });
    await expect
      .poll(
        () =>
          sw.evaluate(
            async () =>
              await new Promise<number>((resolve, reject) => {
                const r = indexedDB.open("sightlines-spatial-v1", 1);
                r.onsuccess = () => {
                  const db = r.result,
                    q = db
                      .transaction("feedback")
                      .objectStore("feedback")
                      .count();
                  q.onsuccess = () => resolve(q.result);
                  q.onerror = () => reject(q.error);
                };
              }),
          ),
        { timeout: 15000 },
      )
      .toBe(1);
  } finally {
    await context.close();
  }
});
