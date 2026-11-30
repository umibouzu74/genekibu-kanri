// 講師別の 1 日タイムラインの配置 (utils/teacherDayTimeline)。
import { describe, expect, it } from "vitest";
import {
  OTHER_GROUP,
  barText,
  buildTeacherDayTimeline,
  formatTimelineDate,
  gradeBandOf,
  noticeLineCount,
  subjectGroupOf,
  timelinePrintFit,
} from "./teacherDayTimeline";

const D = "2026-12-25";
const SUBJECTS = [
  { id: 1, name: "英語", aliases: ["英"] },
  { id: 2, name: "国語", aliases: ["現代文", "古文", "国"] },
  { id: 3, name: "社会", aliases: ["日本史", "地理"] },
  { id: 4, name: "数学", aliases: ["数"] },
  { id: 5, name: "理科", aliases: ["物理", "化学"] },
];
let seq = 0;
const lesson = (teacher, time, o = {}) => ({
  key: `k${++seq}`,
  date: D,
  teacher,
  time,
  source: "koshu",
  grade: "中3",
  cls: "3S",
  subj: "英語",
  room: "",
  place: "本校",
  notes: [],
  ...o,
});
const kamei = (teacher, time, o = {}) =>
  lesson(teacher, time, { source: "senior", grade: "高1", cls: "", subj: "英語 総合", place: "亀井町", ...o });
const build = (lessons, o = {}) => buildTeacherDayTimeline({ date: D, lessons, subjects: SUBJECTS, ...o });
const rowOf = (model, group, teacher) =>
  model.groups.find((g) => g.key === group)?.rows.find((r) => r.teacher === teacher);

describe("教科の見出し・学年の区分・帯の文字", () => {
  it("科目名を教科マスタで 英語…社会 に寄せ、当たらなければその他", () => {
    expect(subjectGroupOf("高松桜井 英語", SUBJECTS)).toBe("英語");
    expect(subjectGroupOf("共通テスト化学", SUBJECTS)).toBe("理科");
    expect(subjectGroupOf("数", SUBJECTS)).toBe("数学");
    expect(subjectGroupOf("確認テスト", SUBJECTS)).toBe(OTHER_GROUP);
    expect(subjectGroupOf("", SUBJECTS)).toBe(OTHER_GROUP);
    // 教科マスタに 5 教科以外があっても見出しは増やさない
    expect(subjectGroupOf("情報", [...SUBJECTS, { id: 9, name: "情報", aliases: [] }])).toBe(OTHER_GROUP);
    // 教科マスタが無くても 5 教科は読める
    expect(subjectGroupOf("数学", [])).toBe("数学");
  });

  it("学年の区分: 中3 / 中1・2 / 高校 / その他 (学年またぎ・読めない)", () => {
    expect(gradeBandOf({ source: "regular", grade: "中3" })).toBe("m3");
    expect(gradeBandOf({ source: "regular", grade: "附中3" })).toBe("m3");
    expect(gradeBandOf({ source: "koshu", grade: "中1・2" })).toBe("m12");
    expect(gradeBandOf({ source: "regular", grade: "高1高2" })).toBe("high");
    expect(gradeBandOf({ source: "regular", grade: "高1-3" })).toBe("high");
    expect(gradeBandOf({ source: "regular", grade: "中1-3" })).toBe("other");
    expect(gradeBandOf({ source: "external", grade: "" })).toBe("other");
    // 講習: タブ名に学年が無ければ枠の名前、それも無ければクラス名の頭の数字
    expect(gradeBandOf({ source: "koshu", grade: "直前ポイント", frameName: "中3 直前ポイント演習" })).toBe("m3");
    expect(gradeBandOf({ source: "koshu", grade: "弱点補強", cls: "2S" })).toBe("m12");
  });

  it("帯の文字: 講習はクラス (学年の数字が無ければ学年を添える)、通常授業は学年 + クラス / 学校", () => {
    expect(barText({ source: "koshu", grade: "中1・2", cls: "2S" })).toBe("2S");
    expect(barText({ source: "koshu", grade: "中3 直前ポイント", cls: "SS" })).toBe("中3 SS");
    expect(barText({ source: "regular", grade: "中3", cls: "S", subj: "理科" })).toBe("中3 S");
    expect(barText({ source: "regular", grade: "高2", cls: "", subj: "高松桜井 英語" })).toBe("高2 高松桜井");
    expect(barText({ source: "regular", grade: "高3", cls: "", subj: "共テ英語(Hi)" })).toBe("高3 共テ英語(Hi)");
    expect(barText({ source: "senior", grade: "高3", subj: "共通テスト英語" })).toBe("高3 共通テスト英語");
  });

  it("見出しの日付", () => {
    expect(formatTimelineDate("2026-12-25")).toBe("2026年12月25日(金)");
  });
});

describe("buildTeacherDayTimeline: 行の並び", () => {
  it("教科の見出しは 英語 → 数学 → 国語 → 理科 → 社会 → その他。コマのある教科だけ", () => {
    const model = build([
      lesson("野口", "09:00-09:50", { subj: "社会" }),
      lesson("片岡", "09:00-09:50", { subj: "数学" }),
      lesson("堀上", "09:00-09:50"),
      lesson("藤田", "21:35-21:50", { subj: "確認テスト" }),
    ]);
    expect(model.groups.map((g) => g.key)).toEqual(["英語", "数学", "社会", "その他"]);
    expect(model.counts).toMatchObject({ teachers: 4, rows: 4, lanes: 4, lessons: 4 });
  });

  it("グループの中は 現役部 常勤 → 非常勤 → バイト → 予備校部、同じ所属の中はよみ順", () => {
    const category = { 堀上: "genyaku-fulltime", 高松: "genyaku-parttime", 河野: "genyaku-parttime", 石原: "genyaku-fulltime" };
    const model = build(
      ["伊藤", "河野", "堀上", "高松", "石原", "南條"].map((t) => lesson(t, "09:00-09:50")),
      {
        categoryOf: (n) => category[n] || "yobiko",
        partTimeNames: new Set(["河野"]),
        teacherKana: { 堀上: "ほりかみ", 石原: "いしはら", 伊藤: "いとう", 南條: "なんじょう" },
      }
    );
    const rows = model.groups[0].rows;
    expect(rows.map((r) => `${r.teacher}:${r.rankShort}`)).toEqual([
      "石原:常",
      "堀上:常",
      "高松:非",
      "河野:バ",
      "伊藤:予",
      "南條:予",
    ]);
  });

  it("複数の教科を担当する講師は教科ごとに行を出し、その行の教科でないコマは薄くする", () => {
    const model = build([
      lesson("堀上", "09:00-09:50", { subj: "英語" }),
      lesson("堀上", "10:00-10:50", { subj: "数学" }),
      lesson("堀上", "21:35-21:50", { subj: "確認テスト" }),
    ]);
    const en = rowOf(model, "英語", "堀上");
    const ma = rowOf(model, "数学", "堀上");
    expect(en.bars.map((b) => [b.category, b.dim])).toEqual([
      ["英語", false],
      ["数学", true],
      // どの教科にも寄らないコマは、どの行でも薄くしない (居場所がほかに無い)
      ["その他", false],
    ]);
    expect(ma.bars.map((b) => b.dim)).toEqual([true, false, false]);
    expect(ma.bars[0].subjectShort).toBe("英");
    // その他の見出しには出さない
    expect(model.groups.map((g) => g.key)).toEqual(["英語", "数学"]);
    // 講師は 1 人、行は 2 つ
    expect(model.counts).toMatchObject({ teachers: 1, rows: 2 });
  });

  it("既定はコマのある講師だけ。全員表示でコマの無い講師も担当教科のところに出す", () => {
    const lessons = [lesson("堀上", "09:00-09:50")];
    const opts = {
      rosterNames: ["堀上", "片岡", "川井", "名無し"],
      subjectsOf: (n) => ({ 堀上: ["英語", "国語"], 片岡: ["数学"], 川井: ["英語", "数学"] })[n] || [],
    };
    expect(build(lessons, opts).counts.rows).toBe(1);
    const all = build(lessons, { ...opts, showAll: true });
    expect(all.groups.map((g) => `${g.key}:${g.rows.map((r) => r.teacher).join(",")}`)).toEqual([
      "英語:川井,堀上",
      "数学:川井,片岡",
      "国語:堀上",
      "その他:名無し",
    ]);
    // 担当教科の行 (国語) では、英語のコマは薄い
    expect(rowOf(all, "国語", "堀上").bars[0].dim).toBe(true);
    expect(rowOf(all, "数学", "片岡")).toMatchObject({ hasLessons: false, lanes: 1, bars: [] });
  });
});

describe("buildTeacherDayTimeline: 時間軸と帯", () => {
  it("時間軸はその日の最初のコマ〜最後のコマ (30 分単位)", () => {
    const model = build([lesson("堀上", "09:20-10:50"), lesson("片岡", "18:00-18:50", { subj: "数学" })]);
    expect(model.axis).toMatchObject({ startMin: 9 * 60, endMin: 19 * 60, span: 600 });
    expect(model.axis.ticks.map((t) => t.label)).toEqual(["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00"]);
    const bar = rowOf(model, "英語", "堀上").bars[0];
    expect(bar).toMatchObject({ startMin: 560, endMin: 650, lane: 0, band: "m3", kamei: false });
  });

  it("コマの無い日は既定の時間軸・見出しなし", () => {
    const model = build([]);
    expect(model.groups).toEqual([]);
    expect(model.axis.span).toBeGreaterThan(0);
  });

  it("時刻の無いコマは帯にせず、行の右端に並べる (黙って落とさない)", () => {
    const model = build([lesson("堀上", "", { timeLabel: "自習" }), lesson("堀上", "09:00-09:50")]);
    const row = rowOf(model, "英語", "堀上");
    expect(row.bars).toHaveLength(1);
    expect(row.untimed.map((u) => u.text)).toEqual(["自習 3S"]);
  });

  it("終了時刻の無いコマは短い帯 (openEnd)", () => {
    const model = build([lesson("堀上", "13:30")]);
    expect(rowOf(model, "英語", "堀上").bars[0]).toMatchObject({ startMin: 810, openEnd: true });
  });

  it("亀井町のコマに印", () => {
    const model = build([kamei("石原", "09:20-10:50")]);
    expect(rowOf(model, "英語", "石原").bars[0]).toMatchObject({ kamei: true, band: "high" });
  });
});

describe("buildTeacherDayTimeline: 移動・重なり・接触・不在", () => {
  it("亀井町 → 本校の間が 30 分未満は NG、60 分未満は注意、それ以上は「移動」だけ", () => {
    const model = build([
      kamei("石原", "09:20-10:50"),
      lesson("石原", "11:00-11:50"),
      kamei("片岡", "11:00-12:30", { subj: "数学ⅡB" }),
      lesson("片岡", "13:00-13:50", { subj: "数学" }),
      kamei("河野", "09:20-10:50", { subj: "化学" }),
      lesson("河野", "13:00-13:50", { subj: "理科" }),
    ]);
    const link = (g, t) => rowOf(model, g, t).links[0];
    expect(link("英語", "石原")).toMatchObject({ level: "ng", label: "移動10分", fromMin: 650, toMin: 660 });
    expect(link("数学", "片岡")).toMatchObject({ level: "caution", label: "移動30分" });
    expect(link("理科", "河野")).toMatchObject({ level: "ok", label: "移動" });
    expect(model.notices.map((n) => [n.level, n.kind, n.teacher])).toEqual([
      ["ng", "travel", "石原"],
      ["caution", "travel", "片岡"],
    ]);
    expect(model.counts).toMatchObject({ ng: 1, caution: 1 });
  });

  it("端が接する (間 0 分) 場所の違うコマは NG", () => {
    const model = build([kamei("石原", "09:20-10:50"), lesson("石原", "10:50-11:40")]);
    expect(rowOf(model, "英語", "石原").links[0]).toMatchObject({ level: "ng", gap: 0 });
  });

  it("予備校部の講師が亀井町のあとに講習のタブのコマへ入ると、間が長くても「戻り」の注意", () => {
    const lessons = [kamei("半田", "09:20-10:50"), lesson("半田", "14:00-14:50")];
    expect(rowOf(build(lessons), "英語", "半田").links[0]).toMatchObject({ level: "ok", back: false });
    const model = build(lessons, { isReturnTeacher: (n) => n === "半田" });
    expect(rowOf(model, "英語", "半田").links[0]).toMatchObject({ level: "caution", back: true, label: "移動・戻り" });
    // 本校 → 亀井町 (行き) には出さない
    const out = build([lesson("半田", "09:00-09:50"), kamei("半田", "14:00-15:30")], { isReturnTeacher: () => true });
    expect(rowOf(out, "英語", "半田").links[0]).toMatchObject({ level: "ok", back: false });
  });

  it("同じ場所どうし・場所の無いコマは移動を出さない。移動時間の設定を変えると判定が変わる", () => {
    const same = build([lesson("堀上", "09:00-09:50"), lesson("堀上", "10:00-10:50")]);
    expect(rowOf(same, "英語", "堀上").links).toEqual([]);
    const noPlace = build([kamei("堀上", "09:20-10:50", { place: "" }), lesson("堀上", "11:00-11:50")]);
    expect(rowOf(noPlace, "英語", "堀上").links).toEqual([]);
    const relaxed = build([kamei("石原", "09:20-10:50"), lesson("石原", "11:00-11:50")], {
      travel: { routes: [{ a: "本校", b: "亀井町", minutes: 10 }], cautionMinutes: 60 },
    });
    expect(rowOf(relaxed, "英語", "石原").links[0].level).toBe("caution");
  });

  it("場所の無いコマをはさんでも、その前の場所のあるコマとの移動を見る", () => {
    const model = build([
      kamei("石原", "09:20-10:50"),
      lesson("石原", "10:55-11:00", { source: "external", place: "", subj: "面談" }),
      lesson("石原", "11:00-11:50"),
    ]);
    expect(rowOf(model, "英語", "石原").links.map((l) => l.level)).toEqual(["ng"]);
  });

  it("同じ講師の時間が重なるコマは段を分けて強調する", () => {
    const model = build([
      lesson("片岡", "18:00-18:50", { subj: "数学" }),
      lesson("片岡", "18:30-19:30", { subj: "数学", source: "regular", grade: "高2", cls: "" }),
      lesson("片岡", "19:40-20:40", { subj: "数学", source: "regular", grade: "高2", cls: "" }),
    ]);
    const row = rowOf(model, "数学", "片岡");
    expect(row.lanes).toBe(2);
    expect(row.bars.map((b) => [b.lane, b.overlap])).toEqual([
      [0, true],
      [1, true],
      [0, false],
    ]);
    expect(model.counts.lanes).toBe(2);
    expect(model.notices[0]).toMatchObject({ level: "ng", kind: "overlap", teacher: "片岡" });
  });

  it("講習のタブのコマと通常授業の端が接する (間 0 分) のは強調 (自動NG の「通常」と同じ)。講習どうしは強調しない", () => {
    const model = build([
      lesson("堀上", "18:00-19:00"),
      lesson("堀上", "19:00-19:45", { source: "regular", grade: "中3", cls: "S" }),
      lesson("石原", "09:00-09:50"),
      lesson("石原", "09:50-10:40"),
    ]);
    expect(rowOf(model, "英語", "堀上").bars.map((b) => b.touch)).toEqual([true, true]);
    expect(rowOf(model, "英語", "石原").bars.map((b) => b.touch)).toEqual([false, false]);
    expect(model.notices.map((n) => n.kind)).toEqual(["touch"]);
  });

  it("講師の不在期間の日は行に印を付け、残っているコマを強調する", () => {
    const model = build([lesson("福武", "09:00-09:50"), lesson("堀上", "09:00-09:50")], {
      aways: [{ id: 1, teacher: "福武", startDate: "2026-12-24", endDate: "2026-12-26", memo: "研修" }],
    });
    const row = rowOf(model, "英語", "福武");
    expect(row.away).toBe("不在 12/24〜12/26 (研修)");
    expect(row.bars[0].away).toBe(true);
    expect(rowOf(model, "英語", "堀上").away).toBe("");
    expect(model.notices).toEqual([
      expect.objectContaining({ level: "caution", kind: "away", teacher: "福武" }),
    ]);
  });
});

describe("timelinePrintFit: 1 日 1 枚に収まるか", () => {
  it("行が少なければ上限の高さ・字、増えるほど低く・小さく", () => {
    const few = timelinePrintFit({ lanes: 10, groupCount: 3 });
    expect(few).toMatchObject({ laneMm: 7, fontPt: 9.5, fits: true, small: false });
    const many = timelinePrintFit({ lanes: 36, groupCount: 6 });
    expect(many.fits).toBe(true);
    expect(many.small).toBe(true);
    expect(many.laneMm).toBeLessThan(4.1);
  });

  it("A4 は約 32 行まで普通の字・約 39 行まで 1 枚、B4・A3 はもっと入る", () => {
    expect(timelinePrintFit({ lanes: 32, groupCount: 6, paper: "a4" })).toMatchObject({ fits: true, small: false });
    expect(timelinePrintFit({ lanes: 39, groupCount: 6, paper: "a4" })).toMatchObject({ fits: true, small: true });
    expect(timelinePrintFit({ lanes: 41, groupCount: 6, paper: "a4" }).fits).toBe(false);
    expect(timelinePrintFit({ lanes: 41, groupCount: 6, paper: "large" })).toMatchObject({ fits: true, small: false });
    expect(timelinePrintFit({ lanes: 52, groupCount: 6, paper: "large" }).fits).toBe(true);
    expect(timelinePrintFit({ lanes: 54, groupCount: 6, paper: "large" }).fits).toBe(false);
  });

  it("注意書きの行数ぶん段が低くなる。長い注意書きは折り返して数える", () => {
    const a = timelinePrintFit({ lanes: 30, groupCount: 6 });
    const b = timelinePrintFit({ lanes: 30, groupCount: 6, noticeLines: 4 });
    expect(b.laneMm).toBeLessThan(a.laneMm);
    expect(noticeLineCount([{ teacher: "石原", text: "短い" }])).toBe(1);
    expect(noticeLineCount([{ teacher: "石原", text: "あ".repeat(150) }])).toBe(2);
    expect(noticeLineCount([])).toBe(0);
  });
});
