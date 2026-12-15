import type { UiState } from "~/types";
import { clippedRect } from "./geometry";

/** Screen-space SVG: original pixels locate the dot; image scaling never scales it. */
export class PredictionCrosshair {
  private markup = "";
  private prediction: UiState["prediction"] = null;
  readonly svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  constructor(
    canvas: HTMLCanvasElement,
    private log: (stage: string, data: unknown) => void = () => {},
  ) {
    this.svg.dataset.testid = "prediction-crosshair";
    this.svg.setAttribute("aria-hidden", "true");
    this.svg.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483646;overflow:hidden;display:none";
    canvas.after(this.svg);
  }
  render(
    image: HTMLImageElement | null,
    frame: HTMLElement | null,
    state: UiState,
  ) {
    const p = state.prediction?.center;
    const hide = () => {
      this.svg.style.display = "none";
    };
    if (
      !state.settings.enabled ||
      !state.settings.showCenter ||
      !state.settings.showTarget ||
      !image?.isConnected ||
      !frame?.isConnected ||
      !image.complete ||
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      state.size.width <= 0 ||
      state.size.height <= 0 ||
      p.x < 0 ||
      p.y < 0 ||
      p.x > state.size.width ||
      p.y > state.size.height ||
      (state.originalKey &&
        state.originalKey !== (image.currentSrc || image.src))
    )
      return hide();
    const r = image.getBoundingClientRect();
    const clip = clippedRect(r, frame.getBoundingClientRect(), {
      width: innerWidth,
      height: innerHeight,
    });
    if (!clip || r.width <= 0 || r.height <= 0) return hide();
    // Compose CSS linear transforms. Bounding rect supplies translation including
    // transform origins, scroll, fullscreen and ancestor translations.
    let matrix = new DOMMatrix();
    for (let node: Element | null = image; node; node = node.parentElement) {
      const t = getComputedStyle(node).transform;
      if (t !== "none") matrix = new DOMMatrix(t).multiply(matrix);
    }
    const css = getComputedStyle(image);
    const w = parseFloat(css.width) || image.offsetWidth;
    const h = parseFloat(css.height) || image.offsetHeight;
    const corners = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
    const minX = Math.min(...corners.map((q) => q.x)),
      minY = Math.min(...corners.map((q) => q.y));
    const spanX = Math.max(...corners.map((q) => q.x)) - minX;
    const spanY = Math.max(...corners.map((q) => q.y)) - minY;
    if (!(spanX > 0 && spanY > 0)) return hide();
    const q = new DOMPoint(
      (p.x / state.size.width) * w,
      (p.y / state.size.height) * h,
    ).matrixTransform(matrix);
    const x = r.left + ((q.x - minX) / spanX) * r.width - clip.left;
    const y = r.top + ((q.y - minY) / spanY) * r.height - clip.top;
    Object.assign(this.svg.style, {
      display: "block",
      left: `${clip.left}px`,
      top: `${clip.top}px`,
      width: `${clip.width}px`,
      height: `${clip.height}px`,
    });
    this.svg.setAttribute("viewBox", `0 0 ${clip.width} ${clip.height}`);
    const s = state.settings,
      half = s.crosshairSize / 2,
      gap = Math.max(s.dotSize / 2 + 3, 6);
    const path = `M ${-half} 0 H ${-gap} M ${gap} 0 H ${half} M 0 ${-half} V ${-gap} M 0 ${gap} V ${half}`;
    const ring = Math.max(0, (s.ringSize - s.lineWidth) / 2);
    // Mask native controls so the marker cannot paint over game buttons.
    const holes = Array.from(
      frame.querySelectorAll('button,a,input,select,[role="button"]'),
    )
      // Spoter's full-photo aiming surface is role=button, not a toolbar control.
      .filter((el) => !el.contains(image))
      .map((el) => {
        const b = el.getBoundingClientRect();
        return `<rect x="${b.left - clip.left}" y="${b.top - clip.top}" width="${b.width}" height="${b.height}" fill="black"/>`;
      })
      .join("");
    const markup = `<defs><filter id="target-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter><mask id="target-controls"><rect width="100%" height="100%" fill="white"/>${holes}</mask></defs><g mask="url(#target-controls)"><g transform="translate(${x} ${y})" stroke-linecap="butt"><g fill="none" stroke="${s.markerColor}" stroke-width="${s.lineWidth + 2}" opacity=".28" filter="url(#target-glow)"><path d="${path}"/><circle r="${ring}"/></g><g fill="none" stroke="${s.outlineColor}" stroke-width="${s.lineWidth + 1}"><path d="${path}"/><circle r="${ring}"/></g><g fill="none" stroke="${s.markerColor}" stroke-width="${s.lineWidth}"><path d="${path}"/><circle r="${ring}"/></g><circle r="${s.dotSize / 2 + 0.5}" fill="${s.outlineColor}"/><circle data-testid="prediction-center-dot" r="${s.dotSize / 2}" fill="${s.markerColor}"/></g></g>`;
    if (this.markup !== markup || this.prediction !== state.prediction) {
      if (this.markup !== markup) this.svg.innerHTML = markup;
      this.markup = markup;
      this.prediction = state.prediction;
      this.log("Screen coordinates", { x: x + clip.left, y: y + clip.top });
      this.log("Crosshair rendered", { x: p.x, y: p.y, size: s.crosshairSize });
    }
  }
  dispose() {
    this.svg.remove();
  }
}
