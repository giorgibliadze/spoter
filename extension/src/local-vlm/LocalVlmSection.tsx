import { useState } from "react";
import type { UiState } from "~/types";
import { MODELS } from "./models";
import type { BrowserModel } from "./types";
export default function LocalVlmSection({
  state,
  analyze,
  cancel,
}: {
  state: UiState;
  analyze: (model: BrowserModel, device: "auto" | "wasm") => void;
  cancel: () => void;
}) {
  const [model, setModel] = useState<BrowserModel>("florence"),
    [device, setDevice] = useState<"auto" | "wasm">("auto");
  const vlm = state.vlm,
    result = vlm?.result,
    progress = vlm?.progress;
  return (
    <details className="sl-details" data-testid="local-vlm-section">
      <summary>უფასო ბრაუზერის AI</summary>
      <p className="sl-muted">
        ფოტო რჩება თქვენს კომპიუტერში. მოდელი ერთხელ ჩამოიტვირთება (CPU:
        ~265–280 მბ; WebGPU: ~360 მბ–1 გბ). სივრცითი სიზუსტე ექსპერიმენტულია.
      </p>
      <label className="sl-label">
        ადგილობრივი მოდელი
        <select
          aria-label="ადგილობრივი მოდელი"
          value={model}
          disabled={state.busy}
          onChange={(e) => setModel(e.target.value as BrowserModel)}
        >
          {Object.entries(MODELS).map(([id, m]) => (
            <option key={id} value={id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="sl-label">
        გამოთვლის მოწყობილობა
        <select
          aria-label="გამოთვლის მოწყობილობა"
          value={device}
          disabled={state.busy}
          onChange={(e) => setDevice(e.target.value as "auto" | "wasm")}
        >
          <option value="auto">WebGPU / WASM ავტომატურად</option>
          <option value="wasm">WASM (CPU)</option>
        </select>
      </label>
      <div className="sl-actions">
        <button
          className="sl-primary"
          disabled={state.busy || !state.photo}
          onClick={() => analyze(model, device)}
        >
          უფასო AI ანალიზი
        </button>
        {vlm?.busy && <button onClick={cancel}>AI ანალიზის გაუქმება</button>}
      </div>
      {progress && (
        <p role="status" data-testid="local-vlm-progress" className="sl-muted">
          {progress.stage}
          {progress.device ? ` · ${progress.device}` : ""}
          {progress.file ? (
            <>
              <br />
              {progress.file}
            </>
          ) : null}
          {Number.isFinite(progress.progress)
            ? ` · ${progress.progress!.toFixed(0)}%`
            : ""}
          {progress.loaded ? ` · ${(progress.loaded / 1e6).toFixed(1)} მბ` : ""}
          {progress.tokens ? ` · ${progress.tokens} ფრაგმენტი` : ""}
        </p>
      )}
      {vlm?.error && <p role="alert">{vlm.error}</p>}
      {result && (
        <div data-testid="local-vlm-result">
          <p className="sl-muted">
            {MODELS[result.model].name} · {result.device} · WebGPU:{" "}
            {result.webgpu ? "ხელმისაწვდომია" : "მიუწვდომელია"} ·{" "}
            {(result.duration / 1000).toFixed(1)} წმ{" "}
            {result.cached ? "· ქეში" : ""}
            <br />
            სანდოობა: დაბალი · არაკალიბრირებული
          </p>
          <p>
            VLM:{" "}
            {result.normalized
              ? `X ${(result.normalized.x * state.size.width).toFixed(2)} · Y ${(result.normalized.y * state.size.height).toFixed(2)}`
              : "ცენტრი ვერ დადგინდა"}
            <br />
            ადგილობრივი გეომეტრია:{" "}
            {vlm?.localCenter
              ? `X ${vlm.localCenter.x.toFixed(2)} · Y ${vlm.localCenter.y.toFixed(2)}`
              : "მონაცემები არასაკმარისია"}
          </p>
          <p className="sl-muted">{result.limitations.join(" ")}</p>
          <details>
            <summary>მოდელის რეალური პასუხი</summary>
            <p className="sl-muted" style={{ overflowWrap: "anywhere" }}>
              {result.raw}
            </p>
            {result.faceObservations.map((text, i) => (
              <p className="sl-muted" key={i}>
                {text}
              </p>
            ))}
            {result.objects.length > 0 && (
              <p className="sl-muted">
                ობიექტები: {result.objects.map((o) => o.label).join(", ")}
              </p>
            )}
          </details>
        </div>
      )}
    </details>
  );
}
