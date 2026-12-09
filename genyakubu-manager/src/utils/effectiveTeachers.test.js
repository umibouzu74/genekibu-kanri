import { describe, expect, it } from "vitest";
import {
  effectiveTeacherLabel,
  effectiveTeachersOnDate,
  formatAssignments,
  slotTeacherAssignments,
  unconfirmedAssignmentRecord,
} from "./effectiveTeachers";
import { computeTeachingMinutes } from "./teachingMinutes";

// 2026-12-11 は金曜
const DATE = "2026-12-11";
const host = {
  id: 583, day: "金", time: "19:50-20:40", grade: "中3", cls: "A", room: "502",
  subj: "数学", teacher: "川井", note: "",
};
const sub = (o) => ({ id: 1, date: DATE, slotId: 583, originalTeacher: "川井", substitute: "福江", status: "confirmed", memo: "", ...o });

describe("slotTeacherAssignments / effectiveTeachersOnDate", () => {
  it("代行があれば元講師を外して代行者 (授業時間の集計と同じ)", () => {
    const subs = [sub()];
    expect(effectiveTeachersOnDate(host, DATE, subs)).toEqual(["福江"]);
    const a = slotTeacherAssignments(host, DATE, subs);
    expect(formatAssignments(a)).toBe("川井→福江");
    expect(effectiveTeacherLabel(a)).toBe("福江");
  });

  it("代行が無ければ講師欄 (隔週は A/B を解いた担当)", () => {
    expect(effectiveTeachersOnDate(host, DATE, [])).toEqual(["川井"]);
    const bi = { ...host, subj: "英/数", teacher: "堀上", note: "隔週(河野)" };
    const ctx = { biweeklyAnchors: [{ date: "2026-12-04", weekType: "A" }] };
    expect(effectiveTeachersOnDate(bi, DATE, [], ctx)).toEqual(["河野"]); // B 週
  });

  it("代行者が空の欠勤は誰も足さない (代行未定と出し、未確定として色を変える)", () => {
    const subs = [sub({ substitute: "", status: "requested" })];
    expect(effectiveTeachersOnDate(host, DATE, subs)).toEqual([]);
    const a = slotTeacherAssignments(host, DATE, subs);
    expect(effectiveTeacherLabel(a)).toBe("代行未定");
    expect(formatAssignments(a)).toBe("川井→代行未定");
    expect(unconfirmedAssignmentRecord(a)).toBe(subs[0]);
  });

  it("依頼中 (未確定) の代行者は名前を出し、未確定として扱う", () => {
    const subs = [sub({ status: "requested" })];
    const a = slotTeacherAssignments(host, DATE, subs);
    expect(effectiveTeacherLabel(a)).toBe("福江");
    expect(unconfirmedAssignmentRecord(a)).toBe(subs[0]);
  });

  it("代行なしで確定 (残りの担当者で回す) は、ほかに教える人がいれば出さない", () => {
    const prep = { ...host, teacher: "香川·福江·川井" };
    const subs = [sub({ substitute: "", status: "confirmed" })];
    expect(effectiveTeacherLabel(slotTeacherAssignments(prep, DATE, subs))).toBe("香川·福江");
  });

  it("代行者 = 元講師のレコードは担当のまま", () => {
    expect(effectiveTeachersOnDate(host, DATE, [sub({ substitute: "川井" })])).toEqual(["川井"]);
  });

  it("授業時間の集計 (computeTeachingMinutes) が数える人と同じ", () => {
    const absorbed = { ...host, id: 582, cls: "S", teacher: "河野" };
    const subs = [sub(), { id: 2, date: DATE, slotId: 582, originalTeacher: "河野", substitute: "奥村", status: "confirmed" }];
    const adjustments = [{ id: 1, date: DATE, type: "combine", slotId: 583, combineSlotIds: [582] }];
    const { rows } = computeTeachingMinutes({
      slots: [host, absorbed],
      subs,
      adjustments,
      startDate: DATE,
      endDate: DATE,
    });
    const counted = [...rows.values()].filter((r) => r.entries.length > 0).map((r) => r.teacher);
    // 本体は代行を反映した担当、吸収側 (河野→奥村) は誰も数えない
    expect(counted).toEqual(effectiveTeachersOnDate(host, DATE, subs));
  });
});
