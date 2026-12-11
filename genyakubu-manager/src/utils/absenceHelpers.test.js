import { describe, expect, it } from "vitest";
import {
  absentTeachersForSlot,
  canCombineSlots,
  collectAbsenceTargets,
  combineSubjectDisplay,
  combineSubjectsOnDate,
  describeCombineSlot,
  findCombineCandidates,
  getAbsenceDaySlots,
  getAbsentSlotIds,
  isSlotShownOnDate,
} from "./absenceHelpers";

const SUBJECTS = [
  { id: 1, name: "英語", categoryId: 1, aliases: ["英"] },
  { id: 2, name: "数学", categoryId: 1, aliases: ["数"] },
  { id: 3, name: "理科", categoryId: 2, aliases: ["理"] },
  { id: 4, name: "国語", categoryId: 1, aliases: ["国"] },
];

function mk(id, extra = {}) {
  return {
    id,
    day: "金",
    time: "19:00-20:20",
    grade: "中3",
    cls: "S",
    room: "501",
    subj: "理科",
    teacher: "河野",
    note: "",
    ...extra,
  };
}

describe("canCombineSlots", () => {
  it("同学年・同教科・cls 違いは OK", () => {
    const a = mk(1, { cls: "S" });
    const b = mk(2, { cls: "A" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(true);
  });

  it("cls が文系/理系でも grade + subj が同じなら OK", () => {
    const a = mk(1, { grade: "高3", cls: "桜井文系", subj: "数学" });
    const b = mk(2, { grade: "高3", cls: "桜井理系", subj: "数学" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(true);
  });

  it("異なる学年は NG", () => {
    const a = mk(1, { grade: "中3" });
    const b = mk(2, { grade: "中1" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(false);
  });

  it("異なる教科は NG", () => {
    const a = mk(1, { subj: "理科" });
    const b = mk(2, { subj: "英語" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(false);
  });

  it("異なる曜日は NG", () => {
    const a = mk(1, { day: "金" });
    const b = mk(2, { day: "月" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(false);
  });

  it("同一スロットは NG", () => {
    const a = mk(1);
    expect(canCombineSlots(a, a, SUBJECTS)).toBe(false);
  });

  it("subjects 未マッチ同士は文字列完全一致にフォールバック", () => {
    const a = mk(1, { subj: "特殊科目" });
    const b = mk(2, { subj: "特殊科目" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(true);
    const c = mk(3, { subj: "別の科目" });
    expect(canCombineSlots(a, c, SUBJECTS)).toBe(false);
  });

  it("alias で両方が同じ科目 id に解決されるケースは合同可", () => {
    // "理科" と "理科特別" はどちらも "理" alias 経由で理科 (id:3) にマッチ
    // するため、canCombineSlots は true を返す (aliases の部分一致仕様)。
    const a = mk(1, { subj: "理科" });
    const b = mk(2, { subj: "理科特別" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(true);
  });

  it("一方だけ subjects にマッチする場合は NG (未マッチ側が不明のため)", () => {
    // "理科" は理科 (id:3) にマッチ、"XYZ謎科目" は aliases にも無いため null
    const a = mk(1, { subj: "理科" });
    const b = mk(2, { subj: "XYZ謎科目" });
    expect(canCombineSlots(a, b, SUBJECTS)).toBe(false);
  });
});

describe("findCombineCandidates", () => {
  const daySlots = [
    mk(1, { cls: "S", subj: "理科" }),
    mk(2, { cls: "A", subj: "理科" }),
    mk(3, { cls: "B", subj: "理科" }),
    mk(4, { cls: "S", subj: "国語" }),
  ];

  it("同学年・同教科だけを候補に返す", () => {
    const ids = findCombineCandidates(daySlots[0], daySlots, SUBJECTS).map(
      (s) => s.id
    );
    expect(ids).toEqual([2, 3]);
  });

  it("既に absorbed の id は候補から除外", () => {
    const absorbed = new Set([3]);
    const ids = findCombineCandidates(daySlots[0], daySlots, SUBJECTS, absorbed).map(
      (s) => s.id
    );
    expect(ids).toEqual([2]);
  });
});

// ─── 隔週コマの合同はその日の担当週の科目で比べる (2026-11-25) ─────────
// "英/数" (隔週(福武)) は A 週 = 英、B 週 = 数。素の科目名を科目マスタに
// 当てると別名「英」で毎週 英語 になり、B 週に英語のコマが候補に並んでいた。
describe("隔週コマの合同候補", () => {
  // 12/2 (水) を A 週のアンカーにすると 12/9 (水) は B 週
  const anchors = [{ date: "2026-12-02", weekType: "A" }];
  const ctxA = { date: "2026-12-02", biweeklyAnchors: anchors };
  const ctxB = { date: "2026-12-09", biweeklyAnchors: anchors };
  const biweekly = mk(1, {
    day: "水",
    cls: "A",
    subj: "英/数",
    teacher: "堀上",
    note: "隔週(福武)",
  });
  const eng = mk(2, { day: "水", cls: "B", subj: "英語", teacher: "堀上" });
  const math = mk(3, { day: "水", cls: "B", subj: "数学", teacher: "福武" });

  it("その日の科目: A 週は前、B 週は後ろ、週が決まらなければ両方", () => {
    expect(combineSubjectsOnDate(biweekly, ctxA)).toEqual(["英"]);
    expect(combineSubjectsOnDate(biweekly, ctxB)).toEqual(["数"]);
    expect(combineSubjectsOnDate(biweekly, { date: "2026-12-09" })).toEqual(["英", "数"]);
    // 日付が無ければ素の科目名 (従来どおり)
    expect(combineSubjectsOnDate(biweekly)).toEqual(["英/数"]);
    // 隔週でないコマ・"/" の無い隔週コマは素の科目名
    expect(combineSubjectsOnDate(eng, ctxB)).toEqual(["英語"]);
    expect(
      combineSubjectsOnDate(mk(4, { subj: "英語", note: "隔週(河野)" }), ctxB)
    ).toEqual(["英語"]);
  });

  it("B 週は数学のコマが候補になり、英語のコマは候補にならない", () => {
    expect(canCombineSlots(biweekly, math, SUBJECTS, ctxB)).toBe(true);
    expect(canCombineSlots(biweekly, eng, SUBJECTS, ctxB)).toBe(false);
    // 相手側が隔週でも同じ (逆向き)
    expect(canCombineSlots(math, biweekly, SUBJECTS, ctxB)).toBe(true);
    expect(canCombineSlots(eng, biweekly, SUBJECTS, ctxB)).toBe(false);
    expect(
      findCombineCandidates(biweekly, [biweekly, eng, math], SUBJECTS, new Set(), ctxB).map(
        (s) => s.id
      )
    ).toEqual([3]);
  });

  it("A 週は英語のコマが候補", () => {
    expect(canCombineSlots(biweekly, eng, SUBJECTS, ctxA)).toBe(true);
    expect(canCombineSlots(biweekly, math, SUBJECTS, ctxA)).toBe(false);
  });

  it("前後が逆の隔週 (数/英) も担当週で解く (A 週 = 数)", () => {
    const rev = mk(5, { day: "水", subj: "数/英", teacher: "福武", note: "隔週(堀上)" });
    expect(canCombineSlots(rev, math, SUBJECTS, ctxA)).toBe(true);
    expect(canCombineSlots(rev, eng, SUBJECTS, ctxA)).toBe(false);
  });

  it("隔週どうしは同じ週の科目が合えば候補", () => {
    const other = mk(6, { day: "水", cls: "S", subj: "英/数", teacher: "河野", note: "隔週(井上)" });
    expect(canCombineSlots(biweekly, other, SUBJECTS, ctxB)).toBe(true);
  });

  it("週が決まらなければどちらの科目のコマも候補に残す", () => {
    const ctx = { date: "2026-12-09" };
    expect(canCombineSlots(biweekly, eng, SUBJECTS, ctx)).toBe(true);
    expect(canCombineSlots(biweekly, math, SUBJECTS, ctx)).toBe(true);
  });

  it("名前もその日の科目で出す", () => {
    expect(describeCombineSlot(biweekly, ctxB)).toBe("中3A 数");
    expect(describeCombineSlot(biweekly, ctxA)).toBe("中3A 英");
    expect(describeCombineSlot(eng, ctxB)).toBe("中3B 英語");
  });

  // タイムテーブルの合同の相手「+ 中3S (英/)数」(2026-12-11)。その日にやる科目と
  // やらない方を分ける。決め方は combineSubjectsOnDate と同じ
  it("表示用: その日にやる科目と、やらない方 (区切りの / ごと) に分ける", () => {
    expect(combineSubjectDisplay(biweekly, ctxB)).toEqual({ before: "英/", subject: "数", after: "" });
    expect(combineSubjectDisplay(biweekly, ctxA)).toEqual({ before: "", subject: "英", after: "/数" });
    // 週が決まらない・日付が無い・隔週でないコマは分けない
    expect(combineSubjectDisplay(biweekly, { date: "2026-12-09" })).toEqual({
      before: "", subject: "英/数", after: "",
    });
    expect(combineSubjectDisplay(biweekly)).toEqual({ before: "", subject: "英/数", after: "" });
    expect(combineSubjectDisplay(eng, ctxB)).toEqual({ before: "", subject: "英語", after: "" });
    // 3 つ以上の複合教科も、その日の科目の前後で分ける (B 週 = 2 番目)
    const three = { ...biweekly, subj: "英/数/国" };
    expect(combineSubjectDisplay(three, ctxB)).toEqual({ before: "英/", subject: "数", after: "/国" });
    // combineSubjectsOnDate と同じ科目
    for (const ctx of [ctxA, ctxB]) {
      expect(combineSubjectDisplay(biweekly, ctx).subject).toBe(
        combineSubjectsOnDate(biweekly, ctx)[0]
      );
    }
  });
});

describe("getAbsentSlotIds", () => {
  // 2026-09-25 は金曜。
  const FRI = "2026-09-25";
  const slots = [
    mk(1, { day: "金", teacher: "河野" }),
    mk(2, { day: "金", teacher: "奥村" }),
    mk(3, { day: "金", teacher: "堀上" }),
    mk(4, { day: "月", teacher: "河野" }),
  ];

  it("指定日の曜日の対象先生のコマだけ返す", () => {
    const out = getAbsentSlotIds(slots, FRI, ["河野", "奥村"]);
    expect([...out].sort()).toEqual([1, 2]);
  });

  it("隔週コマは担当する週だけ赤枠にする (パートナーは note から拾う)", () => {
    const ctx = { biweeklyAnchors: [{ date: FRI, weekType: "A" }] };
    const biweekly = [mk(5, { day: "金", teacher: "河野", note: "隔週(堀上)" })];
    // A 週 = 講師欄の河野が担当
    expect([...getAbsentSlotIds(biweekly, FRI, ["河野"], ctx)]).toEqual([5]);
    expect([...getAbsentSlotIds(biweekly, FRI, ["堀上"], ctx)]).toEqual([]);
    // 翌週 (B 週) は逆
    const nextFri = "2026-10-02";
    expect([...getAbsentSlotIds(biweekly, nextFri, ["堀上"], ctx)]).toEqual([5]);
    expect([...getAbsentSlotIds(biweekly, nextFri, ["河野"], ctx)]).toEqual([]);
  });

  it("空の先生リストは空集合", () => {
    expect(getAbsentSlotIds(slots, FRI, []).size).toBe(0);
  });

  it("date が null なら空集合", () => {
    expect(getAbsentSlotIds(slots, null, ["河野"]).size).toBe(0);
  });
});

describe("getAbsenceDaySlots", () => {
  // 期切替後: 1学期 (〜9/14) と 2学期 (9/15〜) が両方残っている状態。
  const TIMETABLES = [
    { id: 1, name: "1学期", grades: [], startDate: "", endDate: "2026-09-14" },
    { id: 2, name: "2学期", grades: [], startDate: "2026-09-15", endDate: "" },
  ];
  const spring = mk(1, { day: "月", timetableId: 1, teacher: "滝澤" });
  const fall = mk(2, { day: "月", timetableId: 2, teacher: "滝澤" });
  const otherDay = mk(3, { day: "火", timetableId: 2 });
  const slots = [spring, fall, otherDay];

  it("同じ曜日でも期間外の時間割のコマは出さない (2 重表示の防止)", () => {
    const autumn = getAbsenceDaySlots(slots, "2026-09-21", "月", {
      timetables: TIMETABLES,
    });
    expect(autumn.map((s) => s.id)).toEqual([2]);

    const summer = getAbsenceDaySlots(slots, "2026-06-01", "月", {
      timetables: TIMETABLES,
    });
    expect(summer.map((s) => s.id)).toEqual([1]);
  });

  it("表示期間 (学年グループ / コース別終講日) の外も落とす", () => {
    const displayCutoff = {
      groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-15", date: "2027-02-28" }],
      cohorts: [],
    };
    expect(
      getAbsenceDaySlots(slots, "2026-09-21", "月", {
        timetables: TIMETABLES,
        displayCutoff,
      }).map((s) => s.id)
    ).toEqual([2]);
    // 開始日より前 = 時間割は有効でもコマは出ない
    expect(
      getAbsenceDaySlots(slots, "2026-09-14", "月", {
        timetables: TIMETABLES,
        displayCutoff,
      })
    ).toEqual([]);
  });

  it("時間割が未設定なら曜日だけで絞る (単一時間割運用)", () => {
    expect(getAbsenceDaySlots(slots, "2026-09-21", "月", {}).map((s) => s.id)).toEqual([
      1, 2,
    ]);
  });

  it("date / dayName が無ければ空", () => {
    expect(getAbsenceDaySlots(slots, "", "月", {})).toEqual([]);
    expect(getAbsenceDaySlots(slots, "2026-09-21", null, {})).toEqual([]);
  });
});

describe("isSlotShownOnDate", () => {
  const TIMETABLES = [
    { id: 1, name: "1学期", grades: [], startDate: "", endDate: "2026-09-14" },
    { id: 2, name: "2学期", grades: [], startDate: "2026-09-15", endDate: "" },
  ];
  const spring = mk(1, { day: "月", timetableId: 1 });
  const fall = mk(2, { day: "月", timetableId: 2 });

  it("時間割の有効期間で判定する (曜日は見ない)", () => {
    expect(isSlotShownOnDate(spring, "2026-09-21", { timetables: TIMETABLES })).toBe(false);
    expect(isSlotShownOnDate(fall, "2026-09-21", { timetables: TIMETABLES })).toBe(true);
    expect(isSlotShownOnDate(spring, "2026-06-01", { timetables: TIMETABLES })).toBe(true);
  });

  it("表示期間の外も false、時間割が無ければ true", () => {
    const displayCutoff = {
      groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-15", date: "2027-02-28" }],
      cohorts: [],
    };
    expect(isSlotShownOnDate(fall, "2026-09-14", { timetables: TIMETABLES, displayCutoff })).toBe(false);
    expect(isSlotShownOnDate(spring, "2026-09-21", {})).toBe(true);
    expect(isSlotShownOnDate(null, "2026-09-21", {})).toBe(false);
    expect(isSlotShownOnDate(fall, "", {})).toBe(false);
  });
});

// タイムテーブル代行モードのセルクリック (ExcelSection) とポップオーバーの
// 担当切替 (ExcelGridView) が共有する「このコマのこの日の欠勤者」
describe("absentTeachersForSlot", () => {
  const FRI = "2026-09-25";
  const prep = mk(1, { teacher: "香川·福江·川井" });

  it("その日の担当のうち欠勤にチェックの入っている人だけ、講師欄の順で返す", () => {
    expect(absentTeachersForSlot(prep, FRI, {}, new Set(["川井", "香川", "西岡"]))).toEqual([
      "香川",
      "川井",
    ]);
    expect(absentTeachersForSlot(prep, FRI, {}, new Set(["西岡"]))).toEqual([]);
  });

  it("隔週は A/B を解いた「その日の担当」で見る (B 週は note のパートナー)", () => {
    const ctx = { biweeklyAnchors: [{ date: FRI, weekType: "A" }] };
    const bw = mk(5, { teacher: "河野", note: "隔週(堀上)" });
    const both = new Set(["河野", "堀上"]);
    expect(absentTeachersForSlot(bw, FRI, ctx, both)).toEqual(["河野"]);
    expect(absentTeachersForSlot(bw, "2026-10-02", ctx, both)).toEqual(["堀上"]);
  });

  it("コマ・日付・欠勤者集合が無ければ空", () => {
    expect(absentTeachersForSlot(null, FRI, {}, new Set(["香川"]))).toEqual([]);
    expect(absentTeachersForSlot(prep, "", {}, new Set(["香川"]))).toEqual([]);
    expect(absentTeachersForSlot(prep, FRI, {}, undefined)).toEqual([]);
    expect(absentTeachersForSlot(prep, FRI, {}, new Set())).toEqual([]);
  });
});

// targets は slot オブジェクトも持つので、(コマ id, 講師) だけで比べる。
const pairs = (targets) => targets.map((t) => [t.slotId, t.teacher]);

describe("collectAbsenceTargets", () => {
  // 2026-09-25 は金曜。
  const DATE = "2026-09-25";
  const daySlots = [
    mk(1, { teacher: "河野" }),
    mk(2, { teacher: "堀上", time: "20:30-21:50" }),
    mk(3, { teacher: "香川·福江", subj: "英語", time: "17:00-18:20" }),
  ];

  it("欠勤の先生が担当するコマだけを対象にする", () => {
    const { targets } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野"],
    });
    expect(pairs(targets)).toEqual([[1, "河野"]]);
  });

  it("振替で入ってくるコマは対象外として理由つきで出す (欠勤の先生の分だけ)", () => {
    const incoming = [
      { ...mk(9, { teacher: "河野·福江", subj: "理科" }), id: "rs:5", _incoming: {} },
    ];
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      incoming,
      date: DATE,
      teachers: ["福江"],
    });
    expect(pairs(targets)).toEqual([[3, "福江"]]);
    expect(skipped).toEqual([
      {
        slot: incoming[0],
        teacher: "福江",
        reason: "振替で入るコマ (振替先の担当を変えてください)",
      },
    ]);
  });

  it("多担任コマは欠勤する本人を元講師にする", () => {
    const { targets } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["福江"],
    });
    expect(pairs(targets)).toEqual([[3, "福江"]]);
  });

  it("休講・テスト期間のコマは理由つきで外す", () => {
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野"],
      ctx: { isOffForGrade: () => true },
    });
    expect(targets).toEqual([]);
    expect(skipped.map((x) => [x.slot.id, x.reason])).toEqual([
      [1, "休講・テスト期間"],
    ]);
  });

  it("コマ休講 (保存済み / 下書き) のコマは理由つきで外す (解除マーク済みは対象に戻す)", () => {
    const existingAdjustments = [
      { id: 1, date: DATE, type: "cancel", slotId: 1, memo: "" },
      { id: 2, date: DATE, type: "cancel", slotId: 2, memo: "" },
    ];
    const r1 = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野", "堀上"],
      existingAdjustments,
      removedAdjustmentIds: new Set([2]),
    });
    expect(pairs(r1.targets)).toEqual([[2, "堀上"]]);
    expect(r1.skipped.map((x) => [x.slot.id, x.reason])).toEqual([[1, "コマ休講で対応済み"]]);

    const r2 = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["堀上"],
      draft: { 2: { cancel: { memo: "" } } },
    });
    expect(r2.targets).toEqual([]);
    expect(r2.skipped.map((x) => x.reason)).toEqual(["コマ休講 (下書き)"]);
  });

  it("すでに代行・欠勤が登録されているコマは外す", () => {
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野"],
      existingSubs: [
        { id: 9, date: DATE, slotId: 1, originalTeacher: "河野", substitute: "" },
      ],
    });
    expect(targets).toEqual([]);
    expect(skipped.map((x) => x.reason)).toEqual(["登録済み"]);
  });

  it("解除マーク済みの代行は「未登録」として扱う", () => {
    const { targets } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野"],
      existingSubs: [
        { id: 9, date: DATE, slotId: 1, originalTeacher: "河野", substitute: "" },
      ],
      removedSubIds: new Set([9]),
    });
    expect(pairs(targets)).toEqual([[1, "河野"]]);
  });

  it("保存済みの振替・合同で片付いているコマも外す", () => {
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野", "堀上"],
      existingAdjustments: [
        { id: 1, date: DATE, type: "reschedule", slotId: 1, targetDate: "2026-09-28" },
        { id: 2, date: DATE, type: "combine", slotId: 9, combineSlotIds: [2] },
      ],
    });
    expect(targets).toEqual([]);
    expect(skipped.map((x) => x.reason).sort()).toEqual([
      "合同で対応済み",
      "振替で対応済み",
    ]);
  });

  it("解除マーク済みの調整は無かったことにする", () => {
    const { targets } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野"],
      existingAdjustments: [
        { id: 1, date: DATE, type: "reschedule", slotId: 1, targetDate: "2026-09-28" },
      ],
      removedAdjustmentIds: new Set([1]),
    });
    expect(pairs(targets)).toEqual([[1, "河野"]]);
  });

  it("多担任コマで 2 人同時に休むなら 2 件とも対象にする", () => {
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["香川", "福江"],
    });
    // プレップ (香川·福江·川井) で 2 人が休む = (コマ, 講師) が 2 組。
    // 出勤する川井のぶんは作らない。
    expect(pairs(targets)).toEqual([
      [3, "香川"],
      [3, "福江"],
    ]);
    expect(skipped).toEqual([]);
  });

  it("下書きで振替・合同にしたコマは外す", () => {
    const { targets, skipped } = collectAbsenceTargets({
      slots: daySlots,
      date: DATE,
      teachers: ["河野", "堀上"],
      draft: {
        1: { reschedule: { targetDate: "2026-09-28" } },
        2: { absorbedBy: 1 },
      },
    });
    expect(targets).toEqual([]);
    expect(skipped.map((x) => x.reason).sort()).toEqual([
      "合同で対応済み",
      "振替で対応済み",
    ]);
  });

  it("隔週コマは担当していない週なら対象外", () => {
    const anchors = [{ date: "2026-09-25", weekType: "A" }];
    const slots = [
      mk(5, { teacher: "河野", note: "隔週(堀上)" }),
    ];
    // A 週 = 講師欄の河野が担当。堀上は今週いない。
    const forPartner = collectAbsenceTargets({
      slots,
      date: DATE,
      teachers: ["堀上"],
      ctx: { biweeklyAnchors: anchors },
    });
    expect(forPartner.targets).toEqual([]);
    expect(forPartner.skipped.map((x) => x.reason)).toEqual([
      "この週は担当しない (隔週)",
    ]);
    const forMain = collectAbsenceTargets({
      slots,
      date: DATE,
      teachers: ["河野"],
      ctx: { biweeklyAnchors: anchors },
    });
    expect(pairs(forMain.targets)).toEqual([[5, "河野"]]);
  });

  it("先生未選択なら何も返さない", () => {
    expect(collectAbsenceTargets({ slots: daySlots, date: DATE, teachers: [] })).toEqual({
      targets: [],
      skipped: [],
    });
  });
});

// ─── 隔週の A/B を解いた「その日の担当」(2026-09-04) ──────────────────
import { activeTeachersOnDate } from "./absenceHelpers";

describe("activeTeachersOnDate", () => {
  // 10/2 (金) を A 週のアンカーにすると 10/9 (金) は B 週
  const anchors = [{ date: "2026-10-02", weekType: "A" }];
  const biweekly = mk(1, { teacher: "堀上", note: "隔週(河野)", subj: "英/数" });

  it("A 週は講師欄、B 週は note のパートナー", () => {
    expect(activeTeachersOnDate(biweekly, "2026-10-02", { biweeklyAnchors: anchors })).toEqual(["堀上"]);
    expect(activeTeachersOnDate(biweekly, "2026-10-09", { biweeklyAnchors: anchors })).toEqual(["河野"]);
  });

  it("休講で流れた週は週送りする (9/25 A、10/2 休講 → 10/9 は消化されなかった B)", () => {
    const anchors925 = [{ date: "2026-09-25", weekType: "A" }];
    // 休講が無ければ 10/9 は A (主担当)
    expect(
      activeTeachersOnDate(biweekly, "2026-10-09", { biweeklyAnchors: anchors925 })
    ).toEqual(["堀上"]);
    // 10/2 (B) が休講で流れると B が持ち越されて 10/9 はパートナー
    const holidays = [
      { id: 1, date: "2026-10-02", label: "休講", scope: ["全部"], targetGrades: [], subjKeywords: [] },
    ];
    expect(
      activeTeachersOnDate(biweekly, "2026-10-09", { biweeklyAnchors: anchors925, holidays })
    ).toEqual(["河野"]);
  });

  it("隔週でないコマは講師欄をそのまま (多担任は全員)", () => {
    const prep = mk(2, { teacher: "香川·福江·川井", note: "" });
    expect(activeTeachersOnDate(prep, "2026-10-09", { biweeklyAnchors: anchors })).toEqual([
      "香川",
      "福江",
      "川井",
    ]);
  });

  it("アンカー未設定なら講師欄 (安全側)", () => {
    expect(activeTeachersOnDate(biweekly, "2026-10-09", {})).toEqual(["堀上"]);
  });
});

describe("findReplacementSlots (期間外の代行の付け替え先)", () => {
  const TT = [
    { id: 1, name: "1学期", type: "regular", grades: [], startDate: "2026-04-07", endDate: "2026-08-31" },
    { id: 2, name: "2学期", type: "regular", grades: [], startDate: "2026-09-01", endDate: null },
  ];
  const base = { day: "木", time: "19:50-20:35", grade: "中3", cls: "C", subj: "社会", teacher: "野口" };
  it("同じ位置 (曜日・時刻・学年・クラス・科目) でその日に有効なコマだけを返す", async () => {
    const { findReplacementSlots } = await import("./absenceHelpers");
    const slots = [
      { ...base, id: 1, timetableId: 1 },
      { ...base, id: 2, timetableId: 2 },
      { ...base, id: 3, timetableId: 2, cls: "A" },
      { ...base, id: 4, timetableId: 2, time: "20:45-21:30" },
    ];
    const r = findReplacementSlots(slots[0], "2026-09-10", slots, { timetables: TT, displayCutoff: { groups: [], cohorts: [] } });
    expect(r.map((s) => s.id)).toEqual([2]);
    // 自分自身は返さない / 日付が無ければ空
    expect(findReplacementSlots(slots[1], "2026-09-10", slots, { timetables: TT })).toEqual([]);
    expect(findReplacementSlots(slots[0], "", slots, { timetables: TT })).toEqual([]);
  });
});
