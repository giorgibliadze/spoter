import type { BrowserModel } from "./types";
export const MODELS = {
  smolvlm: {
    id: "HuggingFaceTB/SmolVLM-256M-Instruct",
    revision: "d039ab0d4b9311b617e8ffec1d06c8464364aeb3",
    name: "SmolVLM 256M",
    bytes: 264247058,
    gpuBytes: 1032899839,
  },
  florence: {
    id: "onnx-community/Florence-2-base-ft",
    revision: "e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f",
    name: "Florence-2 base",
    bytes: 278739100,
    gpuBytes: 360936015,
  },
} as const;
export const CACHE_NAME = "sightlines-models-v1";
export function allowedModelUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      u.hostname === "huggingface.co" &&
      Object.values(MODELS).some((m) =>
        u.pathname.startsWith(`/${m.id}/resolve/${m.revision}/`),
      ) &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
export function parseSpatialAnswer(text: string): {
  primary: { x: number; y: number } | null;
  alternatives: { x: number; y: number }[];
} {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    const data = JSON.parse(body),
      valid = (p: unknown): p is { x: number; y: number } =>
        !!p &&
        typeof p === "object" &&
        typeof (p as { x: unknown }).x === "number" &&
        typeof (p as { y: unknown }).y === "number" &&
        Number.isFinite((p as { x: number }).x) &&
        Number.isFinite((p as { y: number }).y) &&
        (p as { x: number }).x >= 0 &&
        (p as { x: number }).x < 1 &&
        (p as { y: number }).y >= 0 &&
        (p as { y: number }).y < 1;
    if (data.status !== "estimated" || !valid(data.primary))
      return { primary: null, alternatives: [] };
    return {
      primary: { x: data.primary.x, y: data.primary.y },
      alternatives: Array.isArray(data.alternatives)
        ? data.alternatives
            .filter(valid)
            .slice(0, 2)
            .map((p: { x: number; y: number }) => ({ x: p.x, y: p.y }))
        : [],
    };
  } catch {
    return { primary: null, alternatives: [] };
  }
}
export function modelKey(
  model: BrowserModel,
  hash: string,
  device: "auto" | "wasm" = "auto",
) {
  return `${model}:${MODELS[model].revision}:v3:${device}:${hash}`;
}
