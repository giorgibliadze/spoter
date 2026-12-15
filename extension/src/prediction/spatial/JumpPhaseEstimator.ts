import type { Measurements, ActionAnalysis, Hypothesis } from "./action-types";
const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** No temporal derivatives and no ground detector: all phases are competing pose hypotheses. */
export class JumpPhaseEstimator {
  estimate(m: Measurements): ActionAnalysis["jump"] {
    const v = m.values,
      knees = ["left", "right"]
        .map((s) => v["knee-" + s])
        .filter(Number.isFinite),
      hands = ["left", "right"]
        .map((s) => v["handHeight-" + s])
        .filter(Number.isFinite);
    const hypotheses: Hypothesis[] = [];
    const add = (
      state: string,
      label: string,
      support: number,
      evidence: string[],
    ) => {
      if (support > 0)
        hypotheses.push({ state, label, support, evidence, kind: "heuristic" });
    };
    const flex = knees.length
        ? knees.reduce((a, k) => a + clamp((170 - k) / 70), 0) / knees.length
        : 0,
      extension = knees.length
        ? knees.reduce((a, k) => a + clamp((k - 130) / 45), 0) / knees.length
        : 0;
    const reach = hands.length ? clamp(Math.max(...hands)) : 0;
    const quality = m.quality * (knees.length / 2); // no observed ground -> no confident phase.
    add("pre-jump", "ახტომისთვის შესაძლო მომზადება", flex * quality, [
      "მუხლის მოხრა; ჩაჯდომა ან დაშვებაც შესაძლებელია",
    ]);
    add("landing", "შესაძლო დაშვება", flex * quality, [
      "იგივე სტატიკური მოხრა; მოძრაობის მიმართულება უცნობია",
    ]);
    add("takeoff", "შესაძლო აფრენა", extension * reach * quality, [
      "გაშლილი მუხლი და აწეული ხელი; ადგილზე დგომა არ გამოირიცხება",
    ]);
    add("airborne", "ჰაერში ყოფნის ჰიპოთეზა", reach * quality, [
      "გაწვდილი ხელები და ფეხების პოზა; მიწიდან დაშორება არ გაზომილა",
    ]);
    add("apex", "კონტაქტის/აპექსის შესაძლო პოზა", extension * reach * quality, [
      "ზედა ტანის გაშლა; აპექსი დროში დაუდგენელია",
    ]);
    hypotheses.push({
      state: "unknown",
      label: "ფაზა დაუდგენელია",
      support: 1,
      evidence: ["მიწასთან კონტაქტი და დროითი მოძრაობა არ დაკვირვებულა"],
      kind: "heuristic",
    });
    return {
      hypotheses,
      groundContact: "unobserved",
      quality: quality / 2,
      reason:
        "მიწასთან კონტაქტი არ გაზომილა; ასვლა/დაშვება ერთი კადრით ვერ დასტურდება.",
    };
  }
}
