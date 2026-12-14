"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/stores/useApp";
import { records } from "@/lib/storage";
import { bias } from "@/lib/calibration";
import { inside } from "@/lib/geometry";
import type { PracticeRecord } from "@/types";
export function useResult() {
  const prediction = useApp((s) => s.prediction),
    enabled = useApp((s) => s.settings.biasCorrection),
    size = useApp((s) => s.size);
  const [history, setHistory] = useState<PracticeRecord[]>([]);
  useEffect(() => {
    const load = () => {
      records()
        .then(setHistory)
        .catch(() => {});
    };
    load();
    window.addEventListener("history-updated", load);
    return () => window.removeEventListener("history-updated", load);
  }, []);
  const correction = enabled ? bias(history, size) : { x: 0, y: 0 };
  const raw = prediction?.center;
  const candidate = raw
    ? { x: raw.x - correction.x, y: raw.y - correction.y }
    : null;
  return {
    center: candidate && inside(candidate, size) ? candidate : null,
    correction,
    raw,
    history,
    outside: !!candidate && !inside(candidate, size),
  };
}
