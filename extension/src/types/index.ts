import type { Player, Prediction, Point, Size } from "@/types";
export type { Player, Prediction, Point, Size };
export type Mode = "automatic" | "hybrid" | "manual";
export type Settings = {
  enabled: boolean;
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
  source: "gaze" | "head" | "insufficient";
  detected: Player[];
};
export type WorkerRequest =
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
};
