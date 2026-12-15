import { it, expect } from "vitest";
import {
  MODELS,
  allowedModelUrl,
  parseSpatialAnswer,
  modelKey,
} from "~/local-vlm/models";
import { combineLocalVlm } from "~/local-vlm/fusion";
import { automaticPrediction } from "~/prediction/automatic";
import type { LocalVlmResult } from "~/local-vlm/types";
it("only accepts pinned model data and rejects remote inference endpoints", () => {
  const m = MODELS.smolvlm;
  expect(
    allowedModelUrl(
      `https://huggingface.co/${m.id}/resolve/${m.revision}/config.json`,
    ),
  ).toBe(true);
  for (const url of [
    `https://huggingface.co/${m.id}/resolve/main/config.json`,
    "https://api-inference.huggingface.co/models/test",
    "https://evil.test/upload",
    "https://huggingface.co.evil.test/anything",
    "http://huggingface.co/config.json",
  ])
    expect(allowedModelUrl(url)).toBe(false);
});
it("accepts only explicit finite normalized JSON coordinates, never prose, defaults or regex guesses", () => {
  expect(
    parseSpatialAnswer("The ball may be around (0.5, 0.4).").primary,
  ).toBeNull();
  expect(
    parseSpatialAnswer(
      '{"status":"insufficient_data","primary":{"x":0.5,"y":0.4}}',
    ).primary,
  ).toBeNull();
  expect(
    parseSpatialAnswer('{"status":"estimated","primary":{"x":0,"y":0.4}}')
      .primary,
  ).toEqual({ x: 0, y: 0.4 });
  for (const x of ["1", "-0.01", '"0.5"', "null", "1e999"])
    expect(
      parseSpatialAnswer(`{"status":"estimated","primary":{"x":${x},"y":0.4}}`)
        .primary,
    ).toBeNull();
  expect(
    parseSpatialAnswer(
      '```json\n{"status":"estimated","primary":{"x":0.2,"y":0.3},"alternatives":[]}\n```',
    ).primary,
  ).toEqual({ x: 0.2, y: 0.3 });
});
it("cache identity includes immutable model revision and original pixels hash", () => {
  expect(modelKey("smolvlm", "a")).not.toEqual(modelKey("smolvlm", "b"));
  expect(modelKey("smolvlm", "a")).not.toEqual(modelKey("florence", "a"));
  expect(modelKey("smolvlm", "a", "wasm")).not.toEqual(
    modelKey("smolvlm", "a", "auto"),
  );
});
it("does not turn object boxes or captions into an invented missing-ball center", () => {
  const size = { width: 1600, height: 1066 },
    local = automaticPrediction([], size, 100, true);
  const vlm: LocalVlmResult = {
    model: "florence",
    revision: MODELS.florence.revision,
    device: "wasm",
    webgpu: false,
    duration: 1,
    raw: "Two players",
    faceObservations: [],
    objects: [{ label: "person", box: [400, 200, 800, 900] }],
    normalized: null,
    alternatives: [],
    limitations: [],
  };
  expect(combineLocalVlm(local, vlm, size).prediction.center).toBeNull();
  const withPoint = combineLocalVlm(
    local,
    { ...vlm, model: "smolvlm", normalized: { x: 0.25, y: 0.3 } },
    size,
  );
  expect(withPoint.prediction.center?.x).toBe(400);
  expect(withPoint.prediction.result?.status).toBe("approximate");
  expect(withPoint.prediction.reliability).toBe("low");
});
