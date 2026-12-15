import { combineLocalVlm } from "~/local-vlm/fusion";
import { modelKey } from "~/local-vlm/models";
import type { BrowserModel, LocalVlmResult } from "~/local-vlm/types";
import { AnalysisDiagnostics, withTimeout } from "~/utils/diagnostics";
import {
  describePrediction,
  requireAnalysisResult,
  validCoordinate,
} from "~/prediction/result";
import {
  fuseGazeMaps,
  validateMaps,
  headRequests,
} from "~/prediction/gaze-map";
import { automaticPrediction } from "~/prediction/automatic";
import { AnalysisBridge } from "~/analysis/bridge";
import {
  DEFAULT_SETTINGS,
  onSettings,
  readSettings,
  updateSettings,
  sanitizeSettings,
} from "~/utils/settings";
import { OverlayRenderer } from "~/overlay/render";
import {
  clippedRect,
  imageToViewport,
  viewportToImage,
  within,
} from "~/overlay/geometry";
import {
  activePhotograph,
  actualCenter,
  raster,
  visible,
  decodeRaster,
} from "./photograph";
import { changeAngle, distance, inside } from "@/lib/geometry";
import { faceEstimate } from "@/lib/gaze-estimation";
import { errorMetrics } from "@/lib/calibration";
import type {
  AnalysisResult,
  Mode,
  Player,
  Point,
  Settings,
  UiState,
  PracticeResult,
} from "~/types";
import type { PanelActions } from "~/components/Panel";
const palette = ["#22d3ee", "#fb923c", "#c084fc", "#a78bfa", "#e879f9"];
const reasons = {
  few: "საჭიროა ორი ვალიდური მიმართულება.",
  parallel: "მიმართულებები თითქმის პარალელურია.",
  behind: "გადაკვეთა სხივების საპირისპიროდ არის.",
  outside: "გადაკვეთა ფოტოს საზღვრებს სცდება.",
};
export class Controller {
  state: UiState = {
    settings: { ...DEFAULT_SETTINGS },
    stage: "თამაშის ფოტოს მოლოდინში",
    modelStatus: "საჭიროებისას ჩაიტვირთება",
    players: 0,
    center: null,
    duration: 0,
    quality: "მონაცემები არასაკმარისია",
    photo: false,
    busy: false,
    practice: null,
    size: { width: 0, height: 0 },
    playersData: [],
    prediction: null,
    selected: null,
    editing: false,
    pending: null,
    validationNote: "",
  };
  private diagnostics = new AnalysisDiagnostics();
  private bridge = new AnalysisBridge();
  private vlmBridge = new AnalysisBridge();
  private gazeRequest: string | null = null;
  private automaticPlayers = new Map<string, Player>();
  private renderer: OverlayRenderer;
  private image: HTMLImageElement | null = null;
  private frame: HTMLElement | null = null;
  private current = "";
  private hash = "";
  private generation = 0;
  private version = 0;
  private animation = 0;
  private reconcileFrame = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private suppressed = false;
  private dirty = false;
  private spatialProfile?: import("~/prediction/spatial/types").Calibration;
  private blindWrite: Promise<unknown> = Promise.resolve();
  private predictionAt: string | null = null;
  private revealedAt: string | null = null;
  private reveal: HTMLElement | null = null;
  private frozen: {
    center: Point;
    time: string;
    mode: Mode;
    quality: "low" | "medium" | "high";
    players: number;
  } | null = null;
  private validated = false;
  private validating = false;
  private cursor: Point | null = null;
  private history: Player[][] = [];
  private cache = new Map<string, AnalysisResult>();
  private blobCache = new Map<string, { blob: Blob; hash: string }>();
  private anchor = { x: Math.max(8, innerWidth - 312), y: 16 };
  private drag: {
    id: string;
    key: "origin" | "target" | "landmark";
    index?: number;
  } | null = null;
  private observer: MutationObserver | null = null;
  private resize: ResizeObserver | null = null;
  private unsettings: (() => void) | null = null;
  private disposed = false;
  constructor(
    private host: HTMLElement,
    canvas: HTMLCanvasElement,
    private notify: (state: UiState, anchor: { x: number; y: number }) => void,
  ) {
    this.renderer = new OverlayRenderer(canvas, (stage, data) =>
      this.diagnostics.log(stage, data),
    );
  }
  actions: PanelActions = {
    update: (patch) => {
      this.settingsChanged(
        sanitizeSettings({ ...this.state.settings, ...patch }),
      );
      void updateSettings(patch).catch(() =>
        this.set({ stage: "პარამეტრები ვერ შეინახა." }),
      );
    },
    analyze: (force) => void this.analyze(!!force),
    freeAnalyze: (model, device) => void this.analyzeFree(model, device),
    cancelFree: () => {
      this.generation++;
      this.cancelAnalysis();
      this.set({
        busy: false,
        vlm: this.state.vlm
          ? {
              ...this.state.vlm,
              busy: false,
              error: "ადგილობრივი AI ანალიზი გაუქმდა.",
            }
          : undefined,
        stage: "ადგილობრივი AI ანალიზი გაუქმდა.",
      });
    },
    copyCoordinates: () =>
      this.copy(
        this.state.center
          ? `X: ${this.state.center.x.toFixed(2)}\nY: ${this.state.center.y.toFixed(2)}`
          : "",
      ),
    copyDiagnostics: () => this.copy(this.diagnostics.report()),
    clear: () => this.clear(),
    face: () => {
      this.generation++;
      this.version++;
      this.cancelAnalysis();
      if (this.timer) clearTimeout(this.timer);
      this.set({
        selectingFace: true,
        editing: true,
        pending: null,
        busy: false,
        stage: "მონიშნეთ სახის არის ორი მოპირდაპირე კუთხე. Esc — გაუქმება.",
      });
    },
    manual: () => void this.toggleManual(),
    edit: (id, patch) =>
      this.edit(
        this.state.playersData.map((p) =>
          p.id === id
            ? {
                ...p,
                ...patch,
                ...(typeof patch.enabled === "boolean"
                  ? { directionDisabled: !patch.enabled }
                  : {}),
                source: "manual",
                quality: "ხელით შესწორებული მიმართულება",
              }
            : p,
        ),
      ),
    angle: (id, degrees) =>
      this.edit(
        this.state.playersData.map((p) =>
          p.id === id
            ? {
                ...changeAngle(p, degrees),
                enabled: true,
                directionDisabled: false,
                weight: Math.max(0.5, p.weight),
                source: "manual",
                quality: "ხელით შესწორებული მიმართულება",
              }
            : p,
        ),
      ),
    correction: (id, degrees) =>
      this.edit(
        this.state.playersData.map((p) => {
          if (p.id !== id) return p;
          const target =
            p.automaticTarget ??
            this.automaticPlayers.get(id)?.target ??
            p.target;
          const angle =
            (Math.atan2(target.y - p.origin.y, target.x - p.origin.x) * 180) /
              Math.PI +
            degrees;
          return {
            ...p,
            ...changeAngle(p, angle),
            automaticTarget: target,
            angleCorrection: degrees,
            source: "manual",
            enabled: true,
            directionDisabled: false,
            quality: "ხელით შესწორებული მიმართულება",
          };
        }),
      ),
    reset: (id) => {
      const original = this.automaticPlayers.get(id);
      if (original)
        this.edit(
          this.state.playersData.map((p) =>
            p.id === id ? { ...original, angleCorrection: 0 } : p,
          ),
        );
    },
    remove: (id) =>
      this.edit(this.state.playersData.filter((p) => p.id !== id)),
    select: (selected) => this.set({ selected }),
    undo: () => {
      const last = this.history.pop();
      if (last) {
        this.set({ playersData: last, pending: null });
        this.calculate();
      }
    },
  };
  private async copy(text: string) {
    if (!text) {
      this.set({ stage: "კოორდინატები ჯერ არ არის გამოთვლილი." });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.set({ stage: "დაკოპირებულია" });
    } catch (error) {
      this.diagnostics.error(error);
      this.set({
        stage:
          "კოპირება ვერ შესრულდა. მიეცით ბუფერზე წვდომა და სცადეთ ხელახლა.",
      });
    }
  }
  private failAnalysis(error: unknown, start: number) {
    this.diagnostics.error(error);
    const message = (
      error instanceof Error ? error.message : "ფოტოს ანალიზი ვერ შესრულდა."
    )
      .split("\n")[0]
      .slice(0, 400);
    this.set({
      modelStatus: "გამოიყენეთ ხელით კორექცია",
      stage: message + (this.state.center ? " ნაჩვენებია წინა შეფასება." : ""),
      predictionStale: !!this.state.center,
      result: {
        status: "error",
        x: null,
        y: null,
        method: "none",
        detectedPlayers: this.state.players,
        detectedFaces: this.state.playersData.filter((p) => p.faceBox).length,
        validGazes: this.state.result?.validGazes ?? 0,
        validHeadPoses: this.state.result?.validHeadPoses ?? 0,
        reliability: "unknown",
        processingTime: performance.now() - start,
        message,
        diagnostics: [message],
      },
    });
  }
  private publishPrediction(
    prediction: import("~/types").Prediction,
    patch: Partial<UiState> = {},
  ) {
    if (prediction.center && !this.revealedAt) this.validated = false;
    const keepPrevious =
      !prediction.center && validCoordinate(this.state.center, this.state.size);
    this.set({
      ...patch,
      result: prediction.result,
      prediction: keepPrevious ? this.state.prediction : prediction,
      center: keepPrevious ? this.state.center : prediction.center,
      predictionStale: keepPrevious,
      stage:
        (patch.stage ?? prediction.result?.message ?? "ანალიზი დასრულებულია") +
        (keepPrevious
          ? " ნაჩვენებია წინა შეფასება; ახალი შედეგი ვერ დადასტურდა."
          : ""),
    });
    if (
      prediction.center &&
      this.hash &&
      !this.revealedAt &&
      !(this.reveal && visible(this.reveal))
    ) {
      const at = new Date().toISOString();
      const snapshot: import("~/prediction/spatial/types").BlindSnapshot = {
        id: this.hash + ":" + at,
        hash: this.hash,
        manual: this.state.playersData.some(
          (p) => p.source === "manual" && p.enabled,
        ),
        at,
        size: { ...this.state.size },
        final: { ...prediction.center },
        alternatives: prediction.alternatives.map((p) => ({ ...p })),
        spatial: prediction.spatial?.actionScene
          ? {
              ...prediction.spatial,
              maps: prediction.spatial.maps.map((m) => ({ ...m, values: [] })),
            }
          : prediction.spatial,
        players: this.state.playersData.map(
          ({
            id,
            origin,
            target,
            landmarks,
            yaw,
            pitch,
            roll,
            gazeValid,
            poseDirection,
            modelAttention,
          }) => ({
            id,
            origin,
            target,
            landmarks,
            yaw,
            pitch,
            roll,
            gazeValid,
            poseDirection,
            modelAttention,
          }),
        ),
      };
      this.blindWrite = this.blindWrite
        .catch(() => {})
        .then(() =>
          chrome.runtime.sendMessage({ type: "SPATIAL_BLIND", snapshot }),
        );
    }
    this.renderer.render(
      this.image,
      this.frame,
      this.state,
      this.cursor,
      this.state.practice,
    );
  }
  private set(patch: Partial<UiState>) {
    this.state = { ...this.state, ...patch };
    this.renderer.invalidate();
    this.notify(this.state, this.anchor);
    this.startFrame();
  }
  async start() {
    this.state.settings = await withTimeout(
      readSettings(),
      10000,
      "პარამეტრების ჩატვირთვის დრო ამოიწურა.",
    ).catch((error) => {
      this.diagnostics.error(error);
      return { ...DEFAULT_SETTINGS };
    });
    this.state.editing = this.state.settings.mode === "manual";
    this.unsettings = onSettings((settings) => this.settingsChanged(settings));
    this.observer = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.target !== this.host && !this.host.contains(record.target),
        )
      )
        this.schedule();
    });
    this.observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src", "srcset", "class", "style", "data-testid"],
    });
    this.resize = new ResizeObserver(() => {
      this.renderer.invalidate();
      this.schedule();
    });
    window.addEventListener("resize", this.onResize);
    window.addEventListener("scroll", this.onResize, true);
    window.visualViewport?.addEventListener("resize", this.onResize);
    window.visualViewport?.addEventListener("scroll", this.onResize);
    document.addEventListener("fullscreenchange", this.onFullscreen);
    document.addEventListener("load", this.onLoad, true);
    window.addEventListener("popstate", this.onNavigate);
    window.addEventListener("hashchange", this.onNavigate);
    window.addEventListener("pointerdown", this.pointerDown, true);
    window.addEventListener("pointermove", this.pointerMove, true);
    window.addEventListener("pointerup", this.pointerUp, true);
    window.addEventListener("click", this.blockClick, true);
    window.addEventListener("keydown", this.keyDown, true);
    window.addEventListener("blur", this.blur);
    chrome.runtime.onMessage.addListener(this.onMessage);
    this.set({});
    this.reconcile();
  }
  private onMessage = (
    message: { type?: string },
    _sender: chrome.runtime.MessageSender,
    respond: (value: unknown) => void,
  ) => {
    if (message.type === "STATUS") {
      const {
        stage,
        modelStatus,
        players,
        center,
        duration,
        quality,
        photo,
        busy,
        practice,
      } = this.state;
      respond({
        ok: true,
        status: {
          stage,
          modelStatus,
          players,
          center,
          duration,
          quality,
          photo,
          busy,
          practice,
        },
      });
    }
    return false;
  };
  private onLoad = () => this.schedule();
  private onNavigate = () => this.schedule();
  private onResize = () => {
    this.renderer.invalidate();
    this.schedule();
  };
  private onFullscreen = () => {
    (document.fullscreenElement ?? document.documentElement).append(this.host);
    this.renderer.invalidate();
    this.schedule();
  };
  private schedule() {
    if (this.reconcileFrame || this.disposed) return;
    this.reconcileFrame = requestAnimationFrame(() => {
      this.reconcileFrame = 0;
      this.reconcile();
    });
  }
  private reconcile() {
    if (this.disposed) return;
    const found = activePhotograph();
    if (!found) {
      // Panning or scrolling a connected photo out of view must not destroy source-coordinate edits.
      if (
        this.image?.isConnected &&
        this.frame?.isConnected &&
        this.image.complete &&
        visible(this.image)
      ) {
        this.startFrame();
        return;
      }
      if (this.image) {
        this.changePhoto(null, null);
        this.set({ stage: "თამაშის ფოტოს მოლოდინში" });
      }
      return;
    }
    const key =
      location.pathname +
      "|" +
      (found.image.currentSrc || found.image.src) +
      "|" +
      found.image.naturalWidth +
      "x" +
      found.image.naturalHeight;
    if (found.image !== this.image || key !== this.current) {
      this.changePhoto(found.image, found.frame);
      this.current = key;
      this.reveal = found.frame.querySelector(
        '[data-testid="game-revealed-ball"]',
      );
      this.checkReveal();
      if (
        this.state.settings.enabled &&
        this.state.settings.automatic &&
        this.state.settings.mode !== "manual"
      )
        void this.analyze(false);
    } else {
      this.frame = found.frame;
      this.reveal = found.frame.querySelector(
        '[data-testid="game-revealed-ball"]',
      );
      this.checkReveal();
      this.renderer.invalidate();
    }
    const r = found.frame.getBoundingClientRect();
    const next = {
      x: Math.max(8, Math.min(innerWidth - 300, r.right - 304)),
      y: Math.max(8, Math.min(innerHeight - 50, r.top + 12)),
    };
    if (next.x !== this.anchor.x || next.y !== this.anchor.y) {
      this.anchor = next;
      this.notify(this.state, this.anchor);
    }
    this.startFrame();
  }
  private changePhoto(
    image: HTMLImageElement | null,
    frame: HTMLElement | null,
  ) {
    this.generation++;
    this.version++;
    this.cancelAnalysis();
    if (this.timer) clearTimeout(this.timer);
    this.resize?.disconnect();
    this.image = image;
    this.frame = frame;
    this.current = "";
    this.hash = "";
    this.spatialProfile = undefined;
    this.suppressed = false;
    this.dirty = false;
    this.predictionAt = null;
    this.revealedAt = null;
    this.reveal = null;
    this.frozen = null;
    this.validated = false;
    this.validating = false;
    this.history = [];
    this.drag = null;
    this.cursor = null;
    if (image) this.resize?.observe(image);
    if (frame) this.resize?.observe(frame);
    this.set({
      result: null,
      predictionStale: false,
      selectingFace: false,
      vlm: undefined,
      originalKey: image ? image.currentSrc || image.src : "",
      photo: !!image,
      size: image
        ? { width: image.naturalWidth, height: image.naturalHeight }
        : { width: 0, height: 0 },
      playersData: [],
      players: 0,
      center: null,
      prediction: null,
      busy: false,
      pending: null,
      selected: null,
      practice: null,
      duration: 0,
      quality: "მონაცემები არასაკმარისია",
      editing: this.state.settings.mode === "manual",
      validationNote: "",
      stage: image ? "ფოტო აღმოჩენილია" : "თამაშის ფოტოს მოლოდინში",
    });
  }
  private settingsChanged(settings: Settings) {
    const old = this.state.settings;
    this.state.settings = settings;
    if (old.localGaze !== settings.localGaze) {
      this.generation++;
      this.cancelAnalysis();
      this.set({ busy: false });
    }
    if (!settings.enabled) {
      this.generation++;
      this.version++;
      if (this.timer) clearTimeout(this.timer);
      this.cancelAnalysis();
      this.bridge.dispose();
      this.vlmBridge.dispose();
      this.set({
        busy: false,
        editing: false,
        selectingFace: false,
        pending: null,
        modelStatus: "შეჩერებულია",
      });
      return;
    }
    if (old.mode !== settings.mode) {
      this.generation++;
      this.version++;
      if (this.timer) clearTimeout(this.timer);
      this.cancelAnalysis();
      this.suppressed = false;
      this.set({
        pending: null,
        busy: false,
        selectingFace: false,
        editing: settings.mode === "manual",
      });
      if (settings.mode === "manual") {
        this.edit(this.state.playersData.filter((p) => p.source === "manual"));
      } else if (
        settings.automatic &&
        this.image &&
        (settings.mode === "automatic" || !this.state.playersData.length)
      )
        void this.analyze(false);
    } else if (
      old.samples !== settings.samples ||
      old.robust !== settings.robust ||
      old.localGaze !== settings.localGaze
    ) {
      if (this.dirty || settings.mode === "manual") this.calculate();
      else if (this.image) void this.analyze(false);
    } else if (!old.enabled || (!old.automatic && settings.automatic)) {
      if (this.image && settings.mode !== "manual" && settings.automatic)
        void this.analyze(false);
    }
    this.set({ settings });
    this.checkReveal();
  }
  private startFrame() {
    if (this.animation || this.disposed) return;
    this.animation = requestAnimationFrame(this.tick);
  }
  private tick = () => {
    this.animation = 0;
    if (this.disposed) return;
    this.renderer.render(
      this.image,
      this.frame,
      this.state,
      this.cursor,
      this.state.practice,
    );
    if (this.state.settings.enabled && this.image?.isConnected) {
      this.checkReveal();
      this.startFrame();
    }
  };
  private async analyzeFree(model: BrowserModel, device: "auto" | "wasm") {
    if (this.state.busy) return;
    if (!this.image?.isConnected || !this.image.complete) {
      this.set({ stage: "ჩატვირთული თამაშის ფოტო ვერ მოიძებნა." });
      return;
    }
    const generation = this.generation,
      start = performance.now();
    this.diagnostics.start();
    this.diagnostics.log("Browser-local multimodal analysis started", {
      model,
      device,
    });
    this.set({
      busy: true,
      vlm: {
        busy: true,
        progress: { stage: "ორიგინალი ფოტოს წაკითხვა…" },
        result: null,
        error: null,
      },
      stage: "უფასო AI · ორიგინალი ფოტო…",
    });
    try {
      const original = await withTimeout(
        raster(this.image),
        20000,
        "ორიგინალი ფოტოს წაკითხვის დრო ამოიწურა.",
      );
      if (generation !== this.generation) return;
      this.hash = original.hash;
      this.spatialProfile = (
        await chrome.runtime
          .sendMessage({ type: "SPATIAL_PROFILE", hash: original.hash })
          .catch(() => null)
      )?.profile;
      if (generation !== this.generation) return;
      let local: AnalysisResult;
      // This path never calls withGazeService or an external inference endpoint.
      const existing = this.state.playersData;
      if (existing.length)
        local = requireAnalysisResult(
          (
            await this.bridge.request({
              type: "automatic",
              players: existing,
              size: this.state.size,
              samples: this.state.settings.samples,
              robust: this.state.settings.robust,
              forensics: this.state.prediction?.spatial?.forensics,
              calibration: this.spatialProfile,
            })
          ).result,
        );
      else {
        const bitmap = await decodeRaster(original.blob);
        local = requireAnalysisResult(
          (
            await this.bridge.request(
              {
                type: "analyze",
                calibration: this.spatialProfile,
                bitmap,
                samples: this.state.settings.samples,
                robust: this.state.settings.robust,
              },
              (stage) => {
                if (generation === this.generation) this.set({ stage });
              },
            )
          ).result,
        );
      }
      if (generation !== this.generation) return;
      this.publishPrediction(local.prediction, {
        playersData: local.players,
        players: local.players.length,
      });
      const key = modelKey(model, original.hash, device),
        records = (await chrome.storage.local.get("localVlmResults"))
          .localVlmResults as Record<string, LocalVlmResult> | undefined;
      let result = records?.[key];
      if (!result) {
        const bitmap = await decodeRaster(original.blob);
        if (generation !== this.generation) {
          bitmap.close();
          return;
        }
        const faces = local.players
          .flatMap((p) => (p.faceBox ? [p.faceBox] : []))
          .slice(0, 2);
        const progress = (
          stage: string,
          detail?: import("~/local-vlm/types").LocalVlmProgress,
        ) => {
          if (generation === this.generation)
            this.set({
              stage,
              vlm: {
                busy: true,
                progress: detail ?? { stage },
                result: null,
                localCenter: local.prediction.center,
                error: null,
              },
            });
        };
        let response;
        try {
          response = await this.vlmBridge.request(
            { type: "local-vlm", bitmap, model, device, faces },
            progress,
          );
        } catch (error) {
          if (
            device !== "auto" ||
            this.state.vlm?.progress.device !== "webgpu" ||
            generation !== this.generation
          )
            throw error;
          this.diagnostics.error(error);
          this.vlmBridge.dispose();
          progress("WebGPU ინფერენსი ვერ შესრულდა; WASM-ზე გადართვა…", {
            stage: "WASM-ზე გადართვა…",
            device: "wasm",
          });
          const retryBitmap = await decodeRaster(original.blob);
          if (generation !== this.generation) {
            retryBitmap.close();
            return;
          }
          response = await this.vlmBridge.request(
            {
              type: "local-vlm",
              bitmap: retryBitmap,
              model,
              device: "wasm",
              faces,
            },
            progress,
          );
          response.vlm?.limitations.push(
            "WebGPU ინფერენსი ამ მოწყობილობაზე ვერ შესრულდა; გამოყენებულია WASM.",
          );
        }
        if (!response.vlm)
          throw new Error("ადგილობრივმა VLM პროცესმა შედეგი არ დააბრუნა.");
        result = response.vlm;
        if (generation !== this.generation) return;
        const entries = Object.entries({ ...records, [key]: result }).slice(
          -12,
        );
        await chrome.storage.local.set({
          localVlmResults: Object.fromEntries(entries),
        });
      } else result = { ...result, cached: true };
      if (generation !== this.generation) return;
      const combined = combineLocalVlm(local, result, this.state.size);
      this.predictionAt = new Date().toISOString();
      this.publishPrediction(combined.prediction, {
        vlm: {
          busy: false,
          progress: { stage: "დასრულებულია", device: result.device },
          result,
          localCenter: local.prediction.center,
          error: null,
        },
        stage: combined.note,
        quality: "უფასო ადგილობრივი AI · ექსპერიმენტული · დაბალი სანდოობა",
        duration: performance.now() - start,
      });
      this.diagnostics.log("Browser VLM completed", {
        model: result.model,
        device: result.device,
        coordinateAvailable: !!result.normalized,
        duration: result.duration,
      });
    } catch (error) {
      if (generation !== this.generation) return;
      this.failAnalysis(error, start);
      this.set({
        vlm: {
          busy: false,
          progress: { stage: "ტექნიკური შეცდომა" },
          result: null,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    } finally {
      if (generation === this.generation)
        this.set({
          busy: false,
          vlm: this.state.vlm ? { ...this.state.vlm, busy: false } : undefined,
        });
    }
  }
  async analyze(force: boolean) {
    if (this.state.busy) {
      this.set({ stage: "ანალიზი უკვე მიმდინარეობს…" });
      return;
    }
    if (!this.image?.isConnected || !this.image.complete) this.reconcile();
    if (this.state.busy) return;
    this.diagnostics.start();
    if (!this.image || !this.state.settings.enabled) {
      this.set({
        stage: !this.state.settings.enabled
          ? "გაფართოება გამორთულია."
          : "თამაშის ჩატვირთული ფოტო ვერ მოიძებნა. დაელოდეთ ფოტოს და სცადეთ ხელახლა.",
        result: {
          status: "insufficient_data",
          x: null,
          y: null,
          method: "none",
          detectedPlayers: 0,
          detectedFaces: 0,
          validGazes: 0,
          validHeadPoses: 0,
          reliability: "unknown",
          processingTime: 0,
          message: "ფოტო მიუწვდომელია",
          diagnostics: ["No active loaded game photograph."],
        },
      });
      this.diagnostics.log("Analysis completed", this.state.result);
      return;
    }
    // Reconcile may itself start automatic analysis after a late image load.
    if (this.state.busy) return;
    const generation = this.generation,
      source = this.image.currentSrc || this.image.src,
      start = performance.now();
    this.suppressed = false;
    this.dirty = false;
    this.diagnostics.log("Image found");
    this.diagnostics.log("Image dimensions", this.state.size);
    this.set({
      busy: true,
      stage: "ორიგინალი ფოტოს წაკითხვა…",
      predictionStale: !!this.state.center,
    });
    try {
      let original = this.blobCache.get(source);
      if (!original) {
        original = await withTimeout(
          raster(this.image),
          20000,
          "ორიგინალი ფოტოს წაკითხვის დრო ამოიწურა.",
        );
        if (generation !== this.generation) return;
        this.blobCache.set(source, original);
        if (this.blobCache.size > 8)
          this.blobCache.delete(this.blobCache.keys().next().value!);
      }
      if (generation !== this.generation) return;
      this.hash = original.hash;
      this.spatialProfile = (
        await chrome.runtime
          .sendMessage({ type: "SPATIAL_PROFILE", hash: original.hash })
          .catch(() => null)
      )?.profile;
      if (generation !== this.generation) return;
      const cached = this.cache.get(original.hash);
      let result: AnalysisResult;
      const progress = (stage: string) => {
        if (generation === this.generation) {
          this.diagnostics.log(
            stage === "მოდელები მზადაა"
              ? "Model initialized"
              : "Analysis progress",
            { stage },
          );
          this.set({ stage, modelStatus: stage });
        }
      };
      if (cached && !force) {
        result = requireAnalysisResult(
          (
            await this.bridge.request(
              {
                type: "automatic",
                players: cached.detected,
                forensics: cached.prediction.spatial?.forensics,
                calibration: this.spatialProfile,
                size: this.state.size,
                samples: this.state.settings.samples,
                robust: this.state.settings.robust,
              },
              progress,
            )
          ).result,
        );
      } else {
        const bitmap = await decodeRaster(original.blob);
        if (generation !== this.generation) {
          bitmap.close();
          return;
        }
        if (
          bitmap.width !== this.state.size.width ||
          bitmap.height !== this.state.size.height
        ) {
          bitmap.close();
          throw new Error("ორიგინალი ზომა ხილულ ფოტოს არ ემთხვევა.");
        }
        this.diagnostics.log("Image decoded", {
          width: bitmap.width,
          height: bitmap.height,
        });
        result = requireAnalysisResult(
          (
            await this.bridge.request(
              {
                type: "analyze",
                calibration: this.spatialProfile,
                bitmap,
                samples: this.state.settings.samples,
                robust: this.state.settings.robust,
              },
              progress,
            )
          ).result,
        );
      }
      if (generation !== this.generation) return;
      this.diagnostics.log("Face detection results", {
        players: result.players.length,
        faces: result.players.filter((p) => p.faceBox).length,
      });
      this.diagnostics.log("Body detection results", {
        players: result.players.filter((p) =>
          p.landmarks?.some((l) => l.name.startsWith("shoulder")),
        ).length,
      });
      this.diagnostics.log("Eye landmark detection", {
        eyes: result.players.flatMap((p) => p.eyes ?? []).length,
      });
      this.diagnostics.log("Eye gaze results", {
        valid: result.players.filter((p) => p.gazeValid).length,
        usableIrisMeasurements: result.players
          .flatMap((p) => p.eyes ?? [])
          .filter((e) => e.usable).length,
      });
      this.diagnostics.log("Head pose results", {
        valid: result.players.filter((p) => p.poseDirection).length,
      });
      result = await this.withGazeService(
        original.blob,
        result,
        generation,
        cached,
      );
      if (generation !== this.generation) return;
      result.prediction = describePrediction(
        result.prediction,
        result.players,
        this.state.size,
        result.prediction.result?.method ??
          (result.source === "model" ? "heatmap" : "none"),
        performance.now() - start,
        [
          ...(result.prediction.result?.diagnostics ?? []),
          ...(result.serviceNote ? [result.serviceNote] : []),
        ],
      );
      this.automaticPlayers = new Map(
        result.players.map((p) => [p.id, { ...p }]),
      );
      this.cache.set(original.hash, result);
      if (this.cache.size > 8)
        this.cache.delete(this.cache.keys().next().value!);
      this.predictionAt = new Date().toISOString();
      this.diagnostics.log("Valid directions", {
        used: result.prediction.used.length,
      });
      this.diagnostics.log("Calculation method", {
        method: result.prediction.result?.method,
      });
      this.diagnostics.log("Prediction result", result.prediction.result);
      this.diagnostics.log("Original coordinates", result.prediction.center);
      this.publishPrediction(result.prediction, {
        playersData: result.players,
        players: result.detected.length,
        modelStatus:
          cached && !force
            ? "ქეშირებული ანალიზი მზადაა"
            : "ლოკალური მოდელები მზადაა",
        duration: performance.now() - start,
        quality:
          result.prediction.result?.status === "approximate"
            ? "მიახლოებითი · დაბალი სანდოობა · არაკალიბრირებული"
            : result.prediction.center
              ? "გეომეტრიული შეფასება · არაკალიბრირებული"
              : "მონაცემები არასაკმარისია",
        stage:
          result.prediction.result?.message +
          (result.serviceNote ? ` ${result.serviceNote}` : ""),
      });
      this.checkReveal();
    } catch (error) {
      if (generation !== this.generation) return;
      this.failAnalysis(error, start);
    } finally {
      if (generation === this.generation) {
        this.set({ busy: false, duration: performance.now() - start });
        this.diagnostics.log("Analysis completed", {
          status: this.state.result?.status,
          duration: performance.now() - start,
        });
      }
    }
  }
  private cancelAnalysis() {
    if (this.state.vlm?.busy)
      this.state = {
        ...this.state,
        vlm: {
          ...this.state.vlm,
          busy: false,
          error: "ადგილობრივი AI ანალიზი გაუქმდა.",
        },
      };
    this.bridge.cancel();
    this.vlmBridge.cancel();
    if (this.gazeRequest) {
      void chrome.runtime
        .sendMessage({ type: "GAZE_CANCEL", id: this.gazeRequest })
        .catch(() => {});
      this.gazeRequest = null;
    }
  }
  private async withGazeService(
    blob: Blob,
    base: AnalysisResult,
    generation: number,
    cached?: AnalysisResult,
  ): Promise<AnalysisResult> {
    if (!this.state.settings.localGaze)
      return {
        ...base,
        players: base.players.map((p) => ({ ...p, modelAttention: undefined })),
        detected: base.detected.map((p) => ({
          ...p,
          modelAttention: undefined,
        })),
      };
    const heads = headRequests(base.players, this.state.size);
    if (!heads.length)
      return {
        ...base,
        serviceNote: "Gaze-LLE-სთვის თავის ვალიდური არე ვერ გამოვლინდა",
      };
    const cachedMaps = cached?.players
      .filter((p) => p.modelAttention)
      .map((p) => ({ id: p.id, ...p.modelAttention! }));
    if (
      cachedMaps?.length === heads.length &&
      heads.every((h) => cachedMaps.some((m) => m.id === h.id))
    )
      return fuseGazeMaps(base, cachedMaps, this.state.size);
    const id = crypto.randomUUID();
    this.gazeRequest = id;
    this.set({ stage: "Gaze-LLE · სცენისა და თავების ყურადღების ანალიზი…" });
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      if (generation !== this.generation) return base;
      const response = await withTimeout(
        chrome.runtime.sendMessage({
          type: "GAZE",
          id,
          image: btoa(binary),
          heads,
        }),
        45000,
        "Gaze-LLE სერვისის დრო ამოიწურა.",
        () => {
          void chrome.runtime
            .sendMessage({ type: "GAZE_CANCEL", id })
            .catch(() => {});
        },
      );
      if (generation !== this.generation) return base;
      if (!response?.ok)
        throw new Error(response?.error ?? "Gaze-LLE სერვისი მიუწვდომელია");
      const maps = validateMaps(
        response.data,
        heads.map((h) => h.id),
      );
      return fuseGazeMaps(base, maps, this.state.size);
    } catch (error) {
      this.diagnostics.error(error);
      return {
        ...base,
        serviceNote:
          error instanceof Error
            ? error.message
            : "Gaze-LLE სერვისი მიუწვდომელია",
      };
    } finally {
      if (this.gazeRequest === id) this.gazeRequest = null;
    }
  }
  private async recoverRegion(a: Point, b: Point) {
    if (!this.image) return;
    const region = {
      x: Math.floor(Math.min(a.x, b.x)),
      y: Math.floor(Math.min(a.y, b.y)),
      width: Math.ceil(Math.abs(a.x - b.x)),
      height: Math.ceil(Math.abs(a.y - b.y)),
    };
    if (region.width < 8 || region.height < 8) {
      this.set({ stage: "არჩეული არე ძალიან მცირეა." });
      return;
    }
    const generation = this.generation,
      start = performance.now();
    this.set({ busy: true, stage: "არჩეული სახის ლოკალური ანალიზი…" });
    try {
      const original = await withTimeout(
        raster(this.image),
        20000,
        "ფოტოს წაკითხვის დრო ამოიწურა.",
      );
      if (generation !== this.generation) return;
      const bitmap = await decodeRaster(original.blob);
      if (generation !== this.generation) {
        bitmap.close();
        return;
      }
      const response = await this.bridge.request({
        type: "recover",
        bitmap,
        region,
        players: this.state.playersData,
        samples: this.state.settings.samples,
        robust: this.state.settings.robust,
      });
      if (generation !== this.generation) return;
      let result = requireAnalysisResult(response.result);
      result = await this.withGazeService(original.blob, result, generation);
      if (generation !== this.generation) return;
      this.automaticPlayers = new Map(
        result.players.map((p) => [p.id, { ...p }]),
      );
      this.hash = original.hash;
      this.spatialProfile = (
        await chrome.runtime
          .sendMessage({ type: "SPATIAL_PROFILE", hash: original.hash })
          .catch(() => null)
      )?.profile;
      if (generation !== this.generation) return;
      this.dirty = true;
      this.predictionAt = new Date().toISOString();
      result.prediction = describePrediction(
        result.prediction,
        result.players,
        this.state.size,
        result.prediction.result?.method ?? "none",
        performance.now() - start,
        result.prediction.result?.diagnostics,
      );
      this.publishPrediction(result.prediction, {
        playersData: result.players,
        players: result.players.length,
        busy: false,
        duration: performance.now() - start,
        quality: "სახის არე ხელით არჩეულია · არაკალიბრირებული",
        stage:
          result.serviceNote ??
          (result.source === "head"
            ? (result.prediction.result?.message ??
              "თავის მიმართულების მიახლოებითი შეფასება")
            : result.prediction.center
              ? "შესაძლო ცენტრი გამოთვლილია"
              : reasons[result.prediction.reason ?? "few"]),
      });
      this.checkReveal();
    } catch (error) {
      if (generation === this.generation) this.failAnalysis(error, start);
    } finally {
      if (generation === this.generation) this.set({ busy: false });
    }
  }
  private edit(players: Player[], checkpoint = true) {
    if (checkpoint)
      this.history = [...this.history.slice(-49), this.state.playersData];
    if (this.state.busy) {
      this.generation++;
      this.cancelAnalysis();
      this.set({ busy: false });
    }
    this.dirty = true;
    this.set({ playersData: players, players: players.length });
    this.calculate();
  }
  private calculate() {
    if (!this.image || !this.state.settings.enabled) return;
    const version = ++this.version,
      generation = this.generation,
      settings = this.state.settings;
    if (this.timer) clearTimeout(this.timer);
    const start = performance.now();
    const apply = (result: AnalysisResult) => {
      const maps = this.state.playersData.flatMap((p) =>
        p.enabled && p.modelAttention
          ? [{ id: p.id, ...p.modelAttention }]
          : [],
      );
      if (settings.localGaze && maps.length)
        result = fuseGazeMaps(result, maps, this.state.size);
      this.predictionAt = new Date().toISOString();
      this.publishPrediction(result.prediction, {
        quality:
          result.prediction.result?.status === "approximate"
            ? "მიახლოებითი · დაბალი სანდოობა"
            : "მიმართულებების გეომეტრიული შეფასება",
      });
      this.diagnostics.log("Prediction result", result.prediction.result);
    };
    if (
      this.state.playersData.some((p) => p.source === "manual" && p.enabled) ||
      !this.state.playersData.length
    )
      apply(
        automaticPrediction(
          this.state.playersData,
          this.state.size,
          100,
          settings.robust,
          this.state.prediction?.spatial?.forensics,
          this.spatialProfile,
        ),
      );
    if (!this.state.playersData.length) return;
    this.timer = setTimeout(() => {
      void this.bridge
        .request({
          type: "automatic",
          players: this.state.playersData,
          forensics: this.state.prediction?.spatial?.forensics,
          calibration: this.spatialProfile,
          size: this.state.size,
          samples: settings.samples,
          robust: settings.robust,
        })
        .then((response) => {
          if (version === this.version && generation === this.generation)
            apply(requireAnalysisResult(response.result));
        })
        .catch((error) => {
          if (version === this.version && generation === this.generation) {
            this.failAnalysis(error, start);
          }
        });
    }, 120);
    this.diagnostics.log("Calculation method", {
      method: this.state.result?.method,
      duration: performance.now() - start,
    });
  }
  private clear() {
    this.generation++;
    this.version++;
    this.cancelAnalysis();
    if (this.timer) clearTimeout(this.timer);
    this.history = [...this.history.slice(-49), this.state.playersData];
    this.suppressed = true;
    this.validated = true;
    this.set({
      playersData: [],
      players: 0,
      center: null,
      prediction: null,
      pending: null,
      practice: null,
      busy: false,
      selectingFace: false,
      result: null,
      predictionStale: false,
      vlm: undefined,
      stage: "ხაზები და ნიშნულები გასუფთავებულია",
    });
  }
  private async toggleManual() {
    if (this.state.editing) {
      this.set({ editing: false, pending: null, selectingFace: false });
      return;
    }
    this.generation++;
    this.cancelAnalysis();
    this.set({ busy: false });
    if (this.state.settings.mode === "automatic")
      await updateSettings({
        mode: this.state.playersData.length ? "hybrid" : "manual",
      });
    this.set({ editing: true });
  }
  private isOwn(event: Event) {
    return event.composedPath().includes(this.host);
  }
  private point(event: MouseEvent) {
    if (!this.image || !this.frame) return null;
    const r = this.image.getBoundingClientRect(),
      clip = clippedRect(r, this.frame.getBoundingClientRect(), {
        width: innerWidth,
        height: innerHeight,
      }),
      screen = { x: event.clientX, y: event.clientY };
    return clip && within(screen, clip)
      ? viewportToImage(screen, r, this.state.size)
      : null;
  }
  private ignore(event: Event) {
    const control =
      event.target instanceof Element
        ? event.target.closest('button,input,select,a,[role="button"]')
        : null;
    // The photo's role=button aiming surface must still accept manual edits.
    return this.isOwn(event) || (!!control && !control.contains(this.image));
  }
  private pointerDown = (event: PointerEvent) => {
    if (
      !this.state.editing ||
      !this.state.settings.enabled ||
      event.button !== 0 ||
      this.ignore(event)
    )
      return;
    const p = this.point(event);
    if (!p || !inside(p, this.state.size)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (this.state.selectingFace) {
      if (!this.state.pending) this.set({ pending: p });
      else {
        const a = this.state.pending;
        this.set({ pending: null, selectingFace: false });
        void this.recoverRegion(a, p);
      }
      return;
    }
    if (this.state.pending) {
      if (distance(this.state.pending, p) > 1) {
        const player: Player = {
          id: crypto.randomUUID(),
          name: `მოთამაშე ${this.state.playersData.length + 1}`,
          color: palette[this.state.playersData.length % palette.length],
          origin: this.state.pending,
          target: p,
          enabled: true,
          weight: 1,
          uncertainty: 8,
          source: "manual",
        };
        this.set({ pending: null, selected: player.id });
        this.edit([...this.state.playersData, player]);
      }
      return;
    }
    const screen = { x: event.clientX, y: event.clientY },
      r = this.image!.getBoundingClientRect();
    for (const player of [...this.state.playersData].reverse()) {
      for (const key of ["origin", "target"] as const)
        if (
          distance(imageToViewport(player[key], r, this.state.size), screen) < 9
        ) {
          this.history = [...this.history.slice(-49), this.state.playersData];
          this.drag = { id: player.id, key };
          this.set({ selected: player.id });
          return;
        }
      if (
        this.state.settings.showLandmarks &&
        this.state.selected === player.id
      ) {
        const index =
          player.landmarks?.findIndex(
            (l) => distance(imageToViewport(l, r, this.state.size), screen) < 7,
          ) ?? -1;
        if (index >= 0) {
          this.history = [...this.history.slice(-49), this.state.playersData];
          this.drag = { id: player.id, key: "landmark", index };
          return;
        }
      }
    }
    this.set({ pending: p });
  };
  private pointerMove = (event: PointerEvent) => {
    if (!this.state.editing || !this.image || this.ignore(event)) return;
    const p = viewportToImage(
      { x: event.clientX, y: event.clientY },
      this.image.getBoundingClientRect(),
      this.state.size,
    );
    this.cursor = p;
    this.renderer.invalidate();
    if (!this.drag) return;
    if (!event.buttons) {
      this.drag = null;
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const point = {
        x: Math.max(0, Math.min(this.state.size.width - 1e-6, p.x)),
        y: Math.max(0, Math.min(this.state.size.height - 1e-6, p.y)),
      },
      drag = this.drag;
    this.edit(
      this.state.playersData.map((player) => {
        if (player.id !== drag.id) return player;
        if (drag.key === "landmark") {
          const landmarks = player.landmarks!.map((l, i) =>
            i === drag.index ? { ...l, ...point } : l,
          );
          if (
            [
              "eye-left-outer",
              "eye-left-inner",
              "eye-right-inner",
              "eye-right-outer",
              "nose",
            ].every((name) => landmarks.some((l) => l.name === name))
          ) {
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
              source: "manual",
              landmarks,
            };
          }
          return { ...player, source: "manual", landmarks };
        }
        return {
          ...player,
          [drag.key]: point,
          source: "manual",
          enabled: drag.key === "target" ? true : player.enabled,
          directionDisabled:
            drag.key === "target" ? false : player.directionDisabled,
          quality: "ხელით შესწორებული მიმართულება",
        };
      }),
      false,
    );
  };
  private pointerUp = (event: PointerEvent) => {
    if (this.drag) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.drag = null;
    }
  };
  private blockClick = (event: MouseEvent) => {
    if (
      this.state.editing &&
      this.state.settings.enabled &&
      !this.ignore(event) &&
      this.point(event)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  private keyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.state.editing) {
      this.set({ editing: false, pending: null, selectingFace: false });
      this.drag = null;
      event.stopImmediatePropagation();
    }
    if ((event.target as HTMLElement)?.matches("input,select,textarea")) return;
    if (
      this.state.editing &&
      (event.ctrlKey || event.metaKey) &&
      event.key === "z"
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.actions.undo();
    }
  };
  private blur = () => {
    this.drag = null;
  };
  private checkReveal() {
    if (!this.frame || !this.image) return;
    if (this.reveal && !this.revealedAt && visible(this.reveal)) {
      this.revealedAt = new Date().toISOString();
      const actual = actualCenter(
        this.reveal,
        this.state.size.width,
        this.state.size.height,
      );
      const hash = this.hash,
        revealedAt = this.revealedAt;
      if (actual && hash) {
        void this.blindWrite
          .catch(() => {})
          .then(() =>
            chrome.runtime.sendMessage({
              type: "SPATIAL_REVEAL",
              hash,
              actual,
              revealedAt,
            }),
          )
          .then((response) => {
            if (!response?.ok)
              this.diagnostics.log("Spatial feedback unavailable", {
                reason: "No stored blind snapshot",
              });
          })
          .catch((error) => this.diagnostics.error(error));
      }

      if (
        this.state.prediction?.center &&
        this.predictionAt &&
        this.predictionAt <= this.revealedAt
      )
        this.frozen = {
          center: { ...this.state.prediction.center },
          time: this.predictionAt,
          mode: this.dirty
            ? this.state.settings.mode === "manual"
              ? "manual"
              : "hybrid"
            : "automatic",
          quality: this.state.prediction.reliability,
          players: this.state.players,
        };
      if (!this.frozen)
        this.set({
          validationNote: "გამჟღავნებამდე ვალიდური პროგნოზი არ არსებობდა.",
        });
    }
    if (
      this.state.settings.validatePractice &&
      this.revealedAt &&
      !this.validated &&
      !this.validating
    ) {
      if (!this.frozen) {
        this.validated = true;
        return;
      }
      void this.validate();
    }
  }
  private async validate() {
    const frozen = this.frozen,
      element = this.reveal,
      image = this.image;
    if (!frozen || !element || !image || !this.revealedAt) return;
    this.validating = true;
    const generation = this.generation;
    try {
      const actual = actualCenter(
        element,
        this.state.size.width,
        this.state.size.height,
      );
      if (!actual) return;
      if (!this.hash) this.hash = (await raster(image)).hash;
      if (generation !== this.generation) return;
      const result: PracticeResult = {
        id: this.hash + ":" + frozen.time,
        imageHash: this.hash,
        source:
          new URL(image.currentSrc || image.src, location.href).pathname
            .split("/")
            .pop() ?? "",
        size: { ...this.state.size },
        predicted: frozen.center,
        actual,
        ...errorMetrics(frozen.center, actual, this.state.size),
        predictedAt: frozen.time,
        revealedAt: this.revealedAt,
        date: new Date().toISOString(),
        method: frozen.mode,
        reliability: frozen.quality,
        players: frozen.players,
      };
      const response = await chrome.runtime.sendMessage({
        type: "PRACTICE",
        record: result,
      });
      if (generation !== this.generation) return;
      this.validated = true;
      this.set({
        practice: result,
        validationNote: response?.ok
          ? "შედარება შენახულია ადგილობრივად."
          : "შედარება გამოითვალა, მაგრამ ვერ შეინახა.",
      });
    } catch {
      if (generation === this.generation)
        this.set({
          validationNote: "შედარება ვერ შესრულდა; ორიგინალი ფოტო მიუწვდომელია.",
        });
      this.validated = true;
    } finally {
      this.validating = false;
    }
  }
  dispose() {
    this.disposed = true;
    this.cancelAnalysis();
    this.bridge.dispose();
    this.vlmBridge.dispose();
    this.renderer.dispose();
    this.observer?.disconnect();
    this.resize?.disconnect();
    this.unsettings?.();
    cancelAnimationFrame(this.animation);
    cancelAnimationFrame(this.reconcileFrame);
    if (this.timer) clearTimeout(this.timer);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("scroll", this.onResize, true);
    window.visualViewport?.removeEventListener("resize", this.onResize);
    window.visualViewport?.removeEventListener("scroll", this.onResize);
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    document.removeEventListener("load", this.onLoad, true);
    window.removeEventListener("popstate", this.onNavigate);
    window.removeEventListener("hashchange", this.onNavigate);
    window.removeEventListener("pointerdown", this.pointerDown, true);
    window.removeEventListener("pointermove", this.pointerMove, true);
    window.removeEventListener("pointerup", this.pointerUp, true);
    window.removeEventListener("click", this.blockClick, true);
    window.removeEventListener("keydown", this.keyDown, true);
    window.removeEventListener("blur", this.blur);
    chrome.runtime.onMessage.removeListener(this.onMessage);
  }
}
