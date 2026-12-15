import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
// Development-only mirror of authentic pinned ONNX files for reproducible browser tests.
import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
const models = [
  [
    "HuggingFaceTB/SmolVLM-256M-Instruct",
    "d039ab0d4b9311b617e8ffec1d06c8464364aeb3",
    ["vision_encoder", "embed_tokens", "decoder_model_merged"],
  ],
  [
    "onnx-community/Florence-2-base-ft",
    "e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f",
    ["vision_encoder", "embed_tokens", "encoder_model", "decoder_model_merged"],
  ],
];
for (const [id, revision, graphs] of models) {
  const response = await fetch(
    `https://huggingface.co/api/models/${id}/revision/${revision}?blobs=true`,
  );
  if (!response.ok) throw new Error(`metadata ${response.status}`);
  const meta = await response.json();
  const files = meta.siblings.filter(
    (f) =>
      (!f.rfilename.includes("/") && f.rfilename.endsWith(".json")) ||
      graphs.some((g) => f.rfilename === `onnx/${g}_quantized.onnx`),
  );
  const entries = await Promise.all(
    files.map(async (f) => {
      const path = `.vlm-test-cache/${id}/${revision}/${f.rfilename}`;
      await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
      let bytes;
      try {
        bytes = await readFile(path);
        if (bytes.length !== f.size) throw new Error("size");
      } catch {
        const r = await fetch(
          `https://huggingface.co/${id}/resolve/${revision}/${f.rfilename}`,
        );
        if (!r.ok) throw new Error(`${f.rfilename}: ${r.status}`);
        bytes = Buffer.from(await r.arrayBuffer());
        await writeFile(path, bytes);
      }
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (f.lfs?.sha256 && sha256 !== f.lfs.sha256)
        throw new Error("Hash mismatch " + path);
      console.log(f.rfilename, bytes.length);
      return { file: f.rfilename, size: bytes.length, sha256 };
    }),
  );
  await writeFile(
    `.vlm-test-cache/${id}/${revision}/verified.json`,
    JSON.stringify({ id, revision, files: entries }, null, 2),
  );
}
