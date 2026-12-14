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
export type VisionAssets = { modelsBase: string; wasmBase: string };
let assets: VisionAssets = { modelsBase: "/models", wasmBase: "/models/wasm" };
export function configureVisionAssets(next: VisionAssets) {
  if (
    next.modelsBase !== assets.modelsBase ||
    next.wasmBase !== assets.wasmBase
  ) {
    disposeModels();
    assets = next;
  }
}
async function models() {
  const files = await FilesetResolver.forVisionTasks(assets.wasmBase);
  face ??= await FaceDetector.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: assets.modelsBase + "/blaze_face_short_range.tflite",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.45,
  });
  landmarker ??= await FaceLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: assets.modelsBase + "/face_landmarker.task",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numFaces: 1,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
  });
  pose ??= await PoseLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: assets.modelsBase + "/pose_landmarker_lite.task",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numPoses: 8,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
  });
}
export function disposeModels() {
  face?.close();
  landmarker?.close();
  pose?.close();
  face = undefined;
  landmarker = undefined;
  pose = undefined;
}
export async function analyzeBitmap(
  bitmap: ImageBitmap,
  progress: (message: string) => void = () => {},
): Promise<Player[]> {
  try {
    progress("მოდელების ჩატვირთვა…");
    await models();
    progress("სახეებისა და სხეულის აღმოჩენა…");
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
    progress("სახის წერტილების დამუშავება…");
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
    // Overlapping vertical crops help separate partially visible players in wide sports frames.
    // Crop locations depend only on image dimensions, never on a known answer or saved aim.
    progress("სხეულის პოზის ანალიზი…");
    const regions = [{ x: 0, width: bitmap.width }];
    if (bitmap.width >= 1000 && bitmap.width > bitmap.height) {
      const width = Math.round(bitmap.width * 0.4);
      for (let i = 0; i < 4; i++)
        regions.push({
          x: Math.min(bitmap.width - width, Math.round(bitmap.width * 0.2 * i)),
          width,
        });
    }
    for (const region of regions) {
      const scale = Math.min(1, 1280 / Math.max(region.width, bitmap.height));
      const body = await createImageBitmap(
        bitmap,
        region.x,
        0,
        region.width,
        bitmap.height,
        {
          resizeWidth: Math.round(region.width * scale),
          resizeHeight: Math.round(bitmap.height * scale),
        },
      );
      let poses;
      try {
        poses = pose!.detect(body);
      } finally {
        body.close();
      }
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
            x: region.x + points[i].x * region.width,
            y: points[i].y * bitmap.height,
            visibility: points[i].visibility,
          }))
          .filter((p) => p.visibility > 0.5);
        const head = landmarks.find((p) => p.name === "nose");
        if (
          !head ||
          head.x < 0 ||
          head.y < 0 ||
          head.x >= bitmap.width ||
          head.y >= bitmap.height ||
          !landmarks.some((p) => p.name.startsWith("shoulder"))
        )
          continue;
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
        const merged = new Map(
          (player.landmarks ?? []).map((p) => [p.name, p]),
        );
        for (const point of landmarks.filter((p) => p.name !== "nose")) {
          if (
            (merged.get(point.name)?.visibility ?? -1) < (point.visibility ?? 0)
          )
            merged.set(point.name, point);
        }
        player.landmarks = [...merged.values()];
        const ls = landmarks.find((p) => p.name === "shoulder-left"),
          rs = landmarks.find((p) => p.name === "shoulder-right");
        const wrists = landmarks.filter((p) => p.name.startsWith("wrist"));
        player.posture =
          ls && rs
            ? `მხრების დახრა: ${((Math.atan2(rs.y - ls.y, rs.x - ls.x) * 180) / Math.PI).toFixed(0)}°; ${wrists.some((p) => p.y < Math.min(ls.y, rs.y)) ? "აწეული ხელი" : "ხელები ქვემოთ ან დაფარულია"}. ნახტომი ერთი ფოტოდან ვერ დასტურდება.`
            : "სხეულის ხილვადობა არასაკმარისია";
      }
    }
    return players;
  } finally {
    bitmap.close();
  }
}
