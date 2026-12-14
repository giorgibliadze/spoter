// Deliberately image-only. There is no HTML, session, marker, answer, or connector input.
import { analyzeBitmap } from "@/lib/computer-vision/analyze";
import { blindModules } from "@/lib/dataset/blind-math";
self.onmessage = async (e: MessageEvent<{ bitmap: ImageBitmap }>) => {
  const bitmap = e.data.bitmap;
  const size = { width: bitmap.width, height: bitmap.height };
  try {
    const players = await analyzeBitmap(bitmap, (status) =>
      self.postMessage({ status }),
    );
    self.postMessage({ result: blindModules(players, size) });
  } catch {
    self.postMessage({
      failure: "მოდელები ვერ ჩაიტვირთა ან ავტომატური ანალიზი ვერ შესრულდა.",
    });
  }
};
