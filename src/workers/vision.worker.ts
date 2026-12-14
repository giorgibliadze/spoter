import {
  FaceDetector,
  FaceLandmarker,
  PoseLandmarker,
  FilesetResolver,
} from "@mediapipe/tasks-vision";
import { faceEstimate } from "@/lib/gaze-estimation";
import type { Landmark, Player } from "@/types";
let face: FaceDetector | undefined,
  landmarker: FaceLandmarker | undefined,
  pose: PoseLandmarker | undefined;
const palette = ["#22d3ee", "#fb923c", "#c084fc", "#a78bfa", "#e879f9"];
async function models() {
  const files = await FilesetResolver.forVisionTasks("/models/wasm");
  face ??= await FaceDetector.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: "/models/blaze_face_short_range.tflite",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.45,
  });
  landmarker ??= await FaceLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: "/models/face_landmarker.task",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numFaces: 1,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
  });
  pose ??= await PoseLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: "/models/pose_landmarker_lite.task",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numPoses: 8,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
  });
}
self.onmessage = async (
  e: MessageEvent<{ bitmap: ImageBitmap; dispose?: boolean }>,
) => {
  if (e.data.dispose) {
    face?.close();
    landmarker?.close();
    pose?.close();
    face = undefined;
    landmarker = undefined;
    pose = undefined;
    return;
  }
  const { bitmap } = e.data;
  try {
    self.postMessage({ status: "მოდელების ჩატვირთვა…" });
    await models();
    self.postMessage({ status: "სახეებისა და სხეულის აღმოჩენა…" });
    const players: Player[] = [];
    const faceSizes = new Map<string, number>();
    const detections: {
      x: number;
      y: number;
      width: number;
      height: number;
    }[] = [];
    // Tile detection preserves small faces in large sports photographs.
    const tile = Math.min(800, Math.max(bitmap.width, bitmap.height));
    const stride = Math.max(1, Math.round(tile * 0.75));
    for (let y = 0; y < bitmap.height; y += stride)
      for (let x = 0; x < bitmap.width; x += stride) {
        const w = Math.min(tile, bitmap.width - x),
          h = Math.min(tile, bitmap.height - y);
        if (w < 100 || h < 100) continue;
        const crop = await createImageBitmap(bitmap, x, y, w, h);
        const result = face!.detect(crop);
        crop.close();
        for (const d of result.detections) {
          const b = d.boundingBox;
          if (!b) continue;
          const box = {
            x: b.originX + x,
            y: b.originY + y,
            width: b.width,
            height: b.height,
          };
          if (
            !detections.some(
              (a) =>
                Math.hypot(
                  a.x + a.width / 2 - box.x - box.width / 2,
                  a.y + a.height / 2 - box.y - box.height / 2,
                ) <
                Math.max(a.width, box.width) * 0.65,
            )
          )
            detections.push(box);
        }
      }
    for (const box of detections) {
      const pad = box.width * 0.35;
      const x = Math.max(0, Math.floor(box.x - pad)),
        y = Math.max(0, Math.floor(box.y - pad)),
        w = Math.min(bitmap.width - x, Math.ceil(box.width + 2 * pad)),
        h = Math.min(bitmap.height - y, Math.ceil(box.height + 2 * pad));
      if (w <= 0 || h <= 0) continue;
      const crop = await createImageBitmap(bitmap, x, y, w, h);
      const result = landmarker!.detect(crop);
      crop.close();
      const points = result.faceLandmarks[0];
      if (!points) continue;
      const ids: Record<string, number> = {
        "eye-left-outer": 33,
        "eye-left-inner": 133,
        "eye-right-inner": 362,
        "eye-right-outer": 263,
        nose: 1,
        "iris-left": 468,
        "iris-right": 473,
        chin: 152,
      };
      const landmarks: Landmark[] = Object.entries(ids)
        .filter(([, i]) => points[i])
        .map(([name, i]) => ({
          name,
          x: x + points[i].x * w,
          y: y + points[i].y * h,
        }));
      const estimate = faceEstimate(landmarks, box.width);
      players.push({
        id: crypto.randomUUID(),
        name: `მოთამაშე ${players.length + 1}`,
        color: palette[players.length % palette.length],
        ...estimate,
        source: "ai",
        landmarks,
      });
      faceSizes.set(players[players.length - 1].id, box.width);
    }
    const max = 1280,
      scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const body = await createImageBitmap(bitmap, {
      resizeWidth: Math.round(bitmap.width * scale),
      resizeHeight: Math.round(bitmap.height * scale),
    });
    const poses = pose!.detect(body);
    body.close();
    for (const points of poses.landmarks) {
      const names: Record<string, number> = {
        nose: 0,
        "shoulder-left": 11,
        "shoulder-right": 12,
        "elbow-left": 13,
        "elbow-right": 14,
        "wrist-left": 15,
        "wrist-right": 16,
        "hip-left": 23,
        "hip-right": 24,
        "knee-left": 25,
        "knee-right": 26,
        "ankle-left": 27,
        "ankle-right": 28,
      };
      const landmarks = Object.entries(names)
        .map(([name, i]) => ({
          name,
          x: points[i].x * bitmap.width,
          y: points[i].y * bitmap.height,
          visibility: points[i].visibility,
        }))
        .filter((p) => p.visibility > 0.5);
      const head = landmarks.find((p) => p.name === "nose");
      if (!head) continue;
      let player = players.reduce<Player | undefined>(
        (a, p) =>
          Math.hypot(p.origin.x - head.x, p.origin.y - head.y) <
            Math.max(50, (faceSizes.get(p.id) ?? 0) * 0.85) &&
          (!a ||
            Math.hypot(p.origin.x - head.x, p.origin.y - head.y) <
              Math.hypot(a.origin.x - head.x, a.origin.y - head.y))
            ? p
            : a,
        undefined,
      );
      if (!player) {
        player = {
          id: crypto.randomUUID(),
          name: `მოთამაშე ${players.length + 1}`,
          color: palette[players.length % palette.length],
          origin: head,
          target: { x: head.x, y: head.y - 150 },
          enabled: false,
          weight: 0.1,
          uncertainty: 45,
          source: "ai",
          quality: "სხეული აღმოჩენილია; მზერა ხელით მონიშნეთ",
          landmarks: [],
        };
        players.push(player);
      }
      player.landmarks = [
        ...(player.landmarks ?? []),
        ...landmarks.filter((p) => p.name !== "nose"),
      ];
      const ls = landmarks.find((p) => p.name === "shoulder-left"),
        rs = landmarks.find((p) => p.name === "shoulder-right");
      const wrists = landmarks.filter((p) => p.name.startsWith("wrist"));
      player.posture =
        ls && rs
          ? `მხრების დახრა: ${((Math.atan2(rs.y - ls.y, rs.x - ls.x) * 180) / Math.PI).toFixed(0)}°; ${wrists.some((p) => p.y < Math.min(ls.y, rs.y)) ? "აწეული ხელი" : "ხელები ქვემოთ ან დაფარულია"}. ნახტომი ერთი ფოტოდან ვერ დასტურდება.`
          : "სხეულის ხილვადობა არასაკმარისია";
    }
    self.postMessage({ players });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "vision failed",
    });
  } finally {
    bitmap.close();
  }
};
