// Test-only browser bundle: never packaged in the production extension.
import { build } from "vite";
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, extname } from "node:path";
const out = await mkdtemp(resolve(tmpdir(), "sightlines-evaluation-"));
let browser, server;
try {
  await build({
    configFile: false,
    root: process.cwd(),
    publicDir: false,
    resolve: {
      alias: {
        "@": resolve("../src"),
        "~": resolve("src"),
        "@mediapipe/tasks-vision": resolve(
          "node_modules/@mediapipe/tasks-vision/vision_bundle.mjs",
        ),
      },
    },
    worker: { format: "iife" },
    build: {
      outDir: out,
      emptyOutDir: true,
      rollupOptions: { input: resolve("tests/evaluation/index.html") },
    },
  });
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const file =
        path.startsWith("/models/") || path.startsWith("/wasm/")
          ? resolve("public", "." + path)
          : path.startsWith("/photos/")
            ? resolve("../tests/fixtures/spoter", path.slice(8))
            : resolve(out, "." + path);
      const mime =
        {
          ".js": "text/javascript",
          ".html": "text/html",
          ".wasm": "application/wasm",
          ".webp": "image/webp",
        }[extname(file)] ?? "application/octet-stream";
      res.writeHead(200, { "content-type": mime });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(origin + "/tests/evaluation/index.html");
  await page.waitForFunction(() => typeof window.evaluatePhoto === "function");
  const frozen = [];
  for (const [game, file] of [
    [4, "practice-game-4-CqH9KIBQ.webp"],
    [5, "practice-game-5-GYdofYyZ.webp"],
    [6, "practice-game-6-lQE4sAsp.webp"],
  ]) {
    const result = await page.evaluate(
      async (url) => await window.evaluatePhoto(url, false),
      origin + "/photos/" + file,
    );
    const { analysis, size, ...summary } = result;
    frozen.push({ game, algorithm: "refined-eye/browser-only", ...summary });
    const heads = await page.evaluate(
      ({ players, size }) => window.headRequests(players, size),
      { players: analysis.players, size },
    );
    for (const model of [
      "gazelle_dinov2_vitb14",
      "gazelle_dinov2_vitb14_inout",
    ]) {
      const started = performance.now();
      try {
        const response = await fetch("http://127.0.0.1:8765/v1/predict", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            image: (
              await readFile(resolve("../tests/fixtures/spoter", file))
            ).toString("base64"),
            heads,
            model,
          }),
        });
        if (!response.ok) throw new Error("Local gaze HTTP " + response.status);
        const data = await response.json();
        const combined = await page.evaluate(
          ({ analysis, maps, size }) =>
            window.fusePrediction(analysis, maps, size),
          { analysis, maps: data.players, size },
        );
        for (const map of data.players) {
          const center = await page.evaluate(
            ({ map, size }) => window.mapPoint(map, size),
            { map: map.heatmap, size },
          );
          frozen.push({
            game,
            algorithm: "Gaze-LLE individual",
            variant: model,
            player: map.id,
            center,
            inFrame: map.inFrame,
            ms: data.milliseconds,
            method: data.model,
          });
        }
        frozen.push({
          game,
          algorithm: "Gaze-LLE shared attention",
          variant: model,
          players: analysis.players.length,
          faces: analysis.players.filter((p) => p.faceBox).length,
          heads: heads.length,
          center: combined.prediction.center,
          alternatives: combined.prediction.alternatives,
          radius: combined.prediction.radius,
          ms: performance.now() - started,
          method: combined.source,
          note: combined.serviceNote,
        });
      } catch (error) {
        frozen.push({
          game,
          algorithm: "Gaze-LLE",
          center: null,
          errorReason: String(error),
        });
      }
    }
  }
  // Introduce labels only after every image-only prediction has been frozen.
  const labels = {
    4: { x: 850.4, y: 619.346 },
    5: { x: 660, y: 533 },
    6: { x: 480, y: 586.3 },
  };
  const report = frozen.map((row) => {
    const actual = labels[row.game],
      p = row.center;
    return {
      ...row,
      actual,
      split: row.game === 6 ? "held-out" : "development",
      dx: p ? p.x - actual.x : null,
      dy: p ? p.y - actual.y : null,
      error: p ? Math.hypot(p.x - actual.x, p.y - actual.y) : null,
    };
  });
  console.log(
    JSON.stringify(
      report.map(({ game, algorithm, variant, center, error, ms }) => ({
        game,
        algorithm,
        variant,
        center,
        error,
        ms,
      })),
      null,
      2,
    ),
  );
  await writeFile(
    "tests/evaluation/gaze-results.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        results: report,
        screenshotBaseline: {
          game: 4,
          predicted: { x: 1039.81, y: 643.03 },
          actual: { x: 850.4, y: 619.346 },
          error: Math.hypot(1039.81 - 850.4, 643.03 - 619.346),
          source: "User screenshot; not reproduced model inference",
        },
        game6:
          "Public original obtained after implementation freeze; evaluated as held-out, with no subsequent tuning.",
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await browser?.close();
  server?.close();
  await rm(out, { recursive: true, force: true });
}
