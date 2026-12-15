import type { Player, Size } from "~/types";
import { measurePlayer } from "./measurements";
import { JumpPhaseEstimator } from "./JumpPhaseEstimator";
import type { ActionAnalysis, Hypothesis } from "./action-types";
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export class PlayerActionAnalyzer {
  analyze(player: Player, size: Size): ActionAnalysis {
    const measurements = measurePlayer(player, size),
      v = measurements.values,
      actions: Hypothesis[] = [];
    const add = (
      state: string,
      label: string,
      support: number,
      evidence: string[],
    ) => {
      if (support > 0)
        actions.push({
          state,
          label,
          support: clamp(support),
          evidence,
          kind: "heuristic",
        });
    };
    const hands = ["left", "right"]
        .map((s) => v["handHeight-" + s])
        .filter(Number.isFinite),
      reach = hands.length ? clamp(Math.max(...hands)) : 0;
    const extension = ["left", "right"]
        .map((s) => v["armExtension-" + s])
        .filter(Number.isFinite),
      arm = extension.length ? Math.max(...extension) : 0;
    if (hands.length) {
      add("reaching-up", "ზემოთ გაწვდომა", reach, [
        "მაჯის სიმაღლე მხრებთან შედარებით",
      ]);
      add(
        "receiving",
        "პასის მიღების/ჩაჭრის შესაძლო მომზადება",
        Math.max(reach, arm) * (hands.length / 2),
        ["მაჯისა და მკლავის ხილული პოზა; ხელისგული უცნობია"],
      );
      add("reaching-forward", "წინ გაწვდომის ჰიპოთეზა", arm * (1 - reach), [
        "ეკრანზე გაშლილი მკლავი; 3D მიმართულება დაუდგენელია",
      ]);
    }
    if (v.torsoLean !== undefined && Math.abs(v.torsoLean) > 10)
      add("leaning", "ტანის დახრა", clamp(Math.abs(v.torsoLean) / 60), [
        "ტორსის გაზომილი ეკრანული დახრა; წინ/უკან 3D ნიშანი უცნობია",
      ]);
    if (v.kneeAsymmetry !== undefined && v.kneeAsymmetry > 15) {
      const support = clamp(v.kneeAsymmetry / 90) * measurements.quality;
      add("walking", "სიარულის ჰიპოთეზა", support, [
        "ასიმეტრიული ფეხის პოზა; ნაბიჯის სიჩქარე უცნობია",
      ]);
      add("running", "სირბილის ჰიპოთეზა", support, [
        "იგივე ასიმეტრია; სიარული ან სხვა მოქმედება არ გამოირიცხება",
      ]);
    }
    const jump = new JumpPhaseEstimator().estimate(measurements);
    for (const h of jump.hypotheses.filter((h) => h.state === "pre-jump"))
      add("preparing-jump", h.label, h.support, h.evidence);
    const pitch = v.pitch;
    if (
      pitch !== undefined &&
      measurements.points.head &&
      measurements.points.shoulders
    )
      add(
        "heading",
        "თავით კონტაქტისთვის შესაძლო მომზადება",
        clamp(Math.abs(pitch) / 70) * measurements.quality,
        [
          "თავის მოდელის კუთხე და ხილული კისერი; სპორტი და ფაქტობრივი კონტაქტი უცნობია",
        ],
      );
    if (!reach && measurements.points.head)
      add("observing", "დაკვირვების/დგომის ჰიპოთეზა", measurements.quality, [
        "აქტიური ხელით კონტაქტის ნიშნები არ ჩანს; ფეხები შესაძლოა დაფარული იყოს",
      ]);
    actions.sort((a, b) => b.support - a.support);
    actions.push({
      state: "unknown",
      label: "მოძრაობა დაუდგენელია",
      support: 1,
      evidence: [
        "სტატიკური პოზა არ ადგენს სპრინტს, კონტაქტის დროს ან სიჩქარეს",
      ],
      kind: "heuristic",
    });
    const active = actions.filter((a) =>
      ["reaching-up", "receiving", "heading"].includes(a.state),
    );
    const relevance = active.length
      ? Math.max(...active.map((a) => a.support))
      : 0;
    return {
      player: player.id,
      measurements,
      actions,
      jump,
      proximity: { states: [], ranges: [], quality: 0 },
      role: [],
      influence: measurements.quality * (1 + relevance),
    };
  }
}
