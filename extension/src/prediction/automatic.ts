import { spatialPrediction as previousSpatialPrediction } from "./spatial/previous";
import { legacyPrediction } from "./legacy";
import { spatialPrediction } from "./spatial/engine";
import type { Player, Size } from "~/types";
import type { Forensics, Calibration } from "./spatial/types";
export function automaticPrediction(
  players: Player[],
  size: Size,
  samples: number,
  robust: boolean,
  forensics?: Forensics,
  calibration?: Calibration,
) {
  const legacy = legacyPrediction(players, size, samples, robust);
  const previous = previousSpatialPrediction(legacy, size, forensics);
  const result = spatialPrediction(legacy, size, forensics, calibration);
  if (result.prediction.spatial)
    result.prediction.spatial.previous = {
      center: previous.prediction.center,
      alternatives: previous.prediction.alternatives,
    };
  return result;
}
