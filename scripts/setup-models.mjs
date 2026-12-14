import {
  mkdir,
  copyFile,
  readdir,
  writeFile,
  access,
  rename,
} from "node:fs/promises";
import path from "node:path";
const dir = path.resolve("public/models");
await mkdir(path.join(dir, "wasm"), { recursive: true });
for (const name of await readdir("node_modules/@mediapipe/tasks-vision/wasm"))
  if (/\.(wasm|js)$/.test(name))
    await copyFile(
      path.join("node_modules/@mediapipe/tasks-vision/wasm", name),
      path.join(dir, "wasm", name),
    );
const models = {
  "blaze_face_short_range.tflite":
    "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
  "face_landmarker.task":
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  "pose_landmarker_lite.task":
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
};
for (const [name, url] of Object.entries(models)) {
  const dest = path.join(dir, name);
  try {
    await access(dest);
    console.log("Present:", name);
    continue;
  } catch {}
  console.log("Downloading:", name);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${name}`);
  await writeFile(dest + ".tmp", new Uint8Array(await r.arrayBuffer()));
  await rename(dest + ".tmp", dest);
}
console.log("Models ready. Images are processed locally.");
