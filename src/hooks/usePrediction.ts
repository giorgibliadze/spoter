"use client";
import { useEffect, useRef } from "react";
import { useApp } from "@/stores/useApp";
import { solve } from "@/lib/prediction";
export function usePrediction() {
  const worker = useRef<Worker | null>(null);
  const version = useRef(0);
  const players = useApp((s) => s.players),
    size = useApp((s) => s.size),
    samples = useApp((s) => s.settings.samples),
    robust = useApp((s) => s.settings.robust);
  useEffect(() => {
    try {
      worker.current = new Worker(
        new URL("../workers/prediction.worker.ts", import.meta.url),
      );
      worker.current.onerror = () =>
        useApp.getState().set({ status: "გამოთვლა ვერ შესრულდა", busy: false });
    } catch {
      useApp.getState().set({ status: "ბრაუზერი მუშა პროცესს ვერ უშვებს" });
    }
    return () => worker.current?.terminate();
  }, []);
  useEffect(() => {
    const id = ++version.current;
    const timer = setTimeout(() => {
      if (!size.width) return;
      if (players.filter((p) => p.enabled && p.weight > 0).length < 2) {
        useApp
          .getState()
          .set({ prediction: solve(players, size, robust), busy: false });
        return;
      }
      if (!worker.current) return;
      useApp.getState().set({ busy: true, status: "გადაკვეთის გამოთვლა…" });
      worker.current.onmessage = (e) => {
        if (e.data.id !== version.current) return;
        useApp.getState().set({
          prediction: e.data.result ?? null,
          busy: false,
          status: e.data.error
            ? "გამოთვლა ვერ შესრულდა"
            : "გამოთვლა დასრულებულია",
        });
      };
      worker.current.postMessage({ id, players, size, samples, robust });
    }, 120);
    return () => clearTimeout(timer);
  }, [players, size, samples, robust]);
}
