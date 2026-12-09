// 欠勤組み換えの第N回は、ほかの画面と同じ ctx (useSessionCtx = buildSessionCtxFor
// と同じ材料) で数え、下書きを足す点だけが違う (2026-12-09)。以前は画面の中で
// ctx を手で組み、holidays / examPeriods / daySchedules が抜けていた。
import { describe, expect, it } from "vitest";
import { mergeDraftSessionInputs } from "./absenceDraftSession";
import {
  buildSessionCountMap,
  buildSessionOverrideInfoMap,
  computeSessionNumber,
  computeSessionNumberWithoutOverride,
  findSessionOverride,
  withSessionInputs,
} from "./sessionCount";
import { buildSessionCtxFor } from "./slotGradeChange";
import { makeEventHelpers } from "../components/views/dashboardHelpers";

// 2026-09-07 は月曜
const CUTOFF = {
  groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-07", date: null, orientationFirstDay: false }],
  cohorts: [],
};

// 欠勤組み換えの画面と同じ流れ: 共通の ctx に下書きを足した adjustments /
// sessionOverrides を差し替える
function absenceCtx(base, { draftRows = {}, date, removed } = {}) {
  const ctx = buildSessionCtxFor(base.slots, base);
  return withSessionInputs(
    ctx,
    mergeDraftSessionInputs({
      draftRows,
      date,
      adjustments: base.adjustments,
      sessionOverrides: base.sessionOverrides,
      removedAdjustmentIds: removed,
    })
  );
}

describe("欠勤組み換えの第N回 = ほかの画面の第N回 (隔週の複合教科)", () => {
  // 月曜の「英/数」隔週 (A 週 = 堀上の英語、B 週 = 河野の数学)。9/14 は休講。
  // 休講で行われなかった週はローテーションを進めないので、9/21 は B 週 (数学)
  const slot = {
    id: 1,
    day: "月",
    time: "19:50-20:40",
    grade: "中3",
    cls: "S",
    room: "501",
    subj: "英/数",
    teacher: "堀上",
    note: "隔週(河野)",
  };
  const base = {
    slots: [slot],
    displayCutoff: CUTOFF,
    biweeklyAnchors: [{ date: "2026-09-07", weekType: "A" }],
    holidays: [{ id: 1, date: "2026-09-14", label: "休講", scope: ["全部"] }],
    examPeriods: [],
    daySchedules: [],
    adjustments: [],
    sessionOverrides: [],
  };

  it("休講が奇数回あった後でも、ほかの画面 (共通の ctx) と同じ回数になる", () => {
    const shared = buildSessionCtxFor(base.slots, base);
    for (const date of ["2026-09-21", "2026-09-28", "2026-10-05"]) {
      const want = buildSessionCountMap([slot], date, shared).get(1);
      const got = buildSessionCountMap([slot], date, absenceCtx(base, { date })).get(1);
      expect(got).toBe(want);
    }
    // 9/7 英①、9/14 休講、9/21 (B 週) 数①、9/28 (A 週) 英②
    expect(buildSessionCountMap([slot], "2026-09-21", absenceCtx(base, { date: "2026-09-21" })).get(1)).toBe(1);
    expect(buildSessionCountMap([slot], "2026-09-28", absenceCtx(base, { date: "2026-09-28" })).get(1)).toBe(2);
  });

  it("(以前の手組みの ctx = holidays なし だと週送りの補正が効かず、9/21 を英②と数えていた)", () => {
    const helpers = makeEventHelpers(base.holidays, []);
    const handmade = {
      classSets: [],
      allSlots: base.slots,
      displayCutoff: CUTOFF,
      timetables: [],
      isOffForGrade: helpers.isOffForGrade,
      biweeklyAnchors: base.biweeklyAnchors,
      adjustments: [],
      sessionOverrides: [],
      orientationOnFirstDay: true,
    };
    expect(computeSessionNumber(slot, "2026-09-21", handmade)).toBe(2);
  });
});

describe("欠勤組み換えの第N回 = ほかの画面の第N回 (特別時程の部分休講)", () => {
  // 土曜の 12:50 社会。11/28 は特別時程で 12:50 だけ休講
  const slot = {
    id: 2,
    day: "土",
    time: "12:50-13:50",
    grade: "中3",
    cls: "一般",
    room: "501",
    subj: "社会",
    teacher: "田中",
    note: "",
  };
  const base = {
    slots: [slot],
    displayCutoff: { groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-11-14", orientationFirstDay: false }], cohorts: [] },
    biweeklyAnchors: [],
    holidays: [],
    examPeriods: [],
    daySchedules: [
      { id: 1, date: "2026-11-28", label: "特別時程", targetGrades: ["中3"], timeMap: [], cancelTimes: ["12:50-13:50"] },
    ],
    adjustments: [],
    sessionOverrides: [],
  };

  it("部分休講の後の日で、回数がほかの画面と同じ (11/14 ① → 11/21 ② → 11/28 休講 → 12/5 ③)", () => {
    const shared = buildSessionCtxFor(base.slots, base);
    const date = "2026-12-05";
    const got = buildSessionCountMap([slot], date, absenceCtx(base, { date })).get(2);
    expect(got).toBe(buildSessionCountMap([slot], date, shared).get(2));
    expect(got).toBe(3);
  });
});

describe("下書きの反映", () => {
  const slot = {
    id: 3,
    day: "月",
    time: "19:00-20:20",
    grade: "中3",
    cls: "A",
    room: "502",
    subj: "数学",
    teacher: "川井",
    note: "",
  };
  const base = {
    slots: [slot],
    displayCutoff: CUTOFF,
    biweeklyAnchors: [],
    holidays: [],
    examPeriods: [],
    daySchedules: [],
    adjustments: [],
    sessionOverrides: [],
  };

  it("下書きのコマ休講はその日を実施なしにし、次の週の回数も進めない (_cancelIndex を作り直す)", () => {
    // 共通の ctx の _cancelIndex は保存済み (空) の adjustments から作られている。
    // 差し替え後の ctx は下書きの cancel を見る
    const shared = buildSessionCtxFor(base.slots, base);
    expect(shared._cancelIndex.size).toBe(0);
    const ctx = absenceCtx(base, { date: "2026-09-14", draftRows: { 3: { cancel: { memo: "" } } } });
    expect(ctx._cancelIndex.size).toBe(1);
    expect(buildSessionCountMap([slot], "2026-09-14", ctx).get(3)).toBe(0);
    expect(computeSessionNumber(slot, "2026-09-21", ctx)).toBe(2);
    // 下書きが無ければ 9/21 は ③
    expect(computeSessionNumber(slot, "2026-09-21", shared)).toBe(3);
  });

  it("下書きの回数補正は保存済みの補正より優先する", () => {
    const saved = [{ id: 1, date: "2026-09-14", slotId: 3, mode: "set", value: 10, memo: "" }];
    const ctx = absenceCtx(
      { ...base, sessionOverrides: saved },
      { date: "2026-09-14", draftRows: { 3: { override: { mode: "set", value: 5 } } } }
    );
    expect(buildSessionCountMap([slot], "2026-09-14", ctx).get(3)).toBe(5);
  });

  it("解除マークの付いた保存済みのコマ休講は数える (下書きで取り消した)", () => {
    const adjustments = [{ id: 7, date: "2026-09-14", type: "cancel", slotId: 3 }];
    const withCancel = absenceCtx({ ...base, adjustments }, { date: "2026-09-14" });
    expect(buildSessionCountMap([slot], "2026-09-14", withCancel).get(3)).toBe(0);
    const undone = absenceCtx({ ...base, adjustments }, { date: "2026-09-14", removed: new Set([7]) });
    expect(buildSessionCountMap([slot], "2026-09-14", undone).get(3)).toBe(2);
  });

  it("下書きで置き換わる同じ日・同じコマの保存済み調整は外す", () => {
    const adjustments = [
      { id: 1, date: "2026-09-14", type: "move", slotId: 3, targetTime: "18:00-19:20" },
      { id: 2, date: "2026-09-21", type: "move", slotId: 3, targetTime: "18:00-19:20" },
    ];
    const merged = mergeDraftSessionInputs({
      draftRows: { 3: { move: { targetTime: "17:00-18:20" } } },
      date: "2026-09-14",
      adjustments,
      sessionOverrides: [],
    });
    expect(merged.adjustments.map((a) => a.id)).toEqual([2, -1000]);
  });
});

describe("補正なしの回数 (computeSessionNumberWithoutOverride)", () => {
  const slot = {
    id: 4,
    day: "月",
    time: "19:00-20:20",
    grade: "中3",
    cls: "A",
    room: "502",
    subj: "数学",
    teacher: "川井",
    note: "",
  };
  const base = {
    slots: [slot],
    displayCutoff: CUTOFF,
    biweeklyAnchors: [],
    holidays: [],
    examPeriods: [],
    daySchedules: [],
    adjustments: [],
  };

  it("set: その日の補正だけを外して数える", () => {
    const sessionOverrides = [{ id: 1, date: "2026-09-21", slotId: 4, mode: "set", value: 19, memo: "" }];
    const ctx = buildSessionCtxFor([slot], { ...base, sessionOverrides });
    expect(computeSessionNumber(slot, "2026-09-21", ctx)).toBe(19);
    expect(computeSessionNumberWithoutOverride(slot, "2026-09-21", ctx)).toBe(3);
  });

  it("skip: 補正なしなら数える回数", () => {
    const sessionOverrides = [{ id: 1, date: "2026-09-21", slotId: 4, mode: "skip", memo: "" }];
    const ctx = buildSessionCtxFor([slot], { ...base, sessionOverrides });
    expect(computeSessionNumber(slot, "2026-09-21", ctx)).toBe(0);
    expect(computeSessionNumberWithoutOverride(slot, "2026-09-21", ctx)).toBe(3);
  });

  it("ほかの日の補正はそのまま効かせる", () => {
    const sessionOverrides = [
      { id: 1, date: "2026-09-14", slotId: 4, mode: "set", value: 10, memo: "" },
      { id: 2, date: "2026-09-21", slotId: 4, mode: "set", value: 20, memo: "" },
    ];
    const ctx = buildSessionCtxFor([slot], { ...base, sessionOverrides });
    // 9/14 を⑩にした続きなので、9/21 の補正を外すと⑪
    expect(computeSessionNumberWithoutOverride(slot, "2026-09-21", ctx)).toBe(11);
  });

  it("補正が無ければ通常の回数と同じ", () => {
    const ctx = buildSessionCtxFor([slot], { ...base, sessionOverrides: [] });
    expect(computeSessionNumberWithoutOverride(slot, "2026-09-21", ctx)).toBe(3);
    expect(findSessionOverride([], 4, "2026-09-21")).toBeNull();
  });
});

describe("buildSessionOverrideInfoMap (バッジを「補」にするコマ)", () => {
  const slot = { id: 4, day: "月", time: "19:00-20:20", grade: "中3", cls: "A", room: "502", subj: "数学", teacher: "川井", note: "" };
  const other = { ...slot, id: 5, cls: "B", room: "503", teacher: "福江" };
  const base = {
    slots: [slot, other],
    displayCutoff: CUTOFF,
    biweeklyAnchors: [],
    holidays: [],
    examPeriods: [],
    daySchedules: [],
    adjustments: [],
  };

  it("補正のあるコマだけ、補正と補正なしの回数を返す", () => {
    const ov = { id: 1, date: "2026-09-21", slotId: 4, mode: "set", value: 19, memo: "x" };
    const ctx = buildSessionCtxFor([slot, other], { ...base, sessionOverrides: [ov] });
    const map = buildSessionOverrideInfoMap([slot, other], "2026-09-21", ctx);
    expect([...map.keys()]).toEqual([4]);
    expect(map.get(4)).toEqual({ override: ov, baseNumber: 3 });
  });

  it("その日に補正が無ければ空 (ほかの日の補正は数えない)", () => {
    const ov = { id: 1, date: "2026-09-14", slotId: 4, mode: "skip", memo: "" };
    const ctx = buildSessionCtxFor([slot, other], { ...base, sessionOverrides: [ov] });
    expect(buildSessionOverrideInfoMap([slot, other], "2026-09-21", ctx).size).toBe(0);
    expect(buildSessionOverrideInfoMap([slot], "2026-09-21", { sessionOverrides: [] }).size).toBe(0);
  });

  it("欠勤組み換えの下書きの補正も拾う (保存済みより下書きが優先)", () => {
    const saved = { id: 1, date: "2026-09-21", slotId: 4, mode: "set", value: 19, memo: "" };
    const ctx = absenceCtx(
      { ...base, sessionOverrides: [saved] },
      { date: "2026-09-21", draftRows: { 4: { override: { mode: "skip", memo: "" } } } }
    );
    const info = buildSessionOverrideInfoMap([slot], "2026-09-21", ctx).get(4);
    expect(info.override.mode).toBe("skip");
    expect(info.baseNumber).toBe(3);
  });
});
