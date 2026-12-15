import type { Point, Size, Player } from "~/types";
export type Family = "attention" | "interaction" | "forensics";
export type EvidenceMap = {
  name: string;
  family: Family;
  reliability: number;
  values: number[];
  notes: string[];
};
export type Candidate = {
  method: string;
  point: Point;
  score: number;
  support: Record<string, number>;
};
export type BodyFeatures = {
  player: string;
  measured: Record<string, number | Point>;
  unavailable: string[];
  hypotheses: string[];
};
export type Forensics = {
  fingerprint?: string;
  grid: number;
  values: number[];
  reliability: number;
  notes: string[];
  statistics: {
    entropy: number;
    noise: number;
    gradient: number;
    repeats: number;
  }[];
};
export type Calibration = {
  version: 1;
  pipeline?: string;
  excludedHash: string;
  trainingHashes: string[];
  validationHashes: string[];
  weights: Partial<Record<Family, number>>;
  fingerprints?: string[];
  baselineError: number;
  calibratedError: number;
};
export type SpatialResult = {
  version: 1;
  grid: number;
  pipeline?: string;
  previous?: { center: Point | null; alternatives: Point[] };
  actionScene?: import("./action-types").ActionScene;
  search?: {
    coarseStep: number;
    refineStep: number;
    localStep: number;
    evaluations: number;
    durationMs?: number;
  };
  familyReliability: Partial<Record<Family, number>>;
  maps: EvidenceMap[];
  candidates: Candidate[];
  features: BodyFeatures[];
  selected: string;
  legacy: Point | null;
  legacyAlternatives?: Point[];
  forensics?: Forensics;
  calibration?: Calibration;
  limitations: string[];
};
export type BlindSnapshot = {
  id: string;
  hash: string;
  manual: boolean;
  at: string;
  size: Size;
  final: Point;
  alternatives: Point[];
  spatial?: SpatialResult;
  players: Pick<
    Player,
    | "id"
    | "origin"
    | "target"
    | "landmarks"
    | "yaw"
    | "pitch"
    | "roll"
    | "gazeValid"
    | "poseDirection"
    | "modelAttention"
  >[];
};
export type Feedback = {
  snapshot: BlindSnapshot;
  actual: Point;
  revealedAt: string;
  errors: Record<
    string,
    { dx: number; dy: number; distance: number; normalized: number }
  >;
  closest: string;
  faceDistance: number | null;
  gazeDistance: number | null;
  faceAttraction?: number | null;
  gazeAttraction?: number | null;
};
