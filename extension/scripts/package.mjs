import { readdir, readFile, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";
const files = {};
async function walk(dir, prefix = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const key = prefix + entry.name;
    if (entry.isDirectory()) await walk(dir + "/" + entry.name, key + "/");
    else files[key] = new Uint8Array(await readFile(dir + "/" + entry.name));
  }
}
await walk("dist");
const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
if (
  manifest.manifest_version !== 3 ||
  !manifest.content_scripts?.length ||
  !manifest.action?.default_popup
)
  throw new Error("Invalid MV3 build");
for (const file of [
  "models/face_landmarker.task",
  "models/pose_landmarker_lite.task",
  "models/blaze_face_short_range.tflite",
  "wasm/vision_wasm_internal.wasm",
  "wasm/vision_wasm_internal.js",
  "ort/ort-wasm-simd-threaded.jsep.mjs",
  "ort/ort-wasm-simd-threaded.jsep.wasm",
  "ort/TRANSFORMERS-LICENSE.txt",
])
  if (!files[file]) throw new Error("Missing packaged resource " + file);
await writeFile("sightlines-extension.zip", zipSync(files, { level: 6 }));
console.log("Installable bundle: dist/; archive: sightlines-extension.zip");
