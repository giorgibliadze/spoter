import type { Player, Size, Point } from "~/types";
import type {
  ActionScene,
  ActionAnalysis,
  SpatialLayer,
  Kernel,
  Hypothesis,
} from "./action-types";
import { PlayerActionAnalyzer } from "./PlayerActionAnalyzer";
import { BallProximityEstimator } from "./BallProximityEstimator";
import { separation, midpoint } from "./measurements";
import { landmarkHeadDirection } from "../evidence";
const gaussian = (
  center: Point,
  sx: number,
  sy = sx,
  amplitude = 1,
): Kernel => ({ center, sx: Math.max(2, sx), sy: Math.max(2, sy), amplitude });
export function buildActionScene(players: Player[], size: Size): ActionScene {
  const analyzed = players
      .filter((p) => p.source !== "manual" && !p.directionDisabled)
      .map((p) => new PlayerActionAnalyzer().analyze(p, size)),
    layers: SpatialLayer[] = [];
  const add = (
    name: string,
    p: ActionAnalysis,
    quality: number,
    kernels: Kernel[],
    target: SpatialLayer["target"] = "current",
    scenario?: string,
    measurements: string[] = [],
  ) =>
    layers.push({
      name,
      player: p.player,
      family: "interaction",
      available: kernels.length > 0 && quality > 0,
      quality: kernels.length ? Math.min(1, Math.max(0, quality)) : 0,
      uncertainty: kernels.length
        ? Math.max(...kernels.map((k) => Math.max(k.sx, k.sy)))
        : Math.hypot(size.width, size.height),
      kind: "heuristic",
      kernels,
      measurements,
      failure: kernels.length ? undefined : "არასაკმარისი ინფორმაცია",
      target,
      scenario,
    });
  for (const p of analyzed) {
    p.proximity = new BallProximityEstimator().estimate(p);
    const source = players.find((q) => q.id === p.player)!,
      m = p.measurements,
      pt = m.points,
      s = m.scale,
      quality = m.quality;
    const wrists = ["left", "right"].flatMap((side) =>
        pt["wrist-" + side] ? [pt["wrist-" + side]] : [],
      ),
      head = pt.head,
      shoulders = pt.shoulders;
    const contact: Kernel[] = [];
    if (s && wrists.length) {
      contact.push(...wrists.map((w) => gaussian(w, s * 0.4)));
      if (wrists.length === 2)
        contact.push(
          gaussian(
            midpoint(wrists[0], wrists[1]),
            Math.max(s * 0.4, separation(wrists[0], wrists[1]) / 2),
            s * 0.5,
          ),
        );
    }
    // Forehead zone is a face/head geometry hypothesis, never an observed removed-ball location.
    const heading: Kernel[] = [];
    if (s && head) {
      const d = source.poseDirection ?? landmarkHeadDirection(source),
        n = d ? Math.hypot(d.x, d.y) : 0;
      heading.push(gaussian(head, s * 0.7, s * 0.9));
      if (d && n > 0)
        heading.push(
          gaussian(
            {
              x: head.x + (d.x / n) * s * 0.7,
              y: head.y + (d.y / n) * s * 0.7,
            },
            s,
            s,
          ),
        );
    }
    add(
      "contact-zones",
      p,
      quality,
      contact.concat(heading),
      "anticipated",
      undefined,
      ["მაჯები/თავი; სპორტული როლი დაუდგენელია"],
    );
    add(
      "hands",
      p,
      quality,
      wrists.length && s ? wrists.map((w) => gaussian(w, s * 1.2)) : [],
      "current",
      undefined,
      ["მაჯის პოზა; ხელისგული და ზუსტი ხელის მდგომარეობა უცნობია"],
    );
    add(
      "body-orientation",
      p,
      quality,
      shoulders && s ? [gaussian(shoulders, s * 2, s * 2)] : [],
    );
    // Current position distributions are broader and can be displaced from FUTURE contact zones.
    const centers = contact.length
      ? contact.map((k) => k.center)
      : heading.map((k) => k.center);
    const broad = s ? centers.map((c) => gaussian(c, s * 2, s * 2.5)) : [];
    add("proximity", p, p.proximity.quality, broad, "current", undefined, [
      "მანძილი მხოლოდ სხეულის მასშტაბის ჰიპოთეზაა",
    ]);
    add(
      "jump-phase",
      p,
      p.jump.quality,
      s && head ? [gaussian(head, s * 2, s * 3)] : [],
      "current",
      undefined,
      [p.jump.reason],
    );
    const scenarios: [string, string, number, number][] = [
      ["descending", "დაღმავალი ბურთის ჰიპოთეზა", 0, -1.5],
      ["ascending", "აღმავალი ბურთის ჰიპოთეზა", 0, 1.5],
      ["crossing-left", "მარცხნიდან მოახლოების ჰიპოთეზა", -2, 0],
      ["crossing-right", "მარჯვნიდან მოახლოების ჰიპოთეზა", 2, 0],
    ];
    const active = p.actions.some(
      (a) =>
        ["receiving", "reaching-up", "heading"].includes(a.state) &&
        a.support > 0,
    );
    for (const [state, label, dx, dy] of scenarios)
      add(
        "movement:" + state,
        p,
        active ? quality : 0,
        s && active
          ? centers.map((c) =>
              gaussian({ x: c.x + dx * s, y: c.y + dy * s }, s * 2, s * 2),
            )
          : [],
        "current",
        label,
        ["მოძრაობის მიმართულება არ გაზომილა; ალტერნატიული სცენარი"],
      );
    add("scene-context", p, quality, broad, "current", undefined, [
      "მთელი კადრის გეომეტრიული კონტექსტი; მოქმედების გაწვრთნილი კლასიფიკატორი არ არის",
    ]);
    add(
      "perspective",
      p,
      quality,
      s && head ? [gaussian(head, s * 3, s * 3)] : [],
      "anticipated",
      undefined,
      ["თავის/მხრების/ტორსის ეკრანული ზომა; მანძილი მეტრებში უცნობია"],
    );
    for (const kind of ["head", "gaze"] as const) {
      const direction =
        kind === "gaze"
          ? source.gazeValid
            ? {
                x: source.target.x - source.origin.x,
                y: source.target.y - source.origin.y,
              }
            : null
          : (source.poseDirection ?? landmarkHeadDirection(source));
      const norm = direction ? Math.hypot(direction.x, direction.y) : 0,
        available =
          !!direction && Number.isFinite(norm) && norm > 1e-3 && !!head;
      layers.push({
        name: kind,
        player: p.player,
        family: "attention",
        available,
        quality: available
          ? Math.min(
              1,
              source.landmarkQuality ??
                source.faceQuality ??
                source.detectionConfidence ??
                quality,
            )
          : 0,
        uncertainty: Math.max(kind === "head" ? 40 : 15, source.uncertainty),
        kind: "observed-derived",
        kernels: available
          ? [
              {
                ...gaussian(head!, 1),
                direction: { x: direction!.x / norm, y: direction!.y / norm },
                angularSigma:
                  (Math.max(kind === "head" ? 40 : 15, source.uncertainty) *
                    Math.PI) /
                  180,
              },
            ]
          : [],
        measurements: [
          kind === "head"
            ? "თავის მოდელის/ნიშნულების მიმართულება"
            : "ვალიდური მზერის ვექტორი",
        ],
        failure: available ? undefined : "არასაკმარისი ინფორმაცია",
        target: "current",
      });
    }
    if (source.modelAttention?.heatmap.length === 4096)
      layers.push({
        name: "neural-attention",
        player: p.player,
        family: "attention",
        available: true,
        quality: source.modelAttention.inFrame ?? 0.5,
        uncertainty: Math.hypot(size.width, size.height) / 2,
        kind: "trained-attention",
        kernels: [],
        measurements: ["არსებული არჩევითი neural attention"],
        target: "current",
      });
  }
  // Action relevance changes observer influence; face size never determines receiver role.
  for (const p of analyzed) {
    const relevance = p.actions
      .filter((a) => ["receiving", "reaching-up", "heading"].includes(a.state))
      .reduce((s, a) => Math.max(s, a.support), 0);
    const roles: Hypothesis[] = [];
    if (relevance > 0)
      roles.push({
        state: "receiver-or-challenger",
        label: "მიმღების/მეტოქის ჰიპოთეზა",
        support: relevance,
        evidence: ["აქტიური მკლავის ან თავის მომზადება; გუნდი უცნობია"],
        kind: "heuristic",
      });
    else
      roles.push({
        state: "observer",
        label: "დამკვირვებლის ჰიპოთეზა",
        support: p.measurements.quality,
        evidence: ["კონტაქტისთვის ხილული მომზადება არ დასტურდება"],
        kind: "heuristic",
      });
    roles.push({
      state: "unknown",
      label: "როლი დაუდგენელია",
      support: 1,
      evidence: ["გუნდისა და დროითი კონტექსტის გარეშე ზუსტი როლი არ დგინდება"],
      kind: "heuristic",
    });
    p.role = roles;
    const neighbors = analyzed.filter(
      (q) =>
        q !== p &&
        q.measurements.points.head &&
        p.measurements.points.head &&
        p.measurements.scale &&
        q.measurements.scale &&
        separation(p.measurements.points.head, q.measurements.points.head) <
          3 * (p.measurements.scale + q.measurements.scale),
    );
    // Context modulates the SAME person's family, never adds an independent vote.
    p.influence = p.measurements.quality * (1 + relevance);
    const kernels: Kernel[] = [];
    for (const q of neighbors) {
      const s = p.measurements.scale!,
        t = q.measurements.scale!,
        a = p.measurements.points.head,
        b = q.measurements.points.head;
      kernels.push(
        gaussian(midpoint(a, b), Math.max(s, t) * 2, Math.max(s, t) * 2),
      );
    }
    add(
      "relationships",
      p,
      p.measurements.quality,
      kernels,
      "current",
      undefined,
      ["მეზობელი მოთამაშეების ზომა/პოზა; წინ/უკან რიგი და გუნდები დაუდგენელია"],
    );
  }
  return {
    players: analyzed,
    layers,
    scenarios: [
      ...new Set(
        layers
          .filter((l) => l.available && l.quality > 0 && l.scenario)
          .map((l) => l.scenario!),
      ),
    ],
    limitations: [
      "ერთ კადრში მიწასთან კონტაქტი და მოძრაობის მიმართულება არ იზომება.",
      "მოქმედებები/სიახლოვე/როლები ექსპერიმენტული გეომეტრიული ჰიპოთეზებია, არა გაწვრთნილი მოქმედების მოდელის პასუხები.",
    ],
  };
}
export function evaluateKernel(k: Kernel, p: Point) {
  if (k.direction) {
    const x = p.x - k.center.x,
      y = p.y - k.center.y;
    if (Math.hypot(x, y) < 1) return 0;
    const angle = Math.atan2(
      Math.abs(x * k.direction.y - y * k.direction.x),
      x * k.direction.x + y * k.direction.y,
    );
    return Math.exp(-0.5 * (angle / (k.angularSigma ?? 1)) ** 2) * k.amplitude;
  }
  return (
    Math.exp(
      -0.5 *
        (((p.x - k.center.x) / k.sx) ** 2 + ((p.y - k.center.y) / k.sy) ** 2),
    ) * k.amplitude
  );
}
export function evaluateLayer(l: SpatialLayer, p: Point) {
  if (!l.available || !l.quality) return 0;
  return l.kernels.reduce((s, k) => Math.max(s, evaluateKernel(k, p)), 0);
}
