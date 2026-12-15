import {launchExtensionContext} from "./launch";
import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
test("optional local Gaze-LLE uses real original pixels and head boxes, then returns to browser-only mode", async () => {
  test.skip(
    process.env.LOCAL_GAZE_TEST !== "1",
    "Requires the optional local model service",
  );
  const temp = await mkdtemp(resolve(tmpdir(), "sightlines-local-gaze-"));
  const dist = resolve(temp, "extension");
  await cp(resolve("dist"), dist, { recursive: true });
  const manifest = JSON.parse(
    await readFile(resolve(dist, "manifest.json"), "utf8"),
  );
  // Test-only grant avoids automating Chrome's native optional-permission prompt.
  manifest.host_permissions.push("http://127.0.0.1/*");
  await writeFile(resolve(dist, "manifest.json"), JSON.stringify(manifest));
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  try {
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    await expect
      .poll(
        async () =>
          await sw.evaluate(
            async () => !!(await chrome.storage.local.get("settings")).settings,
          ),
      )
      .toBe(true);
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          localGaze: true,
          debug: true,
          automatic: true,
          showPanel: true,
        },
      });
    });
    const original = await readFile(
      resolve("../tests/fixtures/spoter/practice-game-4-CqH9KIBQ.webp"),
    );
    const before = await readFile(
      resolve("../tests/fixtures/spoter/before.html"),
      "utf8",
    );
    await context.route("https://spoter.ge/**", async (route) => {
      if (route.request().url().endsWith(".webp"))
        await route.fulfill({ contentType: "image/webp", body: original });
      else
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: before.replace(
            "</head>",
            '<style>body{margin:0}[data-testid="game-image-frame"]{width:1000px;height:666.25px;position:relative;overflow:hidden}[data-testid="game-image-plane"]{width:1000px;height:666.25px;position:relative!important;transform:none!important;top:0!important;left:0!important}[data-testid="game-image-plane"]>img{width:1000px;height:666.25px}</style></head>',
          ),
        });
    });
    let sent = 0;
    context.on("request", (request) => {
      if (request.url() === "http://127.0.0.1:8765/v1/predict") {
        const body = request.postDataJSON();
        expect(Object.keys(body).sort()).toEqual(["heads", "image"]);
        expect(Buffer.from(body.image, "base64")).toEqual(original);
        expect(body.heads).toHaveLength(2);
        for (const head of body.heads)
          expect(Object.keys(head).sort()).toEqual(["box", "id"]);
        sent++;
      }
    });
    const page = await context.newPage();
    await page.goto("https://spoter.ge/practice");
    const host = page.locator("#sightlines-extension");
    await expect(
      host.getByLabel("დიაგნოსტიკური რეჟიმი", { exact: true }),
    ).toBeChecked();
    await expect.poll(() => sent, { timeout: 75000 }).toBe(1);
    await expect(host.locator(".sl-stage")).toContainText("Gaze-LLE", {
      timeout: 75000,
    });
    await expect(host.locator(".sl-stage")).not.toContainText("…", {
      timeout: 75000,
    });
    await expect(
      host.locator(".sl-muted").filter({ hasText: "Gaze-LLE რუკები:" }),
    ).toContainText("Gaze-LLE რუკები: 2");
    expect(sent).toBe(1);
    await expect(host.locator('img[alt*="ორიგინალი სახე"]')).toHaveCount(2);
    const originalX = await host.getByTestId("sl-x").textContent();
    const originalY = await host.getByTestId("sl-y").textContent();
    await host
      .locator("summary")
      .filter({ hasText: "მოთამაშეების კორექცია" })
      .click();
    const correction = host.getByLabel("მოთამაშე 1 კუთხის კორექცია", {
      exact: true,
    });
    await expect(correction).toHaveAttribute("min", "-90");
    await expect(correction).toHaveAttribute("max", "90");
    await expect(correction).toHaveAttribute("step", ".1");
    await correction.focus();
    await page.keyboard.press("ArrowRight");
    await expect(correction).toHaveValue("0.1");
    await host
      .getByRole("button", {
        name: "ავტომატური მნიშვნელობის აღდგენა",
        exact: true,
      })
      .first()
      .click();
    await expect(correction).toHaveValue("0");
    await expect(host.getByTestId("sl-x")).toHaveText(originalX!);
    await expect(host.getByTestId("sl-y")).toHaveText(originalY!);
    await host.getByLabel("მოთამაშე 1 ჩართვა", { exact: true }).uncheck();
    await expect(host.getByTestId("sl-x")).toHaveText(originalX!);
    await expect(host.getByTestId("prediction-outcome")).toContainText(
      "წინა შეფასება",
    );
    await host
      .getByRole("button", {
        name: "ავტომატური მნიშვნელობის აღდგენა",
        exact: true,
      })
      .first()
      .click();
    await expect(host.getByTestId("sl-x")).toHaveText(originalX!);
    await page.screenshot({
      path: "test-results/local-gaze.png",
      fullPage: true,
    });
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: {
          ...(settings as Record<string, unknown>),
          localGaze: false,
        },
      });
    });
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "approximate",
      {
        timeout: 15000,
      },
    );
    await expect(host.getByTestId("sl-x")).not.toHaveText("—");
    await expect(host.getByTestId("prediction-center-dot")).toBeVisible();
    expect(sent).toBe(1);
  } finally {
    await context.close();
    await rm(temp, { recursive: true, force: true });
  }
});
