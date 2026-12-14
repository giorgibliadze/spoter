import { predict } from "@/lib/prediction";
import type { Player, Size } from "@/types";
self.onmessage = (
  event: MessageEvent<{
    id: number;
    players: Player[];
    size: Size;
    samples: number;
    robust: boolean;
  }>,
) => {
  const { id, players, size, samples, robust } = event.data;
  try {
    self.postMessage({ id, result: predict(players, size, samples, robust) });
  } catch {
    self.postMessage({ id, error: true });
  }
};
