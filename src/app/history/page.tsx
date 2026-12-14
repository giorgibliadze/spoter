"use client";
import { useEffect, useRef, useState } from "react";
import { Download, Upload, Trash2, History as HistoryIcon } from "lucide-react";
import {
  deleteRecord,
  records,
  saveRecords,
  validateHistory,
} from "@/lib/storage";
import { statistics } from "@/lib/calibration";
import { useApp } from "@/stores/useApp";
import { localizedError } from "@/utils/errors";
import type { PracticeRecord } from "@/types";
export default function History() {
  const [rows, setRows] = useState<PracticeRecord[]>([]),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(true),
    [split, setSplit] = useState<"evaluation" | "calibration">("evaluation");
  const input = useRef<HTMLInputElement>(null);
  const tolerance = useApp((s) => s.settings.tolerance),
    configure = useApp((s) => s.configure);
  async function reload() {
    try {
      setRows(await records());
    } catch {
      setMessage("ისტორია ვერ ჩაიტვირთა. ბრაუზერის საცავი მიუწვდომელია.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  const filtered = rows.filter((r) => r.split === split),
    stats = statistics(filtered, tolerance);
  const bins = [10, 25, 50, 100, 200, Infinity].map((n, i, a) => ({
    label: n === Infinity ? ">200" : `${i ? a[i - 1] : 0}–${n}`,
    count: filtered.filter((r) => r.error > (i ? a[i - 1] : -1) && r.error <= n)
      .length,
  }));
  function exportData() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "ball-predictor-history.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importData(file: File) {
    try {
      if (file.size > 20 * 1024 * 1024)
        throw new Error("ფაილი აღემატება 20 მბ-ს.");
      const data = validateHistory(JSON.parse(await file.text()));
      await saveRecords(data);
      await reload();
      window.dispatchEvent(new Event("history-updated"));
      setMessage(
        `შემოტანილია ${data.length} ჩანაწერი. ერთნაირი იდენტიფიკატორები განახლდა.`,
      );
    } catch (e) {
      setMessage(localizedError(e, "იმპორტი ვერ შესრულდა. ფაილი არასწორია."));
    }
  }
  return (
    <main className="document-page wide">
      <div className="document-heading row-heading">
        <div>
          <span className="eyebrow">ლოკალური ჩანაწერები</span>
          <h1>
            ანალიზის ისტორია<span>.</span>
          </h1>
          <p>შედეგები ინახება მხოლოდ ამ ბრაუზერის IndexedDB საცავში.</p>
        </div>
        <div className="button-row">
          <button className="outline" onClick={() => input.current?.click()}>
            <Upload size={16} /> იმპორტი
          </button>
          <button
            className="primary"
            disabled={!rows.length}
            onClick={exportData}
          >
            <Download size={16} /> ექსპორტი
          </button>
          <input
            className="sr-only"
            ref={input}
            aria-label="ისტორიის იმპორტი"
            type="file"
            accept=".json"
            onChange={(e) => {
              if (e.target.files?.[0]) void importData(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <div className="history-filter">
        <div className="mode-switch">
          <button
            className={split === "evaluation" ? "active" : ""}
            onClick={() => setSplit("evaluation")}
          >
            შეფასება
          </button>
          <button
            className={split === "calibration" ? "active" : ""}
            onClick={() => setSplit("calibration")}
          >
            კალიბრაცია
          </button>
        </div>
        <label>
          ტოლერანტობა{" "}
          <input
            aria-label="ტოლერანტობა"
            type="number"
            min="1"
            max="10000"
            value={tolerance}
            onChange={(e) =>
              configure({
                tolerance: Math.max(1, Math.min(10000, +e.target.value)),
              })
            }
          />{" "}
          პქ
        </label>
      </div>
      <p className="tiny muted">
        {split === "evaluation"
          ? "მხოლოდ დამოუკიდებელი შეფასების ჩანაწერები. შედეგები აღწერითია და დამოკიდებულია შეყვანილ მონაცემებზე."
          : "კალიბრაციის მონაცემები გამოიყენება მიკერძოების შესასწორებლად. ისინი დამოუკიდებელი სიზუსტის საზომი არ არის."}
      </p>
      <div className="stats-grid">
        {[
          {
            label: "საშუალო შეცდომა",
            value: stats ? stats.mean.toFixed(1) + " პქ" : "—",
          },
          {
            label: "მედიანური შეცდომა",
            value: stats ? stats.median.toFixed(1) + " პქ" : "—",
          },
          {
            label: "მიკერძოება X / Y",
            value: stats
              ? `${stats.dx.toFixed(1)} / ${stats.dy.toFixed(1)}`
              : "—",
          },
          {
            label: `${tolerance} პქ-ის ფარგლებში`,
            value: stats ? `${stats.within} / ${stats.count}` : "—",
          },
        ].map((m) => (
          <div className="panel stat-card" key={m.label}>
            <span>{m.label}</span>
            <strong>{m.value}</strong>
          </div>
        ))}
      </div>
      {stats && (
        <div className="chart-grid">
          <section className="panel">
            <h2>
              შეცდომის განაწილება <span className="muted small">პქ</span>
            </h2>
            <div className="histogram">
              {bins.map((b) => (
                <div key={b.label}>
                  <span>{b.count}</span>
                  <i
                    style={{
                      height: Math.max(
                        2,
                        (b.count / Math.max(1, ...bins.map((b) => b.count))) *
                          100,
                      ),
                    }}
                  />
                  <small>{b.label}</small>
                </div>
              ))}
            </div>
          </section>
          <section className="panel">
            <h2>
              შეცდომა დროში{" "}
              <span className="muted small">ბოლო 30 ჩანაწერი</span>
            </h2>
            <div className="trend">
              {[...filtered]
                .reverse()
                .slice(-30)
                .map((r, i, a) => (
                  <div
                    key={r.id}
                    title={`${new Date(r.date).toLocaleDateString("ka-GE", { timeZone: "Asia/Tbilisi" })}: ${r.error.toFixed(1)} პქ`}
                    style={{
                      height: Math.max(
                        3,
                        (r.error / Math.max(1, ...a.map((v) => v.error))) * 110,
                      ),
                    }}
                  />
                ))}
            </div>
            <p className="tiny muted">
              მარცხნიდან მარჯვნივ: ძველი → ახალი. სვეტის სიმაღლე ასახავს
              პიქსელურ შეცდომას.
            </p>
          </section>
        </div>
      )}
      <section className="panel history-table">
        {loading ? (
          <p>იტვირთება…</p>
        ) : !filtered.length ? (
          <div className="history-empty">
            <HistoryIcon size={30} />
            <h2>ისტორია ჯერ ცარიელია</h2>
            <p>შეინახეთ პირველი შედეგი პრაქტიკის გვერდიდან.</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>თარიღი</th>
                <th>გამოსახულება</th>
                <th>პროგნოზი</th>
                <th>რეალური ცენტრი</th>
                <th>შეცდომა</th>
                <th>კორექცია</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td>
                    {new Date(r.date).toLocaleString("ka-GE", {
                      timeZone: "Asia/Tbilisi",
                      hour12: false,
                    })}
                  </td>
                  <td>
                    {r.dimensions.width} × {r.dimensions.height}
                  </td>
                  <td>
                    {r.predicted.x.toFixed(1)}, {r.predicted.y.toFixed(1)}
                  </td>
                  <td>
                    {r.actual.x.toFixed(1)}, {r.actual.y.toFixed(1)}
                  </td>
                  <td className="cyan">{r.error.toFixed(1)} პქ</td>
                  <td>{r.settings.biasCorrection ? "კი" : "არა"}</td>
                  <td>
                    <button
                      aria-label="ჩანაწერის წაშლა"
                      onClick={async () => {
                        try {
                          await deleteRecord(r.id);
                          await reload();
                          window.dispatchEvent(new Event("history-updated"));
                        } catch {
                          setMessage("წაშლა ვერ მოხერხდა.");
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
