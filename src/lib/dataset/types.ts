import type { Player, Point, Size } from "@/types";
export type ModuleId =
  "gaze" | "head" | "body" | "hands" | "forensics" | "combined";
export type ModuleResult = {
  id: ModuleId;
  center: Point | null;
  candidates: Point[];
  reason: string;
  observations: number;
};
export type BlindResult = {
  modules: ModuleResult[];
  players: Player[];
  modelVersion: string;
  failure?: string;
};
export type BlindRun = BlindResult & {
  id: string;
  imageHash: string;
  startedAt: string;
  completedAt: string;
  eligible: boolean;
  calibrationId?: string;
  calibrated: Point | null;
};
export type Asset = {
  hash: string;
  blob: Blob;
  size: Size;
  identifiers: string[];
  names: string[];
  createdAt: string;
  exposedAt: string | null;
  split: "training" | "evaluation";
};
export type Selection = {
  id: string;
  normalized: Point;
  point: Point;
  distance: number;
};
export type CompletedPractice = {
  source: string;
  assetId: string;
  declaredSize: Size | null;
  normalized: Point;
  overlay: {
    widthRatio: number | null;
    heightRatio: number | null;
    square: boolean;
    imageNative: Size | null;
    unit: "image-relative-overlay";
  };
  pins: { id: string; normalized: Point }[];
};
export type DatasetSession = {
  id: string;
  assetId: string;
  imageHash: string | null;
  source: string;
  fileName: string;
  importedAt: string;
  firstExposedAt?: string;
  normalized: Point;
  importedNormalized?: Point;
  actual: Point | null;
  size: Size | null;
  overlay: CompletedPractice["overlay"] & {
    width: number | null;
    height: number | null;
  };
  pins: Selection[];
  pinRatios: CompletedPractice["pins"];
  nearest: string | null;
  conflict: boolean;
  evaluation?: {
    runId: string;
    date: string;
    moduleErrors: {
      module: ModuleId;
      dx: number;
      dy: number;
      error: number;
      normalizedError: number;
      bestRank: number | null;
    }[];
    calibratedError?: number;
  };
  manualPrediction?: Point;
  manualError?: {
    dx: number;
    dy: number;
    error: number;
    normalizedError: number;
  };
  corrections: {
    date: string;
    from: Point | null;
    to: Point;
    note: string;
    kind?: "actual" | "prediction";
  }[];
};
export type Calibration = {
  invalidatedAt?: string;
  invalidReason?: string;
  id: string;
  date: string;
  trainingHashes: string[];
  evaluationHashes: string[];
  groups: string[];
  bias: Point;
  before: number;
  after: number;
  accepted: boolean;
  reason: string;
};
