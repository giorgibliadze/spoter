import {launchExtensionContext} from "./launch";
import type { Settings, PracticeResult } from "../../src/types";
import {
  test,
  expect,
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dist = fileURLToPath(new URL("../../dist", import.meta.url));
const fixtures = fileURLToPath(
  new URL("../../../tests/fixtures/spoter/", import.meta.url),
);
test.describe.configure({ mode: "serial" });
let context: BrowserContext, sw: Worker, extensionId: string, page: Page;
function documentFixture(name = "before.html") {
  let html = readFileSync(fixtures + name, "utf8");
  html = html.replace(
    "</head>",
    `<style>body{margin:24px;background:#172131;color:white;font:14px Arial} [data-testid="game-image-frame"]{position:relative;width:1000px;height:666.25px;overflow:hidden;margin-top:40px} [data-testid="game-image-plane"],[data-testid="game-pin-plane"]{position:absolute;top:50%;left:50%;transform-origin:top left;pointer-events:none} [data-testid="game-image-plane"]>img{width:100%;height:100%;object-fit:fill} [data-testid="game-revealed-ball"]{position:absolute;aspect-ratio:1}</style></head>`,
  );
  html = html.replace(
    "<body>",
    '<body><button id="native-control">საიტის ღილაკი</button><output id="native-count">0</output>',
  );
  html = html.replace(
    "</body>",
    '<script>document.getElementById("native-control").onclick=()=>document.getElementById("native-count").textContent=String(Number(document.getElementById("native-count").textContent)+1);document.querySelector("[data-testid=game-image-frame]").addEventListener("click",()=>{window.nativeSelections=(window.nativeSelections||0)+1;});</script></body>',
  );
  return html;
}
test.beforeAll(async () => {
  context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    viewport: { width: 1300, height: 950 },
  });
  await context.route("https://spoter.ge/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/assets/practice-game-")) {
      try {
        await route.fulfill({
          status: 200,
          contentType: "image/webp",
          body: readFileSync(fixtures + url.pathname.split("/").pop()),
        });
      } catch {
        await route.fulfill({ status: 404, body: "" });
      }
    } else
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: documentFixture(),
      });
  });
  sw =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  extensionId = new URL(sw.url()).hostname;
  page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") console.log("BROWSER", message.text());
  });
  page.on("pageerror", (error) => console.log("PAGE", error.message));
});
test.afterAll(async () => {
  await context?.close();
});
test("loads the actual MV3 extension and initializes packaged models for the supplied sports photo", async () => {
  await page.goto("https://spoter.ge/practice");
  const panel = page.locator("#sightlines-extension");
  await expect(panel).toBeAttached();
  await expect(panel.getByTestId("prediction-outcome")).toHaveAttribute(
    "data-status",
    "approximate",
    {
      timeout: 70000,
    },
  );
  await expect(panel.getByTestId("sl-x")).not.toHaveText("—");
  await expect(panel.getByTestId("prediction-center-dot")).toBeVisible();
  await panel.getByRole("button", { name: "AI ანალიზი", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "ხელახალი ანალიზი", exact: true }),
  ).toBeEnabled({ timeout: 70000 });
  await panel
    .getByRole("button", { name: "ხელახალი ანალიზი", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "AI ანალიზი", exact: true }),
  ).toBeEnabled({ timeout: 70000 });
  await expect(panel.getByTestId("prediction-outcome")).toHaveAttribute(
    "data-status",
    "approximate",
  );
  await panel.getByLabel("დიაგნოსტიკური რეჟიმი", { exact: true }).check();
  await expect(
    panel.locator(".sl-muted").filter({ hasText: "აღმოჩენილი სახეები:" }),
  ).toContainText("აღმოჩენილი სახეები: 2");
  await page.screenshot({
    path: "test-results/extension-inference.png",
    fullPage: true,
  });
  const status = await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://spoter.ge/*" });
    return await chrome.tabs.sendMessage(tab.id!, { type: "STATUS" });
  });
  expect(status.status.players).toBe(2);
  expect(status.status.modelStatus).toContain("მზადაა");
});

test("popup settings persist and manual rays place an exact marker without placing site selections", async () => {
  const host = page.locator("#sightlines-extension");
  await page.locator("#native-control").click();
  await expect(page.locator("#native-count")).toHaveText("1");
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await popup.getByLabel("ავტომატური ანალიზი", { exact: true }).uncheck();
  await popup
    .getByLabel("მუშაობის რეჟიმი", { exact: true })
    .selectOption("manual");
  await popup.getByLabel("მზერის ხაზები", { exact: true }).check();
  await popup.getByLabel("ვარჯიშის შედეგის შემოწმება", { exact: true }).check();
  await popup.close();
  await page.bringToFront();
  await host.getByRole("button", { name: "გასუფთავება", exact: true }).click();
  await expect(host.getByTestId("sl-x")).toHaveText("—");
  const header = host.locator("header");
  await header.scrollIntoViewIfNeeded();
  const box = await header.boundingBox();
  if (!box) throw new Error("panel missing");
  await page.mouse.move(box.x + 90, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(1100, 30, { steps: 8 });
  await page.mouse.up();
  const before = await page.evaluate(() =>
    Number(
      (window as unknown as { nativeSelections?: number }).nativeSelections ??
        0,
    ),
  );
  const image = page.locator('[data-testid="game-image-plane"] > img');
  const r = await image.boundingBox();
  if (!r) throw new Error("image missing");
  for (const [x, y] of [
    [200, 800],
    [800, 200],
    [1400, 800],
    [800, 200],
  ])
    await page.mouse.click(
      r.x + (x / 1600) * r.width,
      r.y + (y / 1066) * r.height,
    );
  await expect(host.getByTestId("sl-x")).toHaveText("800.00");
  await expect(host.getByTestId("sl-y")).toHaveText("200.00");
  expect(
    await page.evaluate(() =>
      Number(
        (window as unknown as { nativeSelections?: number }).nativeSelections ??
          0,
      ),
    ),
  ).toBe(before);
  const dot = host.getByTestId("prediction-center-dot");
  await expect(dot).toHaveAttribute("fill", "#ff0000");
  await expect(dot).toHaveAttribute("r", "2");
  await expect(dot).toBeVisible();
  const position = await dot.evaluate((el) => {
    const d = el.getBoundingClientRect();
    const r = document
      .querySelector('[data-testid="game-image-plane"] img')!
      .getBoundingClientRect();
    return {
      dx: d.left + d.width / 2 - (r.left + r.width * 0.5),
      dy: d.top + d.height / 2 - (r.top + (r.height * 200) / 1066),
      width: d.width,
    };
  });
  expect(Math.abs(position.dx)).toBeLessThan(0.01);
  expect(Math.abs(position.dy)).toBeLessThan(0.01);
  expect(position.width).toBe(4);
  await host.getByLabel("სამიზნის ჩვენება", { exact: true }).uncheck();
  await expect(host.getByTestId("prediction-crosshair")).toBeHidden();
  await host.getByLabel("სამიზნის ჩვენება", { exact: true }).check();
  await expect(dot).toBeVisible();
  await page.screenshot({
    path: "test-results/extension-manual.png",
    fullPage: true,
  });
  const saved = (await sw.evaluate(
    async () => (await chrome.storage.local.get("settings")).settings,
  )) as Settings;
  expect(saved.mode).toBe("manual");
  expect(saved.showRays).toBe(true);
  expect(saved.panelX).toBeGreaterThan(900);
});

test("marker follows native zoom/pan/DPR and fullscreen while original coordinates stay fixed", async () => {
  const host = page.locator("#sightlines-extension");
  const runner = page
    .frames()
    .find((f) => f.url().includes("/src/analysis/runner.html"))!;
  expect(runner).toBeTruthy();
  await runner.evaluate(() => {
    const original = Worker.prototype.postMessage;
    Object.assign(window, { __analysisRequests: 0 });
    Worker.prototype.postMessage = function (
      message: unknown,
      options?: Transferable[] | StructuredSerializeOptions,
    ) {
      if (
        message &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "analyze"
      )
        (window as unknown as { __analysisRequests: number })
          .__analysisRequests++;
      Reflect.apply(original, this, [message, options]);
    };
  });
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(
      '[data-testid="game-image-plane"]',
    )!.style.transform =
      "translate3d(-120px, 60px, 0px) scale(1.8) translate(-50%, -50%)";
  });
  await expect(host.getByTestId("sl-x")).toHaveText("800.00");
  await expect(host.getByTestId("sl-y")).toHaveText("200.00");
  await expect
    .poll(() =>
      host.getByTestId("prediction-center-dot").evaluate((el) => {
        const d = el.getBoundingClientRect();
        const r = document
          .querySelector('[data-testid="game-image-plane"] img')!
          .getBoundingClientRect();
        return Math.max(
          Math.abs(d.left + d.width / 2 - (r.left + r.width * 0.5)),
          Math.abs(d.top + d.height / 2 - (r.top + (r.height * 200) / 1066)),
          Math.abs(d.width - 4),
        );
      }),
    )
    .toBeLessThan(0.01);
  await sw.evaluate(async () => {
    const { settings: stored } = await chrome.storage.local.get("settings");
    const settings = stored as Settings;
    await chrome.storage.local.set({
      settings: {
        ...settings,
        debug: false,
        showRays: false,
        showLandmarks: false,
        showBody: false,
        showHeatmap: false,
      },
    });
  });
  await expect(host.getByTestId("prediction-center-dot")).toBeVisible();
  const savedTransform = await page.evaluate(() => {
    const plane = document.querySelector<HTMLElement>(
      '[data-testid="game-image-plane"]',
    )!;
    const old = plane.style.transform;
    plane.style.transform =
      "translate(-50%, -50%) rotate(13deg) skewX(7deg) scale(.9)";
    const probe = document.createElement("span");
    probe.id = "coordinate-probe";
    probe.style.cssText = `position:absolute;left:50%;top:${(200 / 1066) * 100}%;width:0;height:0`;
    plane.append(probe);
    return old;
  });
  await expect
    .poll(() =>
      host.getByTestId("prediction-center-dot").evaluate((el) => {
        const d = el.getBoundingClientRect(),
          p = document
            .getElementById("coordinate-probe")!
            .getBoundingClientRect();
        return Math.max(
          Math.abs(d.left + d.width / 2 - p.left),
          Math.abs(d.top + d.height / 2 - p.top),
          Math.abs(d.width - 4),
        );
      }),
    )
    .toBeLessThan(0.03);
  await page.evaluate((transform) => {
    document.querySelector<HTMLElement>(
      '[data-testid="game-image-plane"]',
    )!.style.transform = transform;
    document.getElementById("coordinate-probe")!.remove();
  }, savedTransform);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1300,
    height: 950,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(2);
  await expect
    .poll(() =>
      host
        .locator('canvas:not([data-testid="original-match-overlay"])')
        .evaluate(
          (c: HTMLCanvasElement) => c.width / Number.parseFloat(c.style.width),
        ),
    )
    .toBe(2);
  await expect(host.getByTestId("sl-x")).toHaveText("800.00");
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.id = "fixture-fullscreen";
    button.textContent = "სრული ეკრანი";
    button.onclick = () =>
      void document
        .querySelector<HTMLElement>('[data-testid="game-image-frame"]')!
        .requestFullscreen();
    document.body.prepend(button);
  });
  await page.locator("#fixture-fullscreen").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getElementById("sightlines-extension")!.parentElement ===
          document.fullscreenElement,
      ),
    )
    .toBe(true);
  await expect(host.getByTestId("sl-x")).toHaveText("800.00");
  await expect(host.getByTestId("prediction-center-dot")).toBeVisible();
  expect(
    await host
      .getByTestId("prediction-center-dot")
      .evaluate((el) => el.getBoundingClientRect().width),
  ).toBe(4);
  await page.evaluate(() => document.exitFullscreen());
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  expect(
    await runner.evaluate(
      () =>
        (window as unknown as { __analysisRequests: number })
          .__analysisRequests,
    ),
  ).toBe(0);
});

test("practice comparison uses the pre-reveal prediction and saves errors only after the answer appears", async () => {
  await page.evaluate(() => {
    const plane = document.querySelector('[data-testid="game-image-plane"]')!;
    const reveal = document.createElement("div");
    reveal.setAttribute("data-testid", "game-revealed-ball");
    reveal.style.cssText =
      "position:absolute;left:53.15%;top:58.1%;width:7.15%;aspect-ratio:1;";
    plane.append(reveal);
  });
  const host = page.locator("#sightlines-extension");
  await expect(host.locator(".sl-practice")).toContainText("850.40, 619.35");
  const records = (await sw.evaluate(
    async () => (await chrome.storage.local.get("practice")).practice,
  )) as PracticeResult[];
  expect(records).toHaveLength(1);
  expect(records[0].predicted.x).toBeCloseTo(800);
  expect(records[0].predicted.y).toBeCloseTo(200);
  expect(records[0].actual.x).toBeCloseTo(850.4);
  expect(records[0].actual.y).toBeCloseTo(619.346);
  expect(records[0].error).toBeCloseTo(Math.hypot(50.4, 419.346));
  expect(records[0].predictedAt <= records[0].revealedAt).toBe(true);
  expect(records[0].method).toBe("manual");
  await host
    .getByRole("button", { name: "კორექციის დასრულება", exact: true })
    .click();
  await page.locator("#native-control").click();
  await expect(page.locator("#native-count")).toHaveText("2");
});

test("SPA photo replacement/remount clears stale coordinates, reuses cached inference and settings survive reload", async () => {
  const host = page.locator("#sightlines-extension");
  await page.evaluate(() => {
    document.querySelector('[data-testid="game-revealed-ball"]')?.remove();
    document.querySelector<HTMLImageElement>(
      '[data-testid="game-image-plane"] img',
    )!.src = "/assets/practice-game-5-GYdofYyZ.webp";
    history.pushState({}, "", "/practice/second");
  });
  await expect(host.getByTestId("sl-x")).toHaveText("—");
  await expect(host.getByTestId("prediction-crosshair")).toBeHidden();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(
    popup.getByLabel("მუშაობის რეჟიმი", { exact: true }),
  ).toHaveValue("manual");
  await popup
    .getByLabel("მუშაობის რეჟიმი", { exact: true })
    .selectOption("automatic");
  await popup.getByLabel("ავტომატური ანალიზი", { exact: true }).check();
  await popup.close();
  await page.bringToFront();
  await expect
    .poll(
      async () => {
        return (
          await sw.evaluate(async () => {
            const [tab] = await chrome.tabs.query({
              url: "https://spoter.ge/*",
            });
            return await chrome.tabs.sendMessage(tab.id!, { type: "STATUS" });
          })
        ).status.busy;
      },
      { timeout: 60000 },
    )
    .toBe(false);
  await expect(host.locator(".sl-stage")).not.toContainText("…", {
    timeout: 60000,
  });
  await page.evaluate(() => {
    const plane = document.querySelector('[data-testid="game-image-plane"]')!,
      old = plane.querySelector("img")!;
    old.replaceWith(old.cloneNode(true));
  });
  await expect(host.locator(".sl-stage")).not.toContainText("…", {
    timeout: 60000,
  });
  await expect(host.getByLabel("მუშაობის რეჟიმი", { exact: true })).toHaveValue(
    "automatic",
  );
  await host
    .getByRole("button", { name: "პანელის დამალვა", exact: true })
    .click();
  await expect(host.locator(".sl-panel")).not.toBeVisible();
  const popup2 = await context.newPage();
  await popup2.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(
    popup2.getByLabel("მცურავი პანელი", { exact: true }),
  ).not.toBeChecked();
  await popup2.getByLabel("მცურავი პანელი", { exact: true }).check();
  await popup2.getByLabel("გაფართოება ჩართულია", { exact: true }).uncheck();
  await popup2.close();
  await expect(
    host.locator('canvas:not([data-testid="original-match-overlay"])'),
  ).not.toBeVisible();
  await page.reload();
  await expect(host.locator(".sl-panel")).not.toBeVisible();
  const popup3 = await context.newPage();
  await popup3.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(
    popup3.getByLabel("გაფართოება ჩართულია", { exact: true }),
  ).not.toBeChecked();
  await popup3
    .getByRole("button", { name: "პარამეტრების აღდგენა", exact: true })
    .click();
  await expect(
    popup3.getByLabel("გაფართოება ჩართულია", { exact: true }),
  ).toBeChecked();
  await popup3.close();
  await page.bringToFront();
  await expect(host.locator(".sl-panel")).toBeVisible();
});

test("a manually selected face region runs real landmark inference without placing native pins", async () => {
  await page.goto("https://spoter.ge/practice");
  const host = page.locator("#sightlines-extension");
  await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
    "data-status",
    "approximate",
    {
      timeout: 70000,
    },
  );
  await host
    .getByRole("button", { name: "გამოტოვებული სახის მონიშვნა", exact: true })
    .click();
  const before = await page.evaluate(() =>
    Number(
      (window as unknown as { nativeSelections: number }).nativeSelections ?? 0,
    ),
  );
  const r = await page
    .locator('[data-testid="game-image-plane"] > img')
    .boundingBox();
  if (!r) throw new Error("Missing image");
  // Region identifies the visible face only; no answer coordinates enter inference.
  for (const [x, y] of [
    [820, 670],
    [940, 790],
  ])
    await page.mouse.click(
      r.x + (x / 1600) * r.width,
      r.y + (y / 1066) * r.height,
    );
  await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
    "data-status",
    "approximate",
    {
      timeout: 70000,
    },
  );
  await expect(
    host.locator(".sl-muted").filter({ hasText: "ანალიზის ხარისხი:" }),
  ).toContainText("სახის არე ხელით არჩეულია");
  expect(
    await page.evaluate(() =>
      Number(
        (window as unknown as { nativeSelections: number }).nativeSelections ??
          0,
      ),
    ),
  ).toBe(before);
});
