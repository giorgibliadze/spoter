import SpatialDiagnostics from "./SpatialDiagnostics";
import LocalVlmSection from "~/local-vlm/LocalVlmSection";
import { methodNames } from "~/prediction/result";
import { useEffect, useRef, useState } from "react";
import type { Settings, UiState, Player } from "~/types";
import OriginalSection from "~/original-image/OriginalSection";
import { Toggle, VisualSettings } from "./Controls";
export type PanelActions = {
  freeAnalyze: (
    model: import("~/local-vlm/types").BrowserModel,
    device: "auto" | "wasm",
  ) => void;
  cancelFree: () => void;
  copyCoordinates: () => void;
  copyDiagnostics: () => void;
  update: (patch: Partial<Settings>) => void;
  analyze: (force?: boolean) => void;
  clear: () => void;
  manual: () => void;
  edit: (id: string, patch: Partial<Player>) => void;
  angle: (id: string, degrees: number) => void;
  remove: (id: string) => void;
  select: (id: string) => void;
  undo: () => void;
  face: () => void;
  correction: (id: string, degrees: number) => void;
  reset: (id: string) => void;
};
export default function Panel({
  state,
  actions,
  anchor,
}: {
  state: UiState;
  actions: PanelActions;
  anchor: { x: number; y: number };
}) {
  const panel = useRef<HTMLElement>(null),
    drag = useRef<{ x: number; y: number; left: number; top: number } | null>(
      null,
    );
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  useEffect(
    () => setPosition(null),
    [state.settings.panelX, state.settings.panelY],
  );
  const x = position?.x ?? state.settings.panelX ?? anchor.x,
    y = position?.y ?? state.settings.panelY ?? anchor.y;
  return (
    <aside
      ref={panel}
      className="sl-panel"
      aria-label="ბურთის ცენტრის პანელი"
      style={{
        left: Math.max(
          8,
          Math.min(innerWidth - Math.min(292, innerWidth - 16) - 8, x),
        ),
        top: Math.max(8, Math.min(innerHeight - 45, y)),
        display:
          state.settings.enabled && state.settings.showPanel ? "block" : "none",
      }}
    >
      <header
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          const rect = panel.current!.getBoundingClientRect();
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            left: rect.left,
            top: rect.top,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setPosition({
            x: Math.max(
              8,
              Math.min(
                innerWidth - Math.min(292, innerWidth - 16) - 8,
                drag.current.left + e.clientX - drag.current.x,
              ),
            ),
            y: Math.max(
              8,
              Math.min(
                innerHeight - 45,
                drag.current.top + e.clientY - drag.current.y,
              ),
            ),
          });
        }}
        onPointerUp={() => {
          if (drag.current && position)
            actions.update({ panelX: position.x, panelY: position.y });
          drag.current = null;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <span className="sl-title">◎ ბურთის ცენტრი</span>
        <button
          aria-label={
            state.settings.collapsed ? "პანელის გაშლა" : "პანელის ჩაკეცვა"
          }
          onClick={() =>
            actions.update({ collapsed: !state.settings.collapsed })
          }
        >
          {state.settings.collapsed ? "+" : "−"}
        </button>
        <button
          aria-label="პანელის დამალვა"
          onClick={() => actions.update({ showPanel: false })}
        >
          ×
        </button>
      </header>
      {!state.settings.collapsed && (
        <main>
          <div className="sl-actions">
            <button
              className="sl-primary"
              disabled={state.busy}
              onClick={() => actions.analyze(false)}
            >
              AI ანალიზი
            </button>
            <button disabled={state.busy} onClick={() => actions.analyze(true)}>
              ხელახალი ანალიზი
            </button>
          </div>
          <LocalVlmSection
            state={state}
            analyze={actions.freeAnalyze}
            cancel={actions.cancelFree}
          />
          <div className="sl-stage" role="status">
            {state.busy && <i className="sl-spinner" />}
            {state.stage}
          </div>
          <div className="sl-metrics">
            <div>
              <small>X კოორდინატი</small>
              <b data-testid="sl-x">{state.center?.x.toFixed(2) ?? "—"}</b>
            </div>
            <div>
              <small>Y კოორდინატი</small>
              <b data-testid="sl-y">{state.center?.y.toFixed(2) ?? "—"}</b>
            </div>
            <div>
              <small>აღმოჩენილი მოთამაშეები</small>
              <b>{state.players}</b>
            </div>
            <div>
              <small>დამუშავების დრო</small>
              <b className="sl-small">
                {state.duration ? `${state.duration.toFixed(0)} მწმ` : "—"}
              </b>
            </div>
          </div>
          <p className="sl-muted">
            ანალიზის ხარისხი: {state.quality}
            <br />
            {state.size.width
              ? `${state.size.width} × ${state.size.height} · ორიგინალი პიქსელები`
              : ""}
          </p>
          {state.result && (
            <p
              className="sl-muted"
              data-testid="prediction-outcome"
              data-status={state.result.status}
            >
              გამოთვლის მეთოდი:{" "}
              {
                methodNames[
                  (state.predictionStale
                    ? state.prediction?.result
                    : state.result
                  )?.method ?? "none"
                ]
              }
              <br />
              {state.predictionStale
                ? "წინა შეფასება — ახალი შედეგი ჯერ არ დადასტურებულა"
                : state.result.status === "approximate"
                  ? "მიახლოებითი პროგნოზი · სანდოობა: დაბალი"
                  : state.result.status === "error"
                    ? "ტექნიკური შეცდომა"
                    : state.result.message}
            </p>
          )}
          <div className="sl-actions">
            <button disabled={!state.center} onClick={actions.copyCoordinates}>
              კოორდინატების კოპირება
            </button>
            <button onClick={actions.copyDiagnostics}>
              დიაგნოსტიკის კოპირება
            </button>
          </div>
          <label className="sl-label">
            მუშაობის რეჟიმი
            <select
              aria-label="მუშაობის რეჟიმი"
              value={state.settings.mode}
              onChange={(e) =>
                actions.update({ mode: e.target.value as Settings["mode"] })
              }
            >
              <option value="automatic">ავტომატური</option>
              <option value="hybrid">შერეული</option>
              <option value="manual">ხელით</option>
            </select>
          </label>
          <Toggle
            label="დიაგნოსტიკური რეჟიმი"
            value={state.settings.debug}
            onChange={(debug) => actions.update({ debug })}
          />
          {state.settings.debug && (
            <div className="sl-muted">
              <SpatialDiagnostics
                prediction={state.prediction}
                players={state.playersData}
              />
              ლურჯი — თავი; მწვანე — კალიბრირებული მზერა / ირისი; ყვითელი —
              მოდელის ან ხელით მიმართულება; წითელი — ცენტრი.
              <br />
              აღმოჩენილი სახეები:{" "}
              {state.playersData.filter((p) => p.faceBox).length}
              <br />
              გაანალიზებული მზერები:{" "}
              {state.playersData.filter((p) => p.gazeValid).length}
              <br />
              ხელით მიმართულებები:{" "}
              {
                state.playersData.filter(
                  (p) => p.source === "manual" && p.enabled,
                ).length
              }
              <br />
              გაზომილი თვალები:{" "}
              {state.playersData.reduce(
                (n, p) => n + (p.eyes?.filter((e) => e.usable).length ?? 0),
                0,
              )}
              <br />
              Gaze-LLE რუკები:{" "}
              {state.playersData.filter((p) => p.modelAttention).length}
              <br />
              თავის პოზის შეფასებები:{" "}
              {state.playersData.filter((p) => p.poseDirection).length}
              <br />
              შერწყმაში გამოყენებული მიმართულებები:{" "}
              {state.prediction?.used.length ?? 0}
              <br />
              გამოთვლის მეთოდი:{" "}
              {methodNames[state.prediction?.result?.method ?? "none"]}
              {state.playersData.map((p, i) => (
                <p key={p.id}>
                  {i + 1}. {p.detectionMethod ?? "ხელით / სხეული"} · კუთხე{" "}
                  {(
                    (Math.atan2(
                      p.target.y - p.origin.y,
                      p.target.x - p.origin.x,
                    ) *
                      180) /
                    Math.PI
                  ).toFixed(1)}
                  °<br />
                  {p.faceOriginalPreview && (
                    <img
                      src={p.faceOriginalPreview}
                      alt={`${p.name} საწყისი სახის არე`}
                      width="192"
                      height="192"
                      style={{ display: "block", maxWidth: "100%" }}
                    />
                  )}
                  {p.facePreview && (
                    <img
                      src={p.facePreview}
                      alt={`${p.name} ორიგინალი სახე და თვალის წერტილები`}
                      width="192"
                      height="192"
                      style={{ display: "block", maxWidth: "100%" }}
                    />
                  )}
                  თავი:{" "}
                  {p.poseDirection
                    ? (
                        (Math.atan2(p.poseDirection.y, p.poseDirection.x) *
                          180) /
                        Math.PI
                      ).toFixed(1) + "°"
                    : "მიუწვდომელია"}
                  ; 3D yaw {p.yaw?.toFixed(1) ?? "—"}°, pitch{" "}
                  {p.pitch?.toFixed(1) ?? "—"}°, roll{" "}
                  {p.roll?.toFixed(1) ?? "—"}°<br />
                  {p.rejectionReason ?? p.quality}
                  <br />
                  {p.refinementRuns !== undefined &&
                    `წარმატებული ინფერენსები: ${p.refinementRuns}; თვალების მდებარეობის გაფანტვა: ${p.refinementSpread?.toFixed(2)} პქ`}
                  <br />
                  {p.eyes?.map((eye) => (
                    <span key={eye.side} style={{ display: "block" }}>
                      {eye.side === "left" ? "მარცხენა" : "მარჯვენა"} თვალი: u=
                      {eye.u?.toFixed(3) ?? "—"}, v={eye.v?.toFixed(3) ?? "—"};
                      სიგანე {eye.width?.toFixed(2) ?? "—"} პქ; გახსნა{" "}
                      {eye.aperture?.toFixed(2) ?? "—"} პქ.{" "}
                      {eye.reasons.length
                        ? eye.reasons.join("; ")
                        : "ირისის გეომეტრია გაზომილია; მზერის კალიბრაცია არ არის"}
                    </span>
                  ))}
                  {p.modelAttention && (
                    <span>
                      Gaze-LLE:{" "}
                      {p.modelAttention.inFrame === null
                        ? "კადრში ყოფნის შეფასება არ არის"
                        : p.modelAttention.inFrame >= 0.5
                          ? "კადრში ყურადღება"
                          : "კადრს გარეთ ყურადღება"}
                      . სანდოობა არაკალიბრირებულია.
                    </span>
                  )}
                  <br />
                  თვალის მიმართულება:{" "}
                  {p.eyeDirection
                    ? "კალიბრირებული"
                    : "მიუწვდომელია — მხოლოდ ირისის გაზომვა"}
                </p>
              ))}
            </div>
          )}
          <button disabled={!state.photo || state.busy} onClick={actions.face}>
            გამოტოვებული სახის მონიშვნა
          </button>
          <Toggle
            label="სამიზნის ჩვენება"
            value={state.settings.showTarget}
            onChange={(showTarget) => actions.update({ showTarget })}
          />
          <Toggle
            label="ცენტრის ჩვენება"
            value={state.settings.showCenter}
            onChange={(showCenter) => actions.update({ showCenter })}
          />
          <Toggle
            label="მზერის ხაზები"
            value={state.settings.showRays}
            onChange={(showRays) => actions.update({ showRays })}
          />
          <Toggle
            label="სახის წერტილები"
            value={state.settings.showLandmarks}
            onChange={(showLandmarks) => actions.update({ showLandmarks })}
          />
          <Toggle
            label="სხეულის ანალიზი"
            value={state.settings.showBody}
            onChange={(showBody) => actions.update({ showBody })}
          />
          <Toggle
            label="სითბური რუკა"
            value={state.settings.showHeatmap}
            onChange={(showHeatmap) => actions.update({ showHeatmap })}
          />
          <div className="sl-actions sl-divider">
            <button
              className={state.editing ? "active" : ""}
              disabled={!state.photo}
              onClick={actions.manual}
            >
              {state.editing ? "კორექციის დასრულება" : "ხელით კორექტირება"}
            </button>
            <button onClick={actions.undo} disabled={!state.photo}>
              უკან
            </button>
            <button onClick={actions.clear} disabled={!state.photo}>
              გასუფთავება
            </button>
            <button onClick={() => actions.update({ showPanel: false })}>
              დამალვა
            </button>
          </div>
          {state.editing && (
            <p className="sl-warn">
              მონიშნეთ თვალები, შემდეგ მზერის მიმართულება. გადაათრიეთ წერტილები.
              Esc — დასრულება. საიტზე წერტილი არ დაისმება.
            </p>
          )}
          <details className="sl-divider">
            <summary>
              მოთამაშეების კორექცია · {state.playersData.length}
            </summary>
            {state.playersData.map((p) => (
              <div
                key={p.id}
                className={
                  "sl-player " + (state.selected === p.id ? "selected" : "")
                }
                onClick={() => actions.select(p.id)}
              >
                <div className="sl-player-head">
                  <input
                    aria-label={`${p.name} ჩართვა`}
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) =>
                      actions.edit(p.id, { enabled: e.target.checked })
                    }
                  />
                  <strong style={{ color: p.color }}>{p.name}</strong>
                  <button
                    aria-label={`${p.name} წაშლა`}
                    onClick={(e) => {
                      e.stopPropagation();
                      actions.remove(p.id);
                    }}
                  >
                    ×
                  </button>
                </div>
                <p className="sl-warn">
                  {p.quality ?? "ხელით მონიშნული მიმართულება"}
                </p>
                <label className="sl-label">
                  კუთხე{" "}
                  <span>
                    {(
                      (Math.atan2(
                        p.target.y - p.origin.y,
                        p.target.x - p.origin.x,
                      ) *
                        180) /
                      Math.PI
                    ).toFixed(1)}
                    °
                  </span>
                  <input
                    aria-label={`${p.name} კუთხე`}
                    type="range"
                    min="-180"
                    max="180"
                    step=".1"
                    value={
                      (Math.atan2(
                        p.target.y - p.origin.y,
                        p.target.x - p.origin.x,
                      ) *
                        180) /
                      Math.PI
                    }
                    onChange={(e) => actions.angle(p.id, +e.target.value)}
                  />
                </label>
                <label className="sl-label">
                  კუთხის კორექცია ±90°{" "}
                  <span>{(p.angleCorrection ?? 0).toFixed(1)}°</span>
                  <input
                    aria-label={`${p.name} კუთხის კორექცია`}
                    type="range"
                    min="-90"
                    max="90"
                    step=".1"
                    value={p.angleCorrection ?? 0}
                    onChange={(e) => actions.correction(p.id, +e.target.value)}
                  />
                </label>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.reset(p.id);
                  }}
                >
                  ავტომატური მნიშვნელობის აღდგენა
                </button>
                <label className="sl-label">
                  წონა <span>{p.weight.toFixed(2)}</span>
                  <input
                    aria-label={`${p.name} წონა`}
                    type="range"
                    min=".05"
                    max="1"
                    step=".05"
                    value={p.weight}
                    onChange={(e) =>
                      actions.edit(p.id, { weight: +e.target.value })
                    }
                  />
                </label>
                <label className="sl-label">
                  კუთხის ცდომილება <span>±{p.uncertainty}°</span>
                  <input
                    aria-label={`${p.name} ცდომილება`}
                    type="range"
                    min="1"
                    max="60"
                    value={p.uncertainty}
                    onChange={(e) =>
                      actions.edit(p.id, { uncertainty: +e.target.value })
                    }
                  />
                </label>
                {p.posture && <p className="sl-muted">{p.posture}</p>}
              </div>
            ))}
          </details>
          <OriginalSection
            key={state.originalKey ?? ""}
            state={state}
            actions={actions}
          />
          <VisualSettings settings={state.settings} update={actions.update} />
          <Toggle
            label="ვარჯიშის შედეგის შემოწმება"
            value={state.settings.validatePractice}
            onChange={(validatePractice) =>
              actions.update({ validatePractice })
            }
          />
          {state.practice && (
            <div className="sl-practice">
              გამჟღავნებამდე:{" "}
              <b>
                {state.practice.predicted.x.toFixed(2)},{" "}
                {state.practice.predicted.y.toFixed(2)}
              </b>
              <br />
              რეალური:{" "}
              <b>
                {state.practice.actual.x.toFixed(2)},{" "}
                {state.practice.actual.y.toFixed(2)}
              </b>
              <br />X / Y შეცდომა:{" "}
              <b>
                {state.practice.dx.toFixed(2)} / {state.practice.dy.toFixed(2)}
              </b>
              <br />
              მანძილი: <b>{state.practice.error.toFixed(2)} პქ</b>
            </div>
          )}
          {state.validationNote && (
            <p className="sl-warn">{state.validationNote}</p>
          )}
          <p className="sl-muted">
            ნიშნული არ დებს და არ აგზავნის არჩევანს საიტზე. შედეგი მიახლოებითია;
            ცუდი ხილვადობისას გამოიყენეთ ხელით კორექცია.
          </p>
        </main>
      )}
    </aside>
  );
}
