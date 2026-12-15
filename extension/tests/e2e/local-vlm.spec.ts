import { test, expect, chromium } from "@playwright/test";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import type { Settings } from "../../src/types";
test("real browser-local ONNX multimodal inference, no image upload, offline model cache", async () => {
  test.skip(
    process.env.LOCAL_VLM_TEST !== "1",
    "Downloads real model weights; opt-in long-running Chrome inference",
  );
  test.setTimeout(1200000);
  const context = await chromium.launchPersistentContext("", {
    ignoreHTTPSErrors: true,
    channel: "chromium",
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging"],
    viewport: { width: 1400, height: 1000 },
  });
  let peakRssMiB = 0,
    memoryTimer: ReturnType<typeof setInterval> | undefined;
  try {
    const setupPage = await context.newPage();
    const cdp = await context.browser()!.newBrowserCDPSession();
    memoryTimer = setInterval(() => {
      void cdp
        .send("SystemInfo.getProcessInfo")
        .then(({ processInfo }) => {
          const ids = processInfo.map((p: { id: number }) => p.id).join(",");
          const rss =
            execFileSync("ps", ["-o", "rss=", "-p", ids], { encoding: "utf8" })
              .trim()
              .split(/\s+/)
              .reduce((n, s) => n + Number(s), 0) / 1024;
          if (Number.isFinite(rss)) peakRssMiB = Math.max(peakRssMiB, rss);
        })
        .catch(() => {});
    }, 2000);
    console.log(
      "CDP EXTENSION",
      await cdp.send("Extensions.loadUnpacked", { path: resolve("dist") }),
    );
    console.log(
      "VLM LAUNCHED",
      context.serviceWorkers().map((w) => w.url()),
    );
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker", { timeout: 15000 }));
    console.log("VLM WORKER", sw.url());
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
    let downloads = 0,
      offline = false;
    const outbound: { method: string; url: string }[] = [];
    context.on("request", (request) => {
      if (request.url().startsWith("http"))
        outbound.push({
          method: request.method(),
          url: new URL(request.url()).origin + new URL(request.url()).pathname,
        });
    });
    await context.route("https://huggingface.co/**", async (route) => {
      downloads++;
      if (offline) {
        await route.abort();
        return;
      }
      await route.continue();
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
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(15000);
    page.on("console", (m) =>
      console.log("VLM BROWSER", m.type(), m.text().slice(0, 600)),
    );
    page.on("pageerror", (e) => console.log("VLM PAGE", e.message));
    console.log("VLM ROUTES READY");
    await page.goto("https://spoter.ge/practice");
    console.log("VLM NAVIGATED");
    const host = page.locator("#sightlines-extension");
    const section = host.getByTestId("local-vlm-section");
    await section.locator("summary").first().click();
    console.log("VLM SECTION OPENED");
    await expect(
      section.getByRole("button", { name: "უფასო AI ანალიზი", exact: true }),
    ).toBeEnabled();
    expect(downloads).toBe(0);
    await section
      .getByLabel("ადგილობრივი მოდელი", { exact: true })
      .selectOption("smolvlm");
    await section
      .getByLabel("გამოთვლის მოწყობილობა", { exact: true })
      .selectOption("auto");
    await section
      .getByRole("button", { name: "უფასო AI ანალიზი", exact: true })
      .click();
    console.log("VLM CLICKED");
    await expect(section.getByTestId("local-vlm-result")).toBeVisible({
      timeout: 600000,
    });
    await expect(
      section.getByRole("button", { name: "უფასო AI ანალიზი", exact: true }),
    ).toBeEnabled();
    const results = await sw.evaluate(
      async () =>
        (await chrome.storage.local.get("localVlmResults")).localVlmResults,
    );
    console.log("ACTUAL VLM RESULT", JSON.stringify(results));
    await writeFile(
      "LOCAL-VLM-RESULTS.json",
      JSON.stringify({ results, downloads, outbound, peakRssMiB }, null, 2),
    );
    expect(
      Object.values(results as Record<string, { raw: string }>)[0].raw.length,
    ).toBeGreaterThan(2);
    expect(outbound.every((r) => r.method === "GET")).toBe(true);
    expect(
      outbound.every(
        (r) =>
          ["spoter.ge", "huggingface.co"].includes(new URL(r.url).hostname) ||
          new URL(r.url).hostname.endsWith(".hf.co"),
      ),
    ).toBe(true);
    const downloaded = downloads;
    await section
      .getByRole("button", { name: "უფასო AI ანალიზი", exact: true })
      .click();
    await expect(section.getByTestId("local-vlm-result")).toContainText(
      "ქეში",
      { timeout: 30000 },
    );
    expect(downloads).toBe(downloaded);
    // Next selected model evaluates an alternative with genuine structured localization.
    await section
      .getByLabel("ადგილობრივი მოდელი", { exact: true })
      .selectOption("florence");
    await section
      .getByRole("button", { name: "უფასო AI ანალიზი", exact: true })
      .click();
    await expect(section.getByTestId("local-vlm-result")).toContainText(
      "Florence-2",
      { timeout: 600000 },
    );
    const evaluated = await sw.evaluate(
      async () =>
        (await chrome.storage.local.get("localVlmResults")).localVlmResults,
    );
    await writeFile(
      "LOCAL-VLM-RESULTS.json",
      JSON.stringify(
        { results: evaluated, downloads, outbound, peakRssMiB },
        null,
        2,
      ),
    );
    console.log("ACTUAL FLORENCE RESULT", JSON.stringify(evaluated));
    const grounded = Object.values(
      evaluated as Record<
        string,
        {
          model: string;
          raw: string;
          objects: { label: string; box: number[] }[];
        }
      >,
    ).find((r) => r.model === "florence")!;
    expect(grounded.raw.trim().length).toBeGreaterThan(10);
    expect(
      grounded.objects.filter((o) => /person|human face/i.test(o.label)).length,
    ).toBeGreaterThanOrEqual(2);
    expect(grounded.objects.every((o) => o.box.every(Number.isFinite))).toBe(
      true,
    );

    // Verify genuine CPU inference too; result cache is distinct from GPU mode.
    await section
      .getByLabel("ადგილობრივი მოდელი", { exact: true })
      .selectOption("smolvlm");
    await section
      .getByLabel("გამოთვლის მოწყობილობა", { exact: true })
      .selectOption("wasm");
    await section
      .getByRole("button", { name: "უფასო AI ანალიზი", exact: true })
      .click();
    await expect(section.getByTestId("local-vlm-result")).toContainText(
      "wasm",
      { timeout: 600000 },
    );
    const allBackends = await sw.evaluate(
      async () =>
        (await chrome.storage.local.get("localVlmResults")).localVlmResults,
    );
    await writeFile(
      "LOCAL-VLM-RESULTS.json",
      JSON.stringify(
        { results: allBackends, downloads, outbound, peakRssMiB },
        null,
        2,
      ),
    );
    // Remove only inference-result cache. Weights must survive worker/page recreation.
    offline = true;
    const beforeOffline = downloads;
    await sw.evaluate(async () => {
      await chrome.storage.local.remove("localVlmResults");
    });
    await page.reload();
    await section.locator("summary").first().click();
    await section
      .getByLabel("ადგილობრივი მოდელი", { exact: true })
      .selectOption("florence");
    await section
      .getByLabel("გამოთვლის მოწყობილობა", { exact: true })
      .selectOption("auto");
    await section
      .getByRole("button", { name: "უფასო AI ანალიზი", exact: true })
      .click();
    await expect(section.getByTestId("local-vlm-result")).toContainText(
      "Florence-2",
      { timeout: 600000 },
    );
    expect(downloads).toBe(beforeOffline);
  } finally {
    if (memoryTimer) clearInterval(memoryTimer);
    console.log("Browser test peak summed RSS MiB", peakRssMiB);
    await context.close().catch(() => {});
  }
});
