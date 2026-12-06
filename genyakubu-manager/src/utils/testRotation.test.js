import { describe, expect, it } from "vitest";
import { numberTestSubjects, resolveTestChain } from "./testRotation";

const D = ["2027-01-08", "2027-01-12", "2027-01-15", "2027-01-19", "2027-01-22", "2027-01-26", "2027-01-29"];

describe("resolveTestChain (本科: 1 回 1 科目、期の始めは英)", () => {
  it("英→数→国→理→社→英 と回り、休みの回は進めない", () => {
    const m = resolveTestChain({
      dates: D,
      isHeld: (d) => d !== "2027-01-19",
      entries: {},
      perDate: 1,
      autoStartAt: 0,
    });
    expect(D.map((d) => m.get(d).subjects.join(""))).toEqual(["英", "数", "国", "", "理", "社", "英"]);
    expect(m.get("2027-01-19").kind).toBe("off");
  });

  it("手で決めた回の次から続け、期が変わったら英に戻る", () => {
    const scope = (d) => (d < "2027-01-20" ? "a" : "b");
    const m = resolveTestChain({
      dates: D,
      isHeld: () => true,
      entries: { "2027-01-12": { subjects: ["理"] }, "2027-01-15": { none: true } },
      scopeKeyOf: scope,
      perDate: 1,
      autoStartAt: 0,
    });
    expect(D.map((d) => m.get(d).subjects.join(""))).toEqual(["英", "理", "", "社", "英", "数", "国"]);
  });

  it("附属の既定 (2 科目・期の始めは手で決めるまで回さない) は変わらない", () => {
    const m = resolveTestChain({ dates: D.slice(0, 2), isHeld: () => true, entries: {} });
    expect(m.get(D[0]).kind).toBe("unset");
  });
});

describe("numberTestSubjects", () => {
  it("科目ごとに回数を数え、期が変わったら数え直す", () => {
    const scope = (d) => (d < "2027-01-22" ? "a" : "b");
    const chain = resolveTestChain({ dates: D, isHeld: () => true, entries: {}, scopeKeyOf: scope, perDate: 2, autoStartAt: 0 });
    const n = numberTestSubjects(chain, scope);
    expect(n.get("2027-01-08")).toEqual([{ subject: "英", n: 1 }, { subject: "数", n: 1 }]);
    expect(n.get("2027-01-15")).toEqual([{ subject: "社", n: 1 }, { subject: "英", n: 2 }]);
    // 期が変わったら英①から (位置も戻る)
    expect(n.get("2027-01-22")).toEqual([{ subject: "英", n: 1 }, { subject: "数", n: 1 }]);
  });
});
