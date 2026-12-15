import {
  FaceDetector,
  FaceLandmarker,
  PoseLandmarker,
  FilesetResolver,
} from "@mediapipe/tasks-vision";
import { sceneContext } from "./context";
import { measureEye, compareEyeRuns } from "./eyes";
import type { Landmark } from "@/types";
import type { Player, FaceBox } from "~/types";
import { matrixPose, inverseCropPoint, overlap } from "./pose";
let face: FaceDetector | undefined,
  landmarker: FaceLandmarker | undefined,
  pose: PoseLandmarker | undefined;
const palette = ["#22d3ee", "#facc15", "#c084fc", "#a78bfa", "#e879f9"];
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
  if (face && landmarker && pose) return;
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
    numFaces: 10,
    outputFacialTransformationMatrixes: true,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
  });
  pose ??= await PoseLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: assets.modelsBase + "/pose_landmarker_lite.task",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numPoses: 10,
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
    console.info("[SPOTER-AI] Model initialized", {
      face: true,
      landmarks: true,
      pose: true,
    });
    progress("მოდელები მზადაა");
    progress("სახეებისა და სხეულის აღმოჩენა…");
    const players: Player[] = [];
    const faceSizes = new Map<string, number>();
    const detections: {
      x: number;
      y: number;
      width: number;
      height: number;
      confidence?: number;
    }[] = [];
    const addBox = (box: FaceBox & { confidence?: number }) => {
      if (
        !detections.some(
          (a) =>
            overlap(a, box) > 0.3 ||
            Math.hypot(
              a.x + a.width / 2 - box.x - box.width / 2,
              a.y + a.height / 2 - box.y - box.height / 2,
            ) <
              Math.min(a.width, box.width) * 0.45,
        )
      )
        detections.push(box);
    };
    const detectRegion = async (x: number, y: number, w: number, h: number) => {
      const crop = await createImageBitmap(bitmap, x, y, w, h);
      try {
        for (const d of face!.detect(crop).detections) {
          const b = d.boundingBox;
          if (b)
            addBox({
              x: x + b.originX,
              y: y + b.originY,
              width: b.width,
              height: b.height,
              confidence: d.categories[0]?.score ?? 0,
            });
        }
      } finally {
        crop.close();
      }
    };
    // Full original image first, then two overlapping scales. No threshold reduction.
    await detectRegion(0, 0, bitmap.width, bitmap.height);
    for (const tile of [800, 400]) {
      if (Math.max(bitmap.width, bitmap.height) < tile) continue;
      const stride = Math.round(tile * 0.75);
      for (let y = 0; y < bitmap.height - 100; y += stride)
        for (let x = 0; x < bitmap.width - 100; x += stride)
          await detectRegion(
            x,
            y,
            Math.min(tile, bitmap.width - x),
            Math.min(tile, bitmap.height - y),
          );
    }
    progress("სახის წერტილებისა და 3D პოზის დამუშავება…");
    for (const box of detections) {
      for (const player of await recoverFace(
        bitmap,
        box,
        "მრავალმასშტაბიანი სახე",
      )) {
        if (
          players.some(
            (p) =>
              Math.hypot(
                p.origin.x - player.origin.x,
                p.origin.y - player.origin.y,
              ) <
              box.width * 0.45,
          )
        )
          continue;
        player.detectionConfidence = box.confidence;
        player.name = `მოთამაშე ${players.length + 1}`;
        player.color = palette[players.length % palette.length];
        players.push(player);
        faceSizes.set(player.id, box.width);
      }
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
          "pose-eye-left": 2,
          "pose-eye-right": 5,
          "ear-left": 7,
          "ear-right": 8,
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
          "heel-left": 29,
          "heel-right": 30,
          "foot-left": 31,
          "foot-right": 32,
          "pinky-left": 17,
          "pinky-right": 18,
          "index-left": 19,
          "index-right": 20,
          "thumb-left": 21,
          "thumb-right": 22,
        };
        const landmarks = Object.entries(names)
          .map(([name, i]) => ({
            name,
            x: region.x + points[i].x * region.width,
            y: points[i].y * bitmap.height,
            visibility: points[i].visibility,
          }))
          .filter(
            (p) =>
              p.visibility > 0.5 &&
              p.x >= 0 &&
              p.y >= 0 &&
              p.x < bitmap.width &&
              p.y < bitmap.height,
          );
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
              Math.max(75, (faceSizes.get(p.id) ?? 0) * 1.1) &&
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
            target: { x: head.x, y: head.y },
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
    progress("გამოტოვებული პროფილების აღდგენა…");
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.faceBox) continue;
      const ears = (p.landmarks ?? []).filter((l) => l.name.startsWith("ear"));
      const shoulders = (p.landmarks ?? []).filter((l) =>
        l.name.startsWith("shoulder"),
      );
      const earSpan =
        ears.length === 2
          ? Math.hypot(ears[0].x - ears[1].x, ears[0].y - ears[1].y)
          : 0;
      const shoulderSpan =
        shoulders.length === 2
          ? Math.hypot(
              shoulders[0].x - shoulders[1].x,
              shoulders[0].y - shoulders[1].y,
            )
          : 0;
      const side = Math.max(48, earSpan * 1.8, shoulderSpan * 0.6);
      p.headBox = {
        x: p.origin.x - side * 0.5,
        y: p.origin.y - side * 0.55,
        width: side,
        height: side,
      };
      const recovered = await recoverFace(
        bitmap,
        {
          x: p.origin.x - side * 0.5,
          y: p.origin.y - side * 0.55,
          width: side,
          height: side,
        },
        "სხეულიდან აღდგენილი თავი",
      );
      const nearest = recovered.sort(
        (a, b) =>
          Math.hypot(a.origin.x - p.origin.x, a.origin.y - p.origin.y) -
          Math.hypot(b.origin.x - p.origin.x, b.origin.y - p.origin.y),
      )[0];
      if (
        nearest &&
        Math.hypot(
          nearest.origin.x - p.origin.x,
          nearest.origin.y - p.origin.y,
        ) <
          side * 0.65
      ) {
        if (
          players.some(
            (q, j) =>
              j !== i &&
              q.faceBox &&
              Math.hypot(
                q.origin.x - nearest.origin.x,
                q.origin.y - nearest.origin.y,
              ) <
                side * 0.35,
          )
        )
          continue;
        players[i] = {
          ...p,
          ...nearest,
          id: p.id,
          name: p.name,
          color: p.color,
          posture: p.posture,
          landmarks: [
            ...(nearest.landmarks ?? []),
            ...(p.landmarks ?? []).filter(
              (l) => !l.name.startsWith("eye") && l.name !== "nose",
            ),
          ],
        };
      } else
        p.rejectionReason =
          "სახე ვერ გამოვლინდა — მზერისთვის თვალების დეტალები არასაკმარისია";
    }
    progress("თითოეული თვალის მრავალმასშტაბიანი შემოწმება…");
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.faceBox || (!p.posture && (p.detectionConfidence ?? 0) < 0.8))
        continue;
      const refined = await recoverFace(
        bitmap,
        p.faceBox,
        "თვალების დეტალური შემოწმება",
        true,
      );
      const near = refined.sort(
        (a, b) =>
          Math.hypot(a.origin.x - p.origin.x, a.origin.y - p.origin.y) -
          Math.hypot(b.origin.x - p.origin.x, b.origin.y - p.origin.y),
      )[0];
      if (
        near &&
        Math.hypot(near.origin.x - p.origin.x, near.origin.y - p.origin.y) <
          Math.max(p.faceBox.width, p.faceBox.height) * 0.6
      )
        players[i] = {
          ...p,
          ...near,
          id: p.id,
          name: p.name,
          color: p.color,
          posture: p.posture,
          detectionConfidence: p.detectionConfidence,
          landmarks: [
            ...(near.landmarks ?? []),
            ...(p.landmarks ?? []).filter(
              (l) =>
                l.name.includes("shoulder") ||
                l.name.includes("hip") ||
                l.name.includes("ear-") ||
                l.name.includes("wrist") ||
                l.name.includes("elbow") ||
                l.name.includes("knee") ||
                l.name.includes("ankle") ||
                l.name.includes("heel") ||
                l.name.includes("foot") ||
                l.name.includes("index") ||
                l.name.includes("pinky") ||
                l.name.includes("thumb"),
            ),
          ],
        };
    }
    // Transformed crops are correlated evidence: weak face proposals need an
    // independently detected body before they can contribute to attention fusion.
    return players
      .filter(
        (p) => !p.faceBox || p.posture || (p.detectionConfidence ?? 0) >= 0.8,
      )
      .map((p, i) => ({
        ...p,
        posture: [p.posture, sceneContext(p)].filter(Boolean).join(" "),
        name: `მოთამაშე ${i + 1}`,
        color: palette[i % palette.length],
      }));
  } finally {
    bitmap.close();
  }
}

/** Crop coordinates and all returned landmarks are in the original photograph. */
export async function recoverFace(
  bitmap: ImageBitmap,
  input: FaceBox,
  method = "ხელით არჩეული სახე",
  refine = false,
): Promise<Player[]> {
  await models();
  const all: Player[] = [];
  const variants = refine
    ? [1.25, 1.5, 2].flatMap((padding) =>
        [256, 384].flatMap((res) =>
          [false, true].map((mirror) => ({ padding, res, mirror, angle: 0 })),
        ),
      )
    : [
        {
          padding: method.includes("მრავალ") ? 1.7 : 1.25,
          res: 256,
          mirror: false,
          angle: 0,
        },
        { padding: 1.5, res: 384, mirror: true, angle: 0 },
        { padding: 1.5, res: 384, mirror: false, angle: Math.PI / 6 },
        { padding: 1.5, res: 384, mirror: false, angle: -Math.PI / 6 },
      ];
  for (const variant of variants) {
    const side = Math.max(input.width, input.height) * variant.padding;
    const x = Math.max(0, Math.floor(input.x + input.width / 2 - side / 2)),
      y = Math.max(0, Math.floor(input.y + input.height / 2 - side / 2));
    const box = {
      x,
      y,
      width: Math.min(bitmap.width - x, Math.ceil(side)),
      height: Math.min(bitmap.height - y, Math.ceil(side)),
    };
    if (box.width < 8 || box.height < 8) continue;
    const actualSide = Math.max(box.width, box.height);
    const canvas = new OffscreenCanvas(variant.res, variant.res),
      ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, variant.res, variant.res);
    ctx.translate(variant.res / 2, variant.res / 2);
    ctx.rotate(variant.angle);
    ctx.scale(variant.mirror ? -1 : 1, 1);
    ctx.drawImage(
      bitmap,
      box.x,
      box.y,
      box.width,
      box.height,
      -variant.res / 2,
      -variant.res / 2,
      (box.width / actualSide) * variant.res,
      (box.height / actualSide) * variant.res,
    );
    const result = landmarker!.detect(canvas),
      players: Player[] = [];
    for (let k = 0; k < result.faceLandmarks.length; k++) {
      const points = result.faceLandmarks[k];
      const ids: Record<string, number> = {
        "eye-left-outer": 33,
        "eye-left-inner": 133,
        "eye-right-inner": 362,
        "eye-right-outer": 263,
        "eye-left-top": 159,
        "eye-left-bottom": 145,
        "eye-right-top": 386,
        "eye-right-bottom": 374,
        nose: 1,
        "iris-left": 468,
        "iris-right": 473,
        "iris-left-1": 469,
        "iris-left-2": 470,
        "iris-left-3": 471,
        "iris-left-4": 472,
        "iris-right-1": 474,
        "iris-right-2": 475,
        "iris-right-3": 476,
        "iris-right-4": 477,
        chin: 152,
        "ear-left-face": 234,
        "ear-right-face": 454,
      };
      const mapped = points.map((p) =>
        inverseCropPoint(
          p,
          { ...box, width: actualSide, height: actualSide },
          variant.mirror,
          variant.angle,
        ),
      );
      if (variant.mirror)
        for (const [a, b] of [
          [33, 263],
          [133, 362],
          [159, 386],
          [145, 374],
          [468, 473],
          [469, 474],
          [470, 475],
          [471, 476],
          [472, 477],
          [234, 454],
        ])
          [mapped[a], mapped[b]] = [mapped[b], mapped[a]];
      if (mapped.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
        continue;
      const landmarks: Landmark[] = Object.entries(ids)
        .filter(([, i]) => mapped[i])
        .map(([name, i]) => ({ name, ...mapped[i] }));
      const minX = Math.min(...mapped.map((p) => p.x)),
        maxX = Math.max(...mapped.map((p) => p.x)),
        minY = Math.min(...mapped.map((p) => p.y)),
        maxY = Math.max(...mapped.map((p) => p.y));
      const faceBox = {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      };
      if (faceBox.width < 8 || faceBox.height < 8) continue;

      const pose = matrixPose(
        result.facialTransformationMatrixes[k]?.data ?? [],
        variant.mirror,
        variant.angle,
      );
      const eyeWidth = (a: number, b: number) =>
        Math.hypot(mapped[a].x - mapped[b].x, mapped[a].y - mapped[b].y);
      const leftWidth = eyeWidth(33, 133),
        rightWidth = eyeWidth(362, 263);
      const profile =
        Math.min(leftWidth, rightWidth) < Math.max(leftWidth, rightWidth) * 0.4;
      const eyeCenter = (a: number, b: number) => ({
        x: (mapped[a].x + mapped[b].x) / 2,
        y: (mapped[a].y + mapped[b].y) / 2,
      });
      const left = eyeCenter(33, 133),
        right = eyeCenter(362, 263);
      const origin = profile
        ? leftWidth > rightWidth
          ? left
          : right
        : { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
      const eyes = [measureEye(mapped, "left"), measureEye(mapped, "right")];
      // Iris displacement is an observation, not a calibrated gaze direction.
      const gazeValid = false;
      const poseDirection = pose?.direction;
      const uncertainty = gazeValid ? 25 : 40;
      const weight = gazeValid
        ? Math.min(0.55, faceBox.width / 240)
        : poseDirection
          ? 0.18
          : 0;
      players.push({
        id: crypto.randomUUID(),
        name: "მოთამაშე",
        color: "#22d3ee",

        origin,
        ...(pose ? { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll } : {}),
        target: poseDirection
          ? {
              x: origin.x + poseDirection.x * 180,
              y: origin.y + poseDirection.y * 180,
            }
          : origin,
        weight,
        eyes,
        uncertainty,
        enabled: false,
        source: "ai",
        landmarks,
        faceBox,
        poseDirection,
        gazeValid,
        faceQuality: Math.min(1, faceBox.width / 120),
        landmarkQuality: Math.min(1, Math.max(leftWidth, rightWidth) / 16),
        detectionMethod:
          method +
          ` · არე ${variant.padding}× · შეყვანა ${variant.res}` +
          (variant.mirror ? " · სარკული" : "") +
          (variant.angle ? " · ბრუნვა" : ""),
        quality: gazeValid
          ? "ირისის მიახლოებითი მზერა — არაკალიბრირებული"
          : poseDirection
            ? "3D თავის პოზა — მზერა არ არის გაზომილი"
            : "თვალების დეტალები არასაკმარისია",
        rejectionReason:
          "ირისის კოორდინატებიდან მზერის მიმართულების კალიბრირებული მოდელი არ არის ხელმისაწვდომი",
      });
    }
    if (players.length) {
      if (!refine) return players;
      all.push(...players);
    }
  }
  if (!all.length) return [];
  // Cluster inference runs by original eye location; do not mix nearby players.
  const groups: Player[][] = [];
  for (const p of all) {
    const g = groups.find(
      (g) =>
        Math.hypot(g[0].origin.x - p.origin.x, g[0].origin.y - p.origin.y) <
        Math.max(12, input.width * 0.35),
    );
    if (g) g.push(p);
    else groups.push([p]);
  }
  return Promise.all(
    groups.map(async (group) => {
      const mx = group.reduce((n, p) => n + p.origin.x, 0) / group.length,
        my = group.reduce((n, p) => n + p.origin.y, 0) / group.length;
      const selected = [...group].sort(
        (a, b) =>
          Math.hypot(a.origin.x - mx, a.origin.y - my) -
          Math.hypot(b.origin.x - mx, b.origin.y - my),
      )[0];
      const eyes = (["left", "right"] as const)
        .map((side) =>
          compareEyeRuns(
            group.flatMap((p) => p.eyes?.filter((e) => e.side === side) ?? []),
          )!,
        )
        .filter(Boolean);
      const spread = Math.sqrt(
        group.reduce(
          (n, p) => n + (p.origin.x - mx) ** 2 + (p.origin.y - my) ** 2,
          0,
        ) / group.length,
      );
      const preview = new OffscreenCanvas(192, 192),
        ctx = preview.getContext("2d")!;
      const b = selected.faceBox!,
        side = Math.max(b.width, b.height) * 1.5,
        x = Math.max(0, b.x + b.width / 2 - side / 2),
        y = Math.max(0, b.y + b.height / 2 - side / 2),
        w = Math.min(side, bitmap.width - x),
        h = Math.min(side, bitmap.height - y);
      ctx.drawImage(bitmap, x, y, w, h, 0, 0, 192, 192);
      const raw = new Uint8Array(
        await (
          await preview.convertToBlob({ type: "image/png" })
        ).arrayBuffer(),
      );
      let rawString = "";
      for (const byte of raw) rawString += String.fromCharCode(byte);
      const faceOriginalPreview = "data:image/png;base64," + btoa(rawString);
      for (const l of selected.landmarks ?? [])
        if (l.name.startsWith("eye") || l.name.startsWith("iris")) {
          ctx.beginPath();
          ctx.arc(
            ((l.x - x) / w) * 192,
            ((l.y - y) / h) * 192,
            l.name === "iris-left" || l.name === "iris-right" ? 2 : 1,
            0,
            Math.PI * 2,
          );
          ctx.fillStyle = l.name.startsWith("iris") ? "#22c55e" : "#22d3ee";
          ctx.fill();
        }
      const png = await preview.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await png.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return {
        ...selected,
        eyes,
        refinementRuns: group.length,
        refinementSpread: spread,
        facePreview: "data:image/png;base64," + btoa(binary),
        faceOriginalPreview,
        rejectionReason:
          "მზერის კალიბრირებული მოდელი არ არის ხელმისაწვდომი; თავის პოზა მზერა არ არის",
      };
    }),
  );
}
