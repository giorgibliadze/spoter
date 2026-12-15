import type { ActionAnalysis } from "./action-types";
/** Scale-relative envelopes are experimental priors, not measured ball distance. */
export class BallProximityEstimator {
  estimate(p: ActionAnalysis): ActionAnalysis["proximity"] {
    const reach =
        p.actions.find((a) => a.state === "reaching-up")?.support ?? 0,
      receiving = p.actions.find((a) => a.state === "receiving")?.support ?? 0;
    const preparation = Math.max(reach, receiving),
      states: ActionAnalysis["proximity"]["states"] = [];
    if (p.measurements.scale && preparation > 0) {
      for (const [state, label, support] of [
        ["immediate", "კონტაქტთან შესაძლო სიახლოვე", preparation],
        ["close", "ახლო/საშუალო მანძილის ჰიპოთეზა", 1 - preparation / 2],
      ] as const)
        states.push({
          state,
          label,
          support,
          evidence: [
            "მომზადების პოზა მანძილს არ ზომავს; ბურთი შესაძლოა ჯერ შორს იყოს",
          ],
          kind: "heuristic",
        });
    }
    states.push({
      state: "unknown",
      label: "სიახლოვე დაუდგენელია",
      support: 1,
      evidence: ["ბურთი წაშლილია; ფიზიკური მანძილი არ იზომება"],
      kind: "heuristic",
    });
    return {
      states,
      quality: p.measurements.quality * preparation,
      ranges: p.measurements.scale
        ? [
            { state: "immediate", min: 0, max: 1, unit: "body-scale" },
            { state: "close", min: 1, max: 3, unit: "body-scale" },
            { state: "medium", min: 3, max: 6, unit: "body-scale" },
            { state: "far", min: 6, max: null, unit: "body-scale" },
          ]
        : [],
    };
  }
}
