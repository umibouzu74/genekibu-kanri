import { describe, expect, it } from "vitest";
import {
  flagSummary,
  memoFirstLine,
  migrateTeacherProfiles,
  profileHint,
  setTeacherProfile,
  splitClassList,
  toggleTeacherFlag,
} from "./teacherProfiles";

describe("講師メモ (teacherProfiles)", () => {
  it("保存値を整える: 空の項目・知らないフラグ・名前の無いものを落とし、名前の重複は後勝ち", () => {
    expect(
      migrateTeacherProfiles({
        0: { name: " 井上 ", flags: ["streakExempt", "bogus", "streakExempt"], memo: "" },
        1: { name: "", memo: "x" },
        2: { name: "福武", memo: "  \n" },
        3: { name: "井上", flags: ["threePlus", "generous"], priorityClasses: "3SS・3S、3SS" },
      })
    ).toEqual([{ name: "井上", flags: ["generous", "threePlus"], priorityClasses: ["3SS", "3S"] }]);
  });

  it("1 人分を書き換え、中身が空になったら外す", () => {
    let list = setTeacherProfile([], "井上", { memo: "木曜は 19:40 から亀井町\n2 行目" });
    list = toggleTeacherFlag(list, "井上", "streakExempt", true);
    list = setTeacherProfile(list, "片岡", { ngClasses: splitClassList("1C, 2C") });
    expect(list).toEqual([
      { name: "井上", memo: "木曜は 19:40 から亀井町\n2 行目", flags: ["streakExempt"] },
      { name: "片岡", ngClasses: ["1C", "2C"] },
    ]);
    expect(memoFirstLine(list[0])).toBe("木曜は 19:40 から亀井町");
    expect(flagSummary(list[0])).toBe("連続可");
    expect(profileHint(list[0])).toBe("連続可 / 木曜は 19:40 から亀井町");
    list = setTeacherProfile(list, "片岡", { ngClasses: [] });
    expect(list.map((p) => p.name)).toEqual(["井上"]);
  });
});
