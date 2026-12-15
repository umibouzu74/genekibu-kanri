// いっしょに行うコマ: 2026 2学期の土曜のプレップ (中学 732/731 ↔ 高校 734/733) で、
// 授業時間の集計・バイト出勤表・iCal が同じ判定になることを固定する。
//   - 12/12 (土): 中学・高校とも実施 → 結び付ける前と同じ (中学側の 1 行だけ)
//   - 12/19 (土): 中学は終講 (コース別終講日 12/12)、高校だけ実施 (終講日 12/19)
//     → 香川・福江・川井に高校側のプレップが付き、出勤日数は 1 日 1 回
//   - 中学部全体の休講日の土曜も同じ
//   - 結び付けていないコマ・ふだんの日は結び付ける前と 1 つも変わらない
import { describe, expect, it } from "vitest";
import { computeTeachingMinutes, summarizeTeacherRow } from "./teachingMinutes";
import { buildPartTimeAttendanceSheet } from "./partTimeAttendance";
import { buildTeacherIcsContent } from "./ics";
import { buildAbsenceRangePlan } from "./absenceRange";
import { makeEventHelpers } from "../components/views/dashboardHelpers";

const TERM_START = "2026-08-25";
const TERM_END = "2026-12-31";
const SAT_BOTH = "2026-12-12";
const SAT_HIGH_ONLY = "2026-12-19";
const SAT_MID_HOLIDAY = "2026-11-21";
const PREP_STAFF = ["香川", "福江", "川井"];

const TIMETABLES = [
  { id: 3, name: "2026 2学期", startDate: TERM_START, endDate: TERM_END },
];

const base = { timetableId: 3, day: "土", cls: "-", room: "亀73", note: "" };
const MID_1 = { ...base, id: 732, time: "18:30-20:10", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const MID_2 = { ...base, id: 731, time: "20:20-21:50", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const HIGH_1 = { ...base, id: 734, time: "18:30-20:10", grade: "高1高2", subj: "高予備プレップ", teacher: "" };
const HIGH_2 = { ...base, id: 733, time: "20:20-21:50", grade: "高1高2", subj: "高予備プレップ", teacher: "" };
// 結び付けと関係のないコマ (同じ講師の平日のコマ・別の講師の土曜のコマ)
const OTHERS = [
  { ...base, id: 500, day: "火", time: "19:00-20:20", grade: "中2", cls: "A", room: "601", subj: "数学", teacher: "香川" },
  { ...base, id: 501, time: "17:00-18:20", grade: "中3", cls: "S", room: "401", subj: "英語", teacher: "堀上" },
  { ...base, id: 502, time: "18:30-20:10", grade: "高3", cls: "-", room: "亀21", subj: "桜井 英語", teacher: "河野" },
];

const UNLINKED = [MID_1, MID_2, HIGH_1, HIGH_2, ...OTHERS];
const LINKED = [
  MID_1,
  MID_2,
  { ...HIGH_1, togetherSlotId: 732 },
  { ...HIGH_2, togetherSlotId: 731 },
  ...OTHERS,
];

const DISPLAY_CUTOFF = {
  groups: [],
  cohorts: [
    { id: "M|中1-3|土", date: SAT_BOTH, timetableId: 3 },
    { id: "H|高1高2|高予備プレップ", date: SAT_HIGH_ONLY, timetableId: 3 },
  ],
};
const MID_HOLIDAY = { id: 1, date: SAT_MID_HOLIDAY, label: "中学部休講", scope: ["中学部"], targetGrades: [] };

function compute(slots, { holidays = [], subs = [] } = {}) {
  const { isOffForGrade } = makeEventHelpers(holidays, [], []);
  return computeTeachingMinutes({
    startDate: TERM_START,
    endDate: TERM_END,
    slots,
    subs,
    timetables: TIMETABLES,
    displayCutoff: DISPLAY_CUTOFF,
    holidays,
    isOffForGrade,
  });
}

const entriesOn = (result, teacher, date) =>
  (result.rows.get(teacher)?.entries || []).filter((e) => e.date === date);

// 比べやすい形 (結び付けで中身の変わらない日を突き合わせる)
const strip = (entries) =>
  entries.map(({ date, time, kind, label, slotId }) => ({ date, time, kind, label, slotId }));

describe("授業時間の集計 (2026 2学期の土曜プレップ)", () => {
  it("12/12 は中学・高校とも実施: 中学側の 2 コマだけ (結び付ける前と同じ)", () => {
    const linked = compute(LINKED);
    const unlinked = compute(UNLINKED);
    for (const t of PREP_STAFF) {
      const got = entriesOn(linked, t, SAT_BOTH);
      expect(got.map((e) => e.slotId).sort()).toEqual([731, 732]);
      expect(strip(got)).toEqual(strip(entriesOn(unlinked, t, SAT_BOTH)));
    }
  });

  it("12/19 は高校側だけ実施: 3 人に高校側の 2 コマが付く", () => {
    const linked = compute(LINKED);
    for (const t of PREP_STAFF) {
      const got = entriesOn(linked, t, SAT_HIGH_ONLY);
      expect(got.map((e) => e.slotId).sort()).toEqual([733, 734]);
      expect(got.every((e) => e.kind === "own")).toBe(true);
      expect(got.map((e) => e.time).sort()).toEqual(["18:30-20:10", "20:20-21:50"]);
    }
    // 結び付ける前は誰にも付かなかった (月間・出勤表から消えていた)
    const unlinked = compute(UNLINKED);
    for (const t of PREP_STAFF) expect(entriesOn(unlinked, t, SAT_HIGH_ONLY)).toEqual([]);
  });

  it("中学部全体の休講日の土曜も、高校側が 3 人に付く", () => {
    const linked = compute(LINKED, { holidays: [MID_HOLIDAY] });
    for (const t of PREP_STAFF) {
      expect(entriesOn(linked, t, SAT_MID_HOLIDAY).map((e) => e.slotId).sort()).toEqual([733, 734]);
    }
    const unlinked = compute(UNLINKED, { holidays: [MID_HOLIDAY] });
    for (const t of PREP_STAFF) expect(entriesOn(unlinked, t, SAT_MID_HOLIDAY)).toEqual([]);
  });

  it("高校側だけの日も同じ時間を二重に数えない (重なりの知らせも出ない)", () => {
    const linked = compute(LINKED);
    for (const t of PREP_STAFF) {
      const all = linked.rows.get(t).entries;
      const keys = all.map((e) => `${e.date}|${e.time}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
    expect(linked.issues.overlaps).toEqual([]);
  });

  it("高校側だけの日の代行は高校側のコマで数える", () => {
    const subs = [
      { id: 1, date: SAT_HIGH_ONLY, slotId: 734, originalTeacher: "福江", substitute: "西岡", status: "confirmed" },
    ];
    const linked = compute(LINKED, { subs });
    expect(entriesOn(linked, "福江", SAT_HIGH_ONLY).map((e) => e.slotId)).toEqual([733]);
    expect(entriesOn(linked, "西岡", SAT_HIGH_ONLY)).toMatchObject([
      { slotId: 734, kind: "sub", originalTeacher: "福江" },
    ]);
    expect(linked.issues.subMismatches).toEqual([]);
  });

  it("結び付けていないコマ・ふだんの日は 1 つも変わらない", () => {
    const linked = compute(LINKED, { holidays: [MID_HOLIDAY] });
    const unlinked = compute(UNLINKED, { holidays: [MID_HOLIDAY] });
    const changed = new Set([SAT_HIGH_ONLY, SAT_MID_HOLIDAY]);
    const names = new Set([...linked.rows.keys(), ...unlinked.rows.keys()]);
    for (const t of names) {
      const a = (linked.rows.get(t)?.entries || []).filter((e) => !changed.has(e.date));
      const b = (unlinked.rows.get(t)?.entries || []).filter((e) => !changed.has(e.date));
      expect(strip(a)).toEqual(strip(b));
    }
    // 関係のない講師は高校側だけの日も同じ
    for (const t of ["堀上", "河野"]) {
      expect(strip(linked.rows.get(t).entries)).toEqual(strip(unlinked.rows.get(t).entries));
    }
    // 増えたのは 3 人の高校側だけの日の 2 コマずつ
    for (const t of PREP_STAFF) {
      const diff = summarizeTeacherRow(linked.rows.get(t)).count - summarizeTeacherRow(unlinked.rows.get(t)).count;
      expect(diff).toBe(4);
    }
  });
});

describe("バイト出勤表 (給与用)", () => {
  it("12/19 は 3 人とも 1 日 1 回、12/12 も今までどおり 1 回", () => {
    const { rows } = compute(LINKED);
    const sheet = buildPartTimeAttendanceSheet({
      rows,
      staff: PREP_STAFF,
      dates: [SAT_BOTH, SAT_HIGH_ONLY],
    });
    for (const row of sheet.rows) {
      expect(row.cells.map((c) => c.units)).toEqual([1, 1]);
    }
  });

  it("結び付ける前は 12/19 が 0 (消えていた)", () => {
    const { rows } = compute(UNLINKED);
    const sheet = buildPartTimeAttendanceSheet({
      rows,
      staff: PREP_STAFF,
      dates: [SAT_BOTH, SAT_HIGH_ONLY],
    });
    for (const row of sheet.rows) {
      expect(row.cells.map((c) => c.units)).toEqual([1, 0]);
    }
  });
});

describe("iCal 書き出し", () => {
  const now = new Date(2026, 11, 13, 9, 0, 0); // 12/13 (明日以降を書き出す)
  const ctx = { timetables: TIMETABLES, displayCutoff: DISPLAY_CUTOFF, holidays: [], examPeriods: [] };

  it("高校側だけの日を「(高のみ)」の予定として書く", () => {
    const ics = buildTeacherIcsContent("香川", LINKED, ctx, now);
    expect(ics).toContain("高予備プレップ (高のみ)");
    expect(ics).toMatch(/DTSTART[^:]*:20261219T1830/);
    expect(ics).toMatch(/DTSTART[^:]*:20261219T2020/);
  });

  it("結び付けていなければ高校側は書かない (従来どおり)", () => {
    const ics = buildTeacherIcsContent("香川", UNLINKED, ctx, now);
    expect(ics ?? "").not.toContain("高予備プレップ");
  });

  it("中学側の担当でない講師には書かない", () => {
    const ics = buildTeacherIcsContent("堀上", LINKED, ctx, now);
    expect(ics ?? "").not.toContain("高予備プレップ");
  });
});

describe("欠勤登録 (複数日)", () => {
  const ctxFor = (holidays = []) => {
    const { isOffForGrade } = makeEventHelpers(holidays, [], []);
    return {
      timetables: TIMETABLES,
      displayCutoff: DISPLAY_CUTOFF,
      holidays,
      examPeriods: [],
      isOffForGrade,
      biweeklyAnchors: [],
      allSlots: LINKED,
    };
  };

  it("高校側だけの日は高校側のコマで欠勤を登録できる", () => {
    const plan = buildAbsenceRangePlan({
      slots: LINKED,
      fromDate: SAT_BOTH,
      toDate: SAT_HIGH_ONLY,
      teachers: ["福江"],
      ctx: ctxFor(),
    });
    const byDate = Object.fromEntries(plan.days.map((d) => [d.date, d.targets.map((t) => t.slotId).sort()]));
    expect(byDate[SAT_BOTH]).toEqual([731, 732]);
    expect(byDate[SAT_HIGH_ONLY]).toEqual([733, 734]);
    expect(plan.days.find((d) => d.date === SAT_HIGH_ONLY).targets.every((t) => t.teacher === "福江")).toBe(
      true
    );
  });

  it("結び付けていなければ従来どおり (12/19 は対象なし)", () => {
    const plan = buildAbsenceRangePlan({
      slots: UNLINKED,
      fromDate: SAT_HIGH_ONLY,
      toDate: SAT_HIGH_ONLY,
      teachers: ["福江"],
      ctx: { ...ctxFor(), allSlots: UNLINKED },
    });
    expect(plan.days[0].targets).toEqual([]);
  });
});
