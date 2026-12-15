import {
  mkdir,
  copyFile,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
await mkdir("public/wasm", { recursive: true });
await mkdir("public/icons", { recursive: true });
for (const name of await readdir("node_modules/@mediapipe/tasks-vision/wasm"))
  if (/\.(wasm|js)$/.test(name))
    await copyFile(
      "node_modules/@mediapipe/tasks-vision/wasm/" + name,
      "public/wasm/" + name,
    );
const assets = [];
for (const name of [
  "blaze_face_short_range.tflite",
  "face_landmarker.task",
  "pose_landmarker_lite.task",
]) {
  const data = await readFile("public/models/" + name);
  if (data.length < 100000)
    throw new Error("Missing or invalid model: " + name);
  assets.push({
    file: name,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  });
}
await writeFile("public/models/manifest.json", JSON.stringify(assets, null, 2));
function crc32(bytes) {
  let c = -1;
  for (const byte of bytes) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type),
    length = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([length, t, data, crc]);
}
for (const size of [16, 32, 48, 128]) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size - 0.5,
        ny = (y + 0.5) / size - 0.5,
        r = Math.hypot(nx, ny);
      let color = [9, 13, 20, 255];
      if (
        Math.abs(r - 0.33) < 0.02 ||
        (Math.abs(nx) < 0.012 && Math.abs(ny) < 0.43) ||
        (Math.abs(ny) < 0.012 && Math.abs(nx) < 0.43)
      )
        color = [34, 211, 238, 255];
      if (r < 0.06) color = [255, 51, 79, 255];
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw.set(color, i);
    }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  await writeFile(
    `public/icons/icon${size}.png`,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
console.log("Local models, WASM runtime and icons ready.");

await mkdir("public/ort", { recursive: true });
for (const name of await readdir("node_modules/onnxruntime-web/dist"))
  if (/^ort-wasm.*\.(mjs|wasm)$/.test(name))
    await copyFile(
      "node_modules/onnxruntime-web/dist/" + name,
      "public/ort/" + name,
    );

await copyFile(
  "node_modules/@huggingface/transformers/LICENSE",
  "public/ort/TRANSFORMERS-LICENSE.txt",
);
