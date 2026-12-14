"use client";
import { create } from "zustand";
import type { Player, Prediction, Settings, Size } from "@/types";
import type { ReferenceSnapshot } from "@/lib/image-processing/reference";
type State = {
  image: HTMLImageElement | null;
  imageName: string;
  reference: ReferenceSnapshot | null;
  size: Size;
  players: Player[];
  past: Player[][];
  future: Player[][];
  prediction: Prediction | null;
  selected: string | null;
  mode: "select" | "draw" | "pan";
  status: string;
  busy: boolean;
  settings: Settings;
  layers: {
    rays: boolean;
    heatmap: boolean;
    landmarks: boolean;
    prediction: boolean;
  };
  opacity: number;
  setImage: (
    image: HTMLImageElement,
    name: string,
    reference?: ReferenceSnapshot | null,
  ) => void;
  edit: (players: Player[], checkpoint?: boolean) => void;
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  set: (state: Partial<State>) => void;
  configure: (settings: Partial<Settings>) => void;
};
export const colors = [
  "#22d3ee",
  "#fb923c",
  "#c084fc",
  "#a78bfa",
  "#e879f9",
  "#818cf8",
];
export const useApp = create<State>((set, get) => ({
  image: null,
  imageName: "",
  reference: null,
  size: { width: 0, height: 0 },
  players: [],
  past: [],
  future: [],
  prediction: null,
  selected: null,
  mode: "draw",
  status: "ფოტოს მოლოდინში",
  busy: false,
  settings: {
    samples: 5000,
    robust: true,
    biasCorrection: false,
    diameter: 24,
    heatOpacity: 0.65,
    tolerance: 50,
  },
  layers: { rays: true, heatmap: true, landmarks: true, prediction: true },
  opacity: 1,
  setImage: (image, imageName, reference = null) =>
    set({
      image,
      imageName,
      reference,
      size: { width: image.naturalWidth, height: image.naturalHeight },
      players: [],
      past: [],
      future: [],
      prediction: null,
      selected: null,
      status: "ფოტო მზად არის",
    }),
  edit: (players, checkpoint = true) =>
    set((s) => ({
      players,
      past: checkpoint ? [...s.past.slice(-49), s.players] : s.past,
      future: [],
      prediction: null,
    })),
  checkpoint: () =>
    set((s) => ({ past: [...s.past.slice(-49), s.players], future: [] })),
  undo: () => {
    const s = get();
    if (s.past.length)
      set({
        players: s.past[s.past.length - 1],
        past: s.past.slice(0, -1),
        future: [s.players, ...s.future],
        prediction: null,
      });
  },
  redo: () => {
    const s = get();
    if (s.future.length)
      set({
        players: s.future[0],
        past: [...s.past, s.players],
        future: s.future.slice(1),
        prediction: null,
      });
  },
  set: (state) => set(state),
  configure: (settings) =>
    set((s) => ({ settings: { ...s.settings, ...settings } })),
}));
