import {
  saveBlind,
  recordReveal,
  calibrationFor,
  listFeedback,
  feedbackSummary,
} from "~/prediction/spatial/store";
import { DEFAULT_SETTINGS, sanitizeSettings } from "~/utils/settings";
import { isSiteUrl, rasterUrl } from "~/utils/security";
import type { PracticeResult } from "~/types";
const tokens = new Map<string, { tab: number; time: number }>();
let writes = Promise.resolve();
const gazeRequests = new Map<string, AbortController>();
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
    if (message?.type === "GAZE_CANCEL" && isSiteUrl(sender.url)) {
      const key = String(sender.tab?.id) + ":" + message.id;
      gazeRequests.get(key)?.abort();
      gazeRequests.delete(key);
      return { ok: true };
    }
    if (message?.type === "GAZE" && isSiteUrl(sender.url)) {
      const settings = sanitizeSettings(
        (await chrome.storage.local.get("settings")).settings,
      );
      if (
        !settings.localGaze ||
        !(await chrome.permissions.contains({
          origins: ["http://127.0.0.1/*"],
        }))
      )
        throw new Error(
          "ლოკალური სერვისი გამორთულია ან წვდომა არ არის გაცემული.",
        );
      if (
        typeof message.image !== "string" ||
        message.image.length > 11200000 ||
        !Array.isArray(message.heads) ||
        message.heads.length > 10 ||
        typeof message.id !== "string"
      )
        throw new Error("სერვისის მოთხოვნა არავალიდურია.");
      const key = String(sender.tab?.id) + ":" + message.id,
        controller = new AbortController();
      gazeRequests.set(key, controller);
      const timer = setTimeout(() => controller.abort(), 60000);
      try {
        const response = await fetch("http://127.0.0.1:8765/v1/predict", {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: message.image, heads: message.heads }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Gaze-LLE HTTP ${response.status}`);
        const data = await response.text();
        if (data.length > 1500000)
          throw new Error("სერვისის პასუხი ძალიან დიდია.");
        return { ok: true, data: JSON.parse(data) };
      } finally {
        clearTimeout(timer);
        gazeRequests.delete(key);
      }
    }
    if (message?.type === "ORIGINAL_JOB" && isSiteUrl(sender.url)) {
      const settings = sanitizeSettings(
        (await chrome.storage.local.get("settings")).settings,
      );
      if (
        !settings.originalService ||
        !(await chrome.permissions.contains({
          origins: ["http://127.0.0.1/*"],
        }))
      )
        throw new Error(
          "ორიგინალის ლოკალური სერვისი გამორთულია. ჩართეთ გაფართოების მენიუში.",
        );
      if (
        ![
          "health",
          "fetch",
          "search",
          "register",
          "difference",
          "balls",
        ].includes(message.action)
      )
        throw new Error("შედარების მოქმედება არავალიდურია");
      const key = String(sender.tab?.id) + ":original:" + String(message.id),
        controller = new AbortController();
      gazeRequests.set(key, controller);
      const timer = setTimeout(() => controller.abort(), 90000);
      try {
        const body =
          message.action === "health"
            ? undefined
            : JSON.stringify(message.payload);
        if (body && body.length > 24000000)
          throw new Error("ფაილები ძალიან დიდია");
        const response = await fetch(
          "http://127.0.0.1:8766/" +
            (message.action === "health" ? "health" : "v1/" + message.action),
          {
            method: message.action === "health" ? "GET" : "POST",
            credentials: "omit",
            headers: { "Content-Type": "application/json" },
            body,
            signal: controller.signal,
          },
        );
        if (!response.body) throw new Error("ლოკალური სერვისი არ პასუხობს");
        const reader = response.body.getReader(),
          chunks: Uint8Array[] = [];
        let n = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            n += value.length;
            if (n > 22000000) throw new Error("შედარების პასუხი ძალიან დიდია");
            chunks.push(value);
          }
        } finally {
          await reader.cancel();
        }
        const bytes = new Uint8Array(n);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (!response.ok)
          throw new Error(
            typeof data.detail === "string"
              ? data.detail
              : `HTTP ${response.status}`,
          );
        return { ok: true, data };
      } finally {
        clearTimeout(timer);
        gazeRequests.delete(key);
      }
    }
    if (message?.type === "ORIGINAL_CANCEL" && isSiteUrl(sender.url)) {
      const key = String(sender.tab?.id) + ":original:" + String(message.id);
      gazeRequests.get(key)?.abort();
      return { ok: true };
    }
    if (message?.type === "SPATIAL_BLIND" && isSiteUrl(sender.url)) {
      await saveBlind(message.snapshot);
      return { ok: true };
    }
    if (message?.type === "SPATIAL_REVEAL" && isSiteUrl(sender.url)) {
      const feedback = await recordReveal(
        message.hash,
        message.actual,
        message.revealedAt,
      );
      return { ok: !!feedback };
    }
    if (message?.type === "SPATIAL_PROFILE" && isSiteUrl(sender.url)) {
      return { ok: true, profile: await calibrationFor(String(message.hash)) };
    }
    if (
      message?.type === "SPATIAL_REPORT" &&
      (isSiteUrl(sender.url) ||
        sender.url?.startsWith(chrome.runtime.getURL("")))
    ) {
      return {
        ok: true,
        records: await listFeedback(),
        summary: await feedbackSummary(),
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
    .catch((error) =>
      sendResponse({
        ok: false,
        error:
          message?.type === "GAZE" || message?.type === "ORIGINAL_JOB"
            ? `ლოკალური სერვისი მიუწვდომელია (${error instanceof Error ? error.message : "კავშირის შეცდომა"}). ბრაუზერის რეჟიმი შენარჩუნებულია.`
            : "მოქმედება ვერ შესრულდა. გამოიყენეთ ხელით კორექცია.",
      }),
    );
  return true;
});
