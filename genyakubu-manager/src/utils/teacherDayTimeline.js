// ─── 講師別の 1 日タイムライン: 行と帯の配置 (2026-11-30) ─────────────────
// 「その日のコマ一覧」(utils/teacherDayLessons の DayLesson[]) を、
// 「教科の見出し → 講師の行 → 時刻に比例した帯」に並べる純関数。描画は
// components/teacherDay/TeacherDayTimeline (ここは React に依存しない)。
//
// 決めごと:
//   - **教科は本体の教科マスタで寄せる** (subjectMatch.pickSubjectId = 完全一致 → 名前を
//     含む → 別名を含む)。見出しは 英語 / 数学 / 国語 / 理科 / 社会 と「その他」で固定
//   - グループの中は 現役部 常勤 → 現役部 非常勤 (バイト以外) → バイト → 予備校部 の順
//     (サイドバーの講師一覧と同じ)、同じ所属の中は**よみ順** (teacherKana)
//   - 複数の教科を担当する講師は、その日に担当する教科のグループそれぞれに行を出し、
//     その行の教科でないコマは薄く (dim) 出す。どの教科にも寄らないコマ (確認テストなど)
//     だけの講師は「その他」。教科のある講師のその他のコマは、どの行でも薄くしない
//   - 全員表示 (showAll): コマの無い講師も、担当教科 (subjectsOf) のグループに出す
//   - 時間軸はその日の最初のコマ〜最後のコマ (30 分単位に丸める)。時刻の読めないコマは
//     帯にせず、行の右端に文字で並べる (黙って落とさない)
//   - **移動の判定は講習の自動NG・注意と同じ関数** (timetable-builder/utils/travel の
//     travelLinkBetween = 30 分未満 NG・60 分未満 注意)。同じ講師の、場所の違う授業の間に
//     「移動」を出す。「亀井町から戻り」も同じ基準 (予備校部の講師が、場所の違う授業の
//     あとに講習のタブのコマへ入るとき。isReturnTeacher)
//   - 重なり: 同じ講師の時間の重なるコマは段 (lane) を分けて強調 (timeRangesOverlap)。
//     講習のタブのコマと通常授業の端が接する (間 0 分) のも強調 (自動NG の「通常」と同じ
//     timeRangesOverlapOrTouch)
//   - 講師の不在期間 (utils/teacherAway) は行に印を付け、残っているコマを強調する
//     (授業は動かさない目印。欠勤・代行は集計の側で反映済み)

import { gradesFromTabName } from "../timetable-builder/utils/courseEventCheck";
import { BUILDER_TAB_PLACE, DEFAULT_TRAVEL, KAMEI_CAMPUS } from "../timetable-builder/utils/places";
import {
  formatHHmm,
  parseTimeRange,
  timeRangesOverlap,
  timeRangesOverlapOrTouch,
} from "../timetable-builder/utils/timeRange";
import { travelLinkBetween } from "../timetable-builder/utils/travel";
import { DAY_LESSON_SOURCE_LABELS } from "./teacherDayLessons";
import { pickSubjectId } from "./subjectMatch";
import { describeAway } from "./teacherAway";
import {
  DEFAULT_CATEGORY,
  LEAVE_CATEGORY,
  PART_TIME_CATEGORY,
  RETIRED_CATEGORY,
} from "./teacherAffiliations";
import { compareTeacherNames } from "./teacherKana";
import { WEEKDAYS } from "../constants/schools";
import { parseLocalDate } from "./dateHelpers";

/** 教科の見出し (並び順)。これ以外は「その他」 */
export const SUBJECT_GROUPS = Object.freeze(["英語", "数学", "国語", "理科", "社会"]);
export const OTHER_GROUP = "その他";
const SUBJECT_SHORT = Object.freeze({ 英語: "英", 数学: "数", 国語: "国", 理科: "理", 社会: "社" });

// 教科マスタを渡されないとき (単体で描く) の最小の語彙
const FALLBACK_SUBJECTS = SUBJECT_GROUPS.map((name, i) => ({ id: i + 1, name, aliases: [SUBJECT_SHORT[name]] }));

/** 学年の区分 (帯の色)。m3 = 中3 / m12 = 中1・2 / high = 高校 / other = 学年またぎ・不明 */
export const GRADE_BANDS = Object.freeze([
  Object.freeze({ key: "m3", label: "中3" }),
  Object.freeze({ key: "m12", label: "中1・2" }),
  Object.freeze({ key: "high", label: "高校" }),
  Object.freeze({ key: "other", label: "その他" }),
]);

/** 所属の順 (グループの中の並び)。サイドバーの講師一覧と同じ */
export const TEACHER_RANKS = Object.freeze([
  Object.freeze({ key: "fulltime", short: "常", label: "現役部 常勤" }),
  Object.freeze({ key: "parttime", short: "非", label: "現役部 非常勤" }),
  Object.freeze({ key: "staff", short: "バ", label: "バイト" }),
  Object.freeze({ key: "yobiko", short: "予", label: "予備校部" }),
  Object.freeze({ key: "retired", short: "退", label: "退職・非表示" }),
]);

// 終了時刻の無いコマ (開始だけ) を帯として描くときの長さ (分)
const OPEN_END_MINUTES = 20;
const AXIS_STEP = 30;
const DEFAULT_AXIS = { startMin: 13 * 60, endMin: 21 * 60 };

/** "2026-12-25" → "2026年12月25日(金)" (紙面の見出し) */
export function formatTimelineDate(date) {
  const d = parseLocalDate(date);
  if (!d) return String(date || "");
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WEEKDAYS[d.getDay()]})`;
}

/** 科目・講座名 → 教科の見出し (英語…社会 / その他) */
export function subjectGroupOf(subj, subjects) {
  const master = Array.isArray(subjects) && subjects.length > 0 ? subjects : FALLBACK_SUBJECTS;
  const id = pickSubjectId(String(subj || ""), master);
  const name = id == null ? "" : master.find((s) => s.id === id)?.name || "";
  return SUBJECT_GROUPS.includes(name) ? name : OTHER_GROUP;
}

// 学年の文字から 中N / 高N を読む (講習はタブ名「中1・2」「中123」、通常授業は「附中3」
// 「高1高2」)。読めなければ空
function gradesOf(lesson) {
  const fromGrade = gradesFromTabName(lesson.grade || "");
  if (fromGrade.length > 0) return fromGrade;
  if (lesson.source !== "koshu") return [];
  // 講習: タブ名に学年が無ければ枠の名前、それも無ければクラス名の頭の数字 (「3S」)
  const fromFrame = gradesFromTabName(lesson.frameName || "");
  if (fromFrame.length > 0) return fromFrame;
  const m = /^\s*([1-3])/.exec(String(lesson.cls || "").normalize("NFKC"));
  return m ? [`中${m[1]}`] : [];
}

/** 学年の区分 (帯の色) */
export function gradeBandOf(lesson) {
  const grades = gradesOf(lesson);
  if (grades.length === 0) {
    const g = String(lesson.grade || "");
    return g.includes("高") ? "high" : "other";
  }
  if (grades.every((g) => g.startsWith("高"))) return "high";
  if (grades.every((g) => g === "中3")) return "m3";
  if (grades.every((g) => g === "中1" || g === "中2")) return "m12";
  return "other";
}

// 「中1・2」「中3」「高1・2」(同じ頭の学年をまとめる)
function shortGrades(grades) {
  if (grades.length === 0) return "";
  const head = grades[0][0];
  if (!grades.every((g) => g[0] === head)) return grades.join("・");
  return `${head}${grades.map((g) => g.slice(1)).join("・")}`;
}

/** 帯の文字 (学年・クラス。「2S」「中3 SS」「高2 桜井」)。全文は lessonTitle */
export function barText(lesson) {
  const cls = String(lesson.cls || "").trim();
  if (lesson.source === "koshu") {
    // クラス名が学年の数字で始まっていればそのまま (「2S」)、無ければ学年を添える (「中3 SS」)
    if (/^\s*[1-3１-３]/.test(cls)) return cls;
    return [shortGrades(gradesOf(lesson)) || lesson.grade, cls].filter(Boolean).join(" ");
  }
  if (lesson.source === "external") return lesson.subj || "他学年";
  if (lesson.source === "senior") return [lesson.grade, lesson.subj].filter(Boolean).join(" ") || "講習";
  // 通常授業・追加授業: 学年 + クラス。クラスの無い高校のコースは科目名の頭の語
  // (「高松桜井 英語」→ 学校)、空白の無い科目名はそのまま (「共テ英語(Hi)」)
  const subj = String(lesson.subj || "").trim();
  const course = cls ? "" : /\s/.test(subj) ? subj.split(/\s+/)[0] : subj;
  return [lesson.grade, cls || course].filter(Boolean).join(" ") || subj;
}

/** tooltip・読み上げ用の全文 */
export function lessonTitle(lesson) {
  const head = lesson.time || lesson.timeLabel || "時刻なし";
  const body =
    lesson.source === "koshu"
      ? [lesson.grade, lesson.cls, lesson.subj].filter(Boolean).join(" ")
      : lesson.label || [lesson.grade, lesson.cls, lesson.subj].filter(Boolean).join(" ");
  const tags = [
    DAY_LESSON_SOURCE_LABELS[lesson.source] || "",
    lesson.sub ? "代行" : "",
    lesson.tentative ? "仮確定" : "",
    lesson.draft ? "作成中" : "",
  ].filter(Boolean);
  return [
    `${head} ${body}`.trim(),
    lesson.room ? `教室 ${lesson.room}` : "",
    lesson.place || "",
    tags.join("・"),
    ...(lesson.notes || []),
  ]
    .filter(Boolean)
    .join(" / ");
}

function rankOf(name, categoryOf, partTimeNames) {
  const cat = categoryOf(name);
  if (cat === LEAVE_CATEGORY) return 0;
  if (cat === RETIRED_CATEGORY) return 4;
  if (partTimeNames.has(name)) return 2;
  if (cat === PART_TIME_CATEGORY) return 1;
  return 3;
}

const hm = (min) => formatHHmm(min) || "";

// 1 講師の時刻つきのコマを段 (lane) に置き、重なり・接触・移動を出す
function layoutTeacher(teacher, timed, { travel, isReturnTeacher }) {
  const items = timed
    .map((lesson) => {
      const range = parseTimeRange(lesson.time);
      return { lesson, range, endMin: range.endMin ?? range.startMin + OPEN_END_MINUTES, flags: {} };
    })
    .sort((a, b) => a.range.startMin - b.range.startMin || a.endMin - b.endMin);

  // 段: 空いている最初の段へ (前のコマの終わり <= 次の始まりなら同じ段)
  const laneEnds = [];
  for (const it of items) {
    let lane = laneEnds.findIndex((end) => end <= it.range.startMin);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = it.endMin;
    it.lane = lane;
  }

  const notices = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (timeRangesOverlap(a.range, b.range)) {
        a.flags.overlap = true;
        b.flags.overlap = true;
        notices.push({
          level: "ng",
          kind: "overlap",
          teacher,
          text: `時間が重なっています: ${lessonTitleShort(a.lesson)} と ${lessonTitleShort(b.lesson)}`,
        });
        continue;
      }
      // 講習のタブのコマと通常授業の端が接する (間 0 分) = 講習の自動NG の「通常」
      const pair = [a.lesson.source, b.lesson.source];
      if (
        pair.includes("koshu") &&
        pair.includes("regular") &&
        timeRangesOverlapOrTouch(a.range, b.range)
      ) {
        a.flags.touch = true;
        b.flags.touch = true;
        notices.push({
          level: "ng",
          kind: "touch",
          teacher,
          text: `間が 0 分です: ${lessonTitleShort(a.lesson)} と ${lessonTitleShort(b.lesson)}`,
        });
      }
    }
  }

  // 移動: 場所のあるコマごとに、その前に終わった場所のあるコマのうち最後のものとの間
  const links = [];
  const placed = items.filter((it) => it.lesson.place);
  for (const next of placed) {
    let prev = null;
    for (const cand of placed) {
      if (cand === next || cand.range.endMin == null || cand.range.endMin > next.range.startMin) continue;
      if (!prev || cand.range.endMin > prev.range.endMin) prev = cand;
    }
    if (!prev) continue;
    const link = travelLinkBetween(
      { range: prev.range, place: prev.lesson.place },
      { range: next.range, place: next.lesson.place },
      travel
    );
    if (!link) continue;
    // 「亀井町から戻り」: 予備校部の講師が、場所の違う授業のあとに講習のタブのコマへ
    const back =
      next.lesson.source === "koshu" && link.to === BUILDER_TAB_PLACE && isReturnTeacher(teacher);
    const level = link.level === "ng" ? "ng" : link.level === "caution" || back ? "caution" : "ok";
    // 帯の間に出す短い文字 (帯の文字を隠さないよう短く。全文は title と下の「注意」)
    const label =
      level === "ng"
        ? `移動${link.gap}分`
        : level === "caution"
          ? [link.level === "caution" ? `移動${link.gap}分` : "移動", back ? "戻り" : ""].filter(Boolean).join("・")
          : "移動";
    const text =
      `${link.from} → ${link.to} の移動: ${lessonTitleShort(prev.lesson)} のあと ${link.gap}分で ` +
      `${lessonTitleShort(next.lesson)}` +
      (link.minutes != null ? ` (移動に${link.minutes}分)` : "") +
      (back ? ` / ${link.from}から${link.to}に戻る (予備校部)` : "");
    links.push({
      key: `${prev.lesson.key}>${next.lesson.key}`,
      fromMin: prev.range.endMin,
      toMin: next.range.startMin,
      lane: next.lane,
      level,
      back,
      label,
      title: text,
      gap: link.gap,
    });
    if (level !== "ok") notices.push({ level, kind: "travel", teacher, text });
  }
  return { items, lanes: Math.max(1, laneEnds.length), links, notices };
}

// 注意書きの中の短い言い方 (「18:30-19:20 3S 英語 (本校)」)
function lessonTitleShort(lesson) {
  const body =
    lesson.source === "koshu"
      ? [barText(lesson), lesson.subj].filter(Boolean).join(" ")
      : lesson.label || barText(lesson);
  return `${lesson.time} ${body}${lesson.place ? ` (${lesson.place})` : ""}`.trim();
}

/**
 * @param {object} args
 * @param {string} args.date "YYYY-MM-DD"
 * @param {Array} args.lessons その日のコマ (utils/teacherDayLessons の DayLesson[])
 * @param {Array} [args.subjects] 本体の教科マスタ ({id, name, aliases})
 * @param {Record<string,string>} [args.teacherKana] 名前 → よみ
 * @param {(name: string) => string} [args.categoryOf] 講師の所属の key (utils/teacherAffiliations)
 * @param {Set<string>|string[]} [args.partTimeNames] バイト一覧の名前
 * @param {string[]} [args.rosterNames] 全員表示で並べる講師
 * @param {(name: string) => string[]} [args.subjectsOf] 講師の担当教科 (科目名の文字)
 * @param {boolean} [args.showAll] コマの無い講師も出す
 * @param {object} [args.travel] 移動時間の設定 (places.resolveTravelSettings)
 * @param {(name: string) => boolean} [args.isReturnTeacher] 「戻り」を見る講師 (予備校部)
 * @param {Array} [args.aways] その日に掛かる講師の不在期間 (utils/teacherAway)
 */
export function buildTeacherDayTimeline({
  date,
  lessons = [],
  subjects = [],
  teacherKana = {},
  categoryOf = () => DEFAULT_CATEGORY,
  partTimeNames = new Set(),
  rosterNames = [],
  subjectsOf = () => [],
  showAll = false,
  travel = DEFAULT_TRAVEL,
  isReturnTeacher = () => false,
  aways = [],
} = {}) {
  const partTime = partTimeNames instanceof Set ? partTimeNames : new Set(partTimeNames || []);
  const byTeacher = new Map();
  for (const l of lessons || []) {
    if (!l?.teacher) continue;
    if (!byTeacher.has(l.teacher)) byTeacher.set(l.teacher, []);
    byTeacher.get(l.teacher).push(l);
  }
  const names = new Set(byTeacher.keys());
  if (showAll) for (const n of rosterNames || []) if (n) names.add(n);

  const awayBy = new Map();
  for (const a of aways || []) if (a?.teacher && !awayBy.has(a.teacher)) awayBy.set(a.teacher, a);

  let axisStart = Infinity;
  let axisEnd = -Infinity;
  const notices = [];
  const groupsBy = new Map([...SUBJECT_GROUPS, OTHER_GROUP].map((k) => [k, []]));
  let lessonCount = 0;

  for (const teacher of names) {
    const all = byTeacher.get(teacher) || [];
    lessonCount += all.length;
    const categoryOfLesson = new Map(all.map((l) => [l.key, subjectGroupOf(l.subj, subjects)]));
    const timed = all.filter((l) => parseTimeRange(l.time));
    const untimed = all.filter((l) => !parseTimeRange(l.time));
    const laid = layoutTeacher(teacher, timed, { travel, isReturnTeacher });
    for (const it of laid.items) {
      axisStart = Math.min(axisStart, it.range.startMin);
      axisEnd = Math.max(axisEnd, it.endMin);
    }
    const away = awayBy.get(teacher) || null;
    notices.push(...laid.notices);
    if (away && all.length > 0) {
      notices.push({
        level: "caution",
        kind: "away",
        teacher,
        text: `${describeAway(away, { withTeacher: false })} の日にコマが ${all.length} 件残っています`,
      });
    }

    // この講師を出す教科: その日に担当する教科 (+ 全員表示では担当教科)。どれも無ければその他
    const taught = new Set([...categoryOfLesson.values()].filter((c) => c !== OTHER_GROUP));
    const groupKeys = new Set(taught);
    if (showAll) {
      for (const s of subjectsOf(teacher) || []) {
        const g = subjectGroupOf(s, subjects);
        if (g !== OTHER_GROUP) groupKeys.add(g);
      }
    }
    if (groupKeys.size === 0) groupKeys.add(OTHER_GROUP);

    const rank = rankOf(teacher, categoryOf, partTime);
    for (const groupKey of groupKeys) {
      const bars = laid.items.map((it) => {
        const category = categoryOfLesson.get(it.lesson.key);
        // 薄くするのは、この講師の別の行 (別の教科) に本来の居場所があるコマだけ
        const dim = category !== groupKey && groupKeys.has(category);
        return {
          key: it.lesson.key,
          lesson: it.lesson,
          startMin: it.range.startMin,
          endMin: it.endMin,
          openEnd: it.range.endMin == null,
          lane: it.lane,
          band: gradeBandOf(it.lesson),
          // 本体の通常授業・追加授業 (講習のコマと見分けるため、帯は薄い灰色。2026-12-17)
          regular: it.lesson.source === "regular" || it.lesson.source === "extra",
          category,
          subjectShort: SUBJECT_SHORT[category] || "",
          dim,
          text: barText(it.lesson),
          title: lessonTitle(it.lesson),
          kamei: it.lesson.place === KAMEI_CAMPUS,
          overlap: !!it.flags.overlap,
          touch: !!it.flags.touch,
          away: !!away,
        };
      });
      groupsBy.get(groupKey).push({
        key: `${groupKey}:${teacher}`,
        teacher,
        rank,
        rankShort: TEACHER_RANKS[rank].short,
        rankLabel: TEACHER_RANKS[rank].label,
        away: away ? describeAway(away, { withTeacher: false }) : "",
        lanes: laid.lanes,
        bars,
        links: laid.links,
        untimed: untimed.map((l) => ({
          key: l.key,
          text: [l.timeLabel, barText(l)].filter(Boolean).join(" "),
          title: lessonTitle(l),
          dim: categoryOfLesson.get(l.key) !== groupKey && groupKeys.has(categoryOfLesson.get(l.key)),
        })),
        hasLessons: all.length > 0,
      });
    }
  }

  const cmp = compareTeacherNames(teacherKana);
  const groups = [];
  for (const [key, rows] of groupsBy) {
    if (rows.length === 0) continue;
    rows.sort((a, b) => a.rank - b.rank || cmp(a.teacher, b.teacher));
    groups.push({
      key,
      label: key,
      rows,
      lanes: rows.reduce((n, r) => n + r.lanes, 0),
    });
  }

  const axis = Number.isFinite(axisStart)
    ? {
        startMin: Math.floor(axisStart / AXIS_STEP) * AXIS_STEP,
        endMin: Math.ceil(axisEnd / AXIS_STEP) * AXIS_STEP,
      }
    : { ...DEFAULT_AXIS };
  // 短すぎる軸 (1 コマだけの日) は前後に広げる
  if (axis.endMin - axis.startMin < 120) axis.endMin = axis.startMin + 120;
  const ticks = [];
  for (let m = Math.ceil(axis.startMin / 60) * 60; m <= axis.endMin; m += 60) {
    ticks.push({ min: m, label: `${Math.floor(m / 60)}:00` });
  }
  const halfTicks = [];
  for (let m = Math.ceil(axis.startMin / 30) * 30; m <= axis.endMin; m += 30) {
    if (m % 60 !== 0) halfTicks.push(m);
  }

  const order = { ng: 0, caution: 1 };
  notices.sort((a, b) => order[a.level] - order[b.level] || cmp(a.teacher, b.teacher));
  // 同じ文は 1 回だけ
  const seen = new Set();
  const uniqueNotices = notices.filter((n) => {
    const k = `${n.teacher}|${n.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  return {
    date,
    axis: { ...axis, span: axis.endMin - axis.startMin, ticks, halfTicks, label: `${hm(axis.startMin)}〜${hm(axis.endMin)}` },
    groups,
    notices: uniqueNotices,
    counts: {
      teachers: names.size,
      rows: groups.reduce((n, g) => n + g.rows.length, 0),
      lanes: groups.reduce((n, g) => n + g.lanes, 0),
      lessons: lessonCount,
      ng: uniqueNotices.filter((n) => n.level === "ng").length,
      caution: uniqueNotices.filter((n) => n.level === "caution").length,
    },
  };
}

// ─── 紙面に収まるか (1 日 1 枚) ─────────────────────────────────────

/** 紙の大きさ (横向き)。contentMm = 余白 8mm を引いた高さ。large は B4 (JIS 257mm) で見積もる */
export const TIMELINE_PAPERS = Object.freeze({
  a4: Object.freeze({ key: "a4", label: "A4", contentMm: 194 }),
  large: Object.freeze({ key: "large", label: "B4・A3", contentMm: 241 }),
});

// 紙面の寸法 (mm)。見出し・凡例・時間軸・教科の見出し・注意書きの高さは
// components/teacherDay/teacherDayStyle の @media print と合わせる (片方だけ変えない)
const PRINT = {
  headMm: 15, // 見出し 1 行 + 凡例 2 行まで
  axisMm: 5.3,
  groupHeadMm: 4.5,
  rowRuleMm: 0.27, // 行の罫 (1px)
  noticeHeadMm: 5,
  noticeLineMm: 3.5,
  noticeCharsPerLine: 100, // 全角で数えた 1 行の字数 (A4 横・7pt)
  maxLaneMm: 7,
  minLaneMm: 3.3, // これより低いと字が読めない (約 5.6pt)
  okLaneMm: 4.1, // これ以上なら字が約 7pt 以上
};

/** 注意書きが紙面で何行になるか (長い文は折り返す。全角 1・半角 0.55 で数える) */
export function noticeLineCount(notices) {
  let lines = 0;
  for (const n of notices || []) {
    let w = 0;
    for (const ch of `${n.teacher}: ${n.text}`) w += ch.charCodeAt(0) > 0xff ? 1 : 0.55;
    lines += Math.max(1, Math.ceil(w / PRINT.noticeCharsPerLine));
  }
  return lines;
}

/**
 * 1 枚に載せる段の高さ (mm) と字の大きさの目安。1 段の高さは「紙の高さ − 見出し・時間軸・
 * 教科の見出し・注意書き」を段の数で割る (上限・下限つき)。
 * @param {object} args
 * @param {number} args.lanes 段の数 (重なりで 2 段になる行は 2)
 * @param {number} args.groupCount 教科の見出しの数
 * @param {number} [args.noticeLines] 注意書きの行数 (noticeLineCount)
 * @param {"a4"|"large"} [args.paper]
 * @returns {{laneMm: number, fontPt: number, fits: boolean, small: boolean}}
 *   fits = 下限の高さでも 1 枚に収まる / small = 字が小さい (約 7pt 未満)
 */
export function timelinePrintFit({ lanes, groupCount, noticeLines = 0, paper = "a4" }) {
  const p = TIMELINE_PAPERS[paper] || TIMELINE_PAPERS.a4;
  const fixed =
    PRINT.headMm +
    PRINT.axisMm +
    groupCount * PRINT.groupHeadMm +
    (noticeLines > 0 ? PRINT.noticeHeadMm + noticeLines * PRINT.noticeLineMm : 0);
  // ブラウザの丸め・枠の罫のぶんの余裕
  const avail = p.contentMm * 0.97 - fixed;
  const raw = lanes > 0 ? avail / lanes - PRINT.rowRuleMm : PRINT.maxLaneMm;
  const laneMm = Math.round(Math.min(PRINT.maxLaneMm, Math.max(PRINT.minLaneMm, raw)) * 100) / 100;
  return {
    laneMm,
    // 段の高さの 6 割を字に (1mm = 2.835pt)
    fontPt: Math.round(Math.min(9.5, laneMm * 1.7) * 10) / 10,
    fits: raw >= PRINT.minLaneMm,
    small: raw < PRINT.okLaneMm,
  };
}
