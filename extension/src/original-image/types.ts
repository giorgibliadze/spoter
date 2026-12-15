import type { Point, Size } from "~/types";
export type Matrix = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export type Correspondence = { candidate: Point; game: Point };
export type Registration = {
  matrix?: Matrix;
  verified: boolean;
  method: string;
  reason: string;
  matches?: number;
  inliers?: number;
  inlierRatio?: number;
  coverage?: number;
  medianError?: number;
  p95Error?: number;
  features?: number[][];
  ssim?: number;
  changedFraction?: number;
  regions?: DifferenceRegion[];
  warped?: string;
  differenceOverlay?: string;
  foregroundSimilarity?: number[];
};
export type DifferenceRegion = {
  box: { x: number; y: number; width: number; height: number };
  center: Point;
  area: number;
  contour?: number[][];
  method: string;
};
export type Ball = {
  candidateCenter: Point;
  gameCenter?: Point;
  box?: { x: number; y: number; width: number; height: number };
  score?: number;
  method: string;
  confirmed: boolean;
  localAlignment?: number;
  uncertainty?: number;
  candidateUncertainty?: number;
  differencePixels?: number;
};
export type Similarity = {
  pHash: number;
  dHash: number;
  histogram: number;
  ssim?: number;
};
export type Candidate = {
  id: string;
  name: string;
  imageUrl?: string;
  sourcePage?: string;
  thumbnail?: string;
  size?: Size;
  blob?: Blob;
  url?: string;
  hash?: string;
  similarity?: Similarity;
  registration?: Registration;
  balls?: Ball[];
  selectedBall?: Ball;
  status: string;
};
export type SearchVariation = {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  size: Size;
  toGame: Matrix;
  hash: string;
};
export type MatchingRequest = {
  type: "matching";
  id: number;
  game: ImageBitmap;
  candidate: ImageBitmap;
  matrix?: Matrix;
};
export type MatchingResult = {
  similarity: Similarity;
  warped?: string;
  differenceOverlay?: string;
  ssim?: number;
};
export type OriginalLayers = {
  green: boolean;
  yellow: boolean;
  cyan: boolean;
  purple: boolean;
  preview: boolean;
  opacity: number;
};
