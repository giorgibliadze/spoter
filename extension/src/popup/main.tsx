import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import {
  DEFAULT_SETTINGS,
  onSettings,
  readSettings,
  updateSettings,
  sanitizeSettings,
} from "~/utils/settings";
import { Toggle, VisualSettings } from "~/components/Controls";
import type { Settings, PublicStatus } from "~/types";
import "~/components/ui.css";
function Popup() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS),
    [status, setStatus] = useState<PublicStatus | null>(null),
    [message, setMessage] = useState(""),
    [ready, setReady] = useState(false);
  useEffect(() => {
    void readSettings()
      .then(setSettings)
      .then(() => setReady(true));
    const off = onSettings(setSettings);
    void chrome.runtime
      .sendMessage({ type: "ACTIVE_STATUS" })
      .then((response) => setStatus(response?.status ?? null))
      .catch(() => {});
    return off;
  }, []);
  const update = (patch: Partial<Settings>) => {
    setSettings((current) => sanitizeSettings({ ...current, ...patch }));
    void updateSettings(patch)
      .then(setSettings)
      .catch(() => setMessage("პარამეტრები ვერ შეინახა."));
  };
  async function exportHistory() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PRACTICE_LIST",
      });
      const rows = response?.records ?? [];
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "sightlines-practice.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`ექსპორტირებულია ${rows.length} შედარება.`);
    } catch {
      setMessage("შედეგები ვერ გამოიტანა.");
    }
  }
  return (
    <main className="sl-popup">
      <h1>◎ ბურთის ცენტრი</h1>
      <p className="sl-muted">ადგილობრივი ანალიზი Spoter-ის ფოტოზე</p>
      <fieldset disabled={!ready} style={{ border: 0, padding: 0, margin: 0 }}>
        <Toggle
          label="გაფართოება ჩართულია"
          value={settings.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        <Toggle
          label="ავტომატური ანალიზი"
          value={settings.automatic}
          onChange={(automatic) => update({ automatic })}
        />
        <Toggle
          label="მცურავი პანელი"
          value={settings.showPanel}
          onChange={(showPanel) => update({ showPanel })}
        />
        <Toggle label="სამიზნის ჩვენება" value={settings.showTarget} onChange={(showTarget) => update({ showTarget })} />
          <Toggle
          label="ცენტრის ჩვენება"
          value={settings.showCenter}
          onChange={(showCenter) => update({ showCenter })}
        />
        <Toggle
          label="მზერის ხაზები"
          value={settings.showRays}
          onChange={(showRays) => update({ showRays })}
        />
        <label className="sl-label">
          მუშაობის რეჟიმი
          <select
            aria-label="მუშაობის რეჟიმი"
            value={settings.mode}
            onChange={(e) =>
              update({ mode: e.target.value as Settings["mode"] })
            }
          >
            <option value="automatic">ავტომატური</option>
            <option value="hybrid">შერეული</option>
            <option value="manual">ხელით</option>
          </select>
        </label>
        <Toggle
          label="ხელით რეჟიმი"
          value={settings.mode === "manual"}
          onChange={(manual) =>
            update({ mode: manual ? "manual" : "automatic" })
          }
        />
        <Toggle
          label="სახის წერტილები"
          value={settings.showLandmarks}
          onChange={(showLandmarks) => update({ showLandmarks })}
        />
        <Toggle
          label="სხეულის ანალიზი"
          value={settings.showBody}
          onChange={(showBody) => update({ showBody })}
        />
        <Toggle
          label="სითბური რუკა"
          value={settings.showHeatmap}
          onChange={(showHeatmap) => update({ showHeatmap })}
        />
        <Toggle
          label="ლოკალური Gaze-LLE სერვისი"
          value={settings.localGaze}
          onChange={(localGaze) => {
            if (!localGaze) {
              update({ localGaze: false });
              return;
            }
            void chrome.permissions
              .request({ origins: ["http://127.0.0.1/*"] })
              .then((granted) => {
                if (granted) update({ localGaze: true });
                else setMessage("ლოკალური სერვისის წვდომა არ გაიცა.");
              })
              .catch(() =>
                setMessage("ლოკალურ სერვისთან კავშირი ვერ დამყარდა."),
              );
          }}
        />
        <p className="sl-muted">
          Gaze-LLE: 127.0.0.1:8765 · მხოლოდ ორიგინალი ფოტო და თავების არეები
          გადაეცემა თქვენს კომპიუტერზე გაშვებულ სერვისს.
        </p>
        <Toggle
          label="ორიგინალის შედარების ლოკალური სერვისი"
          value={settings.originalService}
          onChange={(originalService) => {
            if (!originalService) {
              update({ originalService: false });
              return;
            }
            void chrome.permissions
              .request({ origins: ["http://127.0.0.1/*"] })
              .then((granted) => {
                if (granted) update({ originalService: true });
                else setMessage("ლოკალური სერვისის წვდომა არ გაიცა.");
              });
          }}
        />
        <p className="sl-muted">
          OpenCV: 127.0.0.1:8766. API ძიება მხოლოდ თქვენი მოქმედებით;
          SERPAPI_API_KEY ინახება სერვისზე.
        </p>
        <VisualSettings settings={settings} update={update} />
        <Toggle
          label="ვარჯიშის შედეგის შემოწმება"
          value={settings.validatePractice}
          onChange={(validatePractice) => update({ validatePractice })}
        />
        <div className="sl-status">
          <strong>მოდელების მდგომარეობა</strong>
          <br />
          {status?.modelStatus ?? "გახსენით Spoter-ის თამაშის ფოტო."}
          {status && (
            <>
              <br />
              {status.stage}
              <br />
              მოთამაშეები: {status.players}
              <br />
              {status.center
                ? `X ${status.center.x.toFixed(2)} · Y ${status.center.y.toFixed(2)}`
                : "ცენტრი ჯერ არ არის გამოთვლილი"}
            </>
          )}
        </div>
        <div className="sl-actions">
          <button
            onClick={() =>
              void chrome.runtime
                .sendMessage({ type: "RESET_SETTINGS" })
                .then(() => {
                  setSettings(DEFAULT_SETTINGS);
                  setMessage("პარამეტრები აღდგენილია.");
                })
            }
          >
            პარამეტრების აღდგენა
          </button>
          <button onClick={exportHistory}>შედარებების ექსპორტი</button>
        </div>
      </fieldset>
      {message && (
        <p role="status" className="sl-muted">
          {message}
        </p>
      )}
      <p className="sl-muted">
        ფოტოები მუშავდება მოწყობილობაზე. გაფართოება არ დებს და არ აგზავნის
        არჩევანს საიტზე. სანდოობა ევრისტიკულია.
      </p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Popup />);
