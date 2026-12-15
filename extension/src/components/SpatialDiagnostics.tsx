import type { Prediction, Player } from "~/types";
const missing = "არასაკმარისი ინფორმაცია";
const number = (v: number | undefined) =>
  v === undefined || !Number.isFinite(v) ? missing : v.toFixed(1) + "°";
export default function SpatialDiagnostics({
  prediction,
  players,
}: {
  prediction: Prediction | null;
  players: Player[];
}) {
  const scene = prediction?.spatial?.actionScene;
  if (!scene) return null;
  const labels = (hypotheses: (typeof scene.players)[number]["actions"]) =>
    hypotheses
      .filter((h) => h.state !== "unknown")
      .slice(0, 3)
      .map((h) => h.label)
      .join("; ") || missing;
  return (
    <div data-testid="spatial-diagnostics">
      {scene.players.map((p) => (
        <div key={p.player} style={{ marginTop: 12 }}>
          <b>{players.find((q) => q.id === p.player)?.name ?? p.player}</b>
          <div>მოთამაშის სავარაუდო მოქმედება: {labels(p.actions)}</div>
          <div>
            ახტომის სავარაუდო ფაზა: {labels(p.jump.hypotheses)} ·{" "}
            {p.jump.reason}
          </div>
          <div>
            სხეულის დახრის კუთხე: {number(p.measurements.values.torsoLean)}{" "}
            (ეკრანზე)
          </div>
          <div>თავის დახრის კუთხე: {number(p.measurements.values.pitch)}</div>
          <div>
            ხელების მდგომარეობა:{" "}
            {(["left", "right"] as const)
              .map((s) => p.measurements.values["handHeight-" + s])
              .filter(Number.isFinite)
              .map((v) => v.toFixed(2) + " სხეულის მასშტაბი")
              .join(" / ") || missing}
            ; ხელისგული: {missing}
          </div>
          <div>ბურთის სავარაუდო სიახლოვე: {labels(p.proximity.states)}</div>
          <div>
            კონტაქტის სავარაუდო ზონა:{" "}
            {scene.layers
              .filter(
                (l) =>
                  l.player === p.player &&
                  l.target === "anticipated" &&
                  l.name === "contact-zones" &&
                  l.available,
              )
              .map((l) =>
                l.kernels
                  .map(
                    (k) => `${k.center.x.toFixed(1)}, ${k.center.y.toFixed(1)}`,
                  )
                  .join("; "),
              )
              .join("; ") || missing}{" "}
            (მომავალი კონტაქტი, არა მიმდინარე ბურთი)
          </div>
          <div>მოთამაშის სავარაუდო როლი: {labels(p.role)}</div>
          <div>
            ანალიზის სანდოობა: ხილული სხეულის ნიშნულები{" "}
            {(p.measurements.quality * 100).toFixed(0)}%; ჰიპოთეზები
            დაუკალიბრირებელია
          </div>
        </div>
      ))}
      <p>
        გამოყენებული ანალიზები:{" "}
        {scene.layers
          .filter((l) => l.available && l.quality > 0 && l.target === "current")
          .map((l) => layerName(l.name))
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(", ") || missing}
      </p>
      <p>
        გამოტოვებული ანალიზები:{" "}
        {scene.layers
          .filter((l) => !l.available || !l.quality)
          .map((l) => layerName(l.name) + ": " + (l.failure ?? missing))
          .filter((v, i, a) => a.indexOf(v) === i)
          .join("; ") || "არ არის"}
      </p>
      <p>
        ფორენზიკული ანალიზი:{" "}
        {(prediction?.spatial?.forensics?.reliability ?? 0) > 0
          ? "პიქსელური ანომალიის ჰიპოთეზა; მოცილებულ ბურთს არ ადასტურებს"
          : "არასაკმარისი ინფორმაცია"}
      </p>
      <p>
        სავარაუდო მოძრაობის სცენარი: {scene.scenarios.join("; ") || missing} ·
        მიმართულება დაუდგენელია
      </p>
      <p>
        საბოლოო კოორდინატები:{" "}
        {prediction?.center
          ? `${prediction.center.x.toFixed(2)}, ${prediction.center.y.toFixed(2)}`
          : missing}
      </p>
      <p>
        გაურკვევლობის ზონა:{" "}
        {prediction?.center
          ? prediction.radius.toFixed(1) +
            " პქ; რუკის გაფანტვა, არა კალიბრირებული სიზუსტე"
          : missing}
      </p>
      {prediction?.center && (
        <p>
          წითელი — მთავარი; ნარინჯისფერი — მეორე; ყვითელი — მესამე.
          ალტერნატივები მხოლოდ დიაგნოსტიკურ რეჟიმში.
        </p>
      )}
    </div>
  );
}
function layerName(name: string) {
  return (
    (
      {
        head: "თავის ორიენტაცია",
        gaze: "თვალის მზერა",
        "body-orientation": "სხეულის ორიენტაცია",
        "jump-phase": "ახტომის ფაზა",
        proximity: "სიახლოვე",
        hands: "ხელები",
        "contact-zones": "კონტაქტის ზონები",
        relationships: "მოთამაშეების ურთიერთმდებარეობა",
        "scene-context": "სცენის გეომეტრია",
        perspective: "პერსპექტივის მასშტაბი",
        "neural-attention": "ნეირონული ყურადღება",
      } as Record<string, string>
    )[name] ?? (name.startsWith("movement:") ? "მოძრაობის ჰიპოთეზები" : name)
  );
}
