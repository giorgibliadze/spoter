import type { Settings } from "../../src/types";
import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { launchExtensionContext } from "./launch";

async function centerPaint(page: Page, dot: Locator) {
  // Read through the stable SVG root in one JS turn: changing mask holes can
  // replace its child glyph between a locator lookup and a boundingBox call.
  const box = await page
    .locator("#sightlines-extension")
    .getByTestId("prediction-crosshair")
    .evaluate((svg) => {
      const el = svg.querySelector('[data-testid="prediction-center-dot"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
  if (!box) throw new Error("No SVG dot geometry");
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const png = await page.screenshot({
    clip: {
      x: Math.max(0, x - 26),
      y: Math.max(0, y - 26),
      width: 52,
      height: 52,
    },
    scale: "css",
  });
  return page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(
      await (await fetch("data:image/png;base64," + b64)).blob(),
    );
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return Array.from(ctx.getImageData(26, 26, 1, 1).data);
  }, png.toString("base64"));
}

test("red crosshair is actually painted through Spoter full-image aiming button, while real controls remain clear", async () => {
  const context = await launchExtensionContext("", {
    channel: "chromium",
    headless: true,
    args: [`--load-extension=${resolve("dist")}`],
    viewport: { width: 1400, height: 1000 },
  });
  try {
    const fixture = resolve("../tests/fixtures/spoter");
    let html = await readFile(resolve(fixture, "before.html"), "utf8");
    // Exact structural property from the uploaded real DOM, omitted by the old fixture:
    // the aiming role=button contains the whole photograph, not just a toolbar control.
    html = html.replace(
      '<div data-testid="game-image-plane"',
      '<div role="button" aria-label="თამაშის ფოტოს დამიზნების არე" tabindex="0" id="aim-surface" style="position:absolute;inset:0;overflow:hidden;touch-action:none"><div data-testid="game-image-plane"',
    );
    html = html.replace("</body>", "</div></body>");
    html = html.replace(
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
      svg = host.getByTestId("prediction-crosshair"),
      dot = host.getByTestId("prediction-center-dot");
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "approximate",
      { timeout: 70000 },
    );
    await expect(dot).toBeVisible();
    const audit = await dot.evaluate((el: SVGCircleElement) => {
      const svg = el.ownerSVGElement!,
        image = document.querySelector<HTMLImageElement>(
          '[data-testid="game-image-plane"] img',
        )!,
        frame = image.closest('[data-testid="game-image-frame"]')!,
        surface = document.getElementById("aim-surface")!;
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      const style = (el: Element) => {
        const s = getComputedStyle(el);
        return {
          display: s.display,
          visibility: s.visibility,
          opacity: s.opacity,
          position: s.position,
          zIndex: s.zIndex,
          overflow: s.overflow,
          transform: s.transform,
        };
      };
      return {
        natural: { width: image.naturalWidth, height: image.naturalHeight },
        image: rect(image),
        frame: rect(frame),
        surface: rect(surface),
        dot: rect(el),
        svg: rect(svg),
        styles: style(svg),
        dpr: devicePixelRatio,
        mask: svg.querySelector("mask")!.outerHTML,
        aimContainsImage: surface.contains(image),
        canvas: rect(svg.previousElementSibling!),
        svgMarkup: svg.outerHTML,
      };
    });
    const center = {
      x: audit.dot.left + audit.dot.width / 2,
      y: audit.dot.top + audit.dot.height / 2,
    };
    const prediction = {
      x: Number(await host.getByTestId("sl-x").textContent()),
      y: Number(await host.getByTestId("sl-y").textContent()),
    };
    expect(
      Math.abs(
        center.x -
          (audit.image.left + (prediction.x / 1600) * audit.image.width),
      ),
    ).toBeLessThan(0.01);
    expect(
      Math.abs(
        center.y -
          (audit.image.top + (prediction.y / 1066) * audit.image.height),
      ),
    ).toBeLessThan(0.01);
    const before = await centerPaint(page, dot);
    await svg.evaluate((el) => {
      el.style.visibility = "hidden";
    });
    const hidden = await centerPaint(page, dot);
    await svg.evaluate((el) => {
      el.style.visibility = "";
    });
    await writeFile(
      "test-results/crosshair-audit.json",
      JSON.stringify({ audit, prediction, before, hidden }, null, 2),
    );
    await page.screenshot({ path: "test-results/crosshair-visibility.png" });
    // Bounding boxes / toBeVisible alone passed previously even when the mask erased every pixel.
    expect(before.slice(0, 3)).toEqual([255, 0, 0]);
    expect(before).not.toEqual(hidden);
    await host
      .getByRole("button", { name: "პანელის ჩაკეცვა", exact: true })
      .click();
    expect((await centerPaint(page, dot)).slice(0, 3)).toEqual([255, 0, 0]);
    // Real control placed over the same point still masks the SVG, and remains clickable.
    await page.evaluate(({ x, y }) => {
      const frame = document.querySelector<HTMLElement>(
          '[data-testid="game-image-frame"]',
        )!,
        r = frame.getBoundingClientRect(),
        button = document.createElement("button");
      button.id = "overlapping-control";
      button.textContent = "native";
      button.style.cssText = `position:absolute;left:${x - r.left - 30}px;top:${y - r.top - 20}px;width:60px;height:40px;background:#fff;color:#000`;
      button.onclick = () => (button.dataset.clicked = "true");
      frame.append(button);
    }, center);
    await expect
      .poll(async () => JSON.stringify(await centerPaint(page, dot)))
      .not.toBe(JSON.stringify(before));
    await page.locator("#overlapping-control").click();
    await expect(page.locator("#overlapping-control")).toHaveAttribute(
      "data-clicked",
      "true",
    );
    await page.locator("#overlapping-control").evaluate((el) => el.remove());
    await expect
      .poll(async () => (await centerPaint(page, dot)).slice(0, 3))
      .toEqual([255, 0, 0]);
    await host
      .getByRole("button", { name: "პანელის გაშლა", exact: true })
      .click();
    await host
      .getByLabel("მუშაობის რეჟიმი", { exact: true })
      .selectOption("manual");
    await host
      .getByRole("button", { name: "გასუფთავება", exact: true })
      .click();
    const sw = context.serviceWorkers()[0];
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...(settings as Settings), showPanel: false },
      });
    });
    const r = await page
      .locator('[data-testid="game-image-plane"] img')
      .boundingBox();
    if (!r) throw new Error("No image");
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
    await expect(host.getByTestId("prediction-outcome")).toHaveAttribute(
      "data-status",
      "success",
    );
    expect((await centerPaint(page, dot)).slice(0, 3)).toEqual([255, 0, 0]);
    await page.screenshot({
      path: "test-results/crosshair-manual-success.png",
    });
  } finally {
    await context.close();
  }
});
