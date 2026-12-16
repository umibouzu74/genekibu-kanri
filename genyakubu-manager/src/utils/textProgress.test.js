import { describe, expect, it } from "vitest";
import {
  EXAM_LABEL,
  HOLIDAY_LABEL,
  buildTextProgress,
  circledNumber,
  classIndexesOf,
  defaultTextProgressTerm,
  deriveClasses,
  isMiddleSchoolEvent,
  isPrepSlot,
  shortSubject,
  termHeadingLabel,
  textProgressTermCandidates,
  winterCourseDayNumbers,
} from "./textProgress";
import { computeSessionNumber, heldSubjectOnDate } from "./sessionCount";
import {
  TERM_EVENTS,
  TERM_HOLIDAYS,
  TERM_SLOTS,
  TERM_TIMETABLES,
  makeTermCtx,
} from "./textProgressFixture";

const TERM = TERM_TIMETABLES[1];
const P3_TIME = "20:45-21:30";
const MOVE_MAR1_TO_FEB26 = [101, 102, 103, 104, 105].map((slotId, i) => ({
  id: i + 1,
  type: "reschedule",
  date: "2027-03-01",
  slotId,
  targetDate: "2027-02-26",
}));

function build(over = {}) {
  const ctx = makeTermCtx(over.ctx || {});
  return {
    ctx,
    tp: buildTextProgress({
      term: TERM,
      slots: TERM_SLOTS,
      ctx,
      specialEvents: TERM_EVENTS,
      fuzokuPlan: { tests: { "2027-01-13": { 附中1: { subjects: ["英", "数"] } } } },
      courseDays: new Map([
        ["2026-12-26", 1],
        ["2027-01-04", 4],
        ["2027-01-05", 5],
        ["2027-01-06", 6],
      ]),
      ...over.args,
    }),
  };
}

const dayOf = (tp, date) => tp.months.flatMap((m) => m.days).find((d) => d.date === date);
const colOf = (tp, key) => tp.columns.findIndex((c) => c.key === key);
// その日・その位置のマスの文字
const cell = (tp, date, r, key) => {
  const c = colOf(tp, key);
  const it = dayOf(tp, date).items.find((x) => x.r0 <= r && r <= x.r1 && x.c0 <= c && c <= x.c1);
  return it ? it.text : "";
};
const itemAt = (tp, date, r, key) => {
  const c = colOf(tp, key);
  return dayOf(tp, date).items.find((x) => x.r0 <= r && r <= x.r1 && x.c0 <= c && c <= x.c1) || null;
};

describe("表記", () => {
  it("丸数字", () => {
    expect(circledNumber(1)).toBe("①");
    expect(circledNumber(20)).toBe("⑳");
    expect(circledNumber(21)).toBe("㉑");
    expect(circledNumber(36)).toBe("㊱");
    expect(circledNumber(0)).toBe("");
  });
  it("教科の 1 文字", () => {
    expect(shortSubject("英語")).toBe("英");
    expect(shortSubject("数学A")).toBe("数");
    expect(shortSubject("社会")).toBe("社");
  });
  it("見出しの学期名", () => {
    expect(termHeadingLabel("2026 3学期")).toBe("３学期");
  });
});

describe("クラスの列", () => {
  it("合同 (S/AB) と範囲 (S〜C) を分ける", () => {
    const classes = deriveClasses([
      { cls: "S/AB/C" },
      { cls: "AB" },
      { cls: "S" },
      { cls: "C" },
    ]);
    expect(classes).toEqual(["S", "AB", "C"]);
    expect(classIndexesOf("S/AB", classes)).toEqual([0, 1]);
    expect(classIndexesOf("AB/C", classes)).toEqual([1, 2]);
    expect(classIndexesOf("S〜C", classes)).toEqual([0, 1, 2]);
    expect(classIndexesOf("-", classes)).toEqual([0, 1, 2]);
    // 全角・中黒のゆれ
    expect(deriveClasses([{ cls: "Ａ・Ｂ" }, { cls: "S" }])).toEqual(["S", "AB"]);
  });
  it("プレップは学年をまたぐコマ (本科・中3 の内申対策は含めない)", () => {
    expect(isPrepSlot({ grade: "中1-3", day: "土", subj: "英語", note: "プレップ個別指導" })).toBe(true);
    expect(isPrepSlot({ grade: "中1", day: "土", subj: "英語", note: "プレップ" })).toBe(false);
    expect(isPrepSlot({ grade: "中3", day: "土", subj: "理科A", note: "内申対策" })).toBe(false);
  });
});

describe("中学向けの行事", () => {
  it("塾のテストで中1・中2 向けなら出す、学校の予定・中3 だけは出さない", () => {
    expect(isMiddleSchoolEvent(TERM_EVENTS[0])).toBe(true);
    expect(isMiddleSchoolEvent(TERM_EVENTS[2])).toBe(false);
    expect(isMiddleSchoolEvent(TERM_EVENTS[3])).toBe(false);
    expect(isMiddleSchoolEvent({ eventType: "course", targetGrades: ["中1-3"] })).toBe(true);
    expect(isMiddleSchoolEvent({ eventType: "jukuTest", targetGrades: [], tags: ["中学"] })).toBe(true);
    expect(isMiddleSchoolEvent({ eventType: "jukuTest", targetGrades: [] })).toBe(false);
    // 保護者会は何日も続く期間で授業はふだんどおり。見本にも書かない
    expect(isMiddleSchoolEvent({ eventType: "parents", targetGrades: ["中1", "中2"] })).toBe(false);
  });
});

describe("buildTextProgress (3学期の合成データ)", () => {
  it("列: 中2 本科 S・AB・C・確テ / 附中 / 中1 本科 S・AB・確テ / 附中 / プレップ", () => {
    const { tp } = build();
    expect(tp.columns.map((c) => c.key)).toEqual([
      "中2:S", "中2:AB", "中2:C", "中2:test", "中2:fz",
      "中1:S", "中1:AB", "中1:test", "中1:fz", "prep",
    ]);
    expect(tp.columns.map((c) => c.label)).toEqual([
      "Ｓ", "ＡＢ", "Ｃ", "確テ", "", "Ｓ", "ＡＢ", "確テ", "", "",
    ]);
  });

  it("1 月は 1 日から。学期の前は冬期講習の日だけ文字、正月の休講日・日曜は灰色", () => {
    const { tp } = build();
    expect(tp.months.map((m) => m.key)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(tp.months[0].days[0].date).toBe("2027-01-01");
    expect(tp.months[2].days.at(-1).date).toBe("2027-03-31");
    expect(dayOf(tp, "2027-01-01").gray).toBe(true);
    const jan4 = dayOf(tp, "2027-01-04");
    expect(jan4.gray).toBe(false);
    expect(jan4.items).toEqual([
      expect.objectContaining({ text: "冬期講習　４日目", kind: "big", c0: 0, c1: 9, r0: 0, r1: 2 }),
    ]);
    // 1/7 は講習でも学期でもない (前の期のコマも出さない)
    expect(dayOf(tp, "2027-01-07").items).toEqual([]);
    expect(dayOf(tp, "2027-01-07").gray).toBe(false);
  });

  it("授業: 教科 1 文字 + 回数、合同は列をまとめる、確テは 2 行目", () => {
    const { tp } = build();
    // 1/8 (金) 中2: 理 (S/AB/C 合同) / 国・英・数 (隔週の B 週) / 数・国 (AB/C 合同)
    expect(itemAt(tp, "2027-01-08", 0, "中2:S")).toMatchObject({ text: "理①", c0: 0, c1: 2 });
    expect(cell(tp, "2027-01-08", 1, "中2:S")).toBe("国①");
    expect(cell(tp, "2027-01-08", 1, "中2:AB")).toBe("英①");
    expect(cell(tp, "2027-01-08", 1, "中2:C")).toBe("数①");
    expect(cell(tp, "2027-01-08", 2, "中2:S")).toBe("数①");
    expect(itemAt(tp, "2027-01-08", 2, "中2:AB")).toMatchObject({ text: "国①", c0: 1, c1: 2 });
    expect(cell(tp, "2027-01-08", 1, "中2:test")).toBe("英①");
    // 1/15 (金) は A 週で AB = 数
    expect(cell(tp, "2027-01-15", 1, "中2:AB")).toBe("数②");
  });

  it("回数・教科は sessionCount と同じ (全マス)", () => {
    const { tp, ctx } = build({ ctx: { adjustments: MOVE_MAR1_TO_FEB26 } });
    const byId = new Map(TERM_SLOTS.map((s) => [s.id, s]));
    let checked = 0;
    for (const m of tp.months) {
      for (const d of m.days) {
        for (const it of d.items) {
          if (it.kind !== "lesson") continue;
          const slot = byId.get(it.slotId);
          const src = it.movedFrom || d.date;
          const n = computeSessionNumber(slot, src, ctx);
          const subj = heldSubjectOnDate(slot, src, ctx);
          expect(it.text).toBe(`${shortSubject(subj)}${circledNumber(n)}`);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("確テ (本科): 英→数→国→理→社 を 1 回 1 科目、休みの日は進めない", () => {
    const { tp } = build();
    const tests = tp.months
      .flatMap((m) => m.days)
      .flatMap((d) => d.items.filter((x) => x.kind === "test" && x.c0 === colOf(tp, "中1:test")).map((x) => `${d.date.slice(5)} ${x.text}`));
    // 1/11 (成人の日)・1/18 (中1 休講) は飛ばす
    expect(tests.slice(0, 7)).toEqual([
      "01-14 英①",
      "01-21 数①",
      "01-25 国①",
      "01-28 理①",
      "02-01 社①",
      "02-04 英②",
      "02-08 数②",
    ]);
  });

  it("確テ (本科) は手で決めた回から続ける (fuzokuPlan.tests の学年 中2)", () => {
    const { tp } = build({
      args: {
        fuzokuPlan: { tests: { "2027-01-12": { 中2: { subjects: ["理"] } } } },
      },
    });
    expect(cell(tp, "2027-01-08", 1, "中2:test")).toBe("英①");
    expect(cell(tp, "2027-01-12", 1, "中2:test")).toBe("理①");
    expect(cell(tp, "2027-01-15", 1, "中2:test")).toBe("社①");
    expect(cell(tp, "2027-01-19", 1, "中2:test")).toBe("英②");
    // 編集用に元の日と学年を持つ
    expect(itemAt(tp, "2027-01-12", 1, "中2:test").edit).toMatchObject({ date: "2027-01-12", grade: "中2" });
  });

  it("附中の確テ: 1 行目 = 附属の回、2・3 行目 = 確認テストの科目 (附属の授業予定の結果)", () => {
    const { tp } = build();
    expect(cell(tp, "2027-01-13", 0, "中1:fz")).toBe("①");
    expect(cell(tp, "2027-01-13", 1, "中1:fz")).toBe("英①");
    expect(cell(tp, "2027-01-13", 2, "中1:fz")).toBe("数①");
    expect(cell(tp, "2027-01-20", 0, "中1:fz")).toBe("②");
    expect(cell(tp, "2027-01-20", 1, "中1:fz")).toBe("国①");
    expect(cell(tp, "2027-01-20", 2, "中1:fz")).toBe("理①");
    expect(cell(tp, "2027-01-27", 2, "中1:fz")).toBe("英②");
    // 附中2 は学期の最初の週を決めていない → 回だけ出して知らせる
    expect(cell(tp, "2027-01-13", 0, "中2:fz")).toBe("①");
    expect(cell(tp, "2027-01-13", 1, "中2:fz")).toBe("");
    expect(tp.warnings.some((w) => w.includes("附中2"))).toBe(true);
  });

  it("プレップ: 土曜の回数を 2 行目に (1 日 1 回)", () => {
    const { tp } = build();
    expect(cell(tp, "2027-01-09", 1, "prep")).toBe("①");
    expect(cell(tp, "2027-01-16", 1, "prep")).toBe("②");
    // テスト期間中もプレップは実施 (学年「中1-3」は止まらない)
    expect(cell(tp, "2027-02-13", 1, "prep")).toBe("⑥");
  });

  it("テスト期間は「テスト直前特訓」をその学年の列にまとめて、日曜は灰色のまま", () => {
    const { tp } = build();
    expect(itemAt(tp, "2027-02-11", 0, "中2:S")).toMatchObject({ text: EXAM_LABEL, c0: 0, c1: 8, r0: 0, r1: 2 });
    // 土曜はプレップが別に出る
    expect(itemAt(tp, "2027-02-13", 0, "中1:S")).toMatchObject({ text: EXAM_LABEL, c0: 0, c1: 8 });
    expect(dayOf(tp, "2027-02-14").gray).toBe(true);
    expect(dayOf(tp, "2027-02-14").items).toEqual([]);
  });

  it("休講: 一部の学年だけなら「休講」、塾全体の休講日は灰色で文字なし", () => {
    const { tp } = build();
    expect(itemAt(tp, "2027-01-18", 0, "中1:S")).toMatchObject({ text: HOLIDAY_LABEL, kind: "labelSmall", c0: 5, c1: 7 });
    const jan11 = dayOf(tp, "2027-01-11");
    expect(jan11.gray).toBe(true);
    expect(jan11.items).toEqual([]);
  });

  it("保護者会は出さない。冬期講習の N日目 の日は講習の行事を重ねない", () => {
    const specialEvents = [
      ...TERM_EVENTS,
      { id: 11, name: "第3回 保護者会", startDate: "2027-02-27", endDate: "2027-03-07", eventType: "parents", targetGrades: ["中1", "中2"] },
      { id: 12, name: "冬期講習（後半）", startDate: "2027-01-04", endDate: "2027-01-06", eventType: "course", targetGrades: ["中1", "中2"] },
    ];
    const { tp } = build({ args: { specialEvents } });
    const texts = tp.months.flatMap((m) => m.days).flatMap((d) => d.items.map((it) => it.text));
    expect(texts.some((t) => t.includes("保護者会"))).toBe(false);
    expect(dayOf(tp, "2027-01-04").items).toEqual([
      expect.objectContaining({ text: "冬期講習　４日目", kind: "big" }),
    ]);
    // 講習の project が無い日 (N日目 が無い) は行事の名前を出す
    const { tp: noCourse } = build({ args: { specialEvents, courseDays: new Map() } });
    expect(dayOf(noCourse, "2027-01-04").items).toEqual([
      expect.objectContaining({ text: "冬期講習（後半）", kind: "big" }),
    ]);
  });

  it("土曜だけの休み (前の金曜・次の月曜が休みでない) は灰色にせずプレップの 2 行目に「休講」", () => {
    const holidays = [
      ...TERM_HOLIDAYS,
      { id: 7, date: "2027-01-23", label: "休み", scope: ["全部"] },
      // 1/11 (月) の成人の日と続く土曜は連休の中なので灰色
      { id: 8, date: "2027-01-09", label: "休み", scope: ["全部"] },
    ];
    const { tp } = build({ ctx: { holidays } });
    const jan23 = dayOf(tp, "2027-01-23");
    expect(jan23.gray).toBe(false);
    expect(jan23.items).toEqual([
      expect.objectContaining({ text: HOLIDAY_LABEL, kind: "labelSmall", r0: 1, r1: 1, c0: colOf(tp, "prep"), c1: colOf(tp, "prep") }),
    ]);
    const jan9 = dayOf(tp, "2027-01-09");
    expect(jan9.gray).toBe(true);
    expect(jan9.items).toEqual([]);
  });

  it("合同で吸収されたコマは受け入れる側のマスに入れる (同じ時間に移動したコマと重ねない)", () => {
    // 1/14 (木) 中1: AB 数学 (3 限) を S 数学 (2 限) に合同、AB 英語は 2 限 → 3 限へ
    const adjustments = [
      { id: 1, type: "combine", date: "2027-01-14", slotId: 112, combineSlotIds: [115] },
      { id: 2, type: "move", date: "2027-01-14", slotId: 113, targetTime: P3_TIME },
    ];
    const { tp } = build({ ctx: { adjustments } });
    expect(itemAt(tp, "2027-01-14", 1, "中1:S")).toMatchObject({ text: "数①", c0: colOf(tp, "中1:S"), c1: colOf(tp, "中1:AB") });
    expect(cell(tp, "2027-01-14", 2, "中1:S")).toBe("英①");
    expect(cell(tp, "2027-01-14", 2, "中1:AB")).toBe("英①");
  });

  it("コマ休講は「休講」(ほかのコマは出す)", () => {
    const { tp } = build({
      ctx: { adjustments: [{ id: 9, type: "cancel", date: "2027-01-14", slotId: 112 }] },
    });
    expect(cell(tp, "2027-01-14", 1, "中1:S")).toBe(HOLIDAY_LABEL);
    expect(cell(tp, "2027-01-14", 1, "中1:AB")).toBe("英①");
  });

  it("振替: 振替先の日に振替元の回数で出し、「↑3/1（月）の授業を振替」(入らなければ次の日の 1 行目)", () => {
    const { tp } = build({ ctx: { adjustments: MOVE_MAR1_TO_FEB26 } });
    expect(itemAt(tp, "2027-02-26", 0, "中1:S")).toMatchObject({ text: "社⑤", movedFrom: "2027-03-01" });
    expect(cell(tp, "2027-02-26", 1, "中1:test")).toBe("社②");
    expect(itemAt(tp, "2027-02-27", 0, "中1:S")).toMatchObject({ text: "↑3/1（月）の授業を振替", kind: "note" });
    // 振替元の日は空ける
    expect(dayOf(tp, "2027-03-01").items).toEqual([]);
  });

  it("終講日 (表示期間の終わり) の後は空欄、行事だけ", () => {
    const { tp } = build();
    expect(dayOf(tp, "2027-03-17").items).toEqual([]);
    expect(dayOf(tp, "2027-03-18").items).toEqual([]);
    expect(dayOf(tp, "2027-03-21").items).toEqual([
      expect.objectContaining({ text: "第１回　クラス分けテスト", kind: "big", c0: 0, c1: 9 }),
    ]);
  });

  it("注記は空いている列にまとめて入れる (入らなければ月の下の ※)", () => {
    const note = "※１限目テキスト回数の関係で時間割変更。";
    const { tp } = build({ args: { notes: { "2027-03-06": note, "2027-03-05": "金曜は入らない" } } });
    expect(itemAt(tp, "2027-03-06", 0, "中2:S")).toMatchObject({ text: note, kind: "note", c0: 0, c1: 8 });
    // 3/5 (金) は中2 の授業で埋まっているが、中1 の列 (5 列) が空いている
    expect(itemAt(tp, "2027-03-05", 0, "中1:S")).toMatchObject({ text: "金曜は入らない", c0: 4, c1: 9 });
  });

  it("行事のある日の注記は行事の下に添える", () => {
    const { tp } = build({ args: { notes: { "2027-02-07": "会場: 本校" } } });
    expect(dayOf(tp, "2027-02-07").items).toEqual([
      expect.objectContaining({ text: "公開実力テスト", notes: ["会場: 本校"] }),
    ]);
  });

  it("凡例: 曜日別の時間割 (隔週は 2 科目を並べる)", () => {
    const { tp } = build();
    expect(tp.legend.map((l) => `${l.weekday}${l.grade}`)).toEqual(["月中1", "火中2", "木中1", "金中2"]);
    const mon = tp.legend[0];
    expect(mon.rows).toEqual([
      [{ c0: 0, c1: 1, text: "社" }],
      [{ c0: 0, c1: 0, text: "英数" }, { c0: 1, c1: 1, text: "数英" }],
      [{ c0: 0, c1: 1, text: "国" }],
    ]);
  });
});

describe("学期の選択", () => {
  it("3学期を既定に", () => {
    const cands = textProgressTermCandidates(TERM_TIMETABLES, TERM_SLOTS);
    // 「3学期」の時間割があれば、それだけを並べる (1学期・2学期の進度表は出さない)
    expect(cands.map((t) => t.id)).toEqual([2]);
    expect(defaultTextProgressTerm(cands, "2026-12-06").id).toBe(2);
    // 名前に「3学期」が無ければ、中1・中2 のコマがある時間割を新しい順に
    const renamed = TERM_TIMETABLES.map((t) => ({ ...t, name: `第${t.id}期` }));
    expect(textProgressTermCandidates(renamed, TERM_SLOTS).map((t) => t.id)).toEqual([2, 1]);
  });
});

describe("冬期講習の日", () => {
  const deps = {
    gradesFromTabName: (name) => (name.includes("中1") ? ["中1", "中2"] : ["中3"]),
    activeDatesForTab: (dates, tab) => dates.filter((d) => (tab.config.activeDateIds || []).includes(d.id)),
    activePeriodsForTab: (periods) => periods,
    resolveDateLabelsYmd: (labels) =>
      new Map([...labels].map((l) => {
        const [m, d] = l.split("/").map(Number);
        const y = m === 12 ? 2026 : 2027;
        return [l, `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`];
      })),
    projectBaseYmd: () => "2026-12-01",
  };
  it("中1・中2 のタブの日を N日目 に並べる (中3 のタブ・ほかの枠は数えない)", () => {
    const project = {
      dates: [
        { id: "a", label: "12/26" },
        { id: "b", label: "12/27" },
        { id: "c", label: "1/4" },
        { id: "d", label: "1/5" },
        { id: "e", label: "1/20" },
      ],
      periods: [{ id: "p1" }],
      frames: [{ id: "f1", name: "冬期講習" }, { id: "f2", name: "弱点補強演習" }],
      tabs: [
        { name: "中1・中2", config: { activeDateIds: ["a", "b", "c", "d"], frameId: "f1" } },
        { name: "中3", config: { activeDateIds: ["a", "b", "c", "d", "e"] } },
        { name: "中1・中2 演習", config: { activeDateIds: ["e"], frameId: "f2" } },
      ],
    };
    const m = winterCourseDayNumbers(project, deps);
    expect([...m]).toEqual([
      ["2026-12-26", 1],
      ["2026-12-27", 2],
      ["2027-01-04", 3],
      ["2027-01-05", 4],
    ]);
    expect(winterCourseDayNumbers(null, deps).size).toBe(0);
  });
});

describe("配置", () => {
  it("1 日のマスに置いたもの同士は重ならない (振替・注記・行事を入れても)", () => {
    const { tp } = build({
      ctx: { adjustments: MOVE_MAR1_TO_FEB26 },
      args: {
        notes: {
          "2027-01-08": "※授業のある日の注記",
          "2027-01-30": "※１限目テキスト回数の関係で時間割変更。",
          "2027-02-07": "※行事の日の注記",
          "2027-02-26": "※振替の日の注記",
        },
      },
    });
    let checked = 0;
    for (const m of tp.months) {
      for (const d of m.days) {
        const seen = new Set();
        for (const it of d.items) {
          expect(it.r0).toBeGreaterThanOrEqual(0);
          expect(it.r1).toBeLessThan(d.rows);
          for (let r = it.r0; r <= it.r1; r++) {
            for (let c = it.c0; c <= it.c1; c++) {
              const k = `${r}|${c}`;
              expect(seen.has(k), `${d.date} ${k} ${it.text}`).toBe(false);
              seen.add(k);
            }
          }
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(150);
    // 入らなかった注記は「※」の一覧へ (黙って落とさない)
    const placed = (date, text) =>
      tp.months.flatMap((m) => m.days).find((d) => d.date === date).items.some((x) => x.text === text || x.notes?.includes(text)) ||
      tp.months.some((m) => m.footnotes.some((f) => f.date === date && f.text === text));
    expect(placed("2027-01-08", "※授業のある日の注記")).toBe(true);
    expect(placed("2027-02-07", "※行事の日の注記")).toBe(true);
    expect(placed("2027-02-26", "※振替の日の注記")).toBe(true);
  });
});
