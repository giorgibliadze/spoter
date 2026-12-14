"use client";
import Link from "next/link";
import { useState } from "react";
import { Target, Save, ArrowLeft, CheckCircle2 } from "lucide-react";
import { useApp } from "@/stores/useApp";
import { useResult } from "@/hooks/useResult";
import { errorMetrics } from "@/lib/calibration";
import { saveRecords } from "@/lib/storage";
import { inside } from "@/lib/geometry";
import { revealedCenter } from "@/lib/image-processing/reference";
import type { PracticeRecord } from "@/types";
export default function Practice() {
  const s = useApp(),
    { center, raw, correction } = useResult();
  const [x, setX] = useState(""),
    [y, setY] = useState(""),
    [split, setSplit] = useState<"evaluation" | "calibration">("evaluation"),
    [message, setMessage] = useState(""),
    [saved, setSaved] = useState(false),
    [saving, setSaving] = useState(false),
    [actualSource, setActualSource] = useState<"manual" | "html-reveal">(
      "manual",
    );
  const revealed = s.reference ? revealedCenter(s.reference, s.size) : null;
  const actual = { x: Number(x), y: Number(y) };
  const preview =
    center && x.trim() && y.trim() && inside(actual, s.size)
      ? errorMetrics(center, actual, s.size)
      : null;
  async function save() {
    if (!center || !raw || !preview) return;
    setSaving(true);
    try {
      const record: PracticeRecord = {
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        dimensions: { ...s.size },
        predicted: { ...center },
        rawPredicted: { ...raw },
        biasApplied: { ...correction },
        actual,
        actualSource,
        split,
        ...preview,
        players: s.players
          .filter((p) => p.enabled)
          .map((p) => ({
            angle: Math.atan2(p.target.y - p.origin.y, p.target.x - p.origin.x),
            weight: p.weight,
            uncertainty: p.uncertainty,
          })),
        settings: { ...s.settings },
      };
      await saveRecords([record]);
      window.dispatchEvent(new Event("history-updated"));
      setSaved(true);
      setMessage("შედეგი შენახულია ამ ბრაუზერში.");
    } catch {
      setMessage(
        "შენახვა ვერ მოხერხდა. გადაამოწმეთ ბრაუზერის საცავის ხელმისაწვდომობა.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <main className="document-page">
      <Link className="quiet-link" href="/">
        <ArrowLeft size={15} /> ანალიზზე დაბრუნება
      </Link>
      <div className="document-heading">
        <span className="eyebrow">შედეგის გადამოწმება</span>
        <h1>
          პრაქტიკა და კალიბრაცია<span>.</span>
        </h1>
        <p>შეადარეთ პროგნოზი პრაქტიკის რაუნდში გამჟღავნებულ რეალურ ცენტრს.</p>
      </div>
      <div className="practice-grid">
        <section className="panel">
          <div className="panel-heading">
            <Target size={19} />
            <h2>რეალური კოორდინატები</h2>
          </div>
          {!center ? (
            <div className="notice">
              ჯერ ატვირთეთ ფოტო და შექმენით ვალიდური პროგნოზი{" "}
              <Link href="/">ანალიზის გვერდზე</Link>.
            </div>
          ) : (
            <>
              <div className="practice-summary">
                <span>პროგნოზი</span>
                <strong>
                  {center.x.toFixed(2)}, {center.y.toFixed(2)}
                </strong>
                <small>
                  {s.size.width} × {s.size.height} პქ
                </small>
              </div>
              {revealed && (
                <div className="notice">
                  <p>
                    HTML შეიცავს გამჟღავნებული ცენტრის ფარდობით მდებარეობას. ის
                    გამოიყენება მხოლოდ პრაქტიკის შესამოწმებლად და არ მონაწილეობს
                    პროგნოზში.
                  </p>
                  <button
                    className="outline"
                    onClick={() => {
                      setX(String(revealed.x));
                      setY(String(revealed.y));
                      setActualSource("html-reveal");
                      setSaved(false);
                    }}
                  >
                    HTML-ის რეალური ცენტრის გამოყენება
                  </button>
                  <p className="tiny muted">
                    საიტის პროცენტული მნიშვნელობები შეიძლება დამრგვალებული იყოს.
                  </p>
                </div>
              )}
              <div className="form-grid">
                <label>
                  რეალური X
                  <input
                    aria-label="რეალური X"
                    type="number"
                    min="0"
                    max={s.size.width - 0.001}
                    step="any"
                    value={x}
                    onChange={(e) => {
                      setX(e.target.value);
                      setActualSource("manual");
                      setSaved(false);
                    }}
                    placeholder="0"
                  />
                </label>
                <label>
                  რეალური Y
                  <input
                    aria-label="რეალური Y"
                    type="number"
                    min="0"
                    max={s.size.height - 0.001}
                    step="any"
                    value={y}
                    onChange={(e) => {
                      setY(e.target.value);
                      setActualSource("manual");
                      setSaved(false);
                    }}
                    placeholder="0"
                  />
                </label>
              </div>
              <label className="field-label">
                ჩანაწერის დანიშნულება
                <select
                  value={split}
                  onChange={(e) => {
                    setSplit(e.target.value as typeof split);
                    setSaved(false);
                  }}
                >
                  <option value="evaluation">
                    შეფასება — დამოუკიდებელი შემოწმება
                  </option>
                  <option value="calibration">
                    კალიბრაცია — მიკერძოების სწავლა
                  </option>
                </select>
              </label>
              <p className="tiny muted">
                ერთი ფოტო მხოლოდ ერთ ჯგუფში შეიტანეთ. შეფასების ფოტოები არ
                გამოიყენოთ კორექციის მოსარგებად.
              </p>
              <button
                className="primary"
                disabled={!preview || saving || saved}
                onClick={save}
              >
                {saved ? <CheckCircle2 size={16} /> : <Save size={16} />}{" "}
                {saved ? "შენახულია" : saving ? "ინახება…" : "შედეგის შენახვა"}
              </button>
            </>
          )}
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
        </section>
        <section className="panel">
          <span className="eyebrow">შეცდომის გაზომვა</span>
          <div className="large-metric">
            {preview ? preview.error.toFixed(1) : "—"}
            <small>პქ</small>
          </div>
          <div className="result-details">
            <div>
              <span>ნორმალიზებული შეცდომა</span>
              <b>{preview ? preview.normalizedError.toFixed(5) : "—"}</b>
            </div>
            <div>
              <span>ჰორიზონტალური გადახრა</span>
              <b>{preview ? preview.dx.toFixed(1) : "—"}</b>
            </div>
            <div>
              <span>ვერტიკალური გადახრა</span>
              <b>{preview ? preview.dy.toFixed(1) : "—"}</b>
            </div>
          </div>
          <p className="muted small">
            ნორმალიზებული შეცდომა არის პიქსელური შეცდომა გაყოფილი გამოსახულების
            დიაგონალზე. დადებითი გადახრა ნიშნავს, რომ პროგნოზი რეალური ცენტრის
            მარჯვნივ ან ქვემოთაა.
          </p>
          <Link className="quiet-link" href="/history">
            ისტორიის ნახვა →
          </Link>
        </section>
      </div>
    </main>
  );
}
