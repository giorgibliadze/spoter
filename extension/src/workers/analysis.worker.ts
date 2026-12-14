import {
  analyzeBitmap,
  configureVisionAssets,
} from "@/lib/computer-vision/analyze";
import { predict } from "@/lib/prediction";
import { automaticPrediction } from "~/prediction/automatic";
import type { WorkerRequest, WorkerResponse } from "~/types";
configureVisionAssets({
  modelsBase: new URL("/models", self.location.href).href,
  wasmBase: new URL("/wasm", self.location.href).href,
});
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const send = (value: Omit<WorkerResponse, "id">) =>
    self.postMessage({ id: request.id, ...value });
  try {
    if (request.type === "analyze") {
      const size = {
        width: request.bitmap.width,
        height: request.bitmap.height,
      };
      const players = await analyzeBitmap(request.bitmap, (status) =>
        send({ status }),
      );
      send({ status: "მზერისა და გადაკვეთის გამოთვლა…" });
      send({
        result: automaticPrediction(
          players,
          size,
          request.samples,
          request.robust,
        ),
      });
    } else if (request.type === "automatic")
      send({
        result: automaticPrediction(
          request.players,
          request.size,
          request.samples,
          request.robust,
        ),
      });
    else if (request.type === "predict")
      send({
        prediction: predict(
          request.players,
          request.size,
          request.samples,
          request.robust,
        ),
      });
  } catch (error) {
    console.error("Sightlines local inference:", error);
    send({
      error:
        "მოდელები ვერ ჩაიტვირთა ან ფოტოს ანალიზი ვერ შესრულდა. ხელით კორექცია ხელმისაწვდომია.",
    });
  }
};
