import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  extractCompleted,
  materialize,
  locateOriginal,
} from "@/lib/dataset/extract";
import { calibrationProposal, evaluateRun } from "@/lib/dataset/evaluate";
import { expandFiles, originalFromArchive } from "@/lib/dataset/archive";
import { blindModules } from "@/lib/dataset/blind-math";
import type {
  Asset,
  BlindRun,
  DatasetSession,
  Calibration,
} from "@/lib/dataset/types";
const html = readFileSync(
  new URL("./fixtures/spoter/completed-five-pins.html", import.meta.url),
  "utf8",
);
const size = { width: 1600, height: 1066 };
describe("completed session regression from supplied file", () => {
  it("derives the revealed center, five pins, and draft-pin-4 as nearest", () => {
    const result = materialize(extractCompleted(html), size);
    expect(result.actual.x).toBeCloseTo(850.4, 8);
    expect(result.actual.y).toBeCloseTo(619.346, 8);
    expect(result.pins).toHaveLength(5);
    expect(result.nearest).toBe("draft-pin-4");
    expect(
      result.pins.find((p) => p.id === "draft-pin-4")?.point.x,
    ).toBeCloseTo(984.4032);
    expect(
      result.pins.find((p) => p.id === "draft-pin-4")?.distance,
    ).toBeCloseTo(Math.hypot(984.4032 - 850.4, 616.623436 - 619.346));
  });
  it("uses decoded source dimensions rather than displayed CSS dimensions", () => {
    const result = materialize(
      extractCompleted(
        html.replace(
          "width: 1000px; height: 666.25px;",
          "width: 500px; height: 333.125px;",
        ),
      ),
      size,
    );
    expect(result.actual).toEqual(
      materialize(extractCompleted(html), size).actual,
    );
    expect(result.overlay.width).toBeCloseTo(114.4);
    expect(result.overlay.height).toBeCloseTo(114.4);
    expect(result.overlay.imageNative).toEqual({ width: 84, height: 98 });
    expect(result.overlay.unit).toBe("image-relative-overlay");
  });
  it("does not infer square height unless the overlay actually declares aspect-square", () => {
    const altered = html.replace(
      "absolute z-20 aspect-square",
      "absolute z-20",
    );
    expect(
      materialize(extractCompleted(altered), size).overlay.height,
    ).toBeNull();
  });
  it("deduplicates locked and unlocked representations of the same pin", () => {
    const result = extractCompleted(
      html.replace(
        "</div></div></body>",
        '<span data-testid="game-pin-marker-draft-pin-1" style="left:25.534%;top:20.6375%"></span></div></div></body>',
      ),
    );
    expect(result.pins).toHaveLength(5);
  });
  it("ignores connector endpoints and revealed decoration offsets for the center", () => {
    const altered = html
      .replace(/x2="[^"]*"/g, 'x2="0"')
      .replace("top-[-11.7%]", "top-[700%]");
    expect(extractCompleted(altered).normalized).toEqual({
      x: 0.5315,
      y: 0.581,
    });
  });
  it("does not treat an unfinished panned session as ground truth", () => {
    const panned = readFileSync(
      new URL("./fixtures/spoter/panned-game5.html", import.meta.url),
      "utf8",
    );
    expect(locateOriginal(panned)?.source).toContain("practice-game-5");
    expect(() => extractCompleted(panned)).toThrow("პასუხი არ არის");
  });
  it("extracts the second completed photograph without reusing the first answer", () => {
    const second = readFileSync(
      new URL("./fixtures/spoter/completed-game5.html", import.meta.url),
      "utf8",
    );
    const result = materialize(extractCompleted(second), size);
    expect(result.actual).toEqual({ x: 660, y: 533 });
    expect(result.pins).toHaveLength(5);
  });
  it("does not fabricate module predictions from a blank set of detections", () => {
    const result = blindModules([], size);
    expect(result.modules).toHaveLength(6);
    expect(result.modules.every((m) => m.center === null)).toBe(true);
  });
});
describe("safe ZIP and MIME batches", () => {
  it("expands supported files only without executing scripts", async () => {
    const bytes = zipSync({
      "one/session.html": strToU8(html),
      "extension.js": strToU8('throw new Error("never")'),
      "photo.webp": new Uint8Array([1, 2]),
    });
    const files = await expandFiles([new File([bytes], "batch.zip")]);
    expect(files.map((f) => f.name).sort()).toEqual([
      "photo.webp",
      "session.html",
    ]);
  });
  it("rejects traversal paths", async () => {
    const bytes = zipSync({ "../session.html": strToU8(html) });
    await expect(expandFiles([new File([bytes], "bad.zip")])).rejects.toThrow();
  });
  it("extracts the original MIME resource instead of the revealed-ball overlay", async () => {
    const raw = [
      'Content-Type: multipart/related; boundary="x"',
      "",
      "--x",
      "Content-Type: text/html",
      "Content-Location: https://spoter.ge/practice",
      "",
      html,
      "--x",
      "Content-Type: image/webp",
      "Content-Location: https://spoter.ge/assets/practice-game-4-CqH9KIBQ.webp",
      "Content-Transfer-Encoding: base64",
      "",
      "b3JpZ2luYWw=",
      "--x",
      "Content-Type: image/webp",
      "Content-Location: https://spoter.ge/assets/practice-revealed-ball-uQZSbwRj.webp",
      "Content-Transfer-Encoding: base64",
      "",
      "YW5zd2Vy",
      "--x--",
    ].join("\r\n");
    expect(await originalFromArchive(raw).blob.text()).toBe("original");
  });
});
function cohort() {
  const assets: Asset[] = [],
    sessions: DatasetSession[] = [],
    runs: BlindRun[] = [];
  for (let i = 0; i < 30; i++) {
    const hash = String(i),
      actual = { x: 500, y: 400 },
      center = { x: 520, y: 410 };
    assets.push({
      hash,
      blob: new Blob(),
      size,
      identifiers: [`scene-${i}.webp`],
      names: [],
      createdAt: "2026-01-01",
      exposedAt: "2026-02-01",
      split: i < 20 ? "training" : "evaluation",
    });
    sessions.push({
      id: hash,
      assetId: `scene-${i}.webp`,
      imageHash: hash,
      source: "",
      fileName: "",
      importedAt: "2026-02-01",
      normalized: { x: actual.x / size.width, y: actual.y / size.height },
      actual,
      size,
      overlay: {
        widthRatio: null,
        heightRatio: null,
        square: false,
        imageNative: null,
        unit: "image-relative-overlay",
        width: null,
        height: null,
      },
      pins: [],
      pinRatios: [],
      nearest: null,
      conflict: false,
      corrections: [],
    });
    runs.push({
      id: hash,
      imageHash: hash,
      startedAt: "2026-01-01",
      completedAt: "2026-01-02",
      eligible: true,
      calibrated: null,
      players: [],
      modelVersion: "test",
      modules: [
        {
          id: "combined",
          center,
          candidates: [actual],
          reason: "test fixture",
          observations: 2,
        },
      ],
    });
  }
  return { assets, sessions, runs };
}
describe("evaluation and independent calibration", () => {
  it("computes signed, Euclidean, normalized errors and original candidate ranks", () => {
    const c = cohort();
    const result = evaluateRun(c.runs[0], c.sessions[0])![0];
    expect(result.metric?.dx).toBe(20);
    expect(result.metric?.dy).toBe(10);
    expect(result.metric?.error).toBeCloseTo(Math.sqrt(500));
    expect(result.bestRank).toBe(2);
  });
  it("excludes unblinded, conflicting and late runs", () => {
    const c = cohort();
    expect(
      evaluateRun({ ...c.runs[0], eligible: false }, c.sessions[0]),
    ).toBeNull();
    expect(
      evaluateRun(c.runs[0], { ...c.sessions[0], conflict: true }),
    ).toBeNull();
  });
  it("requires sufficient unique training and fresh evaluation photographs", () => {
    const c = cohort();
    expect(() =>
      calibrationProposal(c.assets.slice(0, 25), c.sessions, c.runs, []),
    ).toThrow();
  });
  it("fits training bias and accepts only improvement on unseen holdout", () => {
    const c = cohort();
    const proposal = calibrationProposal(c.assets, c.sessions, c.runs, []);
    expect(proposal.accepted).toBe(true);
    expect(proposal.bias.x).toBeCloseTo(20 / 1600);
    expect(proposal.after).toBeCloseTo(0);
    expect(proposal.trainingHashes).toHaveLength(20);
    expect(proposal.evaluationHashes).toHaveLength(10);
  });
  it("does not reuse held-out images across calibration changes", () => {
    const c = cohort();
    const old = {
      ...calibrationProposal(c.assets, c.sessions, c.runs, []),
      id: "one",
      date: "2026-01-01",
    };
    expect(() =>
      calibrationProposal(c.assets, c.sessions, c.runs, [old]),
    ).toThrow();
  });
  it("does not count re-encoded copies with matching asset identifiers as independent images", () => {
    const c = cohort();
    c.assets[29].identifiers = c.assets[0].identifiers;
    expect(() =>
      calibrationProposal(c.assets, c.sessions, c.runs, []),
    ).toThrow();
  });
});

describe("full uploaded document regression", () => {
  it.skipIf(!process.env.SPOTER_COMPLETED_FIXTURE_PATH)(
    "parses the entire original upload without executing its markup",
    () => {
      const raw = readFileSync(
        process.env.SPOTER_COMPLETED_FIXTURE_PATH!,
        "utf8",
      );
      const result = materialize(extractCompleted(raw), {
        width: 1600,
        height: 1066,
      });
      expect(result.actual.x).toBeCloseTo(850.4, 8);
      expect(result.actual.y).toBeCloseTo(619.346, 8);
      expect(result.pins).toHaveLength(5);
      expect(result.nearest).toBe("draft-pin-4");
    },
  );
});
