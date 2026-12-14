import { DEFAULT_SETTINGS, sanitizeSettings } from "~/utils/settings";
import { isSiteUrl, rasterUrl } from "~/utils/security";
import type { PracticeResult } from "~/types";
const tokens = new Map<string, { tab: number; time: number }>();
let writes = Promise.resolve();
chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local
    .get("settings")
    .then(({ settings }) =>
      chrome.storage.local.set({ settings: sanitizeSettings(settings) }),
    );
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const handle = async () => {
    if (
      message?.type === "TOKEN" &&
      sender.tab?.id !== undefined &&
      isSiteUrl(sender.url)
    ) {
      const now = Date.now();
      for (const [key, v] of tokens)
        if (now - v.time > 30000) tokens.delete(key);
      const token = crypto.randomUUID();
      tokens.set(token, { tab: sender.tab.id, time: now });
      return { token };
    }
    if (
      message?.type === "CONSUME_TOKEN" &&
      sender.url?.startsWith(chrome.runtime.getURL("src/analysis/runner.html"))
    ) {
      const item = tokens.get(message.token);
      tokens.delete(message.token);
      return {
        ok:
          !!item &&
          Date.now() - item.time < 30000 &&
          (sender.tab?.id === undefined || sender.tab.id === item.tab),
      };
    }
    if (message?.type === "RASTER" && isSiteUrl(sender.url)) {
      const url = rasterUrl(message.url);
      if (!url) throw new Error("ორიგინალი ფაილის მისამართი მიუწვდომელია.");
      const response = await fetch(url, {
        credentials: "omit",
        cache: "force-cache",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok || !response.body)
        throw new Error("ორიგინალი ფოტო ვერ ჩაიტვირთა.");
      const limit = 8 * 1024 * 1024;
      if (Number(response.headers.get("content-length")) > limit)
        throw new Error("ფოტო აღემატება 8 მბ-ს.");
      const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > limit) throw new Error("ფოტო აღემატება 8 მბ-ს.");
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return {
        ok: true,
        bytes: Array.from(bytes),
        mime:
          response.headers.get("content-type")?.split(";")[0] ?? "image/webp",
      };
    }
    if (message?.type === "SETTINGS") {
      let result;
      writes = writes
        .catch(() => {})
        .then(async () => {
          const old = (await chrome.storage.local.get("settings")).settings;
          result = sanitizeSettings({
            ...sanitizeSettings(old),
            ...message.patch,
          });
          await chrome.storage.local.set({ settings: result });
        });
      await writes;
      return { ok: true, settings: result };
    }
    if (message?.type === "RESET_SETTINGS") {
      await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
      return { ok: true };
    }
    if (message?.type === "PRACTICE") {
      if (!isSiteUrl(sender.url)) return { ok: false };
      const record = message.record as PracticeResult;
      if (
        !record ||
        typeof record.id !== "string" ||
        record.id.length > 150 ||
        !Number.isFinite(record.error) ||
        record.error < 0 ||
        !record.predictedAt ||
        !record.revealedAt ||
        record.predictedAt > record.revealedAt
      )
        throw new Error("შედარება ბრმა ვალიდაციას არ აკმაყოფილებს.");
      writes = writes
        .catch(() => {})
        .then(async () => {
          const saved = await chrome.storage.local.get("practice");
          const rows = Array.isArray(saved.practice)
            ? (saved.practice as PracticeResult[])
            : [];
          if (!rows.some((r) => r.id === record.id))
            await chrome.storage.local.set({
              practice: [record, ...rows].slice(0, 500),
            });
        });
      await writes;
      return { ok: true };
    }
    if (message?.type === "PRACTICE_LIST") {
      return {
        ok: true,
        records: (await chrome.storage.local.get("practice")).practice ?? [],
      };
    }
    if (message?.type === "ACTIVE_STATUS") {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id === undefined || !isSiteUrl(tab.url)) return { ok: false };
      try {
        return await chrome.tabs.sendMessage(tab.id, { type: "STATUS" });
      } catch {
        return { ok: false };
      }
    }
    return { ok: false };
  };
  void handle()
    .then(sendResponse)
    .catch(() =>
      sendResponse({
        ok: false,
        error: "მოქმედება ვერ შესრულდა. გამოიყენეთ ხელით კორექცია.",
      }),
    );
  return true;
});
