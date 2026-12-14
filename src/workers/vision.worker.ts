import { analyzeBitmap, disposeModels } from "@/lib/computer-vision/analyze";
self.onmessage = async (
  e: MessageEvent<{ bitmap: ImageBitmap; dispose?: boolean }>,
) => {
  if (e.data.dispose) {
    disposeModels();
    return;
  }
  try {
    const players = await analyzeBitmap(e.data.bitmap, (status) =>
      self.postMessage({ status }),
    );
    self.postMessage({ players });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "vision failed",
    });
  }
};
