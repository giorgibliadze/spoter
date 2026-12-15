import { bitmapForensics } from "~/prediction/spatial/forensics";
import { describePrediction } from "~/prediction/result";
import {
  analyzeBitmap,
  recoverFace,
  configureVisionAssets,
} from "~/vision/analyze";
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
    if (request.type === "recover") {
      const size = {
        width: request.bitmap.width,
        height: request.bitmap.height,
      };
      try {
        const faces = await recoverFace(
          request.bitmap,
          request.region,
          "ხელით არჩეული სახე",
          true,
        );
        if (!faces.length)
          throw new Error(
            "არჩეულ არეში სახე ვერ გამოვლინდა. სცადეთ უფრო ფართო არე ან ხელით მზერის მიმართულება.",
          );
        const players = [...request.players];
        for (const face of faces) {
          const index = players.findIndex(
            (p) =>
              Math.hypot(
                p.origin.x - face.origin.x,
                p.origin.y - face.origin.y,
              ) <
              Math.max(request.region.width, request.region.height) * 0.5,
          );
          if (index >= 0)
            players[index] = {
              ...face,
              id: players[index].id,
              name: players[index].name,
              color: players[index].color,
            };
          else
            players.push({
              ...face,
              name: `მოთამაშე ${players.length + 1}`,
              color: players.length % 2 ? "#facc15" : "#22d3ee",
            });
        }
        send({
          result: automaticPrediction(
            players,
            size,
            request.samples,
            request.robust,
          ),
        });
      } finally {
        request.bitmap.close();
      }
    } else if (request.type === "analyze") {
      const size = {
        width: request.bitmap.width,
        height: request.bitmap.height,
      };
      const forensics = bitmapForensics(request.bitmap);
      const players = await analyzeBitmap(request.bitmap, (status) =>
        send({ status }),
      );
      console.info("[SPOTER-AI] Face detection results", {
        players: players.length,
        faces: players.filter((p) => p.faceBox).length,
      });
      console.info("[SPOTER-AI] Eye gaze results", {
        valid: players.filter((p) => p.gazeValid).length,
        usableEyes: players.flatMap((p) => p.eyes ?? []).filter((e) => e.usable)
          .length,
      });
      console.info("[SPOTER-AI] Head pose results", {
        valid: players.filter((p) => p.poseDirection).length,
      });
      send({ status: "სივრცითი მტკიცებულებების შეფასება…" });
      send({
        result: automaticPrediction(
          players,
          size,
          request.samples,
          request.robust,
          forensics,
          request.calibration,
        ),
      });
    } else if (request.type === "automatic")
      send({
        result: automaticPrediction(
          request.players,
          request.size,
          request.samples,
          request.robust,
          request.forensics,
          request.calibration,
        ),
      });
    else if (request.type === "predict")
      send({
        prediction: describePrediction(
          predict(
            request.players,
            request.size,
            request.samples,
            request.robust,
          ),
          request.players,
          request.size,
          "manual",
        ),
      });
  } catch (error) {
    console.error("[SPOTER-AI] Local inference error", error);
    send({
      error:
        error instanceof Error && /[\u10a0-\u10ff]/.test(error.message)
          ? error.message
          : `მოდელები ვერ ჩაიტვირთა ან ფოტოს ანალიზი ვერ შესრულდა: ${error instanceof Error ? error.message : String(error)}. ხელით კორექცია ხელმისაწვდომია.`,
    });
  }
};
