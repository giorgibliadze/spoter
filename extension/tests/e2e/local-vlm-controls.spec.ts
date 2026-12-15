import { test, expect } from "@playwright/test";
import { launchExtensionContext } from "./launch";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Settings } from "../../src/types";
test("local model requests require a click, can cancel during download, and clear on photo replacement", async () => {
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--load-extension=${resolve("dist")}`],
    viewport: { width: 1400, height: 1000 },
  });
  let release!: () => void;
  const paused = new Promise<void>((r) => {
    release = r;
  });
  let requests = 0;
  try {
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker", { timeout: 15000 }));
    await expect
      .poll(() =>
        sw.evaluate(
          async () => !!(await chrome.storage.local.get("settings")).settings,
        ),
      )
      .toBe(true);
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...(settings as Settings), automatic: false },
      });
    });
    await context.route("https://huggingface.co/**", async (route) => {
      requests++;
      await paused;
      await route.abort().catch(() => {});
    });
    const fixture = resolve("../tests/fixtures/spoter");
    const html = (
      await readFile(resolve(fixture, "before.html"), "utf8")
    ).replace(
      "</head>",
      '<style>body{margin:24px}[data-testid="game-image-frame"]{position:relative;width:1000px;height:666.25px;overflow:hidden;margin-top:40px}[data-testid="game-image-plane"]{position:absolute;top:50%;left:50%;transform-origin:top left;pointer-events:none}[data-testid="game-image-plane"]>img{width:100%;height:100%;object-fit:fill}</style></head>',
    );
    await context.route("https://spoter.ge/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill(
        path.startsWith("/assets/")
          ? {
              contentType: "image/webp",
              body: await readFile(resolve(fixture, path.split("/").pop()!)),
            }
          : { contentType: "text/html", body: html },
      );
    });
    const page = await context.newPage();
    await page.goto("https://spoter.ge/practice");
    const host = page.locator("#sightlines-extension"),
      section = host.getByTestId("local-vlm-section");
    await section.locator("summary").first().click();
    const analyze = section.getByRole("button", {
      name: "უფასო AI ანალიზი",
      exact: true,
    });
    await expect(analyze).toBeEnabled();
    expect(requests).toBe(0);
    await section
      .getByLabel("გამოთვლის მოწყობილობა", { exact: true })
      .selectOption("wasm");
    await analyze.click();
    await expect(analyze).toBeDisabled();
    await expect.poll(() => requests, { timeout: 60000 }).toBeGreaterThan(0);
    await section
      .getByRole("button", { name: "AI ანალიზის გაუქმება", exact: true })
      .click();
    await expect(analyze).toBeEnabled();
    await expect(section.getByRole("alert")).toContainText("გაუქმდა");
    await expect(section.getByTestId("local-vlm-result")).toHaveCount(0);
    const before = requests;
    await analyze.click();
    await expect.poll(() => requests).toBeGreaterThan(before);
    await page.evaluate(() => {
      document.querySelector<HTMLImageElement>(
        '[data-testid="game-image-plane"] img',
      )!.src = "/assets/practice-game-5-GYdofYyZ.webp";
      history.pushState({}, "", "/practice/second");
    });
    await expect(host.getByTestId("sl-x")).toHaveText("—");
    await expect(section.getByRole("alert")).toHaveCount(0);
    await expect(section.getByTestId("local-vlm-result")).toHaveCount(0);
    await expect(host.getByTestId("prediction-crosshair")).toBeHidden();
  } finally {
    release();
    await context.close();
  }
});
