"use client";
import { useEffect, useRef, useState } from "react";
import type { Asset, BlindRun, DatasetSession } from "@/lib/dataset/types";
import { decodeImage } from "@/lib/image-processing/import";
export default function Comparison({
  asset,
  session,
  run,
}: {
  asset: Asset;
  session: DatasetSession;
  run?: BlindRun;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let disposed = false,
      frame = 0;
    decodeImage(asset.blob)
      .then((image) => {
        if (disposed) return;
        frame = requestAnimationFrame(() => {
          const c = canvas.current,
            ctx = c?.getContext("2d");
          if (!c || !ctx) return;
          const scale = width / asset.size.width,
            height = asset.size.height * scale,
            dpr = devicePixelRatio || 1;
          c.width = Math.round(width * dpr);
          c.height = Math.round(height * dpr);
          ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
          ctx.drawImage(image, 0, 0);
          const p = run?.modules.find((m) => m.id === "combined")?.center;
          const cross = (point: { x: number; y: number }, color: string) => {
            const radius = 12 / scale;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.8 / scale;
            ctx.beginPath();
            ctx.moveTo(point.x - radius, point.y);
            ctx.lineTo(point.x + radius, point.y);
            ctx.moveTo(point.x, point.y - radius);
            ctx.lineTo(point.x, point.y + radius);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(point.x, point.y, 5 / scale, 0, Math.PI * 2);
            ctx.stroke();
          };
          if (p && session.actual) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(session.actual.x, session.actual.y);
            ctx.strokeStyle = "#facc15";
            ctx.lineWidth = 2 / scale;
            ctx.stroke();
          }
          for (const pin of session.pins) {
            ctx.beginPath();
            ctx.arc(pin.point.x, pin.point.y, 5 / scale, 0, Math.PI * 2);
            ctx.fillStyle = "#3b82f6";
            ctx.fill();
            ctx.font = `${10 / scale}px sans-serif`;
            ctx.fillStyle = "#bfdbfe";
            ctx.fillText(
              pin.id,
              pin.point.x + 8 / scale,
              pin.point.y - 8 / scale,
            );
          }
          if (p) cross(p, "#ef4444");
          if (session.actual) cross(session.actual, "#10b981");
          if (session.manualPrediction)
            cross(session.manualPrediction, "#c084fc");
        });
      })
      .catch(() => {});
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
    };
  }, [asset, session, run, width]);
  return (
    <div ref={box} className="dataset-comparison">
      <canvas
        ref={canvas}
        aria-label="პროგნოზისა და სწორი პასუხის შედარება"
        style={{
          width: "100%",
          aspectRatio: `${asset.size.width}/${asset.size.height}`,
        }}
      />
      <div className="comparison-legend">
        <span style={{ color: "#ef4444" }}>＋ AI პროგნოზი</span>
        <span style={{ color: "#10b981" }}>＋ რეალური ცენტრი</span>
        <span style={{ color: "#facc15" }}>— შეცდომა</span>
        <span style={{ color: "#60a5fa" }}>● არჩევანი</span>
        {session.manualPrediction && (
          <span style={{ color: "#c084fc" }}>＋ ხელით კორექცია</span>
        )}
      </div>
    </div>
  );
}
