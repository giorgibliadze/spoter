import type { UiState, Point, PracticeResult } from "~/types";
import { direction } from "@/lib/geometry";
import { clippedRect, imageToViewport } from "./geometry";
const skeleton = [
  ["shoulder-left", "shoulder-right"],
  ["shoulder-left", "elbow-left"],
  ["elbow-left", "wrist-left"],
  ["shoulder-right", "elbow-right"],
  ["elbow-right", "wrist-right"],
  ["shoulder-left", "hip-left"],
  ["shoulder-right", "hip-right"],
  ["hip-left", "hip-right"],
  ["hip-left", "knee-left"],
  ["hip-right", "knee-right"],
  ["knee-left", "ankle-left"],
  ["knee-right", "ankle-right"],
];
export class OverlayRenderer {
  private signature = "";
  private heatData: number[] | null = null;
  private heat: HTMLCanvasElement | null = null;
  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483645;";
    canvas.setAttribute("aria-hidden", "true");
  }
  invalidate() {
    this.signature = "";
  }
  render(
    image: HTMLImageElement | null,
    frame: HTMLElement | null,
    state: UiState,
    cursor: Point | null,
    comparison: PracticeResult | null,
  ) {
    if (!state.settings.enabled || !image || !frame || !image.isConnected) {
      this.canvas.style.display = "none";
      return null;
    }
    const r = image.getBoundingClientRect(),
      f = frame.getBoundingClientRect(),
      clip = clippedRect(r, f, { width: innerWidth, height: innerHeight });
    if (!clip) {
      this.canvas.style.display = "none";
      return null;
    }
    const dpr = devicePixelRatio || 1;
    const signature = [
      r.left,
      r.top,
      r.width,
      r.height,
      clip.left,
      clip.top,
      clip.width,
      clip.height,
      dpr,
    ].join(",");
    if (signature === this.signature) return clip;
    this.signature = signature;
    Object.assign(this.canvas.style, {
      display: "block",
      left: clip.left + "px",
      top: clip.top + "px",
      width: clip.width + "px",
      height: clip.height + "px",
    });
    this.canvas.width = Math.max(1, Math.ceil(clip.width * dpr));
    this.canvas.height = Math.max(1, Math.ceil(clip.height * dpr));
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return clip;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const screen = (p: Point) => {
      const s = imageToViewport(p, r, state.size);
      return { x: s.x - clip.left, y: s.y - clip.top };
    };
    const dot = (p: Point, color: string, radius = 3) => {
      const q = screen(p);
      ctx.beginPath();
      ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const line = (a: Point, b: Point, color: string, width = 1) => {
      const p = screen(a),
        q = screen(b);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    const prediction = state.prediction;
    if (state.settings.showHeatmap && prediction?.heatmap.length) {
      if (this.heatData !== prediction.heatmap) {
        this.heatData = prediction.heatmap;
        this.heat = document.createElement("canvas");
        this.heat.width = this.heat.height = prediction.grid;
        const context = this.heat.getContext("2d")!,
          pixels = context.createImageData(prediction.grid, prediction.grid),
          max = Math.max(1, ...prediction.heatmap);
        prediction.heatmap.forEach((count, i) => {
          const v = Math.sqrt(count / max);
          pixels.data[i * 4] = Math.round(255 * v);
          pixels.data[i * 4 + 1] = Math.round(210 * (1 - v));
          pixels.data[i * 4 + 2] = Math.round(180 * (1 - v));
          pixels.data[i * 4 + 3] = Math.round(200 * v);
        });
        context.putImageData(pixels, 0, 0);
      }
      if (this.heat) {
        ctx.globalAlpha = state.settings.heatOpacity;
        ctx.drawImage(
          this.heat,
          r.left - clip.left,
          r.top - clip.top,
          r.width,
          r.height,
        );
        ctx.globalAlpha = 1;
      }
    }
    for (const player of state.playersData) {
      const selected = player.id === state.selected;
      if (state.settings.debug && player.faceBox) {
        const b = player.faceBox,
          a = screen({ x: b.x, y: b.y }),
          z = screen({ x: b.x + b.width, y: b.y + b.height });
        ctx.strokeStyle = player.color;
        ctx.lineWidth = 1;
        ctx.strokeRect(a.x, a.y, z.x - a.x, z.y - a.y);
        if (player.enabled) {
          const d = direction(player),
            angle = Math.atan2(d.y, d.x),
            sigma = (player.uncertainty * Math.PI) / 180,
            len = Math.hypot(state.size.width, state.size.height);
          const o = screen(player.origin),
            a = screen({
              x: player.origin.x + Math.cos(angle - sigma) * len,
              y: player.origin.y + Math.sin(angle - sigma) * len,
            }),
            b = screen({
              x: player.origin.x + Math.cos(angle + sigma) * len,
              y: player.origin.y + Math.sin(angle + sigma) * len,
            });
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.closePath();
          ctx.fillStyle = player.color + "12";
          ctx.fill();
        }
      }
      ctx.globalAlpha = player.enabled ? 1 : 0.35;
      if (state.settings.showRays || state.settings.debug || state.editing) {
        const d = direction(player),
          length = Math.hypot(state.size.width, state.size.height) * 2;
        ctx.setLineDash(player.enabled ? [] : [5, 5]);
        line(
          player.origin,
          {
            x: player.origin.x + d.x * length,
            y: player.origin.y + d.y * length,
          },
          state.settings.debug
            ? player.modelAttention || player.source === "manual"
              ? "#facc15"
              : "#3b82f6"
            : player.color,
          selected ? 2 : 1.4,
        );
        ctx.setLineDash([]);
        dot(player.origin, selected ? "#10b981" : player.color, 4);
        dot(player.target, selected ? "#10b981" : player.color, 3);
        const q = screen(player.origin);
        ctx.font = "10px Arial,sans-serif";
        ctx.fillStyle = player.color;
        ctx.fillText(player.name, q.x + 9, q.y - 9);
      }
      if (state.settings.debug) {
        const len = Math.hypot(state.size.width, state.size.height) * 2;
        if (player.poseDirection)
          line(
            player.origin,
            {
              x: player.origin.x + player.poseDirection.x * len,
              y: player.origin.y + player.poseDirection.y * len,
            },
            "#3b82f6",
            1,
          );
        if (player.eyeDirection)
          line(
            player.origin,
            {
              x: player.origin.x + player.eyeDirection.x * len,
              y: player.origin.y + player.eyeDirection.y * len,
            },
            "#22c55e",
            1.5,
          );
        for (const eye of player.eyes ?? [])
          if (eye.iris) dot(eye.iris, "#22c55e", 1.5);
      }
      if (state.settings.showLandmarks || state.settings.debug)
        for (const landmark of player.landmarks ?? [])
          if (
            landmark.name.startsWith("eye") ||
            landmark.name.startsWith("iris") ||
            ["nose", "chin"].includes(landmark.name)
          )
            dot(landmark, selected ? "#10b981" : player.color, 2.5);
      if (state.settings.showBody)
        for (const [a, b] of skeleton) {
          const p = player.landmarks?.find((l) => l.name === a),
            q = player.landmarks?.find((l) => l.name === b);
          if (p && q) {
            line(p, q, player.color, 1);
            dot(p, player.color, 2);
            dot(q, player.color, 2);
          }
        }
    }
    ctx.globalAlpha = 1;
    if (state.settings.debug)
      for (const p of prediction?.alternatives ?? []) dot(p, "#facc15", 4);
    if (state.pending) {
      dot(state.pending, "#10b981", 4);
      if (cursor) line(state.pending, cursor, "#10b981", 1.5);
    }
    if (state.settings.showCenter && prediction?.center) {
      const p = screen(prediction.center);
      if (state.settings.showUncertainty && prediction.radius > 0) {
        ctx.beginPath();
        ctx.ellipse(
          p.x,
          p.y,
          (prediction.radius / state.size.width) * r.width,
          (prediction.radius / state.size.height) * r.height,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = state.settings.markerColor + "12";
        ctx.fill();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = state.settings.markerColor + "88";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const half = state.settings.crosshairSize / 2;
      ctx.beginPath();
      ctx.moveTo(p.x - half, p.y);
      ctx.lineTo(p.x + half, p.y);
      ctx.moveTo(p.x, p.y - half);
      ctx.lineTo(p.x, p.y + half);
      ctx.strokeStyle = state.settings.markerColor;
      ctx.lineWidth = state.settings.lineWidth;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, state.settings.ringSize / 2, 0, Math.PI * 2);
      ctx.strokeStyle = state.settings.outlineColor;
      ctx.lineWidth = state.settings.lineWidth;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, state.settings.dotSize / 2, 0, Math.PI * 2);
      ctx.fillStyle = state.settings.markerColor;
      ctx.fill();
      ctx.strokeStyle = state.settings.outlineColor;
      ctx.lineWidth = 0.75;
      ctx.stroke();
      const label = `X ${prediction.center.x.toFixed(1)}   Y ${prediction.center.y.toFixed(1)}`;
      ctx.font = "11px monospace";
      const width = ctx.measureText(label).width + 12,
        x = Math.max(3, Math.min(clip.width - width - 3, p.x + 16)),
        y = Math.max(17, Math.min(clip.height - 4, p.y - 17));
      ctx.fillStyle = "#09111eea";
      ctx.fillRect(x, y - 14, width, 21);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + 6, y);
    }
    if (comparison && state.settings.validatePractice) {
      line(comparison.predicted, comparison.actual, "#facc15", 1.5);
      const p = screen(comparison.actual);
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - 10, p.y);
      ctx.lineTo(p.x + 10, p.y);
      ctx.moveTo(p.x, p.y - 10);
      ctx.lineTo(p.x, p.y + 10);
      ctx.stroke();
      dot(comparison.actual, "#10b981", 2);
    }
    return clip;
  }
}
