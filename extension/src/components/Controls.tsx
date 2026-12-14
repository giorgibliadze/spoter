import type { Settings } from "~/types";
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="sl-toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
export function VisualSettings({
  settings,
  update,
}: {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}) {
  return (
    <details>
      <summary>ანალიზისა და ნიშნულის პარამეტრები</summary>
      <label className="sl-label">
        სიმულაციების რაოდენობა
        <select
          value={settings.samples}
          onChange={(e) => update({ samples: +e.target.value })}
        >
          {[1000, 5000, 10000, 25000, 50000].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <Toggle
        label="გამონაკლისების გამორიცხვა"
        value={settings.robust}
        onChange={(robust) => update({ robust })}
      />
      {(
        [
          { key: "dotSize", label: "ცენტრის წერტილი", min: 1, max: 16 },
          { key: "crosshairSize", label: "ჯვრის ზომა", min: 8, max: 80 },
          { key: "ringSize", label: "წრის ზომა", min: 4, max: 100 },
          { key: "lineWidth", label: "ხაზის სისქე", min: 0.5, max: 4 },
        ] as const
      ).map((v) => (
        <label className="sl-row" key={v.key}>
          {v.label}
          <input
            aria-label={v.label}
            type="number"
            min={v.min}
            max={v.max}
            step={v.key === "lineWidth" ? 0.5 : 1}
            value={settings[v.key]}
            onChange={(e) => update({ [v.key]: +e.target.value })}
          />
        </label>
      ))}
      <label className="sl-row">
        ნიშნულის ფერი
        <input
          aria-label="ნიშნულის ფერი"
          type="color"
          value={settings.markerColor}
          onChange={(e) => update({ markerColor: e.target.value })}
        />
      </label>
      <label className="sl-row">
        წრის ფერი
        <input
          aria-label="წრის ფერი"
          type="color"
          value={settings.outlineColor}
          onChange={(e) => update({ outlineColor: e.target.value })}
        />
      </label>
      <Toggle
        label="ცდომილების არეალი"
        value={settings.showUncertainty}
        onChange={(showUncertainty) => update({ showUncertainty })}
      />
      <label className="sl-label">
        სითბური რუკის ინტენსივობა <span>{settings.heatOpacity.toFixed(2)}</span>
        <input
          aria-label="სითბური რუკის ინტენსივობა"
          type="range"
          min="0"
          max="1"
          step=".05"
          value={settings.heatOpacity}
          onChange={(e) => update({ heatOpacity: +e.target.value })}
        />
      </label>
      <p className="sl-muted">
        სანდოობა ევრისტიკულია. არეალი ეფუძნება კუთხის ცდომილების დაშვებას და არა
        კალიბრირებულ ალბათობას.
      </p>
    </details>
  );
}
