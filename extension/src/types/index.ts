import type { Player as BasePlayer, Prediction, Point, Size } from "@/types";
export type { Prediction, Point, Size };
export type FaceBox = { x: number; y: number; width: number; height: number };
export type Player = BasePlayer & {
  faceBox?: FaceBox;
  headBox?: FaceBox;
  detectionMethod?: string;
  detectionConfidence?: number;
  faceQuality?: number;
  landmarkQuality?: number;
  rejectionReason?: string;
  poseDirection?: Point;
  gazeValid?: boolean;
  eyes?: import("~/vision/eyes").EyeMeasurement[];
  refinementRuns?: number;
  refinementSpread?: number;
  facePreview?: string;
  faceOriginalPreview?: string;
  eyeDirection?: Point;
  modelAttention?: { heatmap: number[]; inFrame: number | null; model: string };
  angleCorrection?: number;
  automaticTarget?: Point;
};
export type Mode = "automatic" | "hybrid" | "manual";
export type Settings = {
  enabled: boolean;
  debug: boolean;
  localGaze: boolean;
  automatic: boolean;
  showPanel: boolean;
  showCenter: boolean;
  showRays: boolean;
  showLandmarks: boolean;
  showBody: boolean;
  showHeatmap: boolean;
  showUncertainty: boolean;
  validatePractice: boolean;
  mode: Mode;
  samples: number;
  robust: boolean;
  dotSize: number;
  crosshairSize: number;
  ringSize: number;
  lineWidth: number;
  markerColor: string;
  outlineColor: string;
  heatOpacity: number;
  collapsed: boolean;
  panelX: number | null;
  panelY: number | null;
};
export type AnalysisResult = {
  players: Player[];
  prediction: Prediction;
  source: "gaze" | "head" | "model" | "insufficient";
  serviceNote?: string;
  detected: Player[];
};
export type WorkerRequest =
  | {
      type: "recover";
      id: number;
      bitmap: ImageBitmap;
      region: FaceBox;
      players: Player[];
      samples: number;
      robust: boolean;
    }
  | {
      type: "analyze";
      id: number;
      bitmap: ImageBitmap;
      samples: number;
      robust: boolean;
    }
  | {
      type: "automatic";
      id: number;
      players: Player[];
      size: Size;
      samples: number;
      robust: boolean;
    }
  | {
      type: "predict";
      id: number;
      players: Player[];
      size: Size;
      samples: number;
      robust: boolean;
    };
export type WorkerResponse = {
  id: number;
  status?: string;
  result?: AnalysisResult;
  prediction?: Prediction;
  error?: string;
};
export type PracticeResult = {
  id: string;
  imageHash: string;
  source: string;
  size: Size;
  predicted: Point;
  actual: Point;
  dx: number;
  dy: number;
  error: number;
  normalizedError: number;
  predictedAt: string;
  revealedAt: string;
  date: string;
  method: Mode;
  reliability: Prediction["reliability"];
  players: number;
};
export type PublicStatus = {
  stage: string;
  modelStatus: string;
  players: number;
  center: Point | null;
  duration: number;
  quality: string;
  photo: boolean;
  busy: boolean;
  practice: PracticeResult | null;
};
export type UiState = PublicStatus & {
  settings: Settings;
  size: Size;
  playersData: Player[];
  prediction: Prediction | null;
  selected: string | null;
  editing: boolean;
  pending: Point | null;
  validationNote: string;
  selectingFace?: boolean;
};
