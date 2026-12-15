import {
  AutoProcessor,
  AutoModelForVision2Seq,
  Florence2ForConditionalGeneration,
  RawImage,
  TextStreamer,
  env,
} from "@huggingface/transformers";
import {
  MODELS,
  CACHE_NAME,
  allowedModelUrl,
  parseSpatialAnswer,
} from "./models";
import type {
  LocalVlmRequest,
  LocalVlmProgress,
  LocalVlmResult,
  BrowserModel,
} from "./types";
// All executable ORT assets ship with the extension. Remote resources are model DATA only.
env.allowLocalModels = false;
env.useBrowserCache = false;
env.useFSCache = false;
env.useCustomCache = true;
const ort = env.backends.onnx;
ort.wasm!.numThreads = 1;
ort.wasm!.proxy = false;
ort.wasm!.wasmPaths = new URL("/ort/", self.location.href).href;
env.customCache = {
  async match(request: Request | string) {
    return (await caches.open(CACHE_NAME)).match(request);
  },
  async put(request: Request | string, response: Response) {
    if (response.ok)
      await (await caches.open(CACHE_NAME)).put(request, response);
  },
};
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const own = new URL(url, self.location.href).origin === self.location.origin;
  if (!own && !allowedModelUrl(url))
    throw new Error("მოდელის დაუშვებელი ჩამოტვირთვის მისამართი.");
  if (
    (init?.method ?? (input instanceof Request ? input.method : "GET")) !==
      "GET" ||
    init?.body
  )
    throw new Error("მოდელის ჩამოტვირთვა მხოლოდ GET მეთოდითაა დაშვებული.");
  return realFetch(input, {
    ...init,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
};
let loaded: { key: string; model: any; processor: any } | null = null;
const prompt =
  "Look at the entire sports photograph. A ball was digitally removed. Use visual attention, head tilt, hands, body posture and perspective to estimate its center. Head direction is not identical to eye gaze. Answer with one JSON object and no other text. Required fields: status is the string estimated if you can locate the ball, otherwise the string insufficient_data. primary is an object with numeric x and y normalized between 0 and 1, or null when unknown. alternatives is an array of at most two such points. Coordinates refer to the FULL image, with the origin at the top left. Do not copy these instructions into the answer. Do not invent a default point.";

export async function runLocalVlm(
  request: LocalVlmRequest,
  progress: (p: LocalVlmProgress) => void,
): Promise<LocalVlmResult> {
  const start = performance.now(),
    spec = MODELS[request.model];
  let webgpu = false;
  try {
    webgpu = !!(await (navigator as any).gpu?.requestAdapter());
  } catch {}
  let device = request.device === "wasm" || !webgpu ? "wasm" : "webgpu";
  progress({ stage: "მოდელის ჩატვირთვა…", device });
  const open = async () => {
    const key = `${request.model}:${device}`;
    if (loaded?.key === key) return loaded;
    if (loaded) {
      await loaded.model.dispose();
      loaded = null;
    }
    const options: any = {
      revision: spec.revision,
      device,
      dtype:
        device === "wasm"
          ? "q8"
          : request.model === "smolvlm"
            ? "fp32"
            : {
                embed_tokens: "fp16",
                vision_encoder: "fp16",
                encoder_model: "q4",
                decoder_model_merged: "q4",
              },
      progress_callback: (p: any) =>
        progress({
          stage:
            p.status === "progress"
              ? "მოდელის ჩამოტვირთვა…"
              : "მოდელის ჩატვირთვა…",
          file: p.file,
          loaded: p.loaded,
          total: p.total,
          progress: p.progress,
          device,
        }),
    };
    const processor = await AutoProcessor.from_pretrained(spec.id, {
      revision: spec.revision,
      progress_callback: options.progress_callback,
    });
    const model =
      request.model === "florence"
        ? await Florence2ForConditionalGeneration.from_pretrained(
            spec.id,
            options,
          )
        : await AutoModelForVision2Seq.from_pretrained(spec.id, options);
    loaded = { key, model, processor };
    return loaded;
  };
  let runtime;
  try {
    runtime = await open();
  } catch (error) {
    if (device !== "webgpu") throw error;
    progress({ stage: "WebGPU ვერ ჩაირთო; WASM-ზე გადართვა…", device: "wasm" });
    device = "wasm";
    runtime = await open();
  }
  const { processor, model } = runtime;
  const canvas = new OffscreenCanvas(
    request.bitmap.width,
    request.bitmap.height,
  );
  canvas.getContext("2d")!.drawImage(request.bitmap, 0, 0);
  request.bitmap.close();
  const image = RawImage.fromCanvas(canvas),
    faceObservations: string[] = [],
    objects: LocalVlmResult["objects"] = [];
  let tokens = 0;
  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: () =>
      progress({ stage: "ადგილობრივი ინფერენსი…", device, tokens: ++tokens }),
  });
  const generate = async (inputs: any, max = 100) => {
    progress({ stage: "ადგილობრივი ინფერენსი…", device, tokens });
    const output: any = await model.generate({
      ...inputs,
      max_new_tokens: max,
      do_sample: false,
      num_beams: 1,
      no_repeat_ngram_size: 4,
      streamer,
    });
    return output;
  };
  let raw = "",
    normalized = null,
    alternatives: LocalVlmResult["alternatives"] = [];
  if (request.model === "smolvlm") {
    const text = processor.apply_chat_template(
      [
        {
          role: "user",
          content: [{ type: "image" }, { type: "text", text: prompt }],
        },
      ],
      { add_generation_prompt: true },
    );
    // Original pixels are retained; the processor's declared resize is the only scene transform.
    const inputs = await processor(text, image, { do_image_splitting: false });
    const output = await generate(inputs, 128);
    raw = processor.batch_decode(
      output.slice(null, [inputs.input_ids.dims.at(-1), null]),
      { skip_special_tokens: true },
    )[0];
    const parsed = parseSpatialAnswer(raw);
    normalized = parsed.primary;
    alternatives = parsed.alternatives;
    for (const box of request.faces.slice(0, 2)) {
      const x = Math.max(0, Math.floor(box.x)),
        y = Math.max(0, Math.floor(box.y)),
        right = Math.min(image.width, Math.ceil(box.x + box.width)),
        bottom = Math.min(image.height, Math.ceil(box.y + box.height));
      if (right - x < 8 || bottom - y < 8) continue;
      progress({ stage: "სახის ცალკე ადგილობრივი ანალიზი…", device });
      const crop = await image.crop([x, y, right, bottom]);
      const question = processor.apply_chat_template(
        [
          {
            role: "user",
            content: [
              { type: "image" },
              {
                type: "text",
                text: "Describe visible head tilt and eye direction. State if the eyes are too small to assess. Do not estimate ball coordinates from this crop.",
              },
            ],
          },
        ],
        { add_generation_prompt: true },
      );
      const faceInputs = await processor(question, crop, {
        do_image_splitting: false,
      });
      const answer = await generate(faceInputs, 32);
      faceObservations.push(
        `არე (${x},${y},${right - x},${bottom - y}): ` +
          processor.batch_decode(
            answer.slice(null, [faceInputs.input_ids.dims.at(-1), null]),
            { skip_special_tokens: true },
          )[0],
      );
    }
  } else {
    for (const task of ["<MORE_DETAILED_CAPTION>", "<OD>"]) {
      const inputs = await processor(image, processor.construct_prompts(task));
      const output = await generate(inputs, task === "<OD>" ? 150 : 90);
      const text = processor.batch_decode(output, {
        skip_special_tokens: false,
      })[0];
      const decoded = processor.post_process_generation(text, task, image.size);
      if (task === "<OD>") {
        const data = decoded[task];
        for (let i = 0; i < (data?.bboxes?.length ?? 0); i++)
          objects.push({ label: String(data.labels[i]), box: data.bboxes[i] });
      } else raw = String(decoded[task] ?? text);
    }
  }
  return {
    model: request.model,
    revision: spec.revision,
    device,
    webgpu,
    duration: performance.now() - start,
    raw,
    faceObservations,
    objects,
    normalized,
    alternatives,
    limitations: [
      "მოდელი არ არის კალიბრირებული დაკარგული ბურთის კოორდინატებზე.",
      ...(!normalized
        ? [
            request.model === "florence"
              ? "Florence-2 ხედავს არსებულ ობიექტებს; წაშლილი ბურთის ცენტრს არ ადგენს."
              : "მოდელმა ვალიდური სივრცითი კოორდინატები ვერ დააბრუნა.",
          ]
        : []),
    ],
  };
}
