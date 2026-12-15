import type { Settings } from "~/types";
export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  debug: false,
  localGaze: false,
  originalService: false,
  automatic: true,
  showPanel: true,
  showCenter: true,
  showTarget: true,
  showRays: false,
  showLandmarks: false,
  showBody: false,
  showHeatmap: false,
  showUncertainty: false,
  validatePractice: false,
  mode: "automatic",
  samples: 5000,
  robust: true,
  dotSize: 4,
  crosshairSize: 48,
  ringSize: 32,
  lineWidth: 2,
  markerColor: "#ff0000",
  outlineColor: "#ffffff",
  heatOpacity: 0.55,
  collapsed: false,
  panelX: null,
  panelY: null,
};
const bounded = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.max(min, Math.min(max, v))
    : fallback;
export function sanitizeSettings(raw: unknown): Settings {
  const data =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const next = { ...DEFAULT_SETTINGS };
  for (const key of [
    "enabled",
    "debug",
    "localGaze",
    "originalService",
    "automatic",
    "showPanel",
    "showCenter",
    "showTarget",
    "showRays",
    "showLandmarks",
    "showBody",
    "showHeatmap",
    "showUncertainty",
    "validatePractice",
    "robust",
    "collapsed",
  ] as const)
    if (typeof data[key] === "boolean") next[key] = data[key];
  if (["automatic", "hybrid", "manual"].includes(String(data.mode)))
    next.mode = data.mode as Settings["mode"];
  for (const [key, min, max] of [
    ["samples", 100, 50000],
    ["dotSize", 1, 16],
    ["crosshairSize", 8, 80],
    ["ringSize", 4, 100],
    ["lineWidth", 0.5, 4],
    ["heatOpacity", 0, 1],
  ] as const)
    next[key] = bounded(data[key], next[key], min, max);
  for (const key of ["markerColor", "outlineColor"] as const)
    if (typeof data[key] === "string" && /^#[0-9a-f]{6}$/i.test(data[key]))
      next[key] = data[key];
  if (data.showTarget === undefined && data.crosshairSize === 24 && data.ringSize === 18 && data.lineWidth === 1 && data.markerColor === "#ff334f") {
    next.crosshairSize = 48; next.ringSize = 32; next.lineWidth = 2; next.markerColor = "#ff0000";
  }
  next.panelX =
    data.panelX === null
      ? null
      : typeof data.panelX === "number" && Number.isFinite(data.panelX)
        ? Math.max(0, data.panelX)
        : null;
  next.panelY =
    data.panelY === null
      ? null
      : typeof data.panelY === "number" && Number.isFinite(data.panelY)
        ? Math.max(0, data.panelY)
        : null;
  return next;
}
export async function readSettings(): Promise<Settings> {
  return sanitizeSettings(
    (await chrome.storage.local.get("settings")).settings,
  );
}
export async function updateSettings(patch: Partial<Settings>) {
  const response = await chrome.runtime.sendMessage({
    type: "SETTINGS",
    patch,
  });
  if (!response?.ok) throw new Error("პარამეტრები ვერ შეინახა.");
  return sanitizeSettings(response.settings);
}
export function onSettings(listener: (settings: Settings) => void) {
  const change = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    if (area === "local" && changes.settings)
      listener(sanitizeSettings(changes.settings.newValue));
  };
  chrome.storage.onChanged.addListener(change);
  return () => chrome.storage.onChanged.removeListener(change);
}
