import { describe, expect, it } from "vitest";
import { buildSessionCountsUntil, computeSessionNumber, heldSubjectOnDate } from "./sessionCount";
import { eachDateStrInRange } from "./dateHelpers";
import { TERM_SLOTS, makeTermCtx } from "./textProgressFixture";

describe("buildSessionCountsUntil", () => {
  it("computeSessionNumber を各日に呼ぶのと同じ値 (休講・テスト期間・隔週・回数補正・コマ休講を含む)", () => {
    const ctx = makeTermCtx({
      sessionOverrides: [
        { slotId: 112, date: "2027-01-21", mode: "skip" },
        { slotId: 122, date: "2027-02-02", mode: "set", value: 9 },
      ],
      adjustments: [{ id: 1, type: "cancel", date: "2027-01-14", slotId: 113 }],
    });
    const end = "2027-03-18";
    const counts = buildSessionCountsUntil(TERM_SLOTS, end, ctx);
    let compared = 0;
    for (const d of eachDateStrInRange("2027-01-01", end)) {
      for (const s of TERM_SLOTS) {
        const expected = computeSessionNumber(s, d, ctx);
        expect(counts.get(`${s.id}|${d}`) || 0).toBe(expected);
        if (expected > 0) compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(250);
  });

  it("heldSubjectOnDate は隔週の A/B で教科が入れ替わる", () => {
    const ctx = makeTermCtx();
    const s = TERM_SLOTS.find((x) => x.id === 133); // 金 AB 数/英 隔週
    expect(heldSubjectOnDate(s, "2027-01-15", ctx)).toBe("数学"); // A 週
    expect(heldSubjectOnDate(s, "2027-01-08", ctx)).toBe("英語"); // B 週
    expect(heldSubjectOnDate(s, "2027-01-14", ctx)).toBe(null); // 曜日違い
  });
});
