import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  inspectReference,
  imageReference,
  referenceView,
  revealedCenter,
} from "@/lib/image-processing/reference";
import { toImage, toScreen, zoomAt } from "@/lib/geometry";
import { resolveSource, sourceFile } from "@/lib/image-processing/import";
import { extractArchive } from "@/lib/image-processing/mhtml";
import { solve } from "@/lib/prediction";
import { errorMetrics } from "@/lib/calibration";
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/spoter/${name}`, import.meta.url));
const before = fixture("before.html").toString(),
  revealed = fixture("revealed.html").toString();
const photo = () =>
  new File(
    [fixture("practice-game-4-CqH9KIBQ.webp")],
    "practice-game-4-CqH9KIBQ.webp",
    { type: "image/webp" },
  );
describe("supplied Spoter snapshots", () => {
  it("identifies the same original scene and exact declared rendering dimensions", () => {
    for (const html of [before, revealed]) {
      const s = inspectReference(html)!;
      expect(s.imageSource).toBe("/assets/practice-game-4-CqH9KIBQ.webp");
      expect(s.declaredSize).toEqual({ width: 1600, height: 1066 });
      expect(s.renderedSize).toEqual({ width: 1000, height: 666.25 });
      expect(s.transform).toEqual({ pan: { x: 0, y: 0 }, zoom: 1 });
    }
  });
  it("keeps the saved aim separate from the revealed ball center", () => {
    const a = inspectReference(before)!,
      b = inspectReference(revealed)!;
    expect(a.aim).toEqual({ x: 800, y: 533 });
    expect(a.revealed).toBeNull();
    expect(b.aim).toBeNull();
    expect(b.revealed).toEqual({ x: 0.5315, y: 0.581 });
    const actual = revealedCenter(b, { width: 1600, height: 1066 })!;
    expect(actual.x).toBeCloseTo(850.4);
    expect(actual.y).toBeCloseTo(619.346);
    expect(
      errorMetrics(a.aim!, actual, { width: 1600, height: 1066 }).error,
    ).toBeCloseTo(Math.hypot(50.4, 86.346));
  });
  it("maps source pixels through the supplied CSS transform and inverse", () => {
    const s = inspectReference(before)!;
    const view = referenceView(
      s,
      { width: 1000, height: 666.25 },
      { x: 50, y: 80 },
    )!;
    expect(view).toEqual({ scale: 0.625, x: 50, y: 80 });
    expect(toScreen(s.aim!, view)).toEqual({ x: 550, y: 413.125 });
    expect(toImage({ x: 550, y: 413.125 }, view)).toEqual({ x: 800, y: 533 });
  });
  it("correctly orders centering, uniform zoom, and screen-space pan", () => {
    const s = {
      ...inspectReference(before)!,
      transform: { pan: { x: 100, y: -40 }, zoom: 2 },
    };
    const view = referenceView(
      s,
      { width: 1000, height: 666.25 },
      { x: 50, y: 80 },
    )!;
    expect(view.scale).toBe(1.25);
    expect(toScreen({ x: 800, y: 533 }, view)).toEqual({ x: 650, y: 373.125 });
    const point = { x: 450.5, y: 1000.25 };
    expect(toImage(toScreen(point, view), view)).toEqual(point);
    expect(
      toImage({ x: 400, y: 200 }, zoomAt(view, { x: 400, y: 200 }, 1.8)),
    ).toEqual(toImage({ x: 400, y: 200 }, view));
  });
  it("does not interpret an unsupported transform as a known conversion", () => {
    expect(
      referenceView(
        { ...inspectReference(before)!, transform: null },
        { width: 1000, height: 666 },
      ),
    ).toBeNull();
  });
  it("recognizes data-testid-only image planes used by the supplied extension", () => {
    expect(
      imageReference(
        '<div data-testid="game-image-plane"><img src="scene.webp"></div>',
      ),
    ).toBe("scene.webp");
  });
  it("does not turn revealed coordinates into a prediction", () => {
    const s = inspectReference(revealed)!;
    expect(s.revealed).not.toBeNull();
    expect(solve([], s.declaredSize!).center).toBeNull();
  });
  it("rejects ground-truth scaling against a mismatched photograph", () => {
    expect(
      revealedCenter(inspectReference(revealed)!, { width: 100, height: 100 }),
    ).toBeNull();
  });
});
describe("local paired source import", () => {
  it("resolves a pasted .txt HTML document against the exact local raster", async () => {
    const html = new File([revealed], "Pasted text.txt", {
        type: "text/plain",
      }),
      image = photo();
    const result = await resolveSource(html, [image, html]);
    expect(await result.blob.arrayBuffer()).toEqual(await image.arrayBuffer());
    expect(result.reference?.revealed).toEqual({ x: 0.5315, y: 0.581 });
    expect(sourceFile([image, html])).toBe(html);
  });
  it("never guesses or downloads the missing companion", async () => {
    const html = new File([before], "before.html");
    await expect(resolveSource(html)).rejects.toThrow(
      "practice-game-4-CqH9KIBQ.webp",
    );
    await expect(
      resolveSource(html, [new File(["x"], "unrelated.webp")]),
    ).rejects.toThrow();
  });
  it("rejects ambiguous or multiple documents", async () => {
    const html = new File([before], "before.html");
    await expect(resolveSource(html, [photo(), photo()])).rejects.toThrow();
    expect(() =>
      sourceFile([html, new File([revealed], "revealed.html")]),
    ).toThrow();
  });
  it("matches the game raster inside a MIME archive built from the supplied markup", async () => {
    const bytes = fixture("practice-game-4-CqH9KIBQ.webp");
    const raw = [
      'Content-Type: multipart/related; boundary="test"',
      "",
      "--test",
      "Content-Type: text/html; charset=UTF-8",
      "Content-Location: https://spoter.ge/practice",
      "",
      revealed,
      "--test",
      "Content-Type: image/webp",
      "Content-Location: https://spoter.ge/assets/practice-game-4-CqH9KIBQ.webp",
      "Content-Transfer-Encoding: base64",
      "",
      bytes.toString("base64"),
      "--test--",
    ].join("\r\n");
    const result = extractArchive(raw);
    expect(Buffer.from(await result.blob.arrayBuffer())).toEqual(bytes);
    expect(result.reference?.revealed).toEqual({ x: 0.5315, y: 0.581 });
  });
});
