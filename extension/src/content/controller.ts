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
import { activePhotograph, actualCenter, raster, visible } from "./photograph";
import { changeAngle, distance, inside } from "@/lib/geometry";
import { solve } from "@/lib/prediction";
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
  private bridge = new AnalysisBridge();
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
    this.renderer = new OverlayRenderer(canvas);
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
  private set(patch: Partial<UiState>) {
    this.state = { ...this.state, ...patch };
    this.renderer.invalidate();
    this.notify(this.state, this.anchor);
    this.startFrame();
  }
  async start() {
    this.state.settings = await readSettings();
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
      selectingFace: false,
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
  async analyze(force: boolean) {
    if (!this.image || !this.state.settings.enabled || this.state.busy) return;
    const generation = this.generation,
      source = this.image.currentSrc || this.image.src,
      start = performance.now();
    this.suppressed = false;
    this.dirty = false;
    this.set({ busy: true, stage: "ორიგინალი ფოტოს წაკითხვა…" });
    try {
      let original = this.blobCache.get(source);
      if (!original) {
        original = await raster(this.image);
        this.blobCache.set(source, original);
        if (this.blobCache.size > 8)
          this.blobCache.delete(this.blobCache.keys().next().value!);
      }
      if (generation !== this.generation) return;
      this.hash = original.hash;
      const cached = this.cache.get(original.hash);
      let result: AnalysisResult;
      if (cached && !force) {
        const response = await this.bridge.request(
          {
            type: "automatic",
            players: cached.detected,
            size: this.state.size,
            samples: this.state.settings.samples,
            robust: this.state.settings.robust,
          },
          (stage) => {
            if (generation === this.generation) this.set({ stage });
          },
        );
        result = response.result!;
      } else {
        const bitmap = await createImageBitmap(original.blob);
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
        const response = await this.bridge.request(
          {
            type: "analyze",
            bitmap,
            samples: this.state.settings.samples,
            robust: this.state.settings.robust,
          },
          (stage) => {
            if (generation === this.generation)
              this.set({ stage, modelStatus: stage });
          },
        );
        result = response.result!;
      }
      if (generation !== this.generation || !result) return;
      result = await this.withGazeService(
        original.blob,
        result,
        generation,
        cached,
      );
      if (generation !== this.generation) return;
      this.automaticPlayers = new Map(
        result.players.map((p) => [p.id, { ...p }]),
      );
      this.cache.set(original.hash, result);
      if (this.cache.size > 8)
        this.cache.delete(this.cache.keys().next().value!);
      this.predictionAt = new Date().toISOString();
      this.set({
        playersData: result.players,
        players: result.detected.length,
        prediction: result.prediction,
        center: result.prediction.center,
        busy: false,
        modelStatus:
          cached && !force
            ? "ქეშირებული ანალიზი მზადაა"
            : "ლოკალური მოდელები მზადაა",
        duration: performance.now() - start,
        quality:
          result.source === "model"
            ? "Gaze-LLE · სიზუსტე არაკალიბრირებულია"
            : result.source === "head"
              ? "თავის პოზა · დაბალი სანდოობა"
              : result.prediction.center
                ? {
                    low: "დაბალი · ევრისტიკული",
                    medium: "საშუალო · ევრისტიკული",
                    high: "მაღალი · ევრისტიკული",
                  }[result.prediction.reliability]
                : "მზერა არასანდოა — შეასწორეთ ხელით",
        stage:
          result.serviceNote ??
          (result.source === "head"
            ? "მხოლოდ თავის პოზა — ზუსტი ცენტრი არ დასტურდება. გამოიყენეთ Gaze-LLE ან ხელით კორექცია."
            : result.prediction.center
              ? "შესაძლო ცენტრი გამოთვლილია"
              : `${reasons[result.prediction.reason ?? "few"]} აღმოჩენილია ${result.detected.length} მოთამაშე; მზერა შეასწორეთ ხელით.`),
      });
      this.checkReveal();
    } catch (error) {
      if (generation !== this.generation) return;
      this.set({
        busy: false,
        modelStatus: "გამოიყენეთ ხელით კორექცია",
        stage:
          error instanceof Error && error.name !== "AbortError"
            ? /[\u10a0-\u10ff]/.test(error.message)
              ? error.message
              : "ფოტოს ანალიზი ვერ შესრულდა. გამოიყენეთ ხელით კორექცია."
            : "ანალიზი შეჩერებულია.",
      });
    }
  }
  private cancelAnalysis() {
    this.bridge.cancel();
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
      const response = await chrome.runtime.sendMessage({
        type: "GAZE",
        id,
        image: btoa(binary),
        heads,
      });
      if (generation !== this.generation) return base;
      if (!response?.ok)
        throw new Error(response?.error ?? "Gaze-LLE სერვისი მიუწვდომელია");
      const maps = validateMaps(
        response.data,
        heads.map((h) => h.id),
      );
      return fuseGazeMaps(base, maps, this.state.size);
    } catch (error) {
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
      const original = await raster(this.image);
      if (generation !== this.generation) return;
      const bitmap = await createImageBitmap(original.blob);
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
      let result = response.result!;
      result = await this.withGazeService(original.blob, result, generation);
      if (generation !== this.generation) return;
      this.automaticPlayers = new Map(
        result.players.map((p) => [p.id, { ...p }]),
      );
      this.hash = original.hash;
      this.dirty = true;
      this.predictionAt = new Date().toISOString();
      this.set({
        playersData: result.players,
        players: result.players.length,
        prediction: result.prediction,
        center: result.prediction.center,
        busy: false,
        duration: performance.now() - start,
        quality: "სახის არე ხელით არჩეულია · არაკალიბრირებული",
        stage:
          result.serviceNote ??
          (result.source === "head"
            ? "მხოლოდ თავის პოზა — ზუსტი ცენტრი არ დასტურდება"
            : result.prediction.center
              ? "შესაძლო ცენტრი გამოთვლილია"
              : reasons[result.prediction.reason ?? "few"]),
      });
      this.checkReveal();
    } catch (error) {
      if (generation === this.generation)
        this.set({
          busy: false,
          stage:
            error instanceof Error
              ? error.message
              : "სახის ანალიზი ვერ შესრულდა",
        });
    }
  }
  private edit(players: Player[], checkpoint = true) {
    if (checkpoint)
      this.history = [...this.history.slice(-49), this.state.playersData];
    this.dirty = true;
    this.set({ playersData: players, players: players.length });
    this.calculate();
  }
  private calculate() {
    if (!this.image || !this.state.settings.enabled) return;
    const version = ++this.version,
      generation = this.generation;
    const settings = this.state.settings;
    if (this.timer) clearTimeout(this.timer);
    if (
      this.state.playersData.length &&
      this.state.playersData.every((p) => p.source === "ai")
    ) {
      let result = automaticPrediction(
        this.state.playersData,
        this.state.size,
        settings.samples,
        settings.robust,
      );
      const maps = this.state.playersData.flatMap((p) =>
        p.enabled && p.modelAttention
          ? [{ id: p.id, ...p.modelAttention }]
          : [],
      );
      if (settings.localGaze && maps.length)
        result = fuseGazeMaps(result, maps, this.state.size);
      this.set({
        prediction: result.prediction,
        center: result.prediction.center,
        stage:
          result.serviceNote ??
          "მხოლოდ თავის პოზა — ზუსტი ცენტრი არ დასტურდება",
      });
      return;
    }
    if (this.state.playersData.length <= 30) {
      const prediction = solve(
        this.state.playersData,
        this.state.size,
        settings.robust,
      );
      this.predictionAt = new Date().toISOString();
      this.set({
        prediction,
        center: prediction.center,
        quality: "ხელით გეომეტრიული შეფასება",
        stage: prediction.center
          ? "მიმართულებები გადათვლილია"
          : reasons[prediction.reason ?? "few"],
      });
    }
    if (this.state.playersData.length < 2) return;
    this.timer = setTimeout(() => {
      void this.bridge
        .request({
          type: "predict",
          players: this.state.playersData,
          size: this.state.size,
          samples: settings.samples,
          robust: settings.robust,
        })
        .then((response) => {
          if (version !== this.version || generation !== this.generation)
            return;
          if (response.prediction) {
            this.predictionAt = new Date().toISOString();
            this.set({
              prediction: response.prediction,
              center: response.prediction.center,
            });
          }
        })
        .catch(() => {
          if (version === this.version && generation === this.generation)
            this.set({
              stage:
                "არეალი ვერ გამოითვალა; გეომეტრიული ცენტრი ხელმისაწვდომია.",
            });
        });
    }, 120);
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
    return (
      this.isOwn(event) ||
      (event.target instanceof Element &&
        !!event.target.closest('button,input,select,a,[role="button"]'))
    );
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
