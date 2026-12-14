"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Upload,
  Sparkles,
  Plus,
  Trash2,
  Crosshair,
  Copy,
  Check,
  ChevronRight,
  Layers3,
  Info,
  Loader2,
  ScanFace,
  X,
  ArrowUpRight,
} from "lucide-react";
import Link from "next/link";
import { registerOriginal, ensureBlind } from "@/lib/dataset/blind";
import { localizedError } from "@/utils/errors";
import Editor from "@/components/editor/Editor";
import { useApp } from "@/stores/useApp";
import { importSource } from "@/lib/image-processing/import";
import { changeAngle } from "@/lib/geometry";
import { usePrediction } from "@/hooks/usePrediction";
import { useResult } from "@/hooks/useResult";
import type { Player } from "@/types";
const reason = {
  few: "დაამატეთ მინიმუმ ორი მზერის მიმართულება.",
  parallel: "მიმართულებები თითქმის პარალელურია. შეცვალეთ კუთხეები.",
  behind: "გადაკვეთა მზერის საპირისპირო მხარესაა. გადაამოწმეთ ხაზები.",
  outside: "გადაკვეთა ფოტოს საზღვრებს სცდება.",
};
export default function Dashboard() {
  const s = useApp(),
    input = useRef<HTMLInputElement>(null),
    vision = useRef<Worker | null>(null),
    visionGeneration = useRef(0);
  const [error, setError] = useState(""),
    [analyzing, setAnalyzing] = useState(false),
    [copied, setCopied] = useState(false),
    [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { center, correction, outside } = useResult();
  usePrediction();
  const load = useCallback(async (files: File[]) => {
    const generation = ++visionGeneration.current;
    vision.current?.terminate();
    vision.current = null;
    setAnalyzing(false);
    setError("");
    try {
      const { image, reference, name, blob } = await importSource(files);
      if (generation === visionGeneration.current) {
        useApp.getState().setImage(image, name, reference);
        void registerOriginal(
          blob,
          name,
          reference?.imageSource,
          !!reference?.revealed,
        )
          .then((asset) => ensureBlind(asset))
          .catch(() =>
            setError(
              "ორიგინალი ფოტო მონაცემთა საცავში ვერ შეინახა; რედაქტორი ხელმისაწვდომია.",
            ),
          );
      }
    } catch (e) {
      setError(localizedError(e, "ფოტოს ჩატვირთვა ვერ მოხერხდა."));
    }
  }, []);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement)?.matches("input,textarea")) return;
      const f = Array.from(e.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (f) {
        e.preventDefault();
        void load([f]);
      }
    };
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("paste", paste);
      vision.current?.terminate();
    };
  }, [load]);
  async function analyze() {
    if (!s.image || analyzing) return;
    setError("");
    setAnalyzing(true);
    const generation = ++visionGeneration.current;
    try {
      if (!vision.current)
        vision.current = new Worker(
          new URL("../../workers/vision.worker.ts", import.meta.url),
        );
      vision.current.onmessage = (e) => {
        if (generation !== visionGeneration.current) return;
        if (e.data.status) {
          useApp.getState().set({ status: e.data.status });
          return;
        }
        setAnalyzing(false);
        if (e.data.error) {
          console.error("Local vision analysis failed:", e.data.error);
          setError(
            "მოდელები ვერ ჩაიტვირთა ან ბრაუზერი შეუთავსებელია. გაუშვით npm run models და სცადეთ თავიდან. ხელით მონიშვნა ხელმისაწვდომია.",
          );
          useApp.getState().set({ status: "გამოიყენეთ ხელით მონიშვნა" });
          return;
        }
        const players = e.data.players as Player[];
        const current = useApp.getState();
        current.edit([
          ...current.players.filter((p) => p.source === "manual"),
          ...players,
        ]);
        current.set({ status: `აღმოჩენილია ${players.length} მოთამაშე` });
        if (!players.length)
          setError("მოთამაშე ვერ მოიძებნა. მონიშნეთ მზერა ხელით.");
      };
      vision.current.onerror = () => {
        if (generation !== visionGeneration.current) return;
        setAnalyzing(false);
        setError(
          "ავტომატური ანალიზი ვერ შესრულდა. ხელით მონიშვნა ხელმისაწვდომია.",
        );
        vision.current?.terminate();
        vision.current = null;
      };
      const bitmap = await createImageBitmap(s.image);
      if (generation !== visionGeneration.current) {
        bitmap.close();
        return;
      }
      vision.current.postMessage({ bitmap }, [bitmap]);
    } catch {
      setAnalyzing(false);
      setError("ანალიზი ვერ შესრულდა. სცადეთ ხელით მონიშვნა.");
    }
  }
  function update(id: string, patch: Partial<Player>) {
    s.edit(s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }
  return (
    <main className="workspace">
      <aside className="left-sidebar">
        <div className="section-title">
          <span>ახალი ანალიზი</span>
          <span className="version">01</span>
        </div>
        <button
          className="upload-card"
          disabled={!ready}
          onClick={() => input.current?.click()}
        >
          <span className="upload-icon">
            <Upload size={21} />
          </span>
          <strong>ატვირთეთ ფოტო</strong>
          <span>JPG, PNG, WEBP, HTML, MHTML</span>
          <span className="upload-link">
            ფაილის არჩევა <Plus size={13} />
          </span>
        </button>
        <input
          disabled={!ready}
          ref={input}
          type="file"
          multiple
          className="sr-only"
          aria-label="ფოტოს ატვირთვა"
          accept=".jpg,.jpeg,.png,.webp,.mhtml,.mht,.html,.htm,.txt"
          onChange={(e) => {
            if (e.target.files?.length) void load(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
        <p className="tiny muted">
          HTML-ისთვის ერთად აირჩიეთ დოკუმენტი და შესაბამისი ფოტო.
        </p>
        <button
          className="primary analyze-button"
          disabled={!s.image || analyzing}
          onClick={analyze}
        >
          {analyzing ? (
            <Loader2 className="spin" size={17} />
          ) : (
            <Sparkles size={17} />
          )}{" "}
          {analyzing ? "მუშავდება…" : "ავტომატური ანალიზი"}
        </button>
        {analyzing && (
          <button
            className="text-button"
            onClick={() => {
              visionGeneration.current++;
              vision.current?.terminate();
              vision.current = null;
              setAnalyzing(false);
              s.set({ status: "ანალიზი შეჩერებულია" });
            }}
          >
            ანალიზის შეჩერება
          </button>
        )}
        <p className="tiny muted">
          მოდელები მუშაობს თქვენს ბრაუზერში. აღმოჩენილი მზერა გადაამოწმეთ ხელით.
        </p>
        <div className="section-title divided">
          <span>მონიშვნის რეჟიმი</span>
        </div>
        <div className="mode-switch">
          <button
            className={s.mode === "draw" ? "active" : ""}
            onClick={() => s.set({ mode: "draw" })}
          >
            <Crosshair size={14} /> ხელით
          </button>
          <button
            className={s.mode === "select" ? "active" : ""}
            onClick={() => s.set({ mode: "select" })}
          >
            <ScanFace size={14} /> კორექცია
          </button>
        </div>
        <div className="section-title divided">
          <span>
            მოთამაშეები <em>{s.players.length.toString().padStart(2, "0")}</em>
          </span>
          <button
            title="ყველას გასუფთავება"
            aria-label="ყველას გასუფთავება"
            disabled={!s.players.length}
            onClick={() => s.edit([])}
          >
            <Trash2 size={14} />
          </button>
        </div>
        <div className="player-list">
          <AnimatePresence>
            {s.players.map((p, i) => (
              <motion.div
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                key={p.id}
                className={
                  "player-card " + (s.selected === p.id ? "is-selected" : "")
                }
                onClick={() => s.set({ selected: p.id })}
              >
                <div className="player-top">
                  <input
                    aria-label={`${p.name} ჩართვა`}
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) =>
                      update(p.id, { enabled: e.target.checked })
                    }
                  />
                  <span
                    className="player-dot"
                    style={{ background: p.color }}
                  />
                  <strong>{p.name}</strong>
                  <button
                    aria-label={`${p.name} წაშლა`}
                    onClick={(e) => {
                      e.stopPropagation();
                      s.edit(s.players.filter((a) => a.id !== p.id));
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
                <span className="tiny muted">
                  {p.source === "manual"
                    ? "ხელით მონიშნული"
                    : "ავტომატურად აღმოჩენილი"}
                </span>
                {p.quality && <p className="tiny warning">{p.quality}</p>}
                <label className="slider-label">
                  წონა <span>{p.weight.toFixed(2)}</span>
                  <input
                    aria-label={`${p.name} წონა`}
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={p.weight}
                    onChange={(e) => update(p.id, { weight: +e.target.value })}
                  />
                </label>
                {s.selected === p.id && (
                  <>
                    <label className="slider-label">
                      მიმართულების კუთხე{" "}
                      <span>
                        {(
                          (Math.atan2(
                            p.target.y - p.origin.y,
                            p.target.x - p.origin.x,
                          ) *
                            180) /
                          Math.PI
                        ).toFixed(1)}
                        °
                      </span>
                      <input
                        aria-label={`${p.name} კუთხე`}
                        type="range"
                        min="-180"
                        max="180"
                        step="0.5"
                        value={
                          (Math.atan2(
                            p.target.y - p.origin.y,
                            p.target.x - p.origin.x,
                          ) *
                            180) /
                          Math.PI
                        }
                        onChange={(e) =>
                          s.edit(
                            s.players.map((a) =>
                              a.id === p.id
                                ? changeAngle(a, +e.target.value)
                                : a,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="slider-label">
                      კუთხის ცდომილება <span>±{p.uncertainty}°</span>
                      <input
                        aria-label={`${p.name} ცდომილება`}
                        type="range"
                        min="1"
                        max="60"
                        step="1"
                        value={p.uncertainty}
                        onChange={(e) =>
                          update(p.id, { uncertainty: +e.target.value })
                        }
                      />
                    </label>
                    {p.yaw !== undefined && (
                      <div className="tiny muted">
                        თავის მიახლოებითი კუთხეები: {p.yaw.toFixed(0)}° /{" "}
                        {p.pitch?.toFixed(0)}° / {p.roll?.toFixed(0)}°
                      </div>
                    )}
                    {p.posture && <p className="tiny muted">{p.posture}</p>}
                  </>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
          {!s.players.length && (
            <div className="no-players">
              <ScanFace size={25} />
              <span>მოთამაშეები ჯერ არ არის</span>
              <p>ფოტოზე მონიშნეთ თვალები და შემდეგ მზერის მიმართულება.</p>
            </div>
          )}
        </div>
        <button
          className="outline full"
          disabled={!s.image}
          onClick={() => s.set({ mode: "draw", selected: null })}
        >
          <Plus size={15} /> მზერის დამატება
        </button>
        <div className="sidebar-tip">
          <Info size={16} />
          <p>ორი ან მეტი მზერის ხაზი საჭიროა გადაკვეთის შესაფასებლად.</p>
        </div>
      </aside>
      <div className="center-column">
        <div className="page-heading">
          <div>
            <span className="eyebrow">მზერის მიმართულებების ანალიზი</span>
            <h2>
              იპოვეთ შესაძლო ცენტრი<span>.</span>
            </h2>
          </div>
          <Link href="/practice" className="quiet-link">
            პრაქტიკა <ArrowUpRight size={15} />
          </Link>
        </div>
        {error && (
          <div role="alert" className="alert">
            {error}
            <button
              aria-label="შეტყობინების დახურვა"
              onClick={() => setError("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <Editor
          onUpload={() => input.current?.click()}
          onFiles={(files) => void load(files)}
        />
        <div className="below-editor">
          <Info size={15} />
          <p>
            გადაკვეთა წარმოადგენს გეომეტრიულ შეფასებას. ერთი ფოტოდან ბურთის
            ზუსტი მდებარეობა ან ტრაექტორია ვერ აღდგება.
          </p>
          <span>ორიგინალი პიქსელები</span>
        </div>
      </div>
      <aside className="right-sidebar">
        <div className="section-title">
          <span>შეფასების შედეგი</span>
          <Crosshair size={16} />
        </div>
        <div className="result-card">
          <span className="eyebrow">
            <i /> სავარაუდო ცენტრი
          </span>
          <div className="coordinate-row">
            <span>X</span>
            <strong>{center ? center.x.toFixed(1) : "—"}</strong>
            <small>პქ</small>
          </div>
          <div className="coordinate-row">
            <span>Y</span>
            <strong>{center ? center.y.toFixed(1) : "—"}</strong>
            <small>პქ</small>
          </div>
          <div className="normalized">
            ნორმალიზებული{" "}
            <span>
              {center
                ? `${(center.x / s.size.width).toFixed(4)}, ${(center.y / s.size.height).toFixed(4)}`
                : "—, —"}
            </span>
          </div>
          <button
            className="copy-button"
            disabled={!center}
            onClick={async () => {
              if (!center) return;
              try {
                await navigator.clipboard.writeText(
                  `${center.x.toFixed(2)}, ${center.y.toFixed(2)}`,
                );
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {
                setError("კოპირება მიუწვდომელია. მონიშნეთ კოორდინატები ხელით.");
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}{" "}
            {copied ? "დაკოპირებულია" : "კოორდინატების კოპირება"}
          </button>
        </div>
        <div className="result-details">
          <div>
            <span>გამოსახულება</span>
            <b>{s.image ? `${s.size.width} × ${s.size.height}` : "—"}</b>
          </div>
          <div>
            <span>სანდოობა</span>
            <b className={center ? "cyan" : ""}>
              {center
                ? { low: "დაბალი", medium: "საშუალო", high: "მაღალი" }[
                    s.prediction!.reliability
                  ]
                : "—"}
            </b>
          </div>
          <div>
            <span>ცდომილების რადიუსი</span>
            <b>
              {center && s.prediction?.validSamples
                ? `≈ ${s.prediction.radius.toFixed(1)} პქ`
                : "—"}
            </b>
          </div>
          <div>
            <span>ვალიდური სიმულაციები</span>
            <b>
              {s.prediction?.attemptedSamples
                ? `${s.prediction.validSamples} / ${s.prediction.attemptedSamples}`
                : "—"}
            </b>
          </div>
          <div>
            <span>ხაზებთან ნაშთი</span>
            <b>{center ? `${s.prediction!.residual.toFixed(1)} პქ` : "—"}</b>
          </div>
          <div>
            <span>გათვალისწინებული მზერა</span>
            <b>
              {s.prediction?.used.length ?? 0} /{" "}
              {s.players.filter((p) => p.enabled).length}
            </b>
          </div>
          {s.prediction?.rejected.length ? (
            <div>
              <span>გამორიცხული მზერა</span>
              <b>{s.prediction.rejected.length}</b>
            </div>
          ) : null}
          {s.settings.biasCorrection && (
            <div>
              <span>მიკერძოების შესწორება</span>
              <b>
                {correction.x.toFixed(1)}, {correction.y.toFixed(1)}
              </b>
            </div>
          )}
        </div>
        {!center && (
          <p className="result-explanation">
            {outside
              ? "შესწორებული ცენტრი ფოტოს საზღვრებს სცდება. გამორთეთ მიკერძოების კორექცია."
              : s.prediction?.reason
                ? reason[s.prediction.reason]
                : "შედეგი გამოჩნდება მზერის ხაზების დამატების შემდეგ."}
          </p>
        )}
        <p className="tiny muted">
          სანდოობა ევრისტიკულია და არ წარმოადგენს კალიბრირებულ ალბათობას.
          რადიუსი მოიცავს ვალიდური სიმულაციების 68%-ს მოცემული კუთხის ცდომილების
          პირობებში.
        </p>
        <div className="section-title divided">
          <span>ალტერნატიული ადგილები</span>
          <span className="yellow-dot" />
        </div>
        {s.prediction?.alternatives.length ? (
          s.prediction.alternatives.map((p, i) => (
            <div className="alternative" key={i}>
              <span>0{i + 1}</span>
              <b>
                {(p.x - correction.x).toFixed(1)},{" "}
                {(p.y - correction.y).toFixed(1)}
              </b>
              <ChevronRight size={13} />
            </div>
          ))
        ) : (
          <p className="tiny muted">
            სივრცითი სიმულაციის ლოკალური პიკები აქ გამოჩნდება.
          </p>
        )}
        <div className="section-title divided">
          <span>ფენები</span>
          <Layers3 size={15} />
        </div>
        <div className="layer-list">
          {(
            [
              { key: "rays", text: "მზერის ხაზები", color: "#22d3ee" },
              { key: "heatmap", text: "სავარაუდო არეალი", color: "#fb923c" },
              {
                key: "landmarks",
                text: "საკონტროლო წერტილები",
                color: "#10b981",
              },
              { key: "prediction", text: "ცენტრის ნიშნული", color: "#f87171" },
            ] as const
          ).map((l) => (
            <label key={l.key}>
              <span style={{ background: l.color }} />
              {l.text}
              <input
                type="checkbox"
                checked={s.layers[l.key]}
                onChange={(e) =>
                  s.set({ layers: { ...s.layers, [l.key]: e.target.checked } })
                }
              />
            </label>
          ))}
        </div>
        <label className="slider-label">
          ფენების ხილვადობა <span>{Math.round(s.opacity * 100)}%</span>
          <input
            aria-label="ფენების ხილვადობა"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={s.opacity}
            onChange={(e) => s.set({ opacity: +e.target.value })}
          />
        </label>
        <label className="slider-label">
          არეალის ინტენსივობა{" "}
          <span>{Math.round(s.settings.heatOpacity * 100)}%</span>
          <input
            aria-label="არეალის ინტენსივობა"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={s.settings.heatOpacity}
            onChange={(e) => s.configure({ heatOpacity: +e.target.value })}
          />
        </label>
        <label className="slider-label">
          ბურთის დიამეტრი <span>{s.settings.diameter} პქ</span>
          <input
            aria-label="ბურთის დიამეტრი"
            type="range"
            min="2"
            max="150"
            value={s.settings.diameter}
            onChange={(e) => s.configure({ diameter: +e.target.value })}
          />
        </label>
        <Link href="/practice" className="practice-link">
          <span>
            გადაამოწმეთ შედეგი<small>შეინახეთ რეალური ცენტრი</small>
          </span>
          <ArrowUpRight size={18} />
        </Link>
      </aside>
    </main>
  );
}
