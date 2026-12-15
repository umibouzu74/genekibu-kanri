// ─── テキスト進度表 (中学 中1・中2) の組み立て (純関数) ───────────────
// 学期 (時間割の開始日〜終了日) の月ごとに、1 日 3 行で
//   中2 本科 (S・AB・C・確テ) / 中2 附中 (確テ) / 中1 本科 (S・AB・確テ) /
//   中1 附中 (確テ) / プレップ
// の各マスに「教科 1 文字 + 回数の丸数字」(英③) を並べる。手入力していた
// テキスト進度表 (Excel) の 3学期分をアプリから出すためのもの (2026-12-06)。
// 画面は components/views/TextProgressView.jsx、Excel は utils/textProgressExport.js。
//
// **計算を書き起こさない。**
//   - 回数 = sessionCount.computeSessionNumber (期ごとの数え直し・休講・テスト
//     期間・隔週・回数の手動補正を含む)。まとめて数えるのは
//     buildSessionCountsUntil (同じバケットの走査)
//   - 教科 = sessionCount.heldSubjectOnDate (隔週「英/数」の A/B も同じ判定)
//   - 実施されるか = 時間割の有効期間・isSlotBeyondCutoff (コース別終講日)・
//     テスト期間 (examPeriodStopsClassesOn)・休講 (holidayMatches)・
//     コマ休講 / 特別時程のカット (slotCancelReason)
//   - 振替は振替先の日に出し、回数は振替元の日で数えたまま (sessionCount と同じ)
//   - 確テ (本科) = utils/testRotation のローテーション (1 回 1 科目・期の始めは英)。
//     手で決めた回は fuzokuPlan.tests[日付][学年] (附属と同じ保存先)
//   - 附中の確テ = 附属の授業予定 (fuzokuBoard.buildFuzokuMonth) の確認テスト
//
// マスの並び: そのクラスのその日の授業を時刻順に 1〜3 行目へ (学年の時限の
// 並びで行を決めるので、合同 (S/AB) は同じ行に並び、セルを結合する)。確テ
// (本科)・附属の回・プレップの回は 2 行目 (見本どおり)。授業が 4 つ以上の日は
// その日だけ行を増やす。
//
// 文字を入れる日 (黙って空欄にしない):
//   - テスト期間 (授業を止めるもの) → 「テスト直前特訓」(その学年の列をまとめて)
//   - 休講 (一部の学年・コマ) → 「休講」。塾全体の休講日・日曜は灰色にして文字は入れない。
//     ただし前後の金曜・月曜が休みでない土曜だけの休み (10/17 など) はプレップの列に
//     「休講」(見本どおり。連休の中の土曜 (5/2) は灰色)
//   - 学期の前 (1 月の 1/7 まで) の冬期講習の日 → 「冬期講習 N日目」
//   - 中学向けの行事 (塾のテスト・講習・その他。保護者会は出さない) → 行事名
//   - 振替で入ってきた授業の日 → 「↑12/7（月）の授業を振替」
//   - 日付ごとの注記 (手で書くもの) → 赤字
//   入れる場所の無い文字は月の下の「※」の一覧に回す。

import { dateToDay, eachDateStrInRange, timeStartToMin } from "./dateHelpers";
import { expandGradeRange, filterSlotsForDate, isSlotBeyondCutoff } from "./timetable";
import {
  buildSessionCountsUntil,
  getSlotCountStartDate,
  heldSubjectOnDate,
} from "./sessionCount";
import { buildAdjustmentIndex, collectIncomingReschedules } from "./adjustmentDisplay";
import { examPeriodStopsClassesOn, holidayMatches, isFullDayHoliday } from "./scheduleHelpers";
import { slotCancelReason } from "./slotCancel";
import { numberTestSubjects, resolveTestChain } from "./testRotation";
import { buildFuzokuMonth } from "./fuzokuBoard";
import { migrateFuzokuPlan } from "./migrate";

export const TEXT_PROGRESS_GRADES = Object.freeze(["中2", "中1"]);
export const TEXT_PROGRESS_MIN_ROWS = 3;
// 文字 (注記・振替) を 1 行に入れるときの最小の列数
const MIN_TEXT_COLS = 5;
// クラスの並び (見つからないクラス名は後ろに五十音順)
const CLASS_ORDER = ["SS", "S", "AB", "A", "B", "C", "D", "E"];
// 中学向けの行事として出す種別 (学校の予定・入試・模試・社内は出さない)。
// 保護者会も出さない: 何日も続く期間で授業はふだんどおりあり、手入力の見本にも
// 書かれていない (2026-12-16 の照合。書くと期間中の空いた列が全部その名前になる)
const EVENT_TYPES = new Set(["jukuTest", "course", "other"]);
export const WINTER_COURSE_LABEL = "冬期講習";
export const EXAM_LABEL = "テスト直前特訓";
export const HOLIDAY_LABEL = "休講";

const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"];
const LEGEND_WEEKDAYS = ["月", "火", "水", "木", "金", "土"];

// ── 表記 ────────────────────────────────────────────────────────────

/** 回数の丸数字 (1〜50。それ以上は (51))。0 以下は "" */
export function circledNumber(n) {
  if (!Number.isInteger(n) || n < 1) return "";
  if (n <= 20) return String.fromCharCode(0x2460 + n - 1);
  if (n <= 35) return String.fromCharCode(0x3251 + n - 21);
  if (n <= 50) return String.fromCharCode(0x32b1 + n - 36);
  return `(${n})`;
}

const SUBJECT_SHORT = { 英語: "英", 数学: "数", 国語: "国", 理科: "理", 社会: "社" };

/** 教科名 → 1 文字 ("英語" → "英"、"数学A" → "数") */
export function shortSubject(name) {
  const s = String(name || "").normalize("NFKC").trim();
  if (!s) return "";
  if (SUBJECT_SHORT[s]) return SUBJECT_SHORT[s];
  return s[0];
}

// 凡例の教科 ("英/数" → "英数"、"国語" → "国")
function legendSubject(subj) {
  return String(subj || "")
    .split("/")
    .map((p) => shortSubject(p))
    .filter(Boolean)
    .join("");
}

const toFullWidth = (s) =>
  String(s).replace(/[A-Za-z0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

/** "2027-01-08" → "1/8（金）" */
export function formatMDWeekday(date) {
  const [y, m, d] = date.split("-").map(Number);
  const w = WEEKDAY_JA[new Date(y, m - 1, d).getDay()];
  return `${m}/${d}（${w}）`;
}

const weekdayOf = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAY_JA[new Date(y, m - 1, d).getDay()];
};

/** "2026-10-17" を n 日ずらす */
function shiftDate(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(y, m - 1, d + n);
  const pad = (x) => String(x).padStart(2, "0");
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

// ── コマの区分 ──────────────────────────────────────────────────────

const isTestSubject = (subj) => /テスト/.test(String(subj || ""));

function gradesCovered(grade) {
  const g = String(grade || "").normalize("NFKC").trim();
  if (!g) return [];
  const out = new Set();
  for (const part of g.split(/[・,、]/)) {
    for (const x of expandGradeRange(part.trim())) out.add(x);
  }
  return [...out];
}

/** 本科の授業 (学年が完全一致・確認テスト以外・プレップ以外) */
export const isMainLessonSlot = (slot, grade) =>
  !!slot && slot.grade === grade && !isTestSubject(slot.subj) && !/プレップ/.test(slot.note || "");

/** 本科の確認テスト (学年が完全一致の「確認テスト」) */
export const isMainTestSlot = (slot, grade) =>
  !!slot && slot.grade === grade && isTestSubject(slot.subj);

/** 附属のコマの学年 ("中1" → "附中1") */
export const fuzokuGradeOf = (grade) => `附${grade}`;

/**
 * プレップのコマ (中1・中2 を含む学年をまたぐコマで、「プレップ」と書いて
 * あるか土曜のもの)。学年が完全一致のコマ (本科・中3 の内申対策) は含めない
 */
export function isPrepSlot(slot, grades = TEXT_PROGRESS_GRADES) {
  if (!slot || grades.includes(slot.grade)) return false;
  const covered = gradesCovered(slot.grade);
  if (covered.length < 2 || !covered.some((g) => grades.includes(g))) return false;
  return /プレップ/.test(`${slot.subj || ""} ${slot.note || ""}`) || slot.day === "土";
}

// クラス名の分解 ("S/AB" → ["S","AB"]、"A・B" → ["AB"]、"S〜C" は並びで展開)
function classParts(cls) {
  const s = String(cls || "").normalize("NFKC").replace(/\s/g, "");
  if (!s || s === "-") return [];
  return s.split("/").map((p) => p.replace(/[・･.]/g, "")).filter(Boolean);
}

function sortClasses(list) {
  const rank = (c) => {
    const i = CLASS_ORDER.indexOf(c);
    return i === -1 ? CLASS_ORDER.length : i;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "ja"));
}

/** 本科のコマからクラスの列を決める (範囲 "S〜C" は数えない) */
export function deriveClasses(mainSlots) {
  const set = new Set();
  for (const s of mainSlots) {
    for (const p of classParts(s.cls)) if (!/[〜~]/.test(p)) set.add(p);
  }
  return sortClasses([...set]);
}

/** コマのクラスが当たる列 (クラスの添字の昇順)。クラスが読めなければ全部 */
export function classIndexesOf(cls, classes) {
  const parts = classParts(cls);
  const out = new Set();
  for (const p of parts) {
    const range = p.split(/[〜~]/);
    if (range.length === 2) {
      const a = classes.indexOf(range[0]);
      const b = classes.indexOf(range[1]);
      if (a !== -1 && b !== -1) {
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
        continue;
      }
    }
    const i = classes.indexOf(p);
    if (i !== -1) out.add(i);
  }
  if (out.size === 0) return classes.map((_, i) => i);
  return [...out].sort((a, b) => a - b);
}

// 連続した添字ごとに分ける ([0,1,3] → [[0,1],[3,3]])
function contiguousRuns(idxs) {
  const runs = [];
  for (const i of idxs) {
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

// ── 冬期講習の日 (講習時間割作成の冬期の project から) ────────────────

/**
 * 冬期講習の中1・中2 の授業日を「N日目」に並べる (講習時間割作成の project)。
 * タブ名の学年 (gradesFromTabName) に対象の学年を含み、時限を使うタブの日。
 * 季節の中の枠 (直前ポイント演習など) があるときは、枠に入っていないタブと
 * 枠の名前に「冬期」を含むタブだけ (1〜3 月の演習の日を冬期講習に数えない)。
 * @param {object | null} project
 * @param {{grades?: string[], todayYmd?: string,
 *   gradesFromTabName: (name: string) => string[],
 *   activeDatesForTab: Function, activePeriodsForTab: Function,
 *   resolveDateLabelsYmd: Function, projectBaseYmd: Function,
 *   includeTab?: (tab: object) => boolean}} deps  includeTab = 数えるタブ (作成中を外すなど)
 * @returns {Map<string, number>} 日付 ("YYYY-MM-DD") → N
 */
export function winterCourseDayNumbers(project, deps) {
  const out = new Map();
  if (!project || !Array.isArray(project.tabs)) return out;
  const grades = deps.grades || TEXT_PROGRESS_GRADES;
  const frames = Array.isArray(project.frames) ? project.frames : [];
  const frameName = new Map(frames.map((f) => [f.id, String(f.name || "")]));
  const labels = new Set();
  for (const tab of project.tabs) {
    const tabGrades = deps.gradesFromTabName(tab?.name || "");
    if (!tabGrades.some((g) => grades.includes(g))) continue;
    const fid = tab?.config?.frameId;
    if (fid != null && frames.length > 0 && !/冬期/.test(frameName.get(fid) || "")) continue;
    if (deps.activePeriodsForTab(project.periods, tab).length === 0) continue;
    if (deps.includeTab && !deps.includeTab(tab)) continue;
    for (const d of deps.activeDatesForTab(project.dates, tab)) labels.add(d.label);
  }
  if (labels.size === 0) return out;
  const resolved = deps.resolveDateLabelsYmd(labels, deps.projectBaseYmd(project, deps.todayYmd));
  const ymds = [...new Set([...resolved.values()].filter(Boolean))].sort();
  ymds.forEach((d, i) => out.set(d, i + 1));
  return out;
}

// ── 中学向けの行事 ──────────────────────────────────────────────────

/** 進度表に出す行事か (塾のテスト・講習・その他で、中1・中2 向け。保護者会は出さない) */
export function isMiddleSchoolEvent(ev, grades = TEXT_PROGRESS_GRADES) {
  if (!ev || !EVENT_TYPES.has(ev.eventType || "other")) return false;
  const tg = (ev.targetGrades || []).map((g) => String(g).normalize("NFKC"));
  if (tg.length === 0) {
    return (ev.tags || []).some((t) => /^中学/.test(String(t)));
  }
  return tg.some(
    (g) =>
      /中学/.test(g) ||
      gradesCovered(g).some((x) => grades.includes(x)) ||
      grades.some((x) => g.includes(x))
  );
}

// ── 本体 ────────────────────────────────────────────────────────────

/**
 * テキスト進度表を組み立てる。
 * @param {{
 *   term: {startDate: string, endDate: string, name?: string},
 *   slots: object[],          // 全コマ (時間割の有効期間は日付で絞る)
 *   ctx: object,              // useSessionCtx の sessionCtx (timetables・displayCutoff・
 *                             //   holidays・examPeriods・adjustments・daySchedules・isOffForGrade …)
 *   specialEvents?: object[],
 *   fuzokuPlan?: object,      // 確テの手動指定 (本科は学年 "中1" / "中2")
 *   notes?: Record<string, string>,   // 日付 → 注記
 *   courseDays?: Map<string, number>, // 冬期講習の日 → N日目
 *   grades?: string[],
 * }} args
 */
export function buildTextProgress({
  term,
  slots = [],
  ctx = {},
  specialEvents = [],
  fuzokuPlan,
  notes = {},
  courseDays = new Map(),
  grades = TEXT_PROGRESS_GRADES,
}) {
  const warnings = [];
  const warn = (text) => {
    if (!warnings.includes(text)) warnings.push(text);
  };
  if (!term?.startDate || !term?.endDate || term.endDate < term.startDate) {
    return { term, groups: [], columns: [], months: [], legend: [], warnings: ["学期の開始日・終了日がありません"] };
  }
  const timetables = ctx.timetables || [];
  const displayCutoff = ctx.displayCutoff || null;
  const holidays = ctx.holidays || [];
  const examPeriods = ctx.examPeriods || [];
  const adjustments = ctx.adjustments || [];
  const daySchedules = ctx.daySchedules || [];
  const plan = migrateFuzokuPlan(fuzokuPlan);
  const ctxNoOrientation = { ...ctx, orientationOnFirstDay: false };

  const firstMonth = term.startDate.slice(0, 7);
  const lastMonth = term.endDate.slice(0, 7);
  const viewStart = `${firstMonth}-01`;
  const viewEnd = monthEnd(lastMonth);
  const allDates = eachDateStrInRange(viewStart, viewEnd);
  const termDates = allDates.filter((d) => d >= term.startDate && d <= term.endDate);
  const inTerm = (d) => d >= term.startDate && d <= term.endDate;

  // ── その日のコマ (学期の中だけ) ─────────────────────────────────────
  const daySlotsCache = new Map();
  const daySlots = (d) => {
    let v = daySlotsCache.get(d);
    if (!v) {
      const dow = dateToDay(d);
      v = dow && inTerm(d) ? filterSlotsForDate(slots, d, timetables).filter((s) => s.day === dow) : [];
      daySlotsCache.set(d, v);
    }
    return v;
  };
  const termSlotSet = new Set();
  for (const d of termDates) for (const s of daySlots(d)) termSlotSet.add(s);
  const termSlots = [...termSlotSet];

  // ── 列 ───────────────────────────────────────────────────────────
  const groups = [];
  for (const g of grades) {
    const mains = termSlots.filter((s) => isMainLessonSlot(s, g));
    const classes = deriveClasses(mains);
    if (mains.length === 0) warn(`${g} の本科のコマが学期の時間割にありません`);
    groups.push({
      key: `${g}:main`,
      grade: g,
      kind: "main",
      classes,
      cols: [
        ...classes.map((c) => ({ key: `${g}:${c}`, label: toFullWidth(c) })),
        { key: `${g}:test`, label: "確テ" },
      ],
    });
    const fg = fuzokuGradeOf(g);
    if (termSlots.some((s) => s.grade === fg)) {
      groups.push({ key: `${g}:fuzoku`, grade: g, fuzokuGrade: fg, kind: "fuzoku", cols: [{ key: `${g}:fz`, label: "" }] });
    }
  }
  if (termSlots.some((s) => isPrepSlot(s, grades))) {
    groups.push({ key: "prep", grade: null, kind: "prep", cols: [{ key: "prep", label: "" }] });
  }
  const columns = [];
  for (const [gi, grp] of groups.entries()) {
    grp.c0 = columns.length;
    for (const c of grp.cols) columns.push({ ...c, group: gi });
    grp.c1 = columns.length - 1;
  }
  const groupOf = (kind, grade) => groups.find((x) => x.kind === kind && x.grade === grade) || null;

  // ── 回数 (まとめて数える) ─────────────────────────────────────────
  const countTargets = termSlots.filter(
    (s) => grades.some((g) => isMainLessonSlot(s, g)) || isPrepSlot(s, grades)
  );
  // 振替で入ってくるコマ (元のコマは学期の別の曜日)
  for (const adj of adjustments) {
    if (adj?.type !== "reschedule" || !inTerm(adj.targetDate || "")) continue;
    const s = slots.find((x) => x.id === adj.slotId);
    if (s && !termSlotSet.has(s) && grades.some((g) => isMainLessonSlot(s, g))) countTargets.push(s);
  }
  const counts = buildSessionCountsUntil(countTargets, term.endDate, ctx);

  // ── コマの状態 (回数と同じ判定材料) ────────────────────────────────
  const indexCache = new Map();
  const indexFor = (d) => {
    let v = indexCache.get(d);
    if (!v) {
      v = buildAdjustmentIndex(adjustments, d, { slots: daySlots(d), daySchedules });
      indexCache.set(d, v);
    }
    return v;
  };
  const stateCache = new Map();
  const slotState = (s, d) => {
    const key = `${s.id}|${d}`;
    let v = stateCache.get(key);
    if (v) return v;
    if (!inTerm(d)) v = { kind: "outside" };
    else if (isSlotBeyondCutoff(d, s, displayCutoff)) v = { kind: "cutoff" };
    else if (examPeriods.some((ep) => examPeriodStopsClassesOn(ep, d, s.grade))) v = { kind: "exam" };
    else if (holidays.some((h) => h.date === d && holidayMatches(h, s.grade, s.subj, s.id))) v = { kind: "holiday" };
    else if (slotCancelReason(s, d, ctx)) v = { kind: "cancel" };
    else {
      const subj = heldSubjectOnDate(s, d, ctx);
      if (subj) v = { kind: "held", subj, n: counts.get(key) || 0 };
      else if (heldSubjectOnDate(s, d, ctxNoOrientation)) v = { kind: "orientation" };
      else v = { kind: "none" };
    }
    stateCache.set(key, v);
    return v;
  };
  const OFF = new Set(["exam", "holiday", "cancel"]);
  const COUNTABLE = new Set(["held", "orientation", "exam", "holiday", "cancel"]);
  const movedOut = (s, d) => indexFor(d).rescheduleOutBySlot.get(s.id) || null;
  const lessonText = (st) =>
    st.kind === "held" ? `${shortSubject(st.subj)}${circledNumber(st.n)}` : "オリエン";

  // ── 本科の確認テスト (学年ごとにローテーション) ─────────────────────
  // chain の日付は「回数を数える日」(振替なら振替元)。出す日は振替先
  const testCells = new Map(); // 出す日 → [{grade, text, date(元の日), res}]
  const pushTestCell = (displayDate, cell) => {
    if (!testCells.has(displayDate)) testCells.set(displayDate, []);
    testCells.get(displayDate).push(cell);
  };
  for (const g of grades) {
    const useTests = termSlots.some((s) => isMainTestSlot(s, g));
    const pick = (d) =>
      daySlots(d).filter((s) => (useTests ? isMainTestSlot(s, g) : isMainLessonSlot(s, g)));
    const chainDates = termDates.filter((d) => pick(d).length > 0);
    const heldSlots = (d) => pick(d).filter((s) => slotState(s, d).kind === "held");
    const scopeKeyOf = (d) => {
      const s = pick(d)[0];
      if (!s) return null;
      const start = getSlotCountStartDate(s, ctx) || "";
      return `${s.timetableId ?? 1}|${start && d < start ? "before" : start}`;
    };
    const entries = {};
    for (const d of chainDates) {
      const e = plan.tests[d]?.[g];
      if (e) entries[d] = e;
    }
    const chain = resolveTestChain({
      dates: chainDates,
      isHeld: (d) => heldSlots(d).length > 0,
      entries,
      scopeKeyOf,
      perDate: 1,
      autoStartAt: 0,
    });
    const heldChain = new Map([...chain].filter(([, r]) => r.held));
    const numbered = numberTestSubjects(heldChain, scopeKeyOf);
    const offManual = [...chain].filter(([, r]) => !r.held && (r.kind === "manual" || r.kind === "none"));
    if (offManual.length > 0) {
      warn(
        `${g} の確テを手で決めた日が休みになっています (${offManual
          .map(([d]) => formatMDWeekday(d))
          .join("・")})。附属の授業予定 / この画面で決め直してください`
      );
    }
    for (const [d, res] of heldChain) {
      const list = numbered.get(d) || [];
      // 「なし」の回は紙面は空欄、画面では直せるように印だけ残す
      const text = list.map((x) => `${x.subject}${circledNumber(x.n)}`).join("");
      // 確認テストのコマが全部振り替えてあれば振替先の日に出す
      const held = heldSlots(d);
      const outs = held.map((s) => movedOut(s, d)).filter(Boolean);
      const displayDate = outs.length === held.length && outs[0]?.targetDate ? outs[0].targetDate : d;
      pushTestCell(displayDate, { grade: g, text, date: d, res });
    }
  }

  // ── 附中の確テ (附属の授業予定の結果) ─────────────────────────────
  const fuzokuTests = new Map(); // 附属の学年 → Map<date, result>
  const fuzokuGroups = groups.filter((x) => x.kind === "fuzoku");
  if (fuzokuGroups.length > 0) {
    for (const ym of monthsBetween(firstMonth, lastMonth)) {
      const [y, m] = ym.split("-").map(Number);
      const month = buildFuzokuMonth({ year: y, month: m, slots, ctx, specialEvents, fuzokuPlan: plan });
      for (const w of month.weeks || []) {
        if (!inTerm(w.date)) continue;
        for (const fg of fuzokuGroups.map((x) => x.fuzokuGrade)) {
          const res = w.testRow?.cells?.[fg];
          if (!res) continue;
          if (!fuzokuTests.has(fg)) fuzokuTests.set(fg, new Map());
          fuzokuTests.get(fg).set(w.date, res);
        }
      }
    }
  }
  const fuzokuNumbered = new Map();
  for (const [fg, byDate] of fuzokuTests) {
    const sorted = new Map([...byDate].sort((a, b) => a[0].localeCompare(b[0])).filter(([, r]) => r.held));
    fuzokuNumbered.set(fg, numberTestSubjects(sorted));
    if ([...byDate.values()].some((r) => r.kind === "unset" && r.held)) {
      warn(`${fg} の確認テストの科目が決まっていない週があります (附属の授業予定で学期の最初の週を決めてください)`);
    }
  }
  // 附属の回 (その学年の附属の授業がある水曜を学期の初めから数える)
  const fuzokuDayNo = new Map(); // `${fg}|${date}` → N
  for (const grp of fuzokuGroups) {
    let n = 0;
    for (const d of termDates) {
      const lessons = daySlots(d).filter((s) => s.grade === grp.fuzokuGrade && !isTestSubject(s.subj));
      if (lessons.some((s) => ["held", "orientation"].includes(slotState(s, d).kind))) {
        n += 1;
        fuzokuDayNo.set(`${grp.fuzokuGrade}|${d}`, n);
      }
    }
  }

  // プレップの回 (1 日 1 回)。同じ日の 2 コマが別の回になる (授業セットの
  // 「日数カウント」が無い) ときは、学期の初めから日数で数えて知らせる
  const prepDayNo = new Map();
  let prepDays = 0;
  for (const d of termDates) {
    const held = daySlots(d).filter((s) => isPrepSlot(s, grades) && slotState(s, d).kind === "held");
    if (held.length === 0) continue;
    prepDays += 1;
    const ns = [...new Set(held.map((s) => slotState(s, d).n).filter((n) => n > 0))];
    if (ns.length === 1) prepDayNo.set(d, ns[0]);
    else {
      prepDayNo.set(d, prepDays);
      if (ns.length > 1) {
        warn("プレップは同じ日の 2 コマを別の回と数えています。日数で数えて表示しました (授業セットで「日数カウント」を付けると回数の補正も効きます)");
      }
    }
  }

  // ── 日ごと ───────────────────────────────────────────────────────
  const days = new Map();
  for (const d of allDates) days.set(d, buildDay(d));

  function examStopsGrade(g, d) {
    return examPeriods.some(
      (ep) => examPeriodStopsClassesOn(ep, d, g) || examPeriodStopsClassesOn(ep, d, fuzokuGradeOf(g))
    );
  }

  function isFullHolidayOn(d) {
    return holidays.some((h) => h.date === d && isFullDayHoliday(h));
  }

  function buildDay(d) {
    const weekday = weekdayOf(d);
    const fullHoliday = isFullHolidayOn(d);
    // 土曜だけの休み (前の金曜・次の月曜が休みでない) は灰色にせずプレップに「休講」
    const loneSaturdayOff =
      fullHoliday && weekday === "土" && !isFullHolidayOn(shiftDate(d, -1)) && !isFullHolidayOn(shiftDate(d, 2));
    const courseDay = !inTerm(d) && d < term.startDate ? courseDays.get(d) || null : null;
    const groupContent = groups.map(() => ({ items: [], label: null }));
    const rescheduleSources = []; // 振替元の日 (学年ごと)

    for (const [gi, grp] of groups.entries()) {
      const content = groupContent[gi];
      if (grp.kind === "main") {
        const g = grp.grade;
        const sched = daySlots(d).filter((s) => isMainLessonSlot(s, g));
        const states = sched.map((s) => ({ s, st: slotState(s, d) }));
        const runs = (s) => ["held", "orientation"].includes(slotState(s, d).kind) && !movedOut(s, d);
        const timeOf = (s) => indexFor(d).moveBySlot.get(s.id) || s.time;
        // 合同で吸収されたコマ (10/15 の C 数学 → AB 数学) は受け入れる側の時間に
        // 出す。同じ学年の本科なら受け入れる側のマスを広げて 1 つに (見本の S/AB と同じ)
        const joined = new Map(); // 受け入れる側の id → 吸収されたクラス
        const hostOf = new Map(); // 吸収された側の id → 受け入れる側のコマ
        for (const { s } of states) {
          const hostId = indexFor(d).combineAbsorbedBySlot.get(s.id);
          const host = hostId != null ? daySlots(d).find((x) => x.id === hostId) : null;
          if (!host || !runs(host)) continue;
          hostOf.set(s.id, host);
          if (sched.includes(host)) joined.set(host.id, [...(joined.get(host.id) || []), s.cls]);
        }
        const lessons = [];
        for (const { s, st } of states) {
          if (st.kind !== "held" && st.kind !== "orientation") continue;
          if (movedOut(s, d)) continue;
          const host = hostOf.get(s.id);
          if (host && joined.has(host.id)) continue;
          lessons.push({
            slot: s,
            min: timeStartToMin(timeOf(host || s)),
            text: lessonText(st),
            kind: st.kind === "held" ? "lesson" : "orientation",
            ...(joined.has(s.id) ? { joinedCls: joined.get(s.id) } : {}),
          });
        }
        // 振替で入ってくる授業 (回数は振替元の日で数えたまま)
        if (inTerm(d)) {
          for (const item of collectIncomingReschedules(adjustments, d, slots, { includeAbsorbed: true })) {
            const s = item.slot;
            if (!isMainLessonSlot(s, g)) continue;
            const src = item.adj.date;
            const st = slotState(s, src);
            const text = st.kind === "held" ? lessonText(st) : shortSubject(String(s.subj || "").split("/")[0]);
            const time = item.adj.targetTime || indexFor(src).moveBySlot.get(s.id) || s.time;
            lessons.push({ slot: s, min: timeStartToMin(time), text, kind: "lesson", movedFrom: src });
            if (!rescheduleSources.some((x) => x.grade === g && x.date === src)) {
              rescheduleSources.push({ grade: g, date: src });
            }
          }
        }
        const countable = states.filter((x) => COUNTABLE.has(x.st.kind));
        const off = countable.filter((x) => OFF.has(x.st.kind));
        if (lessons.length > 0) {
          // 一部だけ休み (休講・コマ休講) のコマには「休講」
          for (const { s, st } of off) {
            if (st.kind === "exam") continue;
            const time = indexFor(d).moveBySlot.get(s.id) || s.time;
            lessons.push({ slot: s, min: timeStartToMin(time), text: HOLIDAY_LABEL, kind: "off" });
          }
          content.items.push(...placeRows(lessons, grp));
        }
        for (const tc of testCells.get(d) || []) {
          if (tc.grade !== g) continue;
          if (!tc.text && tc.res?.kind !== "none") continue;
          content.items.push({
            r0: 1, r1: 1, c0: grp.c1, c1: grp.c1, text: tc.text, kind: "test",
            edit: { date: tc.date, grade: g, res: tc.res },
          });
        }
        if (content.items.length === 0) {
          if (inTerm(d) && examStopsGrade(g, d)) content.label = EXAM_LABEL;
          else if (off.length > 0 && off.length === countable.length) {
            content.label = off.every((x) => x.st.kind === "exam") ? EXAM_LABEL : HOLIDAY_LABEL;
          }
        }
      } else if (grp.kind === "fuzoku") {
        const fg = grp.fuzokuGrade;
        const lessons = daySlots(d).filter((s) => s.grade === fg && !isTestSubject(s.subj));
        const states = lessons.map((s) => slotState(s, d));
        const no = fuzokuDayNo.get(`${fg}|${d}`);
        if (no) {
          content.items.push({ r0: 0, r1: 0, c0: grp.c0, c1: grp.c0, text: circledNumber(no), kind: "count" });
          const list = fuzokuNumbered.get(fg)?.get(d) || [];
          list.forEach((x, i) => {
            content.items.push({ r0: 1 + i, r1: 1 + i, c0: grp.c0, c1: grp.c0, text: `${x.subject}${circledNumber(x.n)}`, kind: "test" });
          });
        } else if (inTerm(d) && examStopsGrade(grp.grade, d)) {
          content.label = EXAM_LABEL;
        } else {
          const countable = states.filter((st) => COUNTABLE.has(st.kind));
          if (countable.length > 0 && countable.every((st) => OFF.has(st.kind))) {
            content.label = countable.every((st) => st.kind === "exam") ? EXAM_LABEL : HOLIDAY_LABEL;
          }
        }
      } else if (grp.kind === "prep") {
        const prep = daySlots(d).filter((s) => isPrepSlot(s, grades));
        const states = prep.map((s) => ({ s, st: slotState(s, d) }));
        const no = prepDayNo.get(d);
        if (no && states.some(({ s, st }) => st.kind === "held" && !movedOut(s, d))) {
          content.items.push({ r0: 1, r1: 1, c0: grp.c0, c1: grp.c0, text: circledNumber(no), kind: "count" });
        } else {
          const countable = states.filter((x) => COUNTABLE.has(x.st.kind));
          if (countable.length > 0 && countable.every((x) => OFF.has(x.st.kind))) {
            content.label = countable.every((x) => x.st.kind === "exam") ? EXAM_LABEL : HOLIDAY_LABEL;
          }
        }
      }
    }

    const hasLessons = groupContent.some((c) => c.items.length > 0);
    const gray = (weekday === "日" || (fullHoliday && !loneSaturdayOff)) && !hasLessons && !courseDay;
    if (gray) {
      // 灰色の日 (日曜・塾全体の休講日) は「休講」「特訓」の文字を入れない
      for (const c of groupContent) c.label = null;
    }

    let rows = TEXT_PROGRESS_MIN_ROWS;
    for (const c of groupContent) for (const it of c.items) rows = Math.max(rows, it.r1 + 1);

    // 占有と配置
    const items = [];
    for (const c of groupContent) items.push(...c.items);
    // 隣り合う同じ文字のまとまり (テスト直前特訓が中2・中1 にまたがる等) は 1 つに
    let run = null;
    const flush = () => {
      if (run) {
        // プレップの列だけの「休講」は回の数と同じ 2 行目に (見本どおり)
        const prepOnly = run.text === HOLIDAY_LABEL && groups[run.g0].kind === "prep" && run.g0 === run.g1;
        items.push({
          r0: prepOnly ? 1 : 0,
          r1: prepOnly ? 1 : rows - 1,
          c0: run.c0,
          c1: run.c1,
          text: run.text,
          kind: run.text === HOLIDAY_LABEL ? "labelSmall" : "label",
        });
      }
      run = null;
    };
    for (const [gi, grp] of groups.entries()) {
      const label = groupContent[gi].label;
      if (label && run && run.text === label && run.c1 === grp.c0 - 1) {
        run.c1 = grp.c1;
        run.g1 = gi;
      } else {
        flush();
        if (label) run = { c0: grp.c0, c1: grp.c1, g0: gi, g1: gi, text: label };
      }
    }
    flush();

    const emptyGroups = groups.map((_, gi) => groupContent[gi].items.length === 0 && !groupContent[gi].label);

    // 大きい文字 (冬期講習・行事)
    const big = [];
    if (courseDay) big.push(`${WINTER_COURSE_LABEL}\u3000${toFullWidth(courseDay)}日目`);
    for (const ev of specialEvents || []) {
      if (!ev || d < ev.startDate || d > ev.endDate) continue;
      if (!isMiddleSchoolEvent(ev, grades)) continue;
      // 冬期講習の N日目 を出す日は講習の行事 (「冬期講習（後半）」) を重ねない
      if (courseDay && ev.eventType === "course") continue;
      if (!big.includes(ev.name)) big.push(ev.name);
    }
    const note = typeof notes?.[d] === "string" ? notes[d].trim() : "";
    return {
      date: d,
      day: Number(d.slice(8, 10)),
      weekday,
      gray,
      rows,
      items,
      emptyGroups,
      big,
      note,
      rescheduleSources,
    };
  }

  // 学年の時限の並びで行を決める (合同は同じ行に並ぶ)
  function placeRows(lessons, grp) {
    const mins = [...new Set(lessons.map((l) => l.min))].sort((a, b) => a - b);
    const out = [];
    const taken = new Set();
    for (const l of lessons) {
      const r = mins.indexOf(l.min);
      const idxs = [...new Set([l.slot.cls, ...(l.joinedCls || [])].flatMap((c) => classIndexesOf(c, grp.classes)))].sort(
        (a, b) => a - b
      );
      for (const [a, b] of contiguousRuns(idxs)) {
        const key = `${r}|${a}|${b}`;
        if (taken.has(key)) continue; // 同じ位置の並列コマ (担任違い) は 1 つ
        taken.add(key);
        out.push({
          r0: r, r1: r, c0: grp.c0 + a, c1: grp.c0 + b, text: l.text, kind: l.kind, slotId: l.slot.id,
          ...(l.movedFrom ? { movedFrom: l.movedFrom } : {}),
        });
      }
    }
    return out;
  }

  // ── 文字の配置 (冬期講習・行事・注記・振替の案内) ─────────────────
  const footnotes = [];
  const sortedDates = [...days.keys()];
  const carry = new Map(); // 次の日へ回す振替の案内
  for (const [i, d] of sortedDates.entries()) {
    const day = days.get(d);
    const grid = occupancy(day);
    const next = sortedDates[i + 1];
    const sameMonthNext = next && next.slice(0, 7) === d.slice(0, 7) ? next : null;

    // 振替の案内 (前の日から回ってきたものは 1 行目、その日のものは授業の下)
    for (const t of carry.get(d) || []) placeReschedule(day, grid, t, null);
    for (const src of day.rescheduleSources) {
      placeReschedule(
        day,
        grid,
        { text: `↑${formatMDWeekday(src.date)}の授業を振替`, grade: src.grade, date: d },
        sameMonthNext
      );
    }

    const noteTexts = day.note ? [{ text: day.note, kind: "note" }] : [];
    let bigItem = null;
    if (day.big.length > 0) {
      const region = largestEmptyGroupRun(day, 1, grid);
      if (region) {
        bigItem = { r0: 0, r1: day.rows - 1, c0: region.c0, c1: region.c1, text: day.big.join("・"), kind: "big", notes: [] };
        day.items.push(bigItem);
        fill(grid, 0, day.rows - 1, region.c0, region.c1);
      } else {
        noteTexts.unshift(...day.big.map((t) => ({ text: t, kind: "event" })));
      }
    }
    for (const t of noteTexts) {
      if (bigItem) {
        bigItem.notes.push(t.text);
        continue;
      }
      const kind = t.kind === "event" ? "event" : "note";
      const region = largestEmptyGroupRun(day, MIN_TEXT_COLS, grid);
      if (region) {
        day.items.push({ r0: 0, r1: day.rows - 1, c0: region.c0, c1: region.c1, text: t.text, kind: kind === "event" ? "big" : "note" });
        fill(grid, 0, day.rows - 1, region.c0, region.c1);
        continue;
      }
      const spot = emptyRowRun(grid, MIN_TEXT_COLS);
      if (spot) {
        day.items.push({ r0: spot.r, r1: spot.r, c0: spot.c0, c1: spot.c1, text: t.text, kind });
        fill(grid, spot.r, spot.r, spot.c0, spot.c1);
        continue;
      }
      footnotes.push({ date: d, text: t.text });
    }
  }

  // 振替の案内「↑12/7（月）の授業を振替」。その学年の本科の列から右へ、授業の
  // 下の空いた行に入れる。入らなければ次の日の 1 行目 (見本どおり)、それも
  // 埋まっていれば「※」の一覧
  function placeReschedule(day, grid, t, nextDate) {
    const grp = groupOf("main", t.grade);
    const c0 = grp ? grp.c0 : 0;
    const widthFrom = (r) => {
      let w = 0;
      while (c0 + w < columns.length && !grid[r][c0 + w]) w += 1;
      return w;
    };
    const put = (r) => {
      const w = widthFrom(r);
      if (w < MIN_TEXT_COLS) return false;
      day.items.push({ r0: r, r1: r, c0, c1: c0 + w - 1, text: t.text, kind: "note" });
      fill(grid, r, r, c0, c0 + w - 1);
      return true;
    };
    if (nextDate === null && t.carried) {
      if (!put(0)) footnotes.push({ date: t.date, text: t.text });
      return;
    }
    let last = -1;
    if (grp) {
      for (const it of day.items) if (it.c1 >= grp.c0 && it.c0 <= grp.c1) last = Math.max(last, it.r1);
    }
    for (let r = last + 1; r < day.rows; r++) if (put(r)) return;
    if (nextDate) {
      if (!carry.has(nextDate)) carry.set(nextDate, []);
      carry.get(nextDate).push({ ...t, carried: true });
      return;
    }
    footnotes.push({ date: t.date, text: t.text });
  }

  function occupancy(day) {
    const grid = Array.from({ length: day.rows }, () => new Array(columns.length).fill(false));
    for (const it of day.items) fill(grid, it.r0, it.r1, it.c0, it.c1);
    return grid;
  }
  function fill(grid, r0, r1, c0, c1) {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (grid[r]) grid[r][c] = true;
  }
  // 中身の無い列のまとまり (グループ単位) のうちいちばん広いもの
  function largestEmptyGroupRun(day, minCols, grid) {
    let best = null;
    let cur = null;
    const isEmpty = (gi) => {
      const grp = groups[gi];
      if (!day.emptyGroups[gi]) return false;
      if (!grid) return true;
      for (let r = 0; r < day.rows; r++) for (let c = grp.c0; c <= grp.c1; c++) if (grid[r][c]) return false;
      return true;
    };
    for (let gi = 0; gi < groups.length; gi++) {
      if (isEmpty(gi)) {
        if (cur) cur.c1 = groups[gi].c1;
        else cur = { c0: groups[gi].c0, c1: groups[gi].c1 };
        if (!best || cur.c1 - cur.c0 > best.c1 - best.c0) best = { ...cur };
      } else cur = null;
    }
    if (!best || best.c1 - best.c0 + 1 < minCols) return null;
    return best;
  }
  // 1 行の中の空いた列のまとまり (preferCol を含むものを優先、無ければいちばん広い)
  function emptyRowRun(grid, minCols, preferCol) {
    let best = null;
    for (let r = 0; r < grid.length; r++) {
      let c = 0;
      while (c < columns.length) {
        if (grid[r][c]) { c += 1; continue; }
        let e = c;
        while (e + 1 < columns.length && !grid[r][e + 1]) e += 1;
        const width = e - c + 1;
        if (width >= minCols) {
          const prefers = preferCol != null && c <= preferCol && preferCol <= e;
          const start = prefers && e - preferCol + 1 >= minCols ? preferCol : c;
          const cand = { r, c0: start, c1: e, prefers };
          if (!best || (cand.prefers && !best.prefers) || (cand.prefers === best.prefers && e - start > best.c1 - best.c0)) {
            best = cand;
          }
        }
        c = e + 1;
      }
    }
    return best;
  }

  // ── 月 ───────────────────────────────────────────────────────────
  const months = monthsBetween(firstMonth, lastMonth).map((ym) => {
    const [y, m] = ym.split("-").map(Number);
    const list = sortedDates.filter((d) => d.startsWith(ym)).map((d) => days.get(d));
    return {
      key: ym,
      year: y,
      month: m,
      days: list,
      footnotes: footnotes.filter((f) => f.date.startsWith(ym)),
    };
  });

  return {
    term,
    groups,
    columns,
    months,
    legend: buildLegend(),
    warnings,
  };

  // ── 凡例 (曜日別の時間割) ─────────────────────────────────────────
  function buildLegend() {
    const out = [];
    for (const wd of LEGEND_WEEKDAYS) {
      const rep = termDates.find((d) => weekdayOf(d) === wd && daySlots(d).some((s) => grades.some((g) => isMainLessonSlot(s, g))));
      if (!rep) continue;
      for (const grp of groups) {
        if (grp.kind !== "main") continue;
        const mains = daySlots(rep).filter((s) => isMainLessonSlot(s, grp.grade));
        if (mains.length === 0) continue;
        const mins = [...new Set(mains.map((s) => timeStartToMin(s.time)))].sort((a, b) => a - b);
        const rows = mins.map((min) => {
          const cells = [];
          const taken = new Set();
          for (const s of mains) {
            if (timeStartToMin(s.time) !== min) continue;
            for (const [a, b] of contiguousRuns(classIndexesOf(s.cls, grp.classes))) {
              if (taken.has(`${a}|${b}`)) continue;
              taken.add(`${a}|${b}`);
              cells.push({ c0: a, c1: b, text: legendSubject(s.subj) });
            }
          }
          return cells.sort((x, y) => x.c0 - y.c0);
        });
        out.push({ weekday: wd, grade: grp.grade, classes: grp.classes, rows });
      }
    }
    return out;
  }
}

function monthEnd(ym) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${ym}-${String(last).padStart(2, "0")}`;
}

function monthsBetween(a, b) {
  const out = [];
  let [y, m] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  while (y < by || (y === by && m <= bm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    if (out.length > 24) break;
  }
  return out;
}

/** 学期の名前 (見出し用。"2026 3学期" → "３学期") */
export function termHeadingLabel(name) {
  const m = String(name || "").normalize("NFKC").match(/([1-3])\s*学期/);
  if (m) return `${toFullWidth(m[1])}学期`;
  return String(name || "");
}

const isThirdTerm = (t) => /3\s*学期/.test(String(t?.name || "").normalize("NFKC"));

/** 学期の候補 (中1・中2 の本科のコマがある時間割。名前に「3学期」を含むものがあればそれだけ) */
export function textProgressTermCandidates(timetables, slots, grades = TEXT_PROGRESS_GRADES) {
  const all = (timetables || [])
    .filter((t) => t && t.startDate && t.endDate)
    .filter((t) => (slots || []).some((s) => (s.timetableId ?? 1) === t.id && grades.some((g) => isMainLessonSlot(s, g))))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const third = all.filter(isThirdTerm);
  return third.length > 0 ? third : all;
}

/** 既定の学期: 名前に「3学期」を含むものを優先し、今日以降に終わるもの → いちばん新しいもの */
export function defaultTextProgressTerm(candidates, todayYmd) {
  const third = candidates.filter(isThirdTerm);
  const pool = third.length > 0 ? third : candidates;
  const upcoming = pool.filter((t) => t.endDate >= todayYmd).sort((a, b) => a.startDate.localeCompare(b.startDate));
  return upcoming[0] || pool[0] || null;
}
