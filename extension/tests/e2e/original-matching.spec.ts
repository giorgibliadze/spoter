import {launchExtensionContext} from "./launch";
import { test, expect, chromium, type Page } from "@playwright/test";
import { readFile, mkdtemp, cp, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
async function clickSource(
  image: ReturnType<Page["locator"]>,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  await image.scrollIntoViewIfNeeded();
  const r = await image.boundingBox();
  if (!r) throw new Error("Missing image");
  await image.click({
    position: { x: (x / width) * r.width, y: (y / height) * r.height },
  });
}
async function setup(service = false) {
  const folder = await mkdtemp(resolve(tmpdir(), "sightlines-original-test-")),
    dist = resolve(folder, "extension");
  await cp(resolve("dist"), dist, { recursive: true });
  if (service) {
    const m = JSON.parse(
      await readFile(resolve(dist, "manifest.json"), "utf8"),
    );
    m.host_permissions.push("http://127.0.0.1/*");
    await writeFile(resolve(dist, "manifest.json"), JSON.stringify(m));
  }
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1400, height: 1000 },
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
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
  await sw.evaluate(async (originalService) => {
    await chrome.storage.local.set({
      settings: { automatic: false, originalService, enabled: true },
    });
  }, service);
  const fixture = await readFile(
    resolve("../tests/fixtures/spoter/before.html"),
    "utf8",
  );
  await context.route("https://spoter.ge/**", async (route) => {
    if (route.request().url().endsWith(".webp")) {
      const file = route.request().url().includes("game-5")
        ? "practice-game-5-GYdofYyZ.webp"
        : "practice-game-4-CqH9KIBQ.webp";
      await route.fulfill({
        contentType: "image/webp",
        body: await readFile(resolve("../tests/fixtures/spoter", file)),
      });
    } else
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: fixture.replace(
          "</head>",
          '<style>body{margin:24px;background:#172131}[data-testid="game-image-frame"]{position:relative;width:1000px;height:666.25px;overflow:hidden;margin-top:40px}[data-testid="game-image-plane"]{position:absolute;top:50%;left:50%;pointer-events:none}[data-testid="game-image-plane"]>img{width:100%;height:100%}</style></head>',
        ),
      });
  });
  const page = await context.newPage();
  await page.goto("https://spoter.ge/practice");
  const host = page.locator("#sightlines-extension"),
    section = host.getByTestId("original-search-section");
  await section.locator("summary").click();
  await expect(section.getByTestId("original-status")).toContainText(
    "ორიგინალი მზადაა",
    { timeout: 30000 },
  );
  await section
    .getByLabel("ორიგინალის ატვირთვა", { exact: true })
    .setInputFiles(resolve("tests/fixtures/original-candidate-crop.png"));
  await expect(section.getByTestId("original-status")).toContainText(
    "კანდიდატი დამატებულია",
  );
  return { context, page, host, section, folder };
}

test("browser-only original comparison, manual homography and center transfer remain local and aligned", async () => {
  const { context, page, host, section, folder } = await setup();
  let externalUploads = 0;
  context.on("request", (r) => {
    if (r.method() === "POST" && !r.url().startsWith("https://spoter.ge/"))
      externalUploads++;
  });
  try {
    await section
      .getByRole("button", { name: "ფოტოების შედარება", exact: true })
      .click();
    await expect(section.getByTestId("original-status")).toContainText(
      "საწყისი მსგავსება გამოთვლილია",
      { timeout: 30000 },
    );
    await section
      .getByRole("button", { name: "ხელით გასწორება", exact: true })
      .click();
    const source = section.getByAltText("კანდიდატი ორიგინალი შედარებისთვის"),
      game = section.getByAltText("თამაშის ფოტო შესაბამისობებისთვის");
    for (const [x, y] of [
      [100, 100],
      [1000, 100],
      [1000, 700],
      [100, 700],
    ]) {
      await clickSource(source, x, y, 1200, 800);
      await clickSource(game, x + 200, y + 150, 1600, 1066);
    }
    await section
      .locator("summary")
      .filter({ hasText: "შესაბამისობების ზუსტი კოორდინატები" })
      .click();
    for (const [i, [x, y]] of [
      [100, 100],
      [1000, 100],
      [1000, 700],
      [100, 700],
    ].entries())
      for (const [side, axis, value] of [
        ["candidate", "x", x],
        ["candidate", "y", y],
        ["game", "x", x + 200],
        ["game", "y", y + 150],
      ] as const)
        await section
          .getByLabel(`შესაბამისობა ${i + 1} ${side} ${axis}`, { exact: true })
          .fill(String(value));
    await section
      .getByRole("button", { name: "შესაბამისობებით გასწორება", exact: true })
      .click();
    await expect(section.getByTestId("original-status")).toContainText(
      "ხელით გასწორება: 4/4",
      { timeout: 30000 },
    );
    await section
      .getByRole("button", {
        name: "ხელით გასწორების დადასტურება",
        exact: true,
      })
      .click();
    await section
      .getByRole("button", { name: "ბურთის ხელით მონიშვნა", exact: true })
      .click();
    await clickSource(source, 300, 300, 1200, 800);
    await section.getByLabel("ბურთის კანდიდატი X", { exact: true }).fill("300");
    await section.getByLabel("ბურთის კანდიდატი Y", { exact: true }).fill("300");
    await expect(section.getByTestId("original-x")).toHaveText("500.000");
    await expect(section.getByTestId("original-y")).toHaveText("450.000");
    await section
      .getByLabel("ბურთის იდენტობა და ცენტრი გადავამოწმე", { exact: true })
      .check();
    await expect(host.getByTestId("original-match-overlay")).toBeVisible();
    await expect(host.getByTestId("original-match-overlay")).toHaveCSS(
      "pointer-events",
      "none",
    );
    await section
      .getByRole("button", { name: "შედეგების გაერთიანება", exact: true })
      .click();
    await expect(section).toContainText("საბოლოო წყარო: შემოწმებული ორიგინალი");
    await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(
        '[data-testid="game-image-plane"]',
      )!;
      p.style.transform =
        "translate3d(-140px,-90px,0) scale(1.4) translate(-50%,-50%)";
    });
    await expect(section.getByTestId("original-x")).toHaveText("500.000");
    expect(externalUploads).toBe(0);
    await page.screenshot({
      path: "test-results/original-manual.png",
      fullPage: true,
    });
    await page.evaluate(() => {
      document.querySelector<HTMLImageElement>(
        '[data-testid="game-image-plane"] img',
      )!.src = "/assets/practice-game-5-GYdofYyZ.webp";
    });
    await expect(section).toContainText("აღმოჩენილი ფოტოები: 0");
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("local OpenCV performs real registration and reports no invented ball", async () => {
  test.skip(
    process.env.LOCAL_ORIGINAL_TEST !== "1",
    "Requires optional OpenCV service",
  );
  const { context, page, section, folder } = await setup(true);
  try {
    await section
      .getByRole("button", { name: "ავტომატური გასწორება", exact: true })
      .click();
    await expect(section.getByTestId("original-status")).toContainText(
      "გეომეტრია და ხილული ტექსტურა ემთხვევა",
      { timeout: 45000 },
    );
    await section
      .getByRole("button", { name: "ბურთის ამოცნობა", exact: true })
      .click();
    await expect(section.getByTestId("original-status")).toContainText(
      "მოდელმა სპორტული ბურთი ვერ გამოავლინა",
      { timeout: 45000 },
    );
    await section
      .getByRole("button", { name: "ბურთის ხელით მონიშვნა", exact: true })
      .click();
    await clickSource(
      section.getByAltText("კანდიდატი ორიგინალი შედარებისთვის"),
      300,
      300,
      1200,
      800,
    );
    const x = Number(await section.getByTestId("original-x").textContent()),
      y = Number(await section.getByTestId("original-y").textContent());
    expect(Math.hypot(x - 500, y - 450)).toBeLessThan(5);
    await section
      .getByLabel("ორიგინალის ატვირთვა", { exact: true })
      .setInputFiles(
        resolve("../tests/fixtures/spoter/practice-game-5-GYdofYyZ.webp"),
      );
    await section
      .getByRole("button", { name: "ავტომატური გასწორება", exact: true })
      .click();
    await expect(section.getByTestId("original-status")).toContainText(
      /ვერ მოიძებნა|არასაკმარისია/,
      { timeout: 45000 },
    );
    await expect(section.getByTestId("original-x")).toHaveCount(0);
    await page.screenshot({
      path: "test-results/original-rejected.png",
      fullPage: true,
    });
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
