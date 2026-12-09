import { describe, expect, it } from "vitest";
import {
  attendanceDatesFor,
  computeMonthTeachingRows,
  isSubTaught,
  monthDateRange,
  taughtSubKeySet,
} from "./staffAttendanceDates";
import { monthlyTally, staffMonthlyRegularDates } from "./staffHelpers";

// 2026 年 12 月の金曜: 12/4, 12/11, 12/18, 12/25
const BI = {
  id: 1, day: "金", time: "19:00-19:50", grade: "中3", cls: "S", room: "501",
  subj: "英/数", teacher: "堀上", note: "隔週(河野)",
};
const HOST = {
  id: 583, day: "金", time: "19:50-20:40", grade: "中3", cls: "A", room: "502",
  subj: "数学", teacher: "川井", note: "",
};
const ABSORBED = { ...HOST, id: 582, cls: "B", room: "503", teacher: "福江" };
const MOVED = {
  id: 584, day: "金", time: "20:50-21:40", grade: "中3", cls: "C", room: "504",
  subj: "理科", teacher: "奥村", note: "",
};
const SLOTS = [BI, HOST, ABSORBED, MOVED];
const BIWEEKLY_ANCHORS = [{ date: "2026-12-04", weekType: "A" }];
const ADJUSTMENTS = [
  // 12/11: 中3A (川井) が中3B (福江) を吸収して合同
  { id: 1, date: "2026-12-11", type: "combine", slotId: 583, combineSlotIds: [582] },
  // 12/18 の中3C 理科を 12/19 (土) へ振替
  { id: 2, date: "2026-12-18", type: "reschedule", slotId: 584, targetDate: "2026-12-19" },
];
const SUBS = [
  // 本体のコマの代行 → 数える
  { id: 1, date: "2026-12-04", slotId: 583, originalTeacher: "川井", substitute: "石原", status: "confirmed" },
  // 吸収された側の代行 → 誰も教えていないので数えない
  { id: 2, date: "2026-12-11", slotId: 582, originalTeacher: "福江", substitute: "石原", status: "confirmed" },
  // 振替で他の日へ出たコマの代行 → 数えない
  { id: 3, date: "2026-12-18", slotId: 584, originalTeacher: "奥村", substitute: "片岡", status: "confirmed" },
];

const rowsFor = (overrides = {}) =>
  computeMonthTeachingRows({
    year: 2026,
    month: 12,
    slots: SLOTS,
    subs: SUBS,
    adjustments: ADJUSTMENTS,
    biweeklyAnchors: BIWEEKLY_ANCHORS,
    ...overrides,
  });

describe("monthDateRange", () => {
  it("月の初日と末日", () => {
    expect(monthDateRange(2026, 12)).toEqual({ startDate: "2026-12-01", endDate: "2026-12-31" });
    expect(monthDateRange(2027, 2)).toEqual({ startDate: "2027-02-01", endDate: "2027-02-28" });
  });
});

describe("attendanceDatesFor (通常出勤日・代行出勤日を授業時間の集計から)", () => {
  const rows = rowsFor();

  it("隔週のコマは担当する週だけ (A 週 = 主担当、B 週 = パートナー)", () => {
    expect(attendanceDatesFor(rows, "堀上").regularDates).toEqual(["2026-12-04", "2026-12-18"]);
    expect(attendanceDatesFor(rows, "河野").regularDates).toEqual(["2026-12-11", "2026-12-25"]);
  });

  it("合同で吸収された日は通常出勤にしない", () => {
    expect(attendanceDatesFor(rows, "福江").regularDates).toEqual([
      "2026-12-04",
      "2026-12-18",
      "2026-12-25",
    ]);
  });

  it("振替で他の日へ出た日は外れ、振替先の日に出勤する", () => {
    expect(attendanceDatesFor(rows, "奥村").regularDates).toEqual([
      "2026-12-04",
      "2026-12-11",
      "2026-12-19",
      "2026-12-25",
    ]);
  });

  it("代行出勤日は実際に代行で教えた日だけ (吸収された側・振替で出たコマの代行は入らない)", () => {
    expect(attendanceDatesFor(rows, "石原").workDates).toEqual(["2026-12-04"]);
    expect(attendanceDatesFor(rows, "片岡").workDates).toEqual([]);
    // 代行してもらった日は川井の通常出勤から外れる
    expect(attendanceDatesFor(rows, "川井").regularDates).toEqual([
      "2026-12-11",
      "2026-12-18",
      "2026-12-25",
    ]);
  });

  it("依頼中 (未確定) の代行は代行出勤日に入れない", () => {
    const r = rowsFor({ subs: [{ ...SUBS[0], status: "requested" }] });
    expect(attendanceDatesFor(r, "石原").workDates).toEqual([]);
  });

  it("集計に居ない人は空", () => {
    expect(attendanceDatesFor(rows, "誰か")).toEqual({ regularDates: [], workDates: [] });
    expect(attendanceDatesFor(null, "堀上")).toEqual({ regularDates: [], workDates: [] });
  });

  it("以前の曜日 × 休講の数え方 (staffMonthlyRegularDates) は隔週の担当しない週も数えていた", () => {
    // 食い違いを固定しておく (画面はもう使っていない)
    expect(staffMonthlyRegularDates(SLOTS, "河野", [], 2026, 12)).toHaveLength(4);
  });
});

describe("taughtSubKeySet / isSubTaught / monthlyTally の絞り込み", () => {
  const rows = rowsFor();
  const keys = taughtSubKeySet(rows);

  it("実際に代行で教えたレコードだけが鍵に入る", () => {
    expect(SUBS.map((s) => isSubTaught(s, keys))).toEqual([true, false, false]);
    // 鍵の集合を渡さなければ従来どおり全部
    expect(SUBS.every((s) => isSubTaught(s, null))).toBe(true);
  });

  it("代行の集計 (monthlyTally) も同じレコードだけ数える", () => {
    expect(monthlyTally(SUBS, 2026, 12)).toEqual({
      covered: { 石原: 2, 片岡: 1 },
      coveredFor: { 川井: 1, 福江: 1, 奥村: 1 },
    });
    expect(monthlyTally(SUBS, 2026, 12, { taughtSubKeys: keys })).toEqual({
      covered: { 石原: 1 },
      coveredFor: { 川井: 1 },
    });
  });

  it("件数が授業時間の集計の代行のコマ数と一致する", () => {
    const tally = monthlyTally(SUBS, 2026, 12, { taughtSubKeys: keys });
    const subEntries = rows.get("石原").entries.filter((e) => e.kind === "sub");
    expect(tally.covered["石原"]).toBe(subEntries.length);
  });
});
