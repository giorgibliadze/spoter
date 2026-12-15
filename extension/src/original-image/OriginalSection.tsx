import { useEffect, useRef, useState } from "react";
import type { UiState, Point, Size } from "~/types";
import type { PanelActions } from "~/components/Panel";
import type {
  Candidate,
  SearchVariation,
  Correspondence,
  OriginalLayers,
  Registration,
  Ball,
} from "./types";
import { CandidateManager } from "./candidateManager";
import { imageExtractor, base64, fromBase64 } from "./imageExtractor";
import { searchProviders, publicImageUrl } from "./searchProviders";
import { download, variations } from "./reverseImageSearch";
import { OriginalService } from "./imageRegistration";
import { AnalysisBridge } from "~/analysis/bridge";
import { validateRegistration } from "./featureMatching";
import { inverse, transform } from "./homography";
import { manualRegistration } from "./homography";
import { coordinateUncertainty, transferCenter } from "./coordinateMapping";
import { combinedPrediction } from "./predictionFusion";
import { OriginalOverlay } from "./OriginalOverlay";
import { Toggle } from "~/components/Controls";
function SelectImage({
  url,
  size,
  label,
  onPoint,
  marks = [],
}: {
  url: string;
  size: Size;
  label: string;
  onPoint: (p: Point, pixelSigma?: number) => void;
  marks?: Point[];
}) {
  return (
    <div style={{ position: "relative" }}>
      <img
        draggable={false}
        src={url}
        alt={label}
        title="მონიშნეთ წერტილი"
        style={{
          width: "100%",
          height: "auto",
          display: "block",
          cursor: "crosshair",
        }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onPoint(
            {
              x: ((e.clientX - r.left) / r.width) * size.width,
              y: ((e.clientY - r.top) / r.height) * size.height,
            },
            (0.5 * size.width) / r.width,
          );
        }}
      />
      <svg
        viewBox={`0 0 ${size.width} ${size.height}`}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      >
        {marks.map((p, i) => (
          <g key={i}>
            <circle
              cx={p.x}
              cy={p.y}
              r={size.width / 70}
              fill="#22d3ee"
              stroke="white"
              strokeWidth={size.width / 350}
            />
            <text
              x={p.x + size.width / 60}
              y={p.y}
              fill="white"
              fontSize={size.width / 30}
            >
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
export default function OriginalSection({
  state,
  actions,
}: {
  state: UiState;
  actions: PanelActions;
}) {
  const [manager] = useState(() => new CandidateManager()),
    [service] = useState(() => new OriginalService()),
    [bridge] = useState(() => new AnalysisBridge());
  const [rows, setRows] = useState<Candidate[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [original, setOriginal] = useState<
      (Awaited<ReturnType<typeof imageExtractor>> & { display: string }) | null
    >(null),
    [variants, setVariants] = useState<SearchVariation[]>([]),
    [chosen, setChosen] = useState<string[]>(["full"]),
    [status, setStatus] = useState("ორიგინალი ფოტო ჯერ არ არის ჩატვირთული"),
    [busy, setBusy] = useState(false),
    [url, setUrl] = useState(""),
    [api, setApi] = useState(false),
    [results, setResults] = useState<Partial<Candidate>[]>([]),
    [mode, setMode] = useState("ai"),
    [manual, setManual] = useState(false),
    [pickBall, setPickBall] = useState(false),
    [pairs, setPairs] = useState<Correspondence[]>([]),
    [pending, setPending] = useState<Point | null>(null),
    [alignMode, setAlignMode] = useState<
      "similarity" | "affine" | "homography"
    >("homography"),
    [feature, setFeature] = useState("SIFT"),
    [layers, setLayers] = useState<OriginalLayers>({
      green: true,
      yellow: false,
      cyan: false,
      purple: false,
      preview: false,
      opacity: 0.45,
    });
  const node = useRef<HTMLDetailsElement>(null),
    overlay = useRef<OriginalOverlay | null>(null),
    alive = useRef(true),
    generation = useRef(0),
    resources = useRef<string[]>([]),
    searched = useRef(new Map<string, Partial<Candidate>[]>());
  const candidate = rows.find((r) => r.id === selected),
    combined = combinedPrediction(state.center, candidate),
    final = mode === "ai" ? { center: state.center, source: "ai" } : combined;
  useEffect(() => {
    alive.current = true;
    const root = node.current?.getRootNode();
    if (root instanceof ShadowRoot) overlay.current = new OriginalOverlay(root);
    return () => {
      alive.current = false;
      generation.current++;
      service.cancel();
      bridge.dispose();
      manager.dispose();
      overlay.current?.dispose();
      for (const url of resources.current) URL.revokeObjectURL(url);
    };
  }, [service, bridge, manager]);
  useEffect(
    () =>
      overlay.current?.update({
        enabled: state.settings.enabled && !!original,
        size: state.size,
        candidate,
        combined: mode === "combined" ? combined.center : null,
        layers,
      }),
    [
      state.settings.enabled,
      original,
      state.size,
      candidate,
      combined.center?.x,
      combined.center?.y,
      layers,
      mode,
    ],
  );
  function update(id: string, patch: Partial<Candidate>) {
    manager.update(id, patch);
    setRows([...manager.all()]);
  }
  async function job(action: () => Promise<void>) {
    if (busy) return;
    const gen = ++generation.current;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (alive.current && gen === generation.current)
        setStatus(
          error instanceof Error ? error.message : "შედარება ვერ შესრულდა",
        );
    } finally {
      if (alive.current && gen === generation.current) setBusy(false);
    }
  }
  async function load() {
    setStatus("ორიგინალი პიქსელების ჩატვირთვა…");
    const data = await imageExtractor();
    if (!alive.current) return;
    const display = URL.createObjectURL(data.blob);
    resources.current.push(display);
    setOriginal({ ...data, display });
    const v = await variations(data.blob, data.size, state.playersData);
    if (!alive.current) {
      v.forEach((v) => URL.revokeObjectURL(v.url));
      return;
    }
    resources.current.push(...v.map((v) => v.url));
    setVariants(v);
    setStatus(`${data.size.width} × ${data.size.height} · ორიგინალი მზადაა`);
  }

  async function add(
    blob: Blob,
    name: string,
    metadata: Partial<Candidate> = {},
  ) {
    const row = await manager.add(blob, name, metadata);
    if (!alive.current) return;
    setRows([...manager.all()]);
    setSelected(row.id);
    setPairs([]);
    setPending(null);
    setStatus("კანდიდატი დამატებულია; შეადარეთ გეომეტრია");
  }
  async function matchWorker(matrix?: Registration["matrix"]) {
    if (!original || !candidate?.blob) throw new Error("ჩატვირთეთ ორივე ფოტო");
    if (original.size.width * original.size.height > 12000000)
      throw new Error("შედარება მხარს უჭერს მაქსიმუმ 12 მეგაპიქსელს");
    const response = await bridge.request({
      type: "matching",
      game: await createImageBitmap(original.blob),
      candidate: await createImageBitmap(candidate.blob),
      matrix,
    });
    if (!alive.current) return null;
    return response.matching!;
  }
  async function compare() {
    setStatus("პერცეპტული ჰეშების და ფერების შედარება…");
    const result = await matchWorker();
    if (result && candidate)
      update(candidate.id, {
        similarity: result.similarity,
        status: "ჰეშები შედარებულია; გეომეტრია ჯერ არ შემოწმებულა",
      });
    setStatus(
      "საწყისი მსგავსება გამოთვლილია; ჰეში ზუსტ დამთხვევას არ ამტკიცებს",
    );
  }
  function playerRegions() {
    return state.playersData.map((p) => {
      const pts = [p.origin, ...(p.landmarks ?? [])];
      const x = Math.max(0, Math.min(...pts.map((p) => p.x)) - 30),
        y = Math.max(0, Math.min(...pts.map((p) => p.y)) - 30);
      return {
        x,
        y,
        width: Math.max(...pts.map((p) => p.x)) - x + 30,
        height: Math.max(...pts.map((p) => p.y)) - y + 30,
      };
    });
  }
  async function register() {
    if (!state.settings.originalService)
      throw new Error(
        "ჩართეთ ორიგინალის შედარების ლოკალური სერვისი გაფართოების მენიუში (127.0.0.1:8766)",
      );
    if (!original || !candidate?.blob) throw new Error("ჩატვირთეთ ორივე ფოტო");
    setStatus(`${feature}: ნიშნების დამთხვევა და RANSAC გასწორება…`);
    const result = validateRegistration(
      await service.request("register", {
        ...(await service.images(original.blob, candidate.blob)),
        method: feature,
        regions: playerRegions(),
      }),
    );
    if (!alive.current) return;
    update(candidate.id, {
      registration: result,
      selectedBall: undefined,
      balls: undefined,
      status: result.reason,
    });
    setStatus(result.reason);
    setLayers((l) => ({ ...l, cyan: true }));
  }
  async function align() {
    if (!candidate) throw new Error("აირჩიეთ კანდიდატი");
    const fit = manualRegistration(pairs, alignMode);
    setStatus("ხელით შესაბამისობების გასწორება და გადაფარვა…");
    const result = await matchWorker(fit.matrix);
    if (!result) return;
    const registration: Registration = {
      ...fit,
      verified: false,
      method: `manual ${alignMode}`,
      reason: "ხელით გასწორება; გადაამოწმეთ გადაფარვა",
      warped: result.warped,
      differenceOverlay: result.differenceOverlay,
      ssim: result.ssim,
    };
    update(candidate.id, {
      registration,
      selectedBall: undefined,
      status: registration.reason,
    });
    setLayers((l) => ({ ...l, preview: true }));
    setStatus(
      `ხელით გასწორება: ${fit.inliers}/${fit.matches}; მედიანა ${fit.medianError.toFixed(3)} პქ. დაადასტურეთ გადაფარვა.`,
    );
  }
  async function balls() {
    if (!state.settings.originalService)
      throw new Error(
        "ბურთის მოდელს სჭირდება ლოკალური სერვისი; ხელით მონიშვნა მუშაობს მის გარეშეც",
      );
    if (!original || !candidate?.blob) throw new Error("ჩატვირთეთ ორივე ფოტო");
    setStatus("YOLOX სპორტული ბურთების ამოცნობა და განსხვავების შემოწმება…");
    const result = await service.request("balls", {
      ...(await service.images(original.blob, candidate.blob)),
      matrix: candidate.registration?.matrix,
      method: feature,
      regions: playerRegions(),
    });
    if (!alive.current) return;
    const single =
      result.balls.length === 1 && result.balls[0].confirmed
        ? result.balls[0]
        : undefined;
    update(candidate.id, {
      selectedBall: single,
      balls: result.balls,
      status: `აღმოჩენილი ბურთები: ${result.balls.length}`,
    });
    setStatus(
      result.balls.length
        ? "აირჩიეთ ბურთი; ცალკეული ობიექტები გადაამოწმეთ"
        : "მოდელმა სპორტული ბურთი ვერ გამოავლინა. შესაძლებელია ხელით მონიშვნა.",
    );
  }
  function selectBall(ball: Ball) {
    if (!candidate?.registration?.matrix || !original)
      throw new Error("ჯერ გაასწორეთ ფოტოები");
    const gameCenter = transferCenter(
      candidate.registration.matrix,
      ball.candidateCenter,
      original.size,
    );
    const uncertainty =
      ball.candidateUncertainty === undefined
        ? ball.uncertainty
        : (coordinateUncertainty(
            candidate.registration.matrix,
            ball.candidateCenter,
            candidate.registration.p95Error ??
              candidate.registration.medianError ??
              0,
            ball.candidateUncertainty,
          ) ?? undefined);
    update(candidate.id, {
      selectedBall: { ...ball, gameCenter, uncertainty },
      status: "ცენტრი გადატანილია; ოფიციალური პასუხი შეიძლება განსხვავდებოდეს",
    });
  }
  async function search() {
    if (!original) {
      await load();
      return;
    }
    const selected = variants.filter((v) => chosen.includes(v.id));
    if (!selected.length) throw new Error("აირჩიეთ ძიების ვარიანტი");
    if (!api) {
      download(selected[0].blob, `spoter-search-${selected[0].id}.jpg`);
      window.open(searchProviders[0].url, "_blank", "noopener,noreferrer");
      setStatus("ატვირთეთ ჩამოტვირთული ვარიანტი პროვაიდერის გვერდზე");
      return;
    }
    const found: Partial<Candidate>[] = [];
    for (const v of selected) {
      setStatus(`SerpApi: ${v.name} — თქვენი მოქმედებით ატვირთვა…`);
      let rows = searched.current.get(v.hash);
      if (!rows) {
        const data = await service.request("search", {
          image: await base64(v.blob),
        });
        rows = data.results;
        searched.current.set(v.hash, rows!);
      }
      found.push(...rows!);
    }
    if (!alive.current) return;
    setResults(
      found.filter(
        (r, i, a) => a.findIndex((x) => x.imageUrl === r.imageUrl) === i,
      ),
    );
    setStatus(
      `ძიება დასრულდა: ${found.length} შედეგი; გეომეტრია ჯერ არ შემოწმებულა`,
    );
  }
  function candidatePoint(p: Point, pixelSigma = 0.5) {
    if (!candidate) return;
    if (pickBall) {
      try {
        selectBall({
          candidateCenter: p,
          method: "ხელით მონიშნული ცენტრი",
          candidateUncertainty: pixelSigma,
          confirmed: false,
        });
        setPickBall(false);
      } catch (error) {
        setStatus(String(error));
      }
      return;
    }
    if (manual) {
      setPending(p);
      setStatus("ახლა მონიშნეთ იგივე წერტილი თამაშის ფოტოზე პანელში");
    }
  }
  return (
    <details
      ref={node}
      className="sl-divider"
      data-testid="original-search-section"
      onToggle={(e) => {
        if (e.currentTarget.open && !original && !busy && state.photo)
          void job(load);
      }}
    >
      <summary>ორიგინალი ფოტოს ძიება</summary>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files);
          void job(async () => {
            for (const file of files) await add(file, file.name);
          });
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.items)
            .filter((i) => i.kind === "file")
            .map((i) => i.getAsFile())
            .filter((f): f is File => !!f);
          if (files.length) {
            e.preventDefault();
            e.stopPropagation();
            void job(async () => {
              for (const file of files) await add(file, "ბუფერიდან ფოტო");
            });
          }
        }}
      >
        <p className="sl-muted">
          ორიგინალი პიქსელები · ძიება მხოლოდ თქვენი მოქმედებით. API გასაღები
          ინახება ლოკალურ სერვისზე.
        </p>
        <button disabled={busy || !state.photo} onClick={() => void job(load)}>
          თამაშის ფოტოს ამოღება
        </button>
        <button disabled={busy} onClick={() => void job(search)}>
          ორიგინალის მოძებნა
        </button>
        {original && (
          <>
            <p className="sl-muted">
              {original.size.width} × {original.size.height} · ასპექტი{" "}
              {original.aspectRatio.toFixed(4)}
            </p>
            <button
              onClick={() =>
                download(
                  original.blob,
                  `spoter-original.${original.blob.type.includes("webp") ? "webp" : original.blob.type.includes("jpeg") ? "jpg" : "png"}`,
                )
              }
            >
              ფოტოს ჩამოტვირთვა
            </button>
            <a href={original.url} target="_blank" rel="noreferrer">
              ორიგინალი წყარო
            </a>
          </>
        )}
        <div className="sl-actions">
          {searchProviders.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                window.open(p.url, "_blank", "noopener,noreferrer");
                setStatus(
                  "ატვირთეთ არჩეული ვარიანტი პროვაიდერის ოფიციალურ გვერდზე",
                );
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        <Toggle
          label="SerpApi ავტომატური API ძიება"
          value={api}
          onChange={setApi}
        />
        {variants.map((v) => (
          <label key={v.id} className="sl-toggle">
            <span>{v.name}</span>
            <input
              type="checkbox"
              checked={chosen.includes(v.id)}
              onChange={(e) =>
                setChosen((c) =>
                  e.target.checked ? [...c, v.id] : c.filter((i) => i !== v.id),
                )
              }
            />
            <button
              onClick={() => download(v.blob, `spoter-search-${v.id}.jpg`)}
            >
              ჩამოტვირთვა
            </button>
          </label>
        ))}
        <p role="status" className="sl-status" data-testid="original-status">
          {busy && <i className="sl-spinner" />}
          {status}
        </p>
        <label className="sl-label">
          ორიგინალის ატვირთვა
          <input
            aria-label="ორიგინალის ატვირთვა"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void job(async () => {
                for (const file of files) await add(file, file.name);
              });
            }}
          />
        </label>
        <p className="sl-muted" tabIndex={0}>
          ჩააგდეთ ფოტო ან ჩასვით ბუფერიდან ამ სექციაში.
        </p>
        <input
          aria-label="კანდიდატის საჯარო URL"
          placeholder="https://…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button
          disabled={busy}
          onClick={() =>
            void job(async () => {
              const link = publicImageUrl(url);
              if (!link) throw new Error("საჭიროა საჯარო HTTPS სურათის URL");
              let blob: Blob;
              try {
                const r = await fetch(link, {
                  credentials: "omit",
                  signal: AbortSignal.timeout(20000),
                });
                if (!r.ok) throw new Error("CORS/HTTP");
                if (Number(r.headers.get("content-length")) > 8 * 1024 * 1024)
                  throw new Error("ფაილი ძალიან დიდია");
                blob = await r.blob();
                if (blob.size > 8 * 1024 * 1024)
                  throw new Error("ფაილი ძალიან დიდია");
              } catch {
                const data = await service.request("fetch", { url: link });
                blob = fromBase64(data.bytes);
              }
              await add(blob, "URL კანდიდატი", { imageUrl: link });
            })
          }
        >
          URL-ით დამატება
        </button>
        <p>აღმოჩენილი ფოტოები: {rows.length}</p>
        {results.map((r, i) => (
          <div key={r.imageUrl ?? i} className="sl-player">
            <span>{r.name ?? r.imageUrl?.slice(0, 65)}</span>
            {r.sourcePage && (
              <a
                href={publicImageUrl(r.sourcePage) ?? undefined}
                target="_blank"
                rel="noreferrer"
              >
                წყარო
              </a>
            )}
            <button
              disabled={busy}
              onClick={() =>
                void job(async () => {
                  const link = publicImageUrl(r.imageUrl ?? "");
                  if (!link) throw new Error("არავალიდური სურათის URL");
                  const data = await service.request("fetch", { url: link });
                  await add(fromBase64(data.bytes), "ძიების შედეგი", r);
                })
              }
            >
              კანდიდატის დამატება
            </button>
          </div>
        ))}
        <select
          aria-label="შედარების კანდიდატი"
          disabled={busy}
          value={selected ?? ""}
          onChange={(e) => {
            setSelected(e.target.value);
            setPairs([]);
            setPending(null);
          }}
        >
          <option value="">აირჩიეთ კანდიდატი</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.size?.width}×{r.size?.height}
            </option>
          ))}
        </select>
        {candidate && (
          <>
            <button
              onClick={() => {
                manager.remove(candidate.id);
                setRows([...manager.all()]);
                setSelected(null);
                setPairs([]);
              }}
            >
              კანდიდატის წაშლა
            </button>
            <p className="sl-muted">{candidate.status}</p>
            <button
              disabled={busy || !original}
              onClick={() => void job(compare)}
            >
              ფოტოების შედარება
            </button>
            <select
              aria-label="ნიშნების მეთოდი"
              value={feature}
              onChange={(e) => setFeature(e.target.value)}
            >
              {["SIFT", "AKAZE", "ORB"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button
              disabled={busy || !original}
              onClick={() => void job(register)}
            >
              ავტომატური გასწორება
            </button>
            <button
              disabled={busy || !original}
              onClick={() => {
                setManual(!manual);
                setPickBall(false);
                setStatus(
                  "მონიშნეთ კანდიდატის წერტილი, შემდეგ მისი შესაბამისობა თამაშის ფოტოზე პანელში",
                );
              }}
            >
              ხელით გასწორება
            </button>
            {candidate.similarity && (
              <p className="sl-muted">
                ფოტოების მსგავსება: pHash მანძილი {candidate.similarity.pHash}
                /63; dHash {candidate.similarity.dHash}/64; ფერების კვეთა{" "}
                {candidate.similarity.histogram.toFixed(3)}. ეს სანდოობის
                პროცენტი არ არის.
              </p>
            )}
            {original && candidate.url && candidate.size && (
              <>
                <SelectImage
                  url={candidate.url}
                  size={candidate.size}
                  label="კანდიდატი ორიგინალი შედარებისთვის"
                  onPoint={candidatePoint}
                  marks={[
                    ...pairs.map((p) => p.candidate),
                    ...(pending ? [pending] : []),
                    ...(candidate.selectedBall
                      ? [candidate.selectedBall.candidateCenter]
                      : []),
                  ]}
                />
                {(manual || pickBall) && (
                  <p className="sl-warn">
                    {pickBall
                      ? "მონიშნეთ ბურთის ცენტრი კანდიდატში"
                      : "პირველი წერტილი: კანდიდატი → მეორე წერტილი: თამაში"}
                  </p>
                )}
                {manual && (
                  <>
                    <SelectImage
                      url={original.display}
                      size={original.size}
                      label="თამაშის ფოტო შესაბამისობებისთვის"
                      marks={pairs.map((p) => p.game)}
                      onPoint={(game) => {
                        if (pending) {
                          setPairs((p) => [...p, { candidate: pending, game }]);
                          setPending(null);
                          setStatus("შესაბამისობა დამატებულია");
                        }
                      }}
                    />
                    <p>
                      შესაბამისობები: {pairs.length}
                      {pending ? " · ელოდება თამაშის წერტილს" : ""}
                    </p>
                    <details>
                      <summary>შესაბამისობების ზუსტი კოორდინატები</summary>
                      {pairs.map((pair, i) => (
                        <div key={i} className="sl-player">
                          {(["candidate", "game"] as const).map((side) =>
                            (["x", "y"] as const).map((axis) => (
                              <label key={side + axis} className="sl-row">
                                {i + 1}.{" "}
                                {side === "candidate" ? "კანდიდატი" : "თამაში"}{" "}
                                {axis.toUpperCase()}
                                <input
                                  aria-label={`შესაბამისობა ${i + 1} ${side} ${axis}`}
                                  type="number"
                                  step=".001"
                                  value={pair[side][axis]}
                                  onChange={(e) =>
                                    setPairs((rows) =>
                                      rows.map((p, j) =>
                                        j === i
                                          ? {
                                              ...p,
                                              [side]: {
                                                ...p[side],
                                                [axis]: +e.target.value,
                                              },
                                            }
                                          : p,
                                      ),
                                    )
                                  }
                                />
                              </label>
                            )),
                          )}
                          <button
                            onClick={() =>
                              setPairs((p) => p.filter((_, j) => j !== i))
                            }
                          >
                            შესაბამისობის წაშლა
                          </button>
                        </div>
                      ))}
                    </details>
                    <select
                      aria-label="ხელით გარდაქმნა"
                      value={alignMode}
                      onChange={(e) =>
                        setAlignMode(e.target.value as typeof alignMode)
                      }
                    >
                      <option value="similarity">მსგავსება · 2 წერტილი</option>
                      <option value="affine">აფინური · 3 წერტილი</option>
                      <option value="homography">
                        ჰომოგრაფია · 4+ წერტილი
                      </option>
                    </select>
                    <button disabled={busy} onClick={() => void job(align)}>
                      შესაბამისობებით გასწორება
                    </button>
                    <button
                      onClick={() => {
                        setPairs((p) => p.slice(0, -1));
                        setPending(null);
                      }}
                    >
                      წერტილის გაუქმება
                    </button>
                  </>
                )}
              </>
            )}
            {candidate.registration?.matrix && (
              <>
                <p className="sl-muted">
                  მეთოდი: {candidate.registration.method}
                  <br />
                  დამთხვევის ხარისხი:{" "}
                  {candidate.registration.verified
                    ? "შემოწმებული / დადასტურებული"
                    : "დაუდასტურებელი"}
                  ; გასწორების ცდომილება:{" "}
                  {candidate.registration.medianError?.toFixed(3) ?? "—"} პქ;
                  ინლაიერები {candidate.registration.inliers ?? "—"}/
                  {candidate.registration.matches ?? "—"}; SSIM{" "}
                  {candidate.registration.ssim?.toFixed(4) ?? "—"}
                </p>
                {candidate.registration.method.startsWith("manual") && (
                  <button
                    onClick={() => {
                      update(candidate.id, {
                        registration: {
                          ...candidate.registration!,
                          verified: true,
                          reason: "მომხმარებელმა ხელით გასწორება დაადასტურა",
                        },
                      });
                      setStatus(
                        "ხელით გასწორება დადასტურებულია; გადაამოწმეთ განსხვავებები",
                      );
                    }}
                  >
                    ხელით გასწორების დადასტურება
                  </button>
                )}
                <button disabled={busy} onClick={() => void job(balls)}>
                  ბურთის ამოცნობა
                </button>
                <button
                  onClick={() => {
                    setPickBall(!pickBall);
                    setManual(false);
                  }}
                >
                  ბურთის ხელით მონიშვნა
                </button>
                <button
                  onClick={() =>
                    setLayers((l) => ({ ...l, yellow: !l.yellow }))
                  }
                >
                  განსხვავებების ჩვენება
                </button>
                {candidate.balls?.map((ball, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      try {
                        selectBall(ball);
                      } catch (error) {
                        setStatus(String(error));
                      }
                    }}
                  >
                    ბურთი {i + 1} · {ball.candidateCenter.x.toFixed(1)},{" "}
                    {ball.candidateCenter.y.toFixed(1)} ·{" "}
                    {ball.confirmed
                      ? "განსხვავებით შემოწმებული"
                      : "გადასამოწმებელი"}
                  </button>
                ))}
                {candidate.registration.regions?.map((region, i) => (
                  <button
                    key={`region-${i}`}
                    onClick={() => {
                      try {
                        const inv = inverse(candidate.registration!.matrix!);
                        const point = inv && transform(inv, region.center);
                        if (!point)
                          throw new Error("რეგიონის გადატანა ვერ შესრულდა");
                        selectBall({
                          candidateCenter: point,
                          method: region.method,
                          confirmed: false,
                        });
                      } catch (error) {
                        setStatus(String(error));
                      }
                    }}
                  >
                    განსხვავებული ობიექტი {i + 1} · იდენტობა გადასამოწმებელია
                  </button>
                ))}
                {candidate.selectedBall && (
                  <>
                    <label className="sl-row">
                      ბურთის კანდიდატი X
                      <input
                        aria-label="ბურთის კანდიდატი X"
                        type="number"
                        step=".001"
                        value={candidate.selectedBall.candidateCenter.x}
                        onChange={(e) => {
                          try {
                            selectBall({
                              ...candidate.selectedBall!,
                              candidateCenter: {
                                ...candidate.selectedBall!.candidateCenter,
                                x: +e.target.value,
                              },
                              method: "ხელით შესწორებული ცენტრი",
                              confirmed: false,
                            });
                          } catch (error) {
                            setStatus(String(error));
                          }
                        }}
                      />
                    </label>
                    <label className="sl-row">
                      ბურთის კანდიდატი Y
                      <input
                        aria-label="ბურთის კანდიდატი Y"
                        type="number"
                        step=".001"
                        value={candidate.selectedBall.candidateCenter.y}
                        onChange={(e) => {
                          try {
                            selectBall({
                              ...candidate.selectedBall!,
                              candidateCenter: {
                                ...candidate.selectedBall!.candidateCenter,
                                y: +e.target.value,
                              },
                              method: "ხელით შესწორებული ცენტრი",
                              confirmed: false,
                            });
                          } catch (error) {
                            setStatus(String(error));
                          }
                        }}
                      />
                    </label>
                    <p>
                      ბურთის აღმოჩენის სტატუსი: {candidate.selectedBall.method}
                      <br />
                      კანდიდატი X/Y:{" "}
                      {candidate.selectedBall.candidateCenter.x.toFixed(
                        3,
                      )}, {candidate.selectedBall.candidateCenter.y.toFixed(3)}
                      <br />
                      ცენტრის X კოორდინატი:{" "}
                      <b data-testid="original-x">
                        {candidate.selectedBall.gameCenter?.x.toFixed(3)}
                      </b>
                      <br />
                      ცენტრის Y კოორდინატი:{" "}
                      <b data-testid="original-y">
                        {candidate.selectedBall.gameCenter?.y.toFixed(3)}
                      </b>
                      <br />
                      შეფასებული არეალი:{" "}
                      {candidate.selectedBall.uncertainty?.toFixed(2) ??
                        "არ არის კალიბრირებული"}
                    </p>
                    <button
                      onClick={() => {
                        try {
                          selectBall(candidate.selectedBall!);
                          setStatus("ცენტრი გადატანილია ორიგინალ პიქსელებში");
                        } catch (error) {
                          setStatus(String(error));
                        }
                      }}
                    >
                      ცენტრის გამოთვლა
                    </button>
                    <Toggle
                      label="ბურთის იდენტობა და ცენტრი გადავამოწმე"
                      value={candidate.selectedBall.confirmed}
                      onChange={(confirmed) =>
                        update(candidate.id, {
                          selectedBall: {
                            ...candidate.selectedBall!,
                            confirmed,
                          },
                        })
                      }
                    />
                  </>
                )}
              </>
            )}
          </>
        )}
        <label className="sl-label">
          პროგნოზის წყარო
          <select
            aria-label="პროგნოზის წყარო"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setLayers((l) => ({
                ...l,
                green: e.target.value !== "ai",
                purple: e.target.value === "combined",
              }));
            }}
          >
            <option value="ai">AI Prediction</option>
            <option value="original">Original Image Matching</option>
            <option value="combined">Combined Analysis</option>
          </select>
        </label>
        <button
          onClick={() => {
            setMode("combined");
            setLayers((l) => ({ ...l, purple: true, green: true }));
          }}
        >
          შედეგების გაერთიანება
        </button>
        <p className="sl-muted">
          საბოლოო წყარო:{" "}
          {final.source === "verified-original"
            ? "შემოწმებული ორიგინალი"
            : "AI — ორიგინალი არ არის დადასტურებული"}
          ;{" "}
          {final.center
            ? `X ${final.center.x.toFixed(3)} · Y ${final.center.y.toFixed(3)}`
            : "ცენტრი არ არის"}
          . ოფიციალური თამაშის ცენტრთან იდენტურობა გარანტირებული არ არის.
        </p>
        <Toggle
          label="წითელი · AI ცენტრი"
          value={state.settings.showCenter}
          onChange={(showCenter) => actions.update({ showCenter })}
        />
        {(
          [
            ["green", "მწვანე · ორიგინალის ცენტრი"],
            ["yellow", "ყვითელი · განსხვავებები"],
            ["cyan", "ცისფერი · შესაბამისი ნიშნები"],
            ["purple", "იისფერი · გაერთიანებული ცენტრი"],
            ["preview", "გამჭვირვალე გადაფარვა"],
          ] as const
        ).map(([key, label]) => (
          <Toggle
            key={key}
            label={label}
            value={layers[key]}
            onChange={(v) => setLayers((l) => ({ ...l, [key]: v }))}
          />
        ))}
        <label className="sl-label">
          გადაფარვის გამჭვირვალობა
          <input
            aria-label="გადაფარვის გამჭვირვალობა"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={layers.opacity}
            onChange={(e) =>
              setLayers((l) => ({ ...l, opacity: +e.target.value }))
            }
          />
        </label>
      </div>
    </details>
  );
}
