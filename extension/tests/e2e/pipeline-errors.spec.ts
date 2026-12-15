import {launchExtensionContext} from "./launch";
import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Settings } from "../../src/types";
const fixtures = fileURLToPath(
  new URL("../../../tests/fixtures/spoter/", import.meta.url),
);
test("real model failure ends visibly, supports retry, copies diagnostics and manual (800,400) renders exactly", async () => {
  const temp = await mkdtemp(join(tmpdir(), "spoter-pipeline-")),
    dist = join(temp, "extension");
  await cp(fileURLToPath(new URL("../../dist/", import.meta.url)), dist, {
    recursive: true,
  });
  const modelPath = join(dist, "models/blaze_face_short_range.tflite"),
    original = await readFile(modelPath);
  await writeFile(modelPath, "intentionally invalid model fixture");
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    viewport: { width: 1300, height: 950 },
  });
  try {
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    await expect
      .poll(() =>
        sw.evaluate(
          async () => !!(await chrome.storage.local.get("settings")).settings,
        ),
      )
      .toBe(true);
    await sw.evaluate(async () => {
      await chrome.storage.local.set({ settings: { automatic: false } });
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "https://spoter.ge",
    });
    const html = (
      await readFile(join(fixtures, "before.html"), "utf8")
    ).replace(
      "</head>",
      '<style>body{margin:24px}[data-testid="game-image-frame"]{position:relative;width:1000px;height:666.25px;overflow:hidden;margin-top:40px}[data-testid="game-image-plane"]{position:absolute;top:50%;left:50%;transform-origin:top left;pointer-events:none}[data-testid="game-image-plane"]>img{width:100%;height:100%;object-fit:fill}</style></head>',
    );
    await context.route("https://spoter.ge/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith("/assets/"))
        await route.fulfill({
          contentType: "image/webp",
          body: await readFile(join(fixtures, path.split("/").pop()!)),
        });
      else
        await route.fulfill({
          contentType: "text/html",
          body:
            path === "/missing"
              ? "<html><body>No photograph</body></html>"
              : html,
        });
    });
    const page = await context.newPage();
    await page.goto("https://spoter.ge/missing");
    const host = page.locator("#sightlines-extension"),
      analyze = host.getByRole("button", { name: "AI ანალიზი", exact: true });
    await analyze.click();
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "insufficient_data",
    );
    await expect(host.getByTestId("prediction-crosshair")).toBeHidden();
    await page.goto("https://spoter.ge/practice");
    await expect(host.locator(".sl-stage")).toContainText("ფოტო აღმოჩენილია");
    await analyze.click();
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "error",
      { timeout: 40000 },
    );
    await expect(analyze).toBeEnabled();
    await expect(host.getByTestId("sl-x")).toHaveText("—");
    await expect(host.getByTestId("prediction-crosshair")).toBeHidden();
    await host
      .getByRole("button", { name: "დიაგნოსტიკის კოპირება", exact: true })
      .click();
    await expect(host.locator(".sl-stage")).toHaveText("დაკოპირებულია");
    const report = JSON.parse(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(
      report.entries.some(
        (e: { stage: string }) => e.stage === "Technical error",
      ),
    ).toBe(true);
    expect(
      report.entries.some(
        (e: { stage: string }) => e.stage === "Analysis completed",
      ),
    ).toBe(true);
    expect(JSON.stringify(report)).not.toContain("base64");
    await writeFile(modelPath, original);
    await page.reload();
    await expect(host.locator(".sl-stage")).toContainText("ფოტო აღმოჩენილია");
    await host
      .getByRole("button", { name: "ხელახალი ანალიზი", exact: true })
      .click();
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "approximate",
      { timeout: 70000 },
    );
    await expect(host.getByTestId("prediction-center-dot")).toBeVisible();
    await host
      .getByLabel("მუშაობის რეჟიმი", { exact: true })
      .selectOption("manual");
    await host
      .getByRole("button", { name: "გასუფთავება", exact: true })
      .click();
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...(settings as Settings), showPanel: false },
      });
    });
    await expect(host.locator(".sl-panel")).toBeHidden();
    const r = await page
      .locator('[data-testid="game-image-plane"]>img')
      .boundingBox();
    if (!r) throw new Error("No photograph");
    for (const [x, y] of [
      [400, 800],
      [800, 400],
      [1200, 800],
      [800, 400],
    ])
      await page.mouse.click(
        r.x + (x / 1600) * r.width,
        r.y + (y / 1066) * r.height,
      );
    await expect(host.getByTestId("sl-x")).toHaveText("800.00");
    await expect(host.getByTestId("sl-y")).toHaveText("400.00");
    const d = await host.getByTestId("prediction-center-dot").boundingBox();
    expect(d).not.toBeNull();
    expect(Math.abs(d!.x + d!.width / 2 - (r.x + r.width * 0.5))).toBeLessThan(
      0.01,
    );
    expect(
      Math.abs(d!.y + d!.height / 2 - (r.y + (r.height * 400) / 1066)),
    ).toBeLessThan(0.01);
    expect(d!.width).toBe(4);
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...(settings as Settings), showPanel: true },
      });
    });
    await host
      .getByRole("button", { name: "კოორდინატების კოპირება", exact: true })
      .click();
    await expect(host.locator(".sl-stage")).toHaveText("დაკოპირებულია");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "X: 800.00\nY: 400.00",
    );
  } finally {
    await context.close();
    await rm(temp, { recursive: true, force: true });
  }
});
