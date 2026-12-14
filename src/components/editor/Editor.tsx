"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Expand,
  Focus,
  Hand,
  Minus,
  MousePointer2,
  Plus,
  ScanLine,
  Undo2,
  Redo2,
  RotateCcw,
  ImagePlus,
  Search,
  Eye,
} from "lucide-react";
import { useApp, colors } from "@/stores/useApp";
import { useResult } from "@/hooks/useResult";
import {
  add,
  direction,
  distance,
  fitView,
  inside,
  mul,
  toImage,
  toScreen,
  zoomAt,
} from "@/lib/geometry";
import { faceEstimate } from "@/lib/gaze-estimation";
import type { Point, View } from "@/types";
export default function Editor({
  onUpload,
  onFiles,
}: {
  onUpload: () => void;
  onFiles: (files: File[]) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    container = useRef<HTMLDivElement>(null);
  const state = useApp();
  const { center, correction } = useResult();
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 }),
    [viewport, setViewport] = useState({ width: 800, height: 600 }),
    [cursor, setCursor] = useState<Point | null>(null),
    [pending, setPending] = useState<Point | null>(null),
    [magnify, setMagnify] = useState(false),
    [compare, setCompare] = useState(false),
    [dragOver, setDragOver] = useState(false);
  const drag = useRef<{
    kind: "pan" | "origin" | "target" | "landmark";
    id?: string;
    index?: number;
    start: Point;
    view: View;
  } | null>(null);
  const space = useRef(false);
  const fit = useCallback(() => {
    if (state.image) setView(fitView(state.size, viewport));
  }, [state.image, state.size, viewport]);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([e]) =>
      setViewport({ width: e.contentRect.width, height: e.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    fit();
  }, [fit]);
  useEffect(() => {
    setPending(null);
  }, [state.image, state.mode]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches("input,textarea,select")) return;
      if (e.code === "Space") {
        space.current = true;
        e.preventDefault();
      }
      if (e.key === "Escape") setPending(null);
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        e.shiftKey ? useApp.getState().redo() : useApp.getState().undo();
      }
      if (e.key === "Delete") {
        const s = useApp.getState();
        s.edit(s.players.filter((p) => p.id !== s.selected));
      }
    };
    const up = () => {
      space.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", up);
    };
  }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) =>
        zoomAt(
          v,
          { x: e.clientX - r.left, y: e.clientY - r.top },
          Math.exp(-e.deltaY * 0.0015),
        ),
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = canvas.current,
        ctx = el?.getContext("2d");
      if (!el || !ctx) return;
      const dpr = window.devicePixelRatio || 1;
      el.width = Math.round(viewport.width * dpr);
      el.height = Math.round(viewport.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewport.width, viewport.height);
      if (!state.image) return;
      ctx.save();
      ctx.translate(view.x, view.y);
      ctx.scale(view.scale, view.scale);
      ctx.drawImage(state.image, 0, 0);
      ctx.beginPath();
      ctx.rect(0, 0, state.size.width, state.size.height);
      ctx.clip();
      if (!compare) {
        ctx.globalAlpha = state.opacity;
        const prediction = state.prediction;
        if (state.layers.heatmap && prediction?.heatmap.length) {
          const heat = document.createElement("canvas");
          heat.width = heat.height = prediction.grid;
          const hc = heat.getContext("2d")!;
          const pixels = hc.createImageData(heat.width, heat.height);
          const max = Math.max(1, ...prediction.heatmap);
          prediction.heatmap.forEach((v, i) => {
            const t = Math.sqrt(v / max);
            pixels.data[i * 4] = Math.round(255 * t);
            pixels.data[i * 4 + 1] = Math.round(210 * (1 - t));
            pixels.data[i * 4 + 2] = Math.round(190 * (1 - t));
            pixels.data[i * 4 + 3] = Math.round(
              210 * t * state.settings.heatOpacity,
            );
          });
          hc.putImageData(pixels, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(
            heat,
            -correction.x,
            -correction.y,
            state.size.width,
            state.size.height,
          );
        }
        const handle = (p: Point, color: string, r = 4) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r / view.scale, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = "#091018";
          ctx.lineWidth = 1.5 / view.scale;
          ctx.stroke();
        };
        for (const p of state.players) {
          const selected = state.selected === p.id;
          ctx.globalAlpha = state.opacity * (p.enabled ? 1 : 0.35);
          if (state.layers.rays) {
            const d = direction(p),
              end = add(
                p.origin,
                mul(d, Math.hypot(state.size.width, state.size.height) * 2),
              );
            if (p.enabled) {
              const angle = Math.atan2(d.y, d.x),
                u = (p.uncertainty * Math.PI) / 180,
                r = Math.hypot(state.size.width, state.size.height) * 2;
              ctx.beginPath();
              ctx.moveTo(p.origin.x, p.origin.y);
              ctx.arc(p.origin.x, p.origin.y, r, angle - u, angle + u);
              ctx.closePath();
              ctx.fillStyle = p.color + "0c";
              ctx.fill();
            }
            ctx.beginPath();
            ctx.moveTo(p.origin.x, p.origin.y);
            ctx.lineTo(end.x, end.y);
            ctx.strokeStyle = p.color;
            ctx.lineWidth = (selected ? 2 : 1.3) / view.scale;
            ctx.setLineDash(p.enabled ? [] : [6 / view.scale, 5 / view.scale]);
            ctx.stroke();
            ctx.setLineDash([]);
            handle(p.origin, selected ? "#10b981" : p.color, 5);
            handle(p.target, selected ? "#10b981" : p.color, 4);
            ctx.font = `${11 / view.scale}px sans-serif`;
            ctx.fillStyle = p.color;
            ctx.fillText(
              p.name,
              p.origin.x + 10 / view.scale,
              p.origin.y - 10 / view.scale,
            );
          }
          if (state.layers.landmarks)
            for (const lm of p.landmarks ?? []) {
              if (lm.visibility !== undefined && lm.visibility < 0.5) continue;
              handle(lm, selected ? "#10b981" : p.color, selected ? 3 : 2);
            }
        }
        ctx.globalAlpha = state.opacity;
        if (state.layers.prediction && center) {
          if (prediction && prediction.radius > 0) {
            ctx.beginPath();
            ctx.arc(center.x, center.y, prediction.radius, 0, Math.PI * 2);
            ctx.fillStyle = "#ef444410";
            ctx.fill();
            ctx.strokeStyle = "#f8717180";
            ctx.lineWidth = 1 / view.scale;
            ctx.setLineDash([5 / view.scale, 5 / view.scale]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          for (const alt of prediction?.alternatives ?? [])
            handle(
              { x: alt.x - correction.x, y: alt.y - correction.y },
              "#facc15",
              4,
            );
          ctx.beginPath();
          ctx.arc(
            center.x,
            center.y,
            state.settings.diameter / 2,
            0,
            Math.PI * 2,
          );
          ctx.strokeStyle = "#f87171";
          ctx.lineWidth = 1.5 / view.scale;
          ctx.stroke();
          const l = 15 / view.scale;
          ctx.beginPath();
          ctx.moveTo(center.x - l, center.y);
          ctx.lineTo(center.x + l, center.y);
          ctx.moveTo(center.x, center.y - l);
          ctx.lineTo(center.x, center.y + l);
          ctx.stroke();
          handle(center, "#ef4444", 2);
        }
        if (pending) {
          handle(pending, "#10b981", 5);
          if (cursor) {
            ctx.beginPath();
            ctx.moveTo(pending.x, pending.y);
            ctx.lineTo(cursor.x, cursor.y);
            ctx.strokeStyle = "#10b981";
            ctx.lineWidth = 1.5 / view.scale;
            ctx.stroke();
          }
        }
      }
      ctx.restore();
      if (cursor && inside(cursor, state.size)) {
        const p = toScreen(cursor, view);
        ctx.strokeStyle = "#ffffff45";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(p.x, 0);
        ctx.lineTo(p.x, viewport.height);
        ctx.moveTo(0, p.y);
        ctx.lineTo(viewport.width, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (magnify) {
          const r = 65,
            mx = Math.min(viewport.width - r - 8, Math.max(r + 8, p.x + 95)),
            my = Math.max(r + 8, Math.min(viewport.height - r - 8, p.y - 85));
          ctx.save();
          ctx.beginPath();
          ctx.arc(mx, my, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.fillStyle = "#111827";
          ctx.fill();
          ctx.drawImage(
            state.image,
            cursor.x - 22,
            cursor.y - 22,
            44,
            44,
            mx - r,
            my - r,
            r * 2,
            r * 2,
          );
          ctx.strokeStyle = "#22d3ee";
          ctx.beginPath();
          ctx.moveTo(mx - 12, my);
          ctx.lineTo(mx + 12, my);
          ctx.moveTo(mx, my - 12);
          ctx.lineTo(mx, my + 12);
          ctx.stroke();
          ctx.restore();
          ctx.beginPath();
          ctx.arc(mx, my, r, 0, Math.PI * 2);
          ctx.strokeStyle = "#22d3ee";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    });
    return () => cancelAnimationFrame(id);
  }, [
    state,
    view,
    viewport,
    cursor,
    pending,
    magnify,
    compare,
    center,
    correction.x,
    correction.y,
  ]);
  function position(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!state.image) return;
    const screen = position(e),
      p = toImage(screen, view);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (state.mode === "pan" || space.current || e.button === 1) {
      drag.current = { kind: "pan", start: screen, view };
      return;
    }
    if (state.mode === "draw" && pending && inside(p, state.size)) {
      if (distance(p, pending) > 1) {
        const player = {
          id: crypto.randomUUID(),
          name: `მოთამაშე ${state.players.length + 1}`,
          color: colors[state.players.length % colors.length],
          origin: pending,
          target: p,
          weight: 1,
          uncertainty: 8,
          enabled: true,
          source: "manual" as const,
        };
        state.edit([...state.players, player]);
        state.set({ selected: player.id });
        setPending(null);
      }
      return;
    }
    for (const player of [...state.players].reverse()) {
      if (player.id === state.selected && state.layers.landmarks) {
        const index =
          player.landmarks?.findIndex((l) => distance(l, p) < 8 / view.scale) ??
          -1;
        if (index >= 0) {
          state.checkpoint();
          drag.current = {
            kind: "landmark",
            id: player.id,
            index,
            start: p,
            view,
          };
          return;
        }
      }
      for (const key of ["origin", "target"] as const)
        if (state.layers.rays && distance(player[key], p) < 10 / view.scale) {
          state.set({ selected: player.id });
          state.checkpoint();
          drag.current = { kind: key, id: player.id, start: p, view };
          return;
        }
    }
    if (state.mode === "draw" && inside(p, state.size)) {
      if (!pending) setPending(p);
      else if (distance(p, pending) > 1) {
        const player = {
          id: crypto.randomUUID(),
          name: `მოთამაშე ${state.players.length + 1}`,
          color: colors[state.players.length % colors.length],
          origin: pending,
          target: p,
          weight: 1,
          uncertainty: 8,
          enabled: true,
          source: "manual" as const,
        };
        state.edit([...state.players, player]);
        state.set({ selected: player.id });
        setPending(null);
      }
    }
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const screen = position(e),
      p = toImage(screen, view);
    setCursor(p);
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView({
        ...d.view,
        x: d.view.x + screen.x - d.start.x,
        y: d.view.y + screen.y - d.start.y,
      });
      return;
    }
    const clamped = {
      x: Math.max(0, Math.min(state.size.width - 0.001, p.x)),
      y: Math.max(0, Math.min(state.size.height - 0.001, p.y)),
    };
    state.edit(
      state.players.map((player) => {
        if (player.id !== d.id) return player;
        if (d.kind === "landmark") {
          const landmarks = player.landmarks!.map((lm, i) =>
            i === d.index ? { ...lm, ...clamped } : lm,
          );
          const hasEyes = [
            "eye-left-outer",
            "eye-left-inner",
            "eye-right-inner",
            "eye-right-outer",
            "nose",
          ].every((n) => landmarks.some((l) => l.name === n));
          if (hasEyes) {
            const xs = landmarks
              .filter((l) => l.name.startsWith("eye"))
              .map((l) => l.x);
            const estimate = faceEstimate(
              landmarks,
              (Math.max(...xs) - Math.min(...xs)) * 2,
            );
            return {
              ...player,
              ...estimate,
              enabled: player.enabled,
              landmarks,
            };
          }
          return { ...player, landmarks };
        }
        return { ...player, [d.kind]: clamped };
      }),
      false,
    );
  }
  return (
    <section className="editor-shell">
      <div className="editor-heading">
        <div>
          <span className="live-dot" /> სამუშაო სივრცე{" "}
          <span className="muted small">
            / {state.imageName || "ახალი ანალიზი"}
          </span>
        </div>
        <span className="chip">
          {state.image
            ? `${state.size.width} × ${state.size.height}`
            : "ორიგინალი გარჩევადობა"}
        </span>
      </div>
      <div
        className={"canvas-wrap " + (dragOver ? "drag-over" : "")}
        ref={container}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length)
            onFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <canvas
          ref={canvas}
          aria-label="ფოტოს რედაქტორი: მონიშნეთ თვალები და შემდეგ მზერის მიმართულება"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerLeave={() => {
            if (!drag.current) setCursor(null);
          }}
          onContextMenu={(e) => e.preventDefault()}
          style={{ cursor: state.mode === "pan" ? "grab" : "crosshair" }}
        />
        {!state.image && (
          <div className="empty-editor">
            <div className="empty-icon">
              <ScanLine size={42} strokeWidth={1} />
            </div>
            <span className="eyebrow">ფოტოდან · კოორდინატამდე</span>
            <h1>სად არის ბურთი?</h1>
            <p>
              ატვირთეთ ფოტო, მონიშნეთ მოთამაშეების მზერა
              <br />
              და იპოვეთ მიმართულებების გადაკვეთა.
            </p>
            <button className="primary" onClick={onUpload}>
              <ImagePlus size={17} /> ფოტოს არჩევა
            </button>
            <span className="muted small">
              ან ჩააგდეთ ფაილი აქ · ჩასმა ⌘ / Ctrl + V
            </span>
            <div className="empty-steps">
              <span>
                <b>01</b> აირჩიეთ ფოტო
              </span>
              <span>
                <b>02</b> მონიშნეთ მზერა
              </span>
              <span>
                <b>03</b> შეადარეთ შედეგი
              </span>
            </div>
          </div>
        )}
        {state.image && (
          <>
            <div className="floating tools">
              {(
                [
                  { mode: "select", icon: MousePointer2, label: "არჩევა" },
                  { mode: "draw", icon: Crosshair, label: "მზერის მონიშვნა" },
                  { mode: "pan", icon: Hand, label: "გადაადგილება" },
                ] as const
              ).map((t) => (
                <button
                  key={t.mode}
                  className={state.mode === t.mode ? "active" : ""}
                  title={t.label}
                  aria-label={t.label}
                  onClick={() => state.set({ mode: t.mode })}
                >
                  <t.icon size={18} />
                </button>
              ))}
              <span className="tool-divider" />
              <button
                title="გამადიდებელი"
                aria-label="გამადიდებელი"
                className={magnify ? "active" : ""}
                onClick={() => setMagnify(!magnify)}
              >
                <Search size={18} />
              </button>
              <button
                title="ორიგინალთან შედარება"
                aria-label="ორიგინალთან შედარება"
                className={compare ? "active" : ""}
                onClick={() => setCompare(!compare)}
              >
                <Eye size={18} />
              </button>
            </div>
            <div className="canvas-hint">
              {state.mode === "draw"
                ? pending
                  ? "ახლა მონიშნეთ მზერის მიმართულება · Esc — გაუქმება"
                  : "პირველი დაწკაპუნება — თვალები · მეორე — მიმართულება"
                : state.mode === "pan"
                  ? "გადაადგილება მაუსით · ბორბალი — მასშტაბი"
                  : "გადაათრიეთ საკონტროლო წერტილები · Space — გადაადგილება"}
            </div>
            <div className="floating zoom-tools">
              <button
                aria-label="მასშტაბის შემცირება"
                onClick={() =>
                  setView((v) =>
                    zoomAt(
                      v,
                      { x: viewport.width / 2, y: viewport.height / 2 },
                      0.8,
                    ),
                  )
                }
              >
                <Minus size={17} />
              </button>
              <span>{Math.round(view.scale * 100)}%</span>
              <button
                aria-label="მასშტაბის გაზრდა"
                onClick={() =>
                  setView((v) =>
                    zoomAt(
                      v,
                      { x: viewport.width / 2, y: viewport.height / 2 },
                      1.25,
                    ),
                  )
                }
              >
                <Plus size={17} />
              </button>
              <button
                title="ეკრანზე მორგება"
                aria-label="ეკრანზე მორგება"
                onClick={fit}
              >
                <Focus size={17} />
              </button>
              <button
                title="სრული ეკრანი"
                aria-label="სრული ეკრანი"
                onClick={() => {
                  if (document.fullscreenElement)
                    document.exitFullscreen().catch(() => {});
                  else
                    container.current
                      ?.requestFullscreen()
                      .catch(() =>
                        state.set({ status: "სრული ეკრანი მიუწვდომელია" }),
                      );
                }}
              >
                <Expand size={17} />
              </button>
            </div>
          </>
        )}
      </div>
      <div className="editor-footer">
        <span className="mono">
          X{" "}
          <b>
            {cursor && inside(cursor, state.size) ? cursor.x.toFixed(1) : "—"}
          </b>
          <span className="footer-divider" />Y{" "}
          <b>
            {cursor && inside(cursor, state.size) ? cursor.y.toFixed(1) : "—"}
          </b>
        </span>
        <span className="processing">
          <i className={state.busy ? "pulse" : ""} />
          {state.status}
        </span>
        <div>
          <button
            title="გაუქმება"
            aria-label="გაუქმება"
            disabled={!state.past.length}
            onClick={state.undo}
          >
            <Undo2 size={16} />
          </button>
          <button
            title="გამეორება"
            aria-label="გამეორება"
            disabled={!state.future.length}
            onClick={state.redo}
          >
            <Redo2 size={16} />
          </button>
          <button
            title="ხედის აღდგენა"
            aria-label="ხედის აღდგენა"
            disabled={!state.image}
            onClick={fit}
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
