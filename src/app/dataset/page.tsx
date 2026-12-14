"use client";
import { useEffect, useRef, useState } from "react";
import {
  Database,
  Upload,
  Download,
  Search,
  Target,
  Trash2,
  ShieldCheck,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import * as db from "@/lib/dataset/storage";
import { importDataset, type ImportReport } from "@/lib/dataset/importer";
import { associate, deleteSession } from "@/lib/dataset/importer";
import {
  evaluateRun,
  moduleNames,
  calibrationProposal,
} from "@/lib/dataset/evaluate";
import type {
  Asset,
  BlindRun,
  Calibration,
  DatasetSession,
} from "@/lib/dataset/types";
import { errorMetrics } from "@/lib/calibration";
import { inside } from "@/lib/geometry";
import { localizedError } from "@/utils/errors";
import Comparison from "@/components/dataset/Comparison";
export default function Dataset() {
  const input = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState<Asset[]>([]),
    [sessions, setSessions] = useState<DatasetSession[]>([]),
    [runs, setRuns] = useState<BlindRun[]>([]),
    [calibrations, setCalibrations] = useState<Calibration[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [status, setStatus] = useState(""),
    [report, setReport] = useState<ImportReport[]>([]),
    [tolerance, setTolerance] = useState(100),
    [cx, setCx] = useState(""),
    [cy, setCy] = useState(""),
    [note, setNote] = useState(""),
    [correctionKind, setCorrectionKind] = useState<"actual" | "prediction">(
      "prediction",
    );
  async function reload() {
    try {
      const [a, s, r, c] = await Promise.all([
        db.assets(),
        db.sessions(),
        db.runs(),
        db.calibrations(),
      ]);
      setAssets(a);
      setSessions(s.sort((a, b) => b.importedAt.localeCompare(a.importedAt)));
      setRuns(r);
      setCalibrations(c.sort((a, b) => b.date.localeCompare(a.date)));
    } catch {
      setStatus("ადგილობრივი საცავი მიუწვდომელია.");
    }
  }
  useEffect(() => {
    setReady(true);
    void reload();
  }, []);
  const active = sessions.find((s) => s.id === selected) ?? sessions[0];
  const asset = assets.find((a) => a.hash === active?.imageHash),
    run = runs.find((r) => r.imageHash === active?.imageHash);
  const evaluation = active ? evaluateRun(run, active) : null;
  const combined = evaluation?.find((m) => m.id === "combined");
  const filtered = sessions.filter(
    (s) =>
      `${s.fileName} ${s.assetId} ${s.imageHash ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" ||
        (filter === "pending" && !s.imageHash) ||
        assets.find((a) => a.hash === s.imageHash)?.split === filter),
  );
  const independentAssets = assets.filter(
    (a) =>
      !assets.some(
        (other) =>
          other.hash !== a.hash &&
          other.identifiers.some((id) => a.identifiers.includes(id)),
      ),
  );
  const evaluated = independentAssets
    .filter((a) => a.split === "evaluation")
    .flatMap((a) => {
      const rows = sessions.filter(
        (s) => s.imageHash === a.hash && !s.conflict && s.actual,
      );
      const r = runs.find((r) => r.imageHash === a.hash);
      if (!rows.length || !r) return [];
      const result = evaluateRun(r, rows[0])?.find((m) => m.id === "combined");
      return result?.metric ? [result] : [];
    });
  const rankable = evaluated.filter((r) => r.candidates.length > 0);
  const moduleSummary = Object.entries(moduleNames).map(([id, name]) => {
    const results = independentAssets
      .filter((a) => a.split === "evaluation")
      .flatMap((a) => {
        const row = sessions.find((s) => s.imageHash === a.hash && !s.conflict);
        const run = runs.find((r) => r.imageHash === a.hash);
        const metric = row
          ? evaluateRun(run, row)?.find((m) => m.id === id)?.metric
          : null;
        return metric ? [metric] : [];
      });
    return { name, results };
  });
  async function upload(files: File[]) {
    setBusy(true);
    setStatus("იმპორტი იწყება…");
    try {
      setReport(await importDataset(files, setStatus));
      setStatus("იმპორტი დასრულებულია.");
      await reload();
    } catch (e) {
      setStatus(localizedError(e, "იმპორტი ვერ შესრულდა."));
    } finally {
      setBusy(false);
    }
  }
  async function calibrate() {
    setBusy(true);
    try {
      const proposal = calibrationProposal(
        assets,
        sessions,
        runs,
        calibrations,
      );
      await db.put("calibrations", {
        ...proposal,
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
      });
      setStatus(proposal.reason);
      await reload();
    } catch (e) {
      setStatus(localizedError(e, "კალიბრაცია ვერ შესრულდა."));
    } finally {
      setBusy(false);
    }
  }
  async function correct() {
    if (!active || !asset) return;
    const point = { x: Number(cx), y: Number(cy) };
    if (
      !cx.trim() ||
      !cy.trim() ||
      !inside(point, asset.size) ||
      !note.trim()
    ) {
      setStatus("შეიყვანეთ ფოტოს ფარგლებში კოორდინატები და კორექციის მიზეზი.");
      return;
    }
    if (
      correctionKind === "actual" &&
      calibrations.some((c) =>
        [...c.trainingHashes, ...c.evaluationHashes].includes(asset.hash),
      )
    ) {
      setStatus("პასუხი კალიბრაციის ვერსიაში დაფიქსირებულია და აღარ იცვლება.");
      return;
    }
    const corrections = [
      ...active.corrections,
      {
        date: new Date().toISOString(),
        from:
          correctionKind === "actual"
            ? active.actual!
            : (active.manualPrediction ??
              run?.modules.find((m) => m.id === "combined")?.center ??
              null),
        to: point,
        note: note.trim(),
        kind: correctionKind,
      },
    ];
    if (correctionKind === "actual") {
      const updated = {
        ...active,
        normalized: {
          x: point.x / asset.size.width,
          y: point.y / asset.size.height,
        },
        corrections,
      };
      await associate(updated, asset);
    } else
      await db.put("sessions", {
        ...active,
        manualPrediction: point,
        manualError: errorMetrics(point, active.actual!, asset.size),
        corrections,
      });
    setStatus("კორექცია შენახულია; თავდაპირველი AI შედეგი უცვლელია.");
    setCx("");
    setCy("");
    setNote("");
    await reload();
  }
  function exportMetadata() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              version: 1,
              sessions,
              runs,
              assets: assets.map(({ blob, ...a }) => ({
                ...a,
                imageBytes: blob.size,
              })),
              calibrations,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "practice-dataset-metadata.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main
      className="document-page dataset-page wide"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy) void upload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="document-heading row-heading">
        <div>
          <span className="eyebrow">სავარჯიშო ფოტოების ადგილობრივი ბაზა</span>
          <h1>
            სასწავლო მონაცემები<span>.</span>
          </h1>
          <p>
            დასრულებული ვარჯიშის ატვირთვა, სწორი პასუხის ავტომატური ამოცნობა და
            ბრმა პროგნოზის შედარება.
          </p>
        </div>
        <div className="button-row">
          <button
            className="outline"
            disabled={!sessions.length}
            onClick={exportMetadata}
          >
            <Download size={15} /> მეტამონაცემების ექსპორტი
          </button>
          <button
            className="primary"
            disabled={busy || !ready}
            onClick={() => input.current?.click()}
          >
            {busy ? (
              <Loader2 className="spin" size={16} />
            ) : (
              <Upload size={16} />
            )}{" "}
            დასრულებული ვარჯიშის ატვირთვა
          </button>
          <input
            className="sr-only"
            type="file"
            disabled={busy || !ready}
            multiple
            ref={input}
            accept=".html,.htm,.txt,.mhtml,.mht,.zip,.jpg,.jpeg,.png,.webp"
            aria-label="რამდენიმე ფაილის იმპორტი"
            onChange={(e) => {
              if (e.target.files?.length)
                void upload(Array.from(e.target.files));
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <div className="dataset-safety">
        <ShieldCheck size={18} />
        <div>
          <strong>პასუხი და პროგნოზი განცალკევებულია</strong>
          <p>
            ჯერ ინახება მხოლოდ ორიგინალი ფოტოთი მიღებული ბრმა ანალიზი, შემდეგ
            იკითხება პასუხი. გვიან მიწოდებული ფოტო ბრმა შეფასებად არ ჩაითვლება.
            CSS ზომები არ გამოიყენება ორიგინალ ზომებად.
          </p>
        </div>
      </div>
      <p className="tiny muted">
        HTML / TXT / MHTML / ZIP · რამდენიმე ფაილის იმპორტი · აირჩიეთ ორიგინალი
        ფოტოც, თუ არქივი მას არ შეიცავს. ადრე ატვირთული ფოტო ემთხვევა ჰეშით ან
        უნიკალური ფაილის იდენტიფიკატორით. ფოტოები ინახება ამ ბრაუზერში.
      </p>
      {status && (
        <div role="status" className="notice">
          {busy && <Loader2 className="spin inline-loader" size={14} />}{" "}
          {status}
        </div>
      )}
      {report.length > 0 && (
        <details className="panel import-report" open>
          <summary>იმპორტის ანგარიში · {report.length} ფაილი</summary>
          {report.map((row, i) => (
            <p key={i} className={row.status === "error" ? "warning" : "muted"}>
              <b>{row.name}</b> — {row.message}
            </p>
          ))}
        </details>
      )}
      <div className="stats-grid">
        {[
          { label: "მონაცემთა ბაზა · უნიკალური ჰეში", value: assets.length },
          { label: "დასრულებული სესია", value: sessions.length },
          { label: "შეფასებული ბრმა პროგნოზი", value: evaluated.length },
          {
            label: "საშუალო შეცდომა · შეფასება",
            value: evaluated.length
              ? (
                  evaluated.reduce((s, r) => s + r.metric!.error, 0) /
                  evaluated.length
                ).toFixed(1) + " პქ"
              : "—",
          },
        ].map((m) => (
          <div className="panel stat-card" key={m.label}>
            <span>{m.label}</span>
            <strong>{m.value}</strong>
          </div>
        ))}
      </div>
      <div className="dataset-tools">
        <label className="dataset-search">
          <Search size={15} />
          <input
            aria-label="მონაცემთა ბაზაში ძებნა"
            placeholder="ფაილი, ფოტო ან ჰეში"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="მონაცემების ჯგუფი"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">ყველა სესია</option>
          <option value="training">სასწავლო</option>
          <option value="evaluation">დამოუკიდებელი შეფასება</option>
          <option value="pending">ფოტოს მოლოდინში</option>
        </select>
        <label className="tolerance-label">
          ტოლერანტობა
          <input
            aria-label="მონაცემების ტოლერანტობა"
            type="number"
            min="1"
            max="10000"
            value={tolerance}
            onChange={(e) =>
              setTolerance(Math.max(1, Math.min(10000, +e.target.value)))
            }
          />{" "}
          პქ
        </label>
      </div>
      <div className="dataset-grid">
        <section className="panel dataset-list">
          <h2>
            <Database size={16} /> სიზუსტის ისტორია
          </h2>
          {!filtered.length ? (
            <p className="muted small">
              შესაბამისი დასრულებული სესია არ არის. ჩააგდეთ ფაილები ან ZIP
              არქივი.
            </p>
          ) : (
            filtered.map((row) => (
              <button
                key={row.id}
                onClick={() => {
                  setSelected(row.id);
                  setCx("");
                  setCy("");
                  setNote("");
                }}
                className={
                  "dataset-row " + (active?.id === row.id ? "active" : "")
                }
              >
                <strong>{row.assetId || row.fileName}</strong>
                <span>
                  {row.actual
                    ? `${row.actual.x.toFixed(2)}, ${row.actual.y.toFixed(2)}`
                    : "ორიგინალი ფოტოს მოლოდინში"}
                </span>
                <small>
                  {row.pinRatios.length} არჩევანი ·{" "}
                  {new Date(row.importedAt).toLocaleString("ka-GE", {
                    timeZone: "Asia/Tbilisi",
                    hour12: false,
                  })}
                  {row.conflict ? " · პასუხები წინააღმდეგობრივია" : ""}
                </small>
              </button>
            ))
          )}
        </section>
        <section className="panel dataset-detail">
          <div className="panel-heading">
            <Target size={18} />
            <h2>პროგნოზის შედარება</h2>
          </div>
          {active ? (
            <>
              {asset ? (
                <>
                  <Comparison asset={asset} session={active} run={run} />
                  <div className="result-details">
                    <div>
                      <span>ორიგინალი ზომა</span>
                      <b>
                        {asset.size.width} × {asset.size.height}
                      </b>
                    </div>
                    <div>
                      <span>სწორი პასუხი</span>
                      <b>
                        {active.actual?.x.toFixed(3)},{" "}
                        {active.actual?.y.toFixed(3)}
                      </b>
                    </div>
                    <div>
                      <span>ნორმალიზებული პასუხი</span>
                      <b>
                        {active.normalized.x.toFixed(5)},{" "}
                        {active.normalized.y.toFixed(5)}
                      </b>
                    </div>
                    <div>
                      <span>ოვერლეი · ფიზიკური ზომა არ არის</span>
                      <b>
                        {active.overlay.width?.toFixed(2) ?? "—"} ×{" "}
                        {active.overlay.height?.toFixed(2) ?? "—"} პქ
                      </b>
                    </div>
                    <div>
                      <span>უახლოესი არჩევანი</span>
                      <b>{active.nearest ?? "—"}</b>
                    </div>
                    <div>
                      <span>AI ცენტრი</span>
                      <b>
                        {combined?.center
                          ? `${combined.center.x.toFixed(2)}, ${combined.center.y.toFixed(2)}`
                          : "მიუწვდომელია"}
                      </b>
                    </div>
                    {active.manualPrediction && active.actual && (
                      <div>
                        <span>ხელით შეფასების შეცდომა · AI არ არის</span>
                        <b>
                          {errorMetrics(
                            active.manualPrediction,
                            active.actual,
                            asset.size,
                          ).error.toFixed(2)}{" "}
                          პქ
                        </b>
                      </div>
                    )}
                    {run?.calibrated && active.actual && (
                      <div>
                        <span>კალიბრირებული ცენტრი / შეცდომა</span>
                        <b>
                          {run.calibrated.x.toFixed(1)},{" "}
                          {run.calibrated.y.toFixed(1)} /{" "}
                          {errorMetrics(
                            run.calibrated,
                            active.actual,
                            asset.size,
                          ).error.toFixed(1)}{" "}
                          პქ
                        </b>
                      </div>
                    )}
                    <div>
                      <span>ჰორიზონტალური / ვერტიკალური შეცდომა</span>
                      <b>
                        {combined?.metric
                          ? `${combined.metric.dx.toFixed(2)} / ${combined.metric.dy.toFixed(2)}`
                          : "—"}
                      </b>
                    </div>
                    <div>
                      <span>ევკლიდური / ნორმალიზებული შეცდომა</span>
                      <b>
                        {combined?.metric
                          ? `${combined.metric.error.toFixed(2)} / ${combined.metric.normalizedError.toFixed(5)}`
                          : "—"}
                      </b>
                    </div>
                  </div>
                  <p className="tiny muted mono dataset-hash">
                    SHA-256: {asset.hash}
                  </p>
                  <label className="field-label">
                    ფოტოს ჯგუფი
                    <select
                      value={asset.split}
                      disabled={busy}
                      onChange={async (e) => {
                        try {
                          await db.changeSplit(
                            asset.hash,
                            e.target.value as Asset["split"],
                          );
                          await reload();
                        } catch (e) {
                          setStatus(localizedError(e, "ჯგუფი ვერ შეიცვალა."));
                        }
                      }}
                    >
                      <option value="training">
                        სასწავლო — მიკერძოების შესწავლა
                      </option>
                      <option value="evaluation">დამოუკიდებელი შეფასება</option>
                    </select>
                  </label>
                </>
              ) : (
                <div className="notice">
                  ატვირთეთ შესაბამისი ორიგინალი ფოტო. HTML-ის aspect-ratio
                  მხოლოდ პროპორციის მითითებაა; პიქსელური ზომა დადასტურდება ფოტოს
                  დეკოდირებით.
                </div>
              )}
              {active.conflict && (
                <p className="warning small">
                  ერთ ფოტოს სხვადასხვა პასუხი აქვს. ჩანაწერი გამორიცხულია
                  სიზუსტისა და კალიბრაციის შეფასებიდან.
                </p>
              )}
              <p className="tiny muted">
                {run?.failure ??
                  (!run
                    ? "პასუხამდე დაფიქსირებული AI ანალიზი არ არსებობს."
                    : !run.eligible ||
                        run.completedAt >
                          (active.firstExposedAt ?? active.importedAt)
                      ? "ეს შედეგი ბრმა შეფასებისთვის არ გამოდგება."
                      : "ანალიზი დაფიქსირებულია პასუხის იმპორტამდე. არასაკმარისი მონაცემებისას მოდული პროგნოზს არ იგონებს.")}
              </p>
              {active.pins.length > 0 && (
                <div className="history-table">
                  <table>
                    <thead>
                      <tr>
                        <th>არჩევანი</th>
                        <th>X</th>
                        <th>Y</th>
                        <th>მანძილი · პქ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {active.pins.map((pin) => (
                        <tr key={pin.id}>
                          <td
                            className={pin.id === active.nearest ? "cyan" : ""}
                          >
                            {pin.id}
                          </td>
                          <td>{pin.point.x.toFixed(3)}</td>
                          <td>{pin.point.y.toFixed(3)}</td>
                          <td>{pin.distance.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <h2 className="dataset-subtitle">შეცდომის ანალიზი · მოდულები</h2>
              {(run?.modules ?? []).map((module) => {
                const result = evaluation?.find((m) => m.id === module.id);
                return (
                  <div className="module-row" key={module.id}>
                    <strong>{moduleNames[module.id]}</strong>
                    <span>
                      {result?.metric
                        ? `${result.metric.error.toFixed(1)} პქ · საუკეთესო კანდიდატის რიგი: ${result.bestRank}`
                        : "არ ფასდება"}
                    </span>
                    <p>
                      {module.reason} · დაკვირვებები: {module.observations}
                    </p>
                  </div>
                );
              })}
              <p className="tiny muted">
                კანდიდატის რიგი ნიშნავს რეალურ ცენტრთან უახლოესი კანდიდატის
                ადგილს თავდაპირველ სიაში; ეს კალიბრირებული ალბათობა არ არის.
                ბურთის ცენტრის შეცდომა არ უდრის თვალის 3D მზერის ან თავის კუთხის
                ნამდვილ შეცდომას.
              </p>
              {asset && (
                <details className="manual-corrections">
                  <summary>
                    ხელით კორექციები · {active.corrections.length}
                  </summary>
                  <select
                    aria-label="კორექციის სახე"
                    value={correctionKind}
                    onChange={(e) =>
                      setCorrectionKind(e.target.value as typeof correctionKind)
                    }
                  >
                    <option value="prediction">
                      ხელით პროგნოზი · AI შედეგს არ ცვლის
                    </option>
                    <option value="actual">რეალური ცენტრის გასწორება</option>
                  </select>
                  <div className="form-grid">
                    <label>
                      X
                      <input
                        aria-label="კორექციის X"
                        type="number"
                        value={cx}
                        onChange={(e) => setCx(e.target.value)}
                      />
                    </label>
                    <label>
                      Y
                      <input
                        aria-label="კორექციის Y"
                        type="number"
                        value={cy}
                        onChange={(e) => setCy(e.target.value)}
                      />
                    </label>
                  </div>
                  <input
                    aria-label="კორექციის მიზეზი"
                    placeholder="კორექციის მიზეზი"
                    value={note}
                    maxLength={1000}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() =>
                      void correct().catch((e) =>
                        setStatus(localizedError(e, "კორექცია ვერ შეინახა.")),
                      )
                    }
                  >
                    კორექციის შენახვა
                  </button>
                  {active.corrections.map((c, i) => (
                    <p key={i} className="tiny muted">
                      {c.note}:{" "}
                      {c.from
                        ? `${c.from.x.toFixed(1)}, ${c.from.y.toFixed(1)}`
                        : "—"}{" "}
                      → {c.to.x.toFixed(1)}, {c.to.y.toFixed(1)}
                    </p>
                  ))}
                </details>
              )}
              <button
                className="text-button"
                disabled={busy}
                onClick={async () => {
                  try {
                    if (
                      active.imageHash &&
                      calibrations.some((c) =>
                        [...c.trainingHashes, ...c.evaluationHashes].includes(
                          active.imageHash!,
                        ),
                      )
                    )
                      throw new Error(
                        "ეს სესია კალიბრაციის აუდიტში გამოიყენება და არ იშლება.",
                      );
                    await deleteSession(active.id);
                    setSelected(null);
                    await reload();
                  } catch (e) {
                    setStatus(localizedError(e, "წაშლა ვერ შესრულდა."));
                  }
                }}
              >
                <Trash2 size={13} /> სესიის წაშლა
              </button>
            </>
          ) : (
            <p className="muted small">აირჩიეთ სესია ბაზიდან.</p>
          )}
        </section>
      </div>
      <section className="panel dataset-calibration">
        <div className="panel-heading">
          <SlidersHorizontal size={18} />
          <h2>კალიბრაცია და სიზუსტის ისტორია</h2>
        </div>
        <p className="muted small">
          ადაპტური კორექციისთვის საჭიროა მინიმუმ 20 დამოუკიდებელი სასწავლო და 10
          ახალი შეფასების ფოტო ვალიდური ბრმა კომბინირებული პროგნოზით. ერთი ფოტო
          სხვადასხვა ჯგუფში არ მონაწილეობს. შეფასებისთვის ერთხელ გამოყენებული
          ფოტო ხელახლა არ გამოიყენება ახალ ცვლილებაზე.
        </p>
        <div className="result-details">
          <div>
            <span>შეფასების პროგნოზები {tolerance} პქ-ის ფარგლებში</span>
            <b>
              {evaluated.filter((r) => r.metric!.error <= tolerance).length} /{" "}
              {evaluated.length}
            </b>
          </div>
          <div>
            <span>ჰორიზონტალური / ვერტიკალური მიკერძოება · შეფასება</span>
            <b>
              {evaluated.length
                ? `${(evaluated.reduce((s, r) => s + r.metric!.dx, 0) / evaluated.length).toFixed(1)} / ${(evaluated.reduce((s, r) => s + r.metric!.dy, 0) / evaluated.length).toFixed(1)}`
                : "—"}
            </b>
          </div>
          <div>
            <span>პირველი კანდიდატი უახლოესია · ≥2 კანდიდატი</span>
            <b>
              {rankable.filter((r) => r.bestRank === 1).length} /{" "}
              {rankable.length}
            </b>
          </div>
        </div>
        <h2>მოდულების სიზუსტე · დამოუკიდებელი შეფასება</h2>
        <div className="history-table">
          <table>
            <thead>
              <tr>
                <th>მოდული</th>
                <th>ფოტოები</th>
                <th>საშუალო შეცდომა</th>
                <th>X / Y მიკერძოება</th>
                <th>ტოლერანტობაში</th>
              </tr>
            </thead>
            <tbody>
              {moduleSummary.map(({ name, results }) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{results.length}</td>
                  <td>
                    {results.length
                      ? (
                          results.reduce((s, r) => s + r.error, 0) /
                          results.length
                        ).toFixed(1) + " პქ"
                      : "—"}
                  </td>
                  <td>
                    {results.length
                      ? `${(results.reduce((s, r) => s + r.dx, 0) / results.length).toFixed(1)} / ${(results.reduce((s, r) => s + r.dy, 0) / results.length).toFixed(1)}`
                      : "—"}
                  </td>
                  <td>
                    {results.filter((r) => r.error <= tolerance).length} /{" "}
                    {results.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="outline" disabled={busy} onClick={calibrate}>
          კალიბრაციის შეფასება ახალ ფოტოებზე
        </button>
        {calibrations.map((c) => (
          <div className="notice" key={c.id}>
            <strong>
              {c.invalidatedAt
                ? "შეჩერებული კორექცია"
                : c.accepted
                  ? "მიღებული კორექცია"
                  : "უარყოფილი კორექცია"}{" "}
              ·{" "}
              {new Date(c.date).toLocaleDateString("ka-GE", {
                timeZone: "Asia/Tbilisi",
              })}
            </strong>
            <p className="tiny">
              {c.invalidReason ?? c.reason} ნორმალიზებული შეცდომა:{" "}
              {c.before.toFixed(5)} → {c.after.toFixed(5)}. მიკერძოება:{" "}
              {c.bias.x.toFixed(5)}, {c.bias.y.toFixed(5)}. მონაცემები:{" "}
              {c.trainingHashes.length} / {c.evaluationHashes.length}.
            </p>
          </div>
        ))}
        <p className="tiny muted">
          მიღებული ვერსია გამოიყენება მხოლოდ მომავალ, მანამდე გამოუყენებელ
          ფოტოებზე; თავდაპირველი შედეგი ყოველთვის ინახება. ხელის და ფორენზიკის
          მოდულებს არ ენიჭება გამოგონილი სანდოობა. აქ ნაჩვენები სტატისტიკა
          აღწერითია.
        </p>
      </section>
    </main>
  );
}
