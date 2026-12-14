import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { zipSync, strToU8 } from "fflate";
const path = "tests/fixtures/spoter/";
function batch() {
  return Buffer.from(
    zipSync({
      "practice/completed.txt": readFileSync(path + "completed-five-pins.html"),
      "practice/second.html": readFileSync(path + "completed-game5.html"),
      "practice/unfinished.html": readFileSync(path + "panned-game5.html"),
      "practice/practice-game-4-CqH9KIBQ.webp": readFileSync(
        path + "practice-game-4-CqH9KIBQ.webp",
      ),
      "practice/practice-game-5-GYdofYyZ.webp": readFileSync(
        path + "practice-game-5-GYdofYyZ.webp",
      ),
      "practice/practice-revealed-ball-uQZSbwRj.webp": strToU8(
        "answer decoration must never be decoded",
      ),
      "practice/extension.js": strToU8("window.__badScript=true"),
    }),
  );
}
async function snapshot(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const d = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("ai-ball-dataset", 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const rows = async (name: string) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const t = d.transaction(name, "readonly"),
          r = t.objectStore(name).getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const assets = await rows("assets"),
      runs = await rows("runs"),
      sessions = await rows("sessions");
    d.close();
    return {
      assets: assets.map((a) => ({ ...a, blobSize: (a.blob as Blob).size })),
      runs,
      sessions,
    };
  });
}
test("real ZIP dataset import freezes image-only runs, extracts five pins, persists and deduplicates", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    const payloads: string[][] = [];
    Object.assign(window, { __datasetPayloads: payloads });
    window.Worker = class extends OriginalWorker {
      postMessage(
        message: unknown,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (message && typeof message === "object" && "bitmap" in message)
          payloads.push(Object.keys(message));
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await page.goto("/dataset");
  await expect(
    page.getByRole("heading", { name: "სასწავლო მონაცემები." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "დასრულებული ვარჯიშის ატვირთვა", exact: true })
    .click();
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles({
      name: "practice-batch.zip",
      mimeType: "application/zip",
      buffer: batch(),
    });
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია", {
    timeout: 90000,
  });
  await expect(page.locator(".dataset-row")).toHaveCount(2);
  await expect(page.locator(".import-report")).toContainText("პასუხი არ არის");
  const state = await snapshot(page);
  expect(state.assets).toHaveLength(2);
  expect(state.runs).toHaveLength(2);
  expect(state.sessions).toHaveLength(2);
  for (const r of state.runs) {
    expect(r.eligible).toBe(true);
    const s = state.sessions.find((s) => s.imageHash === r.imageHash)!;
    expect(String(r.completedAt) <= String(s.importedAt)).toBe(true);
  }
  for (const a of state.assets) expect(a.blobSize).toBeGreaterThan(10000);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __datasetPayloads: string[][] })
          .__datasetPayloads,
    ),
  ).toEqual([["bitmap"], ["bitmap"]]);
  await page
    .locator(".dataset-row")
    .filter({ hasText: "practice-game-4" })
    .click();
  await expect(page.locator(".dataset-detail")).toContainText(
    "850.400, 619.346",
  );
  await expect(page.locator(".dataset-detail tbody tr")).toHaveCount(5);
  await expect(page.locator(".dataset-detail")).toContainText("draft-pin-4");
  await expect(
    page.getByLabel("პროგნოზისა და სწორი პასუხის შედარება"),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "კალიბრაციის შეფასება ახალ ფოტოებზე",
      exact: true,
    })
    .click();
  await expect(page.getByRole("status")).toContainText("მინიმუმ 20");
  await page.locator(".manual-corrections summary").click();
  await page.getByLabel("კორექციის X", { exact: true }).fill("700");
  await page.getByLabel("კორექციის Y", { exact: true }).fill("500");
  await page
    .getByLabel("კორექციის მიზეზი", { exact: true })
    .fill("ხელით შესრულებული შედარება");
  await page
    .getByRole("button", { name: "კორექციის შენახვა", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("კორექცია შენახულია");
  expect((await snapshot(page)).runs).toEqual(state.runs);
  const corrected = (await snapshot(page)).sessions.find(
    (s) => s.assetId === "practice-game-4-CqH9KIBQ.webp",
  )!;
  expect((corrected.corrections as { from: unknown }[])[0].from).toBeNull();
  expect(corrected.manualPrediction).toEqual({ x: 700, y: 500 });
  await page.screenshot({
    path: "test-results/practice-dataset.png",
    fullPage: true,
  });
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles({
      name: "repeat.zip",
      mimeType: "application/zip",
      buffer: batch(),
    });
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია", {
    timeout: 90000,
  });
  await expect(page.locator(".import-report")).toContainText("უკვე შენახულია");
  expect((await snapshot(page)).assets).toHaveLength(2);
  expect((await snapshot(page)).runs).toEqual(state.runs);
  await page.reload();
  await expect(page.locator(".dataset-row")).toHaveCount(2);
  await page
    .getByLabel("მონაცემთა ბაზაში ძებნა", { exact: true })
    .fill("practice-game-4");
  await expect(page.locator(".dataset-row")).toHaveCount(1);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "მეტამონაცემების ექსპორტი", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe(
    "practice-dataset-metadata.json",
  );
  expect(errors).toEqual([]);
});
test("HTML without a raster is pending, never treats CSS size as original, and survives late attachment", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/dataset");
  await page
    .getByRole("button", { name: "დასრულებული ვარჯიშის ატვირთვა", exact: true })
    .click();
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles({
      name: "missing.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        readFileSync(path + "completed-five-pins.html", "utf8").replaceAll(
          "practice-game-4-CqH9KIBQ.webp",
          "unknown-scene.webp",
        ),
      ),
    });
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია");
  await expect(page.locator(".dataset-row")).toHaveCount(1);
  const first = await snapshot(page);
  expect(first.runs).toHaveLength(0);
  expect(first.sessions[0].size).toBeNull();
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles({
      name: "unknown-scene.webp",
      mimeType: "image/webp",
      buffer: readFileSync(path + "practice-game-4-CqH9KIBQ.webp"),
    });
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია");
  await expect(page.locator(".dataset-detail")).toContainText(
    "850.400, 619.346",
  );
  expect((await snapshot(page)).runs).toHaveLength(0);
});
test("completed supplied HTML alone resolves its hash-verified local original before answer extraction", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/dataset");
  await page
    .getByRole("button", { name: "დასრულებული ვარჯიშის ატვირთვა", exact: true })
    .click();
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles(path + "completed-five-pins.html");
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია", {
    timeout: 45000,
  });
  const state = await snapshot(page);
  expect(state.assets).toHaveLength(1);
  expect(state.runs).toHaveLength(1);
  expect(state.runs[0].eligible).toBe(true);
  expect(state.sessions[0].nearest).toBe("draft-pin-4");
  expect(state.sessions[0].size).toEqual({ width: 1600, height: 1066 });
  await expect(page.locator(".import-report")).toContainText(
    "ადგილობრივ ბიბლიოთეკაში",
  );
});
test("self-contained MHTML selects the original plane resource and persists its blind run", async ({
  page,
}) => {
  test.setTimeout(60000);
  const raw = [
    'Content-Type: multipart/related; boundary="practice"',
    "",
    "--practice",
    "Content-Type: text/html",
    "Content-Location: https://spoter.ge/practice",
    "",
    readFileSync(path + "completed-five-pins.html", "utf8"),
    "--practice",
    "Content-Type: image/webp",
    "Content-Location: https://spoter.ge/assets/practice-game-4-CqH9KIBQ.webp",
    "Content-Transfer-Encoding: base64",
    "",
    readFileSync(path + "practice-game-4-CqH9KIBQ.webp").toString("base64"),
    "--practice--",
  ].join("\r\n");
  await page.goto("/dataset");
  await page
    .getByRole("button", { name: "დასრულებული ვარჯიშის ატვირთვა", exact: true })
    .click();
  await page
    .getByLabel("რამდენიმე ფაილის იმპორტი", { exact: true })
    .setInputFiles({
      name: "session.mhtml",
      mimeType: "multipart/related",
      buffer: Buffer.from(raw),
    });
  await expect(page.getByRole("status")).toContainText("იმპორტი დასრულებულია", {
    timeout: 45000,
  });
  const state = await snapshot(page);
  expect(state.assets).toHaveLength(1);
  expect(state.runs[0].eligible).toBe(true);
  expect(state.sessions[0].pins).toHaveLength(5);
  await expect(page.locator(".dataset-detail")).toContainText(
    "850.400, 619.346",
  );
});
