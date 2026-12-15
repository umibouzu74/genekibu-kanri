// 通常時間割作成と「いっしょに行うコマ」(本体の Slot.togetherSlotId)。
// 本体から取り込むとセルに相手の位置 (together) が付き、講師・教室の重複に
// せず、反映で相手のコマの id に付け直す。
import { describe, expect, it } from "vitest";
import { buildProjectFromSlots } from "./importTimetable";
import { applyReflection, buildReflectionPlan } from "./reflect";
import { computeConflicts, isTogetherEntryPair } from "./conflicts";
import { resolveAllEntries, sanitizeProject } from "./model";

const base = { timetableId: 3, day: "土", cls: "-", room: "亀73", note: "" };
const MID = { ...base, id: 732, time: "18:30-20:10", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const HIGH = { ...base, id: 734, time: "18:30-20:10", grade: "高1高2", subj: "高予備プレップ", teacher: "", togetherSlotId: 732 };
const TIMETABLES = [{ id: 3, name: "2026 2学期", type: "regular", startDate: "2026-08-25", endDate: null, grades: [] }];

describe("本体からの取り込み", () => {
  it("付いていく側のセルに相手の位置を持たせ、読み直しても残る", () => {
    const { project } = buildProjectFromSlots("2学期", [MID, HIGH], 3);
    const high = resolveAllEntries(project).find((e) => e.tab.grade === "高1高2");
    expect(high.cell.together).toEqual({ grade: "中1-3", cls: "-", subj: "プレップ個別指導" });
    const reloaded = sanitizeProject(JSON.parse(JSON.stringify(project)));
    const again = resolveAllEntries(reloaded).find((e) => e.tab.grade === "高1高2");
    expect(again.cell.together).toEqual(high.cell.together);
  });

  it("結び付けた組は講師・教室の重複にしない", () => {
    const withTeacher = { ...HIGH, teacher: "香川" };
    const { project } = buildProjectFromSlots("2学期", [MID, withTeacher], 3);
    expect(computeConflicts(project).list).toEqual([]);
    const entries = resolveAllEntries(project);
    expect(isTogetherEntryPair(entries[0], entries[1])).toBe(true);
    // 結び付けていなければ従来どおり講師・教室の重複
    const { project: plain } = buildProjectFromSlots(
      "2学期",
      [MID, { ...withTeacher, togetherSlotId: undefined }],
      3
    );
    expect(computeConflicts(plain).list.map((c) => c.type).sort()).toEqual(["room", "teacher"]);
  });
});

describe("反映", () => {
  it("置き換えでは結び付けを保つ (同じ相手のコマの id)", () => {
    const { project } = buildProjectFromSlots("2学期", [MID, HIGH], 3);
    const plan = buildReflectionPlan(project, { mode: "replace" });
    const r = applyReflection(
      plan,
      { mode: "replace", targetTimetableId: 3, name: "" },
      { timetables: TIMETABLES, slots: [MID, HIGH] }
    );
    expect(r.error).toBeUndefined();
    const high = r.slots.find((s) => s.grade === "高1高2");
    const mid = r.slots.find((s) => s.grade === "中1-3");
    expect(high.id).toBe(734);
    expect(high.togetherSlotId).toBe(mid.id);
    expect(mid.togetherSlotId).toBeUndefined();
    expect(r.slots.every((s) => s.together === undefined)).toBe(true);
  });

  it("新しい時間割として反映すると、新しいコマ同士で結び付ける", () => {
    const { project } = buildProjectFromSlots("2学期", [MID, HIGH], 3);
    const plan = buildReflectionPlan(project, { mode: "new", name: "3学期" });
    const r = applyReflection(
      plan,
      { mode: "new", name: "3学期" },
      { timetables: TIMETABLES, slots: [MID, HIGH] }
    );
    const added = r.slots.filter((s) => s.timetableId === r.timetableId);
    const high = added.find((s) => s.grade === "高1高2");
    const mid = added.find((s) => s.grade === "中1-3");
    expect(high.togetherSlotId).toBe(mid.id);
    expect(mid.id).not.toBe(732);
    // 元の時間割のコマはそのまま
    expect(r.slots.find((s) => s.id === 734).togetherSlotId).toBe(732);
  });
});
