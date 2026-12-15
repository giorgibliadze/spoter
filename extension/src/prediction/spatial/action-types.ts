import type { Point } from "~/types";
export type Hypothesis = {
  state: string;
  label: string;
  support: number;
  evidence: string[];
  kind: "heuristic";
};
export type Measurements = {
  points: Record<string, Point>;
  values: Record<string, number>;
  quality: number;
  scale: number | null;
  unavailable: string[];
};
export type ActionAnalysis = {
  player: string;
  measurements: Measurements;
  actions: Hypothesis[];
  jump: {
    hypotheses: Hypothesis[];
    groundContact: "unobserved";
    quality: number;
    reason: string;
  };
  proximity: {
    states: Hypothesis[];
    ranges: {
      state: string;
      min: number;
      max: number | null;
      unit: "body-scale";
    }[];
    quality: number;
  };
  role: Hypothesis[];
  influence: number;
};
export type Kernel = {
  center: Point;
  sx: number;
  sy: number;
  amplitude: number;
  direction?: Point;
  angularSigma?: number;
};
export type SpatialLayer = {
  name: string;
  player?: string;
  family: "attention" | "interaction" | "forensics";
  available: boolean;
  quality: number;
  uncertainty: number;
  kind: "observed-derived" | "heuristic" | "trained-attention";
  kernels: Kernel[];
  measurements: string[];
  failure?: string;
  target: "current" | "anticipated";
  scenario?: string;
};
export type ActionScene = {
  players: ActionAnalysis[];
  layers: SpatialLayer[];
  scenarios: string[];
  limitations: string[];
};
