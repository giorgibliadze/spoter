import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import {
  clippedRect,
  imageToViewport,
  viewportToImage,
} from "~/overlay/geometry";
import { DEFAULT_SETTINGS, sanitizeSettings } from "~/utils/settings";
import { isSiteUrl, rasterUrl } from "~/utils/security";
import { automaticPrediction } from "~/prediction/automatic";
import { predict } from "@/lib/prediction";
import { weightedIntersection } from "@/lib/prediction";
import type { Player } from "~/types";
const size = { width: 1600, height: 1066 };
const ray = (
  id: string,
  x: number,
  y: number,
  tx: number,
  ty: number,
): Player => ({
  id,
  name: id,
  origin: { x, y },
  target: { x: tx, y: ty },
  color: "#22d3ee",
  weight: 1,
  uncertainty: 8,
  enabled: true,
  source: "manual",
});
describe("viewport overlay coordinates", () => {
  it("round trips original pixels through positive and negative pan and nonuniform screen scale", () => {
    for (const r of [
      { left: 24, top: 64, width: 1000, height: 666.25 },
      { left: -496, top: -150, width: 1800, height: 1200 },
      { left: 15.7, top: 62.6, width: 700.5, height: 800.4 },
    ]) {
      const p = { x: 850.4, y: 619.346 },
        result = viewportToImage(imageToViewport(p, r, size), r, size);
      expect(result.x).toBeCloseTo(p.x, 10);
      expect(result.y).toBeCloseTo(p.y, 10);
    }
  });
  it("clips a panned photo to the frame and visible viewport", () => {
    expect(
      clippedRect(
        { left: -500, top: -200, width: 1800, height: 1200 },
        { left: 24, top: 64, width: 1000, height: 666.25 },
        { width: 900, height: 700 },
      ),
    ).toEqual({ left: 24, top: 64, width: 876, height: 636 });
    expect(
      clippedRect(
        { left: -800, top: 0, width: 100, height: 100 },
        { left: 0, top: 0, width: 1000, height: 600 },
        { width: 900, height: 700 },
      ),
    ).toBeNull();
  });
  it("does not put devicePixelRatio into source coordinates", () => {
    const rect = { left: 0, top: 0, width: 1000, height: 666.25 };
    for (const dpr of [1, 1.25, 2, 3]) {
      const backing = imageToViewport({ x: 800, y: 533 }, rect, size);
      const css = { x: (backing.x * dpr) / dpr, y: (backing.y * dpr) / dpr };
      expect(viewportToImage(css, rect, size)).toEqual({ x: 800, y: 533 });
    }
  });
});
describe("persisted configuration", () => {
  it("defaults to automatic mode and precise 4px dot / 48px crosshair", () => {
    expect(DEFAULT_SETTINGS.mode).toBe("automatic");
    expect(DEFAULT_SETTINGS.automatic).toBe(true);
    expect(DEFAULT_SETTINGS.dotSize).toBe(4);
    expect(DEFAULT_SETTINGS.crosshairSize).toBe(48);
    expect(DEFAULT_SETTINGS.showTarget).toBe(true);
    expect(DEFAULT_SETTINGS.ringSize).toBe(32);
    expect(DEFAULT_SETTINGS.lineWidth).toBe(2);
  });
  it("migrates the legacy default glyph and preserves customized visuals", () => {
    const legacy = sanitizeSettings({
      crosshairSize: 24,
      ringSize: 18,
      lineWidth: 1,
      markerColor: "#ff334f",
    });
    expect(legacy.crosshairSize).toBe(48);
    expect(legacy.markerColor).toBe("#ff0000");
    expect(
      sanitizeSettings({ crosshairSize: 60, markerColor: "#abcdef" })
        .crosshairSize,
    ).toBe(60);
    expect(sanitizeSettings({ showTarget: false }).showTarget).toBe(false);
  });
  it("sanitizes invalid values, unsafe colors and unknown modes", () => {
    const s = sanitizeSettings({
      samples: Infinity,
      dotSize: 900,
      markerColor: "url(javascript:evil)",
      mode: "pretend",
      enabled: false,
      panelX: NaN,
    });
    expect(s.samples).toBe(5000);
    expect(s.dotSize).toBe(16);
    expect(s.markerColor).toBe("#ff0000");
    expect(s.mode).toBe("automatic");
    expect(s.enabled).toBe(false);
    expect(s.panelX).toBeNull();
  });
  it("restricts readable original URLs to supported public image assets", () => {
    expect(isSiteUrl("https://spoter.ge/practice")).toBe(true);
    expect(isSiteUrl("https://www.spoter.ge/game")).toBe(true);
    expect(isSiteUrl("https://spoter.ge.evil.invalid/")).toBe(false);
    expect(rasterUrl("https://spoter.ge/api/account")).toBeNull();
    expect(rasterUrl("https://spoter.ge/assets/scene.svg")).toBeNull();
    expect(rasterUrl("https://spoter.ge/assets/scene.webp")).toBe(
      "https://spoter.ge/assets/scene.webp",
    );
  });
});
describe("reused original prediction engine", () => {
  it("returns the same weighted intersection and Monte Carlo result type for manual rays", () => {
    const players = [
      ray("a", 200, 800, 800, 200),
      ray("b", 1400, 800, 800, 200),
    ];
    const center = weightedIntersection(players)!;
    expect(center.x).toBeCloseTo(800);
    expect(center.y).toBeCloseTo(200);
    const result = predict(players, size, 1000, true);
    expect(result.center?.x).toBeCloseTo(center.x);
    expect(result.attemptedSamples).toBe(1000);
    expect(result.heatmap).toHaveLength(4096);
  });
  it("does not invent a center when there are only body observations", () => {
    const p = ray("a", 800, 800, 800, 600);
    p.source = "ai";
    p.weight = 0.1;
    p.uncertainty = 45;
    expect(
      automaticPrediction([p], size, 1000, true).prediction.center,
    ).toBeNull();
  });
  it("returns supported head-only attention as an approximate low-reliability center", () => {
    const left = ray("a", 200, 800, 400, 600),
      right = ray("b", 1400, 800, 1200, 600);
    for (const p of [left, right]) {
      p.source = "ai";
      p.weight = 0.15;
      p.uncertainty = 40;
      p.pitch = -45;
    }
    left.yaw = 45;
    right.yaw = -45;
    const result = automaticPrediction([left, right], size, 1000, true);
    expect(result.source).toBe("head");
    expect(result.prediction.center).toEqual({ x: 800, y: 200 });
    expect(result.prediction.result?.status).toBe("approximate");
    expect(result.prediction.heatmap).toHaveLength(4096);
    expect(result.prediction.reliability).toBe("low");
  });
});
describe("installable MV3 build", () => {
  it("has the intended hosts, a real popup and no remote executable CSP sources", () => {
    const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(["storage", "unlimitedStorage"]);
    expect(manifest.host_permissions).toEqual([
      "https://spoter.ge/*",
      "https://www.spoter.ge/*",
      "https://huggingface.co/*",
    ]);
    expect(existsSync("dist/" + manifest.action.default_popup)).toBe(true);
    expect(existsSync("dist/" + manifest.background.service_worker)).toBe(true);
    expect(manifest.content_security_policy.extension_pages).toContain(
      "'wasm-unsafe-eval'",
    );
    expect(manifest.content_security_policy.extension_pages).not.toContain(
      "'unsafe-eval'",
    );
    expect(manifest.content_scripts[0].matches).toContain(
      "https://spoter.ge/*",
    );
  });
  it("packages verified models, local runtime and all production files into the ZIP", () => {
    const files = unzipSync(
      new Uint8Array(readFileSync("sightlines-extension.zip")),
    );
    for (const file of [
      "manifest.json",
      "src/analysis/runner.html",
      "models/face_landmarker.task",
      "models/pose_landmarker_lite.task",
      "models/blaze_face_short_range.tflite",
      "wasm/vision_wasm_internal.wasm",
      "wasm/vision_wasm_internal.js",
      "ort/ort-wasm-simd-threaded.jsep.mjs",
      "ort/ort-wasm-simd-threaded.jsep.wasm",
      "icons/icon128.png",
    ])
      expect(files[file]?.length).toBeGreaterThan(0);
    const models = JSON.parse(
      readFileSync("dist/models/manifest.json", "utf8"),
    );
    for (const item of models) {
      expect(
        createHash("sha256")
          .update(files["models/" + item.file])
          .digest("hex"),
      ).toBe(item.sha256);
    }
    const manifest = JSON.parse(
      new TextDecoder().decode(files["manifest.json"]),
    );
    expect(JSON.stringify(manifest)).not.toContain("localhost");
    expect(JSON.stringify(manifest)).not.toContain("3000");
  });
});
