import { test, expect } from "@playwright/test";
test("image import, drawing, prediction, practice persistence and history export", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "სად არის ბურთი?" }),
  ).toBeVisible();
  // Synthetic blank fixture tests interaction and does not represent an AI result.
  const bytes = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 1066;
    const x = c.getContext("2d")!;
    x.fillStyle = "#2a4940";
    x.fillRect(0, 0, 1600, 1066);
    return Array.from(
      Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (s) =>
        s.charCodeAt(0),
      ),
    );
  });
  await expect(page.locator("input[type=file]")).toBeEnabled();
  await page.locator("input[type=file]").setInputFiles({
    name: "coordinate-fixture.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator(".editor-heading .chip")).toHaveText("1600 × 1066");
  const canvas = page.locator("canvas").first();
  const rect = await canvas.boundingBox();
  if (!rect) throw new Error("canvas missing");
  const scale = Math.min((rect.width - 48) / 1600, (rect.height - 48) / 1066);
  const ox = (rect.width - 1600 * scale) / 2,
    oy = (rect.height - 1066 * scale) / 2;
  const click = async (x: number, y: number) =>
    canvas.click({ position: { x: ox + x * scale, y: oy + y * scale } });
  await click(200, 800);
  await click(800, 200);
  await click(1400, 800);
  await click(800, 200);
  await expect(
    page.getByRole("button", { name: "კოორდინატების კოპირება" }),
  ).toBeEnabled();
  await expect(page.locator(".coordinate-row strong").first()).toHaveText(
    "800.0",
  );
  await expect(page.locator(".coordinate-row strong").nth(1)).toHaveText(
    "200.0",
  );
  await page.screenshot({
    path: "test-results/manual-analysis.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "მასშტაბის გაზრდა", exact: true })
    .click();
  await expect(page.locator(".coordinate-row strong").first()).toHaveText(
    "800.0",
  );
  await page.getByRole("button", { name: "გაუქმება", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "კოორდინატების კოპირება" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "გამეორება", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "კოორდინატების კოპირება" }),
  ).toBeEnabled();
  await page
    .locator("nav")
    .getByRole("link", { name: "პრაქტიკა", exact: true })
    .click();
  await page
    .getByRole("spinbutton", { name: "რეალური X", exact: true })
    .fill("810");
  await page
    .getByRole("spinbutton", { name: "რეალური Y", exact: true })
    .fill("210");
  await page
    .getByRole("button", { name: "შედეგის შენახვა", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "შენახულია", exact: true }),
  ).toBeVisible();
  await page
    .locator("nav")
    .getByRole("link", { name: "ისტორია", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  expect(
    parseFloat(await page.locator("tbody tr td").nth(4).innerText()),
  ).toBeCloseTo(Math.hypot(10, 10), 0);
  await page.reload();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "ექსპორტი", exact: true }).click();
  expect((await downloadPromise).suggestedFilename()).toBe(
    "ball-predictor-history.json",
  );
  expect(errors).toEqual([]);
});
test("mobile navigation and empty states remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "ფოტოს არჩევა", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.locator("nav").getByRole("link", { name: "პარამეტრები" }).click();
  await expect(
    page.getByRole("heading", { name: "პარამეტრები." }),
  ).toBeVisible();
});
test("real MediaPipe models execute locally on a blank image without inventing detections", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const bytes = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#555";
    ctx.fillRect(0, 0, 640, 480);
    return Array.from(
      Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (s) =>
        s.charCodeAt(0),
      ),
    );
  });
  await expect(page.locator("input[type=file]")).toBeEnabled();
  await page.locator("input[type=file]").setInputFiles({
    name: "blank.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes),
  });
  await page
    .getByRole("button", { name: "ავტომატური ანალიზი", exact: true })
    .click();
  await expect(page.locator(".processing")).toHaveText(
    "აღმოჩენილია 0 მოთამაშე",
    { timeout: 60000 },
  );
  await expect(page.locator(".alert")).toContainText("მოთამაშე ვერ მოიძებნა");
  expect(
    errors.filter((e) => !e.includes("favicon") && !e.startsWith("INFO:")),
  ).toEqual([]);
});
test("optional public portrait fixture produces real reviewable face landmarks", async ({
  page,
}) => {
  test.skip(
    !process.env.VISION_TEST_IMAGE_PATH,
    "Set VISION_TEST_IMAGE_PATH to a local face photograph.",
  );
  await page.goto("/");
  await expect(page.locator("input[type=file]")).toBeEnabled();
  await page
    .locator("input[type=file]")
    .setInputFiles(process.env.VISION_TEST_IMAGE_PATH!);
  await page
    .getByRole("button", { name: "ავტომატური ანალიზი", exact: true })
    .click();
  await expect(page.locator(".player-card")).toHaveCount(1, { timeout: 60000 });
  await expect(page.locator(".player-card").first()).toContainText(
    "ავტომატურად აღმოჩენილი",
  );
  await expect(
    page.locator(".player-card input[type=checkbox]").first(),
  ).not.toBeChecked();
  await page.locator(".player-card").first().click();
  await expect(page.locator(".player-card").first()).toContainText(
    "თავის მიახლოებითი კუთხეები",
  );
  await page.screenshot({
    path: "test-results/automatic-analysis.png",
    fullPage: true,
  });
});
test("MHT imports only the matched raster resource and never executes archived scripts", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("input[type=file]")).toBeEnabled();
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 1066;
    return c.toDataURL("image/png").split(",")[1];
  });
  const archive = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="fixture"',
    "",
    "--fixture",
    "Content-Type: text/html",
    "Content-Location: https://archive.invalid/practice/",
    "",
    '<script>window.__archiveExecuted=true;fetch("https://private.invalid/secret")</script><div class="game-image-plane"><img src="photo.png"></div>',
    "--fixture",
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-Location: https://archive.invalid/practice/photo.png",
    "",
    data,
    "--fixture--",
  ].join("\r\n");
  const outside: string[] = [];
  page.on("request", (r) => {
    if (
      new URL(r.url()).hostname === "private.invalid" ||
      new URL(r.url()).hostname === "archive.invalid"
    )
      outside.push(r.url());
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "practice.mht",
    mimeType: "multipart/related",
    buffer: Buffer.from(archive),
  });
  await expect(page.locator(".editor-heading .chip")).toHaveText("1600 × 1066");
  expect(await page.evaluate(() => "__archiveExecuted" in window)).toBe(false);
  expect(outside).toEqual([]);
});

test("supplied sports photo runs real local detection without using revealed metadata as a prediction", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("input[type=file]")).toBeEnabled();
  await page
    .locator("input[type=file]")
    .setInputFiles([
      "tests/fixtures/spoter/revealed.html",
      "tests/fixtures/spoter/practice-game-4-CqH9KIBQ.webp",
    ]);
  await expect(page.locator(".editor-heading .chip")).toHaveText("1600 × 1066");
  await expect(page.locator(".coordinate-row strong").first()).toHaveText("—");
  await page
    .getByRole("button", { name: "ავტომატური ანალიზი", exact: true })
    .click();
  await expect(page.locator(".player-card").first()).toBeVisible({
    timeout: 60000,
  });
  const count = await page.locator(".player-card").count();
  expect(count).toBe(2);
  for (let i = 0; i < count; i++)
    await expect(
      page.locator(".player-card input[type=checkbox]").nth(i),
    ).not.toBeChecked();
  await expect(page.locator(".coordinate-row strong").first()).toHaveText("—");
  await page.screenshot({
    path: "test-results/spoter-real-analysis.png",
    fullPage: true,
  });
});

test("paired pasted HTML retains original pixels and imports revealed center only in practice", async ({
  page,
}) => {
  const { readFileSync } = await import("node:fs");
  await page.goto("/");
  await expect(page.locator("input[type=file]")).toBeEnabled();
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "Pasted text.txt",
      mimeType: "text/plain",
      buffer: readFileSync("tests/fixtures/spoter/revealed.html"),
    },
    {
      name: "practice-game-4-CqH9KIBQ.webp",
      mimeType: "image/webp",
      buffer: readFileSync(
        "tests/fixtures/spoter/practice-game-4-CqH9KIBQ.webp",
      ),
    },
  ]);
  await expect(page.locator(".editor-heading .chip")).toHaveText("1600 × 1066");
  await expect(page.locator(".coordinate-row strong").first()).toHaveText("—");
  // These arbitrary manual rays exercise geometry on the real raster; they are not AI player detections.
  const canvas = page.locator("canvas");
  const r = await canvas.boundingBox();
  if (!r) throw new Error("canvas missing");
  const scale = Math.min((r.width - 48) / 1600, (r.height - 48) / 1066),
    x = (r.width - 1600 * scale) / 2,
    y = (r.height - 1066 * scale) / 2;
  for (const [px, py] of [
    [200, 800],
    [800, 200],
    [1400, 800],
    [800, 200],
  ])
    await canvas.click({ position: { x: x + px * scale, y: y + py * scale } });
  await expect(page.locator(".coordinate-row strong").first()).toHaveText(
    "800.0",
  );
  await expect(page.locator(".coordinate-row strong").nth(1)).toHaveText(
    "200.0",
  );
  await page
    .locator("nav")
    .getByRole("link", { name: "პრაქტიკა", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "HTML-ის რეალური ცენტრის გამოყენება",
      exact: true,
    })
    .click();
  expect(
    Number(
      await page
        .getByRole("spinbutton", { name: "რეალური X", exact: true })
        .inputValue(),
    ),
  ).toBeCloseTo(850.4);
  expect(
    Number(
      await page
        .getByRole("spinbutton", { name: "რეალური Y", exact: true })
        .inputValue(),
    ),
  ).toBeCloseTo(619.346);
  await page
    .getByRole("button", { name: "შედეგის შენახვა", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "შენახულია", exact: true }),
  ).toBeVisible();
  const saved = await page.evaluate(
    () =>
      new Promise<{
        actualSource: string;
        predicted: { x: number; y: number };
        actual: { x: number; y: number };
      }>((resolve, reject) => {
        const request = indexedDB.open("ai-ball-predictor", 1);
        request.onsuccess = () => {
          const db = request.result,
            t = db.transaction("practice", "readonly"),
            r = t.objectStore("practice").getAll();
          r.onsuccess = () => resolve(r.result[0]);
          t.oncomplete = () => db.close();
        };
        request.onerror = () => reject(request.error);
      }),
  );
  expect(saved.actualSource).toBe("html-reveal");
  expect(saved.predicted.x).toBeCloseTo(800, 0);
  expect(saved.predicted.y).toBeCloseTo(200, 0);
  expect(saved.actual.x).toBeCloseTo(850.4);
});
