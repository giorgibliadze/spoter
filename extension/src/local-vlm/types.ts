import type { FaceBox, Point } from "~/types";
export type BrowserModel = "smolvlm" | "florence";
export type LocalVlmRequest = {
  type: "local-vlm";
  id: number;
  bitmap: ImageBitmap;
  model: BrowserModel;
  device: "auto" | "wasm";
  faces: FaceBox[];
};
export type LocalVlmProgress = {
  stage: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
  device?: string;
  tokens?: number;
};
export type LocalVlmResult = {
  model: BrowserModel;
  revision: string;
  device: string;
  webgpu: boolean;
  duration: number;
  raw: string;
  faceObservations: string[];
  objects: { label: string; box: [number, number, number, number] }[];
  normalized: Point | null;
  alternatives: Point[];
  limitations: string[];
  cached?: boolean;
};
export type LocalVlmState = {
  busy: boolean;
  progress: LocalVlmProgress;
  result: LocalVlmResult | null;
  localCenter?: Point | null;
  error: string | null;
};
