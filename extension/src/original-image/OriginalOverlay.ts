import { activePhotograph } from "~/content/photograph";
import { clippedRect, imageToViewport } from "~/overlay/geometry";
import type { Point, Size } from "~/types";
import type { Candidate, OriginalLayers } from "./types";
export class OriginalOverlay {
  private canvas = document.createElement("canvas");
  private frame = 0;
  private signature = "";
  private warp: HTMLImageElement | null = null;
  private diff: HTMLImageElement | null = null;
  private warpUrl = "";
  private diffUrl = "";
  private state: {
    enabled: boolean;
    size: Size;
    candidate?: Candidate;
    combined: Point | null;
    layers: OriginalLayers;
  } | null = null;
  constructor(root: ShadowRoot) {
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.dataset.testid = "original-match-overlay";
    this.canvas.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483645;";
    root.append(this.canvas);
    this.frame = requestAnimationFrame(this.draw);
  }
  update(state: NonNullable<OriginalOverlay["state"]>) {
    this.state = state;
    this.signature = "";
    const r = state.candidate?.registration;
    if ((r?.warped ?? "") !== this.warpUrl) {
      this.warpUrl = r?.warped ?? "";
      this.warp = null;
      if (this.warpUrl) {
        const i = new Image();
        i.onload = () => {
          if (this.warpUrl !== i.src) return;
          this.warp = i;
          this.signature = "";
        };
        i.src = this.warpUrl;
      }
    }
    if ((r?.differenceOverlay ?? "") !== this.diffUrl) {
      this.diffUrl = r?.differenceOverlay ?? "";
      this.diff = null;
      if (this.diffUrl) {
        const i = new Image();
        i.onload = () => {
          if (this.diffUrl !== i.src) return;
          this.diff = i;
          this.signature = "";
        };
        i.src = this.diffUrl;
      }
    }
  }
  private draw = () => {
    this.frame = requestAnimationFrame(this.draw);
    const state = this.state;
    if (!state?.enabled) {
      this.canvas.style.display = "none";
      this.signature = "";
      return;
    }
    const photo = activePhotograph();
    if (!photo) {
      this.canvas.style.display = "none";
      this.signature = "";
      return;
    }
    const rect = photo.image.getBoundingClientRect(),
      clip = clippedRect(rect, photo.frame.getBoundingClientRect(), {
        width: innerWidth,
        height: innerHeight,
      });
    if (!clip) {
      this.canvas.style.display = "none";
      this.signature = "";
      return;
    }
    const dpr = devicePixelRatio || 1,
      key = [
        rect.left,
        rect.top,
        rect.width,
        rect.height,
        clip.left,
        clip.top,
        clip.width,
        clip.height,
        dpr,
      ].join(",");
    if (key === this.signature) return;
    this.signature = key;
    Object.assign(this.canvas.style, {
      display: "block",
      left: clip.left + "px",
      top: clip.top + "px",
      width: clip.width + "px",
      height: clip.height + "px",
    });
    this.canvas.width = Math.ceil(clip.width * dpr);
    this.canvas.height = Math.ceil(clip.height * dpr);
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const screen = (p: Point) => {
      const q = imageToViewport(p, rect, state.size);
      return { x: q.x - clip.left, y: q.y - clip.top };
    };
    const { layers, candidate } = state,
      reg = candidate?.registration;
    if (layers.preview && this.warp) {
      ctx.globalAlpha = layers.opacity;
      ctx.drawImage(
        this.warp,
        rect.left - clip.left,
        rect.top - clip.top,
        rect.width,
        rect.height,
      );
      ctx.globalAlpha = 1;
    }
    if (layers.yellow && this.diff)
      ctx.drawImage(
        this.diff,
        rect.left - clip.left,
        rect.top - clip.top,
        rect.width,
        rect.height,
      );
    if (layers.cyan)
      for (const [x, y] of reg?.features ?? []) {
        const p = screen({ x, y });
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = "#22d3ee";
        ctx.fill();
      }
    const mark = (p: Point, color: string) => {
      const q = screen(p);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(q.x - 12, q.y);
      ctx.lineTo(q.x + 12, q.y);
      ctx.moveTo(q.x, q.y - 12);
      ctx.lineTo(q.x, q.y + 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(q.x, q.y, 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    if (layers.green && reg?.verified && candidate?.selectedBall?.gameCenter)
      mark(candidate.selectedBall.gameCenter, "#22c55e");
    if (layers.purple && state.combined) mark(state.combined, "#a855f7");
  };
  dispose() {
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.state = null;
  }
}
