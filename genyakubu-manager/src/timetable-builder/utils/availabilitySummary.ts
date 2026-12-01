// 出勤可能まとめ (2026-12-01)。⚙ 設定 →「🙋 出勤可能調査」→「👀 誰が入れるか」の
// 🖨 印刷 / Excel と、📊 Excel出力 の「🙋 出勤可能まとめ」が同じこの表を使う。
//
//   - 出勤可能一覧: 縦 = 講師、横 = 日付 × 時限。マスは今の調査の回答 (○ / △ / × /
//     空欄 = 未記入) と、そのマスに担当として入っている授業のクラス名 (「○ 3B」)。
//     × なのに入っている / 未記入なのに入っている (回答のある講師だけ) マスは目立たせる
//   - 一番下の行に ○ の人数 (△ の人数)。数える講師は画面の一覧と同じ
//   - 講師ごとの集計: ○ の日数 / △ の日数 / 入れたコマ数 / 入れた出勤日数
//   - 備考: 調査票の備考メモ (Teacher.availabilityMemo)
//
// 決めごと:
//   - ○△× は Teacher.availability をそのまま読む (印刷用に別のデータを作らない)。
//     調査の対象マスは computeSurveyDays (画面・調査票と同じ)
//   - 講師の絞り方は画面の「バイトのみ」「回答のない講師も表示」と同じ (selectSummaryTeachers)。
//     ただし回答のない講師でも、時間割に入っていれば出す (未回答なのに入れた人を黙って隠さない)
//   - 入れたコマは全タブのセルから。タブの使う日・時限の外のセルは数えない、同じタブの
//     同じ日・時限・講師・科目 (合同) は 1 コマ (computeNgViolationList と同じ数え方)
//   - 出勤日数はバイト出勤表 (給与用) と同じ数え方 (本体の utils/partTimeAttendance の
//     countDayAttendance): 1 日の授業を開始時刻順に並べ、前の授業の終わりから次の始まりまで
//     が空き時間 (既定 60 分) 以上あいたら別の出勤。連続なら何コマでも 1、昼と夜なら 2。
//     時刻は時限のラベルの時刻
import { effectiveConfigForTab, makeKey, makeNgKey } from './scheduleKey';
import { classDisplayLabel } from './classRoom';
import {
  AVAILABILITY_SYMBOL,
  answeredTeacherNames,
  buildSurveyLayout,
  computeSurveyDays,
  getAvailabilityMark,
  isSurveyTeacher,
  periodShortLabel,
  periodTimeText,
} from './availability';
import type { SurveyDay } from './availability';
import { formatHHmm, getPeriodTimeRange } from './timeRange';
import { groupTeachersBySubject } from './groupTeachersBySubject';
import { projectFrames, tabsOfFrame } from './frames';
import { countDayAttendance, DEFAULT_GAP_MINUTES, sanitizeGapMinutes } from '../../utils/partTimeAttendance';
import { LS } from '../../constants/storageKeys';
import type { AvailabilityMark, Entity, Project, Teacher } from '../types';

const PLACEHOLDER_TEACHER = '未定';

/** そのマスに担当として入っている授業 (合同なら複数クラスで 1 コマ) */
export interface AssignedLesson {
  tabId: number;
  tabName: string;
  classLabels: string[];
  subject: string;
}

/** 講師名 → makeNgKey(日付, 時限) → 入っている授業 */
export type AssignedLessonIndex = Map<string, Map<string, AssignedLesson[]>>;

/**
 * 全タブのセルから、講師ごとに入っている授業を集める。タブの使う日・時限
 * (effectiveConfigForTab) の外のセルは画面に出ないので数えない。同じタブの同じ
 * 日・時限・講師・科目は 1 コマ (合同)。丸ごと合同のクラスは「3A403・3A404」
 */
export function collectAssignedLessons(project: Pick<Project, 'tabs' | 'dates' | 'periods'>): AssignedLessonIndex {
  const out: AssignedLessonIndex = new Map();
  (project.tabs || []).forEach(tab => {
    const cfg = effectiveConfigForTab(project, tab);
    cfg.dates.forEach(d => {
      cfg.periods.forEach(p => {
        const cellKey = makeNgKey(d.label, p.label);
        const byLesson = new Map<string, AssignedLesson>();
        cfg.classes.forEach(c => {
          const entry = tab.schedule?.[makeKey(d.id, p.id, c.id)];
          const teacher = entry?.teacher;
          if (!teacher || teacher === PLACEHOLDER_TEACHER) return;
          const subject = entry?.subject || '';
          const lessonKey = `${teacher}\u0000${subject}`;
          const existing = byLesson.get(lessonKey);
          if (existing) {
            existing.classLabels.push(classDisplayLabel(c));
            return;
          }
          const lesson: AssignedLesson = { tabId: tab.id, tabName: tab.name, classLabels: [classDisplayLabel(c)], subject };
          byLesson.set(lessonKey, lesson);
          if (!out.has(teacher)) out.set(teacher, new Map());
          const cells = out.get(teacher)!;
          if (!cells.has(cellKey)) cells.set(cellKey, []);
          cells.get(cellKey)!.push(lesson);
        });
      });
    });
  });
  return out;
}

/** 「3B」/ 合同「3A・3B」/ 同じ時間に 2 つ (重複) 「3B / 1A」 */
export function lessonsText(lessons: readonly AssignedLesson[] | null | undefined): string {
  return (lessons || []).map(l => l.classLabels.join('・')).join(' / ');
}

// ─── 講師の絞り方 (画面の「バイトのみ」「回答のない講師も表示」と同じ) ──────────

export interface SummaryTeacherGroup {
  key: string;
  label: string;
  teachers: Teacher[];
}

export interface SummaryTeacherSelection {
  /** 表に並べる講師 (教科のまとまりごと。画面の一覧と同じ並び) */
  groups: SummaryTeacherGroup[];
  /** ○ の人数を数える講師 (画面の一覧と同じ = バイトのみの絞り込みの後の全員) */
  countTeachers: Teacher[];
  /** バイトのみで絞ったか (バイト一覧が空なら絞らない) */
  partTimeOnly: boolean;
  /** 回答のない講師で、表から外した人数 */
  hiddenUnanswered: number;
}

export function selectSummaryTeachers({
  teachers,
  subjects,
  retiredNames,
  partTimeNames,
  onlyPartTime,
  showUnanswered,
  answeredNames,
  assigned,
}: {
  teachers: readonly Teacher[];
  subjects: Project['subjects'];
  retiredNames?: readonly string[] | null;
  partTimeNames?: readonly string[] | null;
  onlyPartTime: boolean;
  showUnanswered: boolean;
  answeredNames: ReadonlySet<string>;
  /** 時間割に入っている講師 (回答が無くても出す) */
  assigned?: AssignedLessonIndex | null;
}): SummaryTeacherSelection {
  const retired = new Set(retiredNames || []);
  const survey = (teachers || []).filter(t => isSurveyTeacher(t) && !retired.has(t.name));
  const partTime = new Set(partTimeNames || []);
  const partTimeOnly = onlyPartTime && survey.some(t => partTime.has(t.name));
  const shown = partTimeOnly ? survey.filter(t => partTime.has(t.name)) : survey;
  const keep = (t: Teacher) => showUnanswered || answeredNames.has(t.name) || (assigned?.get(t.name)?.size ?? 0) > 0;
  const groups = groupTeachersBySubject(shown, subjects)
    .map(g => ({ key: g.key, label: g.label, teachers: g.teachers.filter(keep) }))
    .filter(g => g.teachers.length > 0);
  const visibleCount = groups.reduce((n, g) => n + g.teachers.length, 0);
  return { groups, countTeachers: shown, partTimeOnly, hiddenUnanswered: shown.length - visibleCount };
}

// ─── 表の組み立て ──────────────────────────────────────────

/** 時限の見出し「1限 13:00〜」(昼と夜の 1 限を見分けられるように開始時刻を添える) */
export function summaryPeriodHeading(period: Entity): string {
  const short = periodShortLabel(period);
  const range = getPeriodTimeRange(period);
  if (!range) return short;
  const start = formatHHmm(range.startMin);
  return short === start ? `${start}〜` : `${short} ${start}〜`;
}

export interface SummaryColumn {
  /** makeNgKey(日付ラベル, 時限ラベル) */
  key: string;
  date: Entity;
  period: Entity;
  heading: string;
}

export interface SummaryDay {
  date: Entity;
  columns: SummaryColumn[];
}

/** マスの目立たせ方: × なのに入っている / 未記入なのに入っている (回答のある講師だけ) */
export type SummaryCellAlert = 'ng' | 'blank' | null;

export interface SummaryCell {
  mark: AvailabilityMark | null;
  lessons: AssignedLesson[];
  alert: SummaryCellAlert;
}

export interface SummaryStats {
  /** ○ が 1 つでもある日 */
  okDays: number;
  /** ○ は無く △ がある日 */
  maybeDays: number;
  /** 入れたコマ数 (合同は 1) */
  koma: number;
  /** 入れた出勤日数 (バイト出勤表の数え方) */
  attendanceDays: number;
}

export interface SummaryRow {
  teacher: Teacher;
  groupKey: string;
  /** 今の調査に回答がある */
  answered: boolean;
  /** makeNgKey(日付, 時限) → マス */
  cells: Map<string, SummaryCell>;
  stats: SummaryStats;
}

export interface AvailabilitySummary {
  days: SummaryDay[];
  columns: SummaryColumn[];
  groups: Array<{ key: string; label: string; rows: SummaryRow[] }>;
  rows: SummaryRow[];
  /** 列ごとの ○ / △ の人数 (countTeachers の中で) */
  slotCounts: Map<string, { ok: number; maybe: number }>;
  /** 備考メモのある講師 (表の並び) */
  memos: Array<{ name: string; memo: string }>;
  gapMinutes: number;
}

export function buildSummaryDays(surveyDays: readonly SurveyDay[]): SummaryDay[] {
  return surveyDays
    .filter(sd => sd.periods.length > 0)
    .map(sd => ({
      date: sd.date,
      columns: sd.periods.map(p => ({ key: makeNgKey(sd.date.label, p.label), date: sd.date, period: p, heading: summaryPeriodHeading(p) })),
    }));
}

export function buildAvailabilitySummary({
  days,
  selection,
  answeredNames,
  assigned,
  gapMinutes = DEFAULT_GAP_MINUTES,
}: {
  days: readonly SummaryDay[];
  selection: Pick<SummaryTeacherSelection, 'groups' | 'countTeachers'>;
  answeredNames: ReadonlySet<string>;
  assigned: AssignedLessonIndex;
  gapMinutes?: number;
}): AvailabilitySummary {
  const columns = days.flatMap(d => d.columns);
  const groups = selection.groups.map(g => ({
    key: g.key,
    label: g.label,
    rows: g.teachers.map(t => buildRow(t, g.key, days, answeredNames.has(t.name), assigned.get(t.name), gapMinutes)),
  }));
  const rows = groups.flatMap(g => g.rows);
  const slotCounts = new Map<string, { ok: number; maybe: number }>();
  columns.forEach(col => {
    let ok = 0;
    let maybe = 0;
    selection.countTeachers.forEach(t => {
      const m = getAvailabilityMark(t, col.date.label, col.period.label);
      if (m === 'ok') ok++;
      else if (m === 'maybe') maybe++;
    });
    slotCounts.set(col.key, { ok, maybe });
  });
  const memos = rows
    .map(r => ({ name: r.teacher.name, memo: (r.teacher.availabilityMemo || '').trim() }))
    .filter(m => m.memo);
  return { days: [...days], columns, groups, rows, slotCounts, memos, gapMinutes };
}

function buildRow(
  teacher: Teacher,
  groupKey: string,
  days: readonly SummaryDay[],
  answered: boolean,
  lessonsByCell: Map<string, AssignedLesson[]> | undefined,
  gapMinutes: number,
): SummaryRow {
  const cells = new Map<string, SummaryCell>();
  const stats: SummaryStats = { okDays: 0, maybeDays: 0, koma: 0, attendanceDays: 0 };
  days.forEach(day => {
    let hasOk = false;
    let hasMaybe = false;
    const entries: Array<{ time: string }> = [];
    day.columns.forEach(col => {
      const mark = getAvailabilityMark(teacher, col.date.label, col.period.label);
      const lessons = lessonsByCell?.get(col.key) || [];
      if (mark === 'ok') hasOk = true;
      if (mark === 'maybe') hasMaybe = true;
      const alert: SummaryCellAlert = lessons.length === 0
        ? null
        : mark === 'ng'
          ? 'ng'
          : (!mark && answered ? 'blank' : null);
      cells.set(col.key, { mark, lessons, alert });
      lessons.forEach(() => entries.push({ time: periodTimeText(col.period) }));
    });
    if (hasOk) stats.okDays++;
    else if (hasMaybe) stats.maybeDays++;
    stats.koma += entries.length;
    stats.attendanceDays += countDayAttendance(entries, { gapMinutes }).units;
  });
  return { teacher, groupKey, answered, cells, stats };
}

/** マスの文字「○ 3B」(未記入は記号なしで「3B」、何も無ければ '') */
export function summaryCellText(cell: SummaryCell | undefined): string {
  if (!cell) return '';
  const symbol = cell.mark ? AVAILABILITY_SYMBOL[cell.mark] : '';
  const lessons = lessonsText(cell.lessons);
  return [symbol, lessons].filter(Boolean).join(' ');
}

/** 目立たせるマスの説明 (凡例・読み上げ) */
export const SUMMARY_ALERT_TEXT: Record<'ng' | 'blank', string> = {
  ng: '× なのに入っている',
  blank: '未記入なのに入っている',
};

// ─── 印刷の範囲 (枠) と改ページ ─────────────────────────────

export interface SummaryRangeOption {
  /** 'all' / `frame:<id>` / 'frame:none' (枠に入っていないタブ) */
  key: string;
  label: string;
}

/** 印刷する範囲の選択肢: 全期間 + 季節の中の枠 (冬期講習 / 直前ポイント演習 …) */
export function summaryRangeOptions(project: Pick<Project, 'frames' | 'tabs'>): SummaryRangeOption[] {
  const frames = projectFrames(project);
  if (frames.length === 0) return [{ key: 'all', label: '全期間' }];
  const out: SummaryRangeOption[] = [{ key: 'all', label: '全期間' }];
  frames.forEach(f => {
    if (tabsOfFrame(project, f.id).length > 0) out.push({ key: `frame:${f.id}`, label: f.name });
  });
  if (tabsOfFrame(project, null).length > 0) out.push({ key: 'frame:none', label: '枠に入っていないタブ' });
  return out;
}

/** 範囲の調査日 (枠ならその枠のタブが使う日・時限だけ) */
export function surveyDaysForRange(project: Pick<Project, 'dates' | 'periods' | 'tabs' | 'frames'>, rangeKey: string): SurveyDay[] {
  if (!rangeKey || rangeKey === 'all') return computeSurveyDays(project);
  const frameId = rangeKey === 'frame:none' ? null : Number(rangeKey.slice('frame:'.length));
  if (frameId != null && !Number.isFinite(frameId)) return computeSurveyDays(project);
  return computeSurveyDays({ dates: project.dates, periods: project.periods, tabs: tabsOfFrame(project, frameId) });
}

/** 印刷 1 枚に並べる列の数の目安 (A4 横で「○ 3B」が読める幅) */
export const PRINT_MAX_COLUMNS = 30;

/**
 * 印刷のページ割り。週 (月〜土、調査票と同じ buildSurveyLayout の週) を単位に、
 * 列の数が maxColumns を超えない範囲で続けて並べる (1 枚に収まれば改ページしない)。
 * 1 週だけで超えるときはその週を 1 枚に。週に置けない日 (読めないラベル) は最後に
 */
export function paginateSummaryDays(
  days: readonly SummaryDay[],
  { baseYmd, maxColumns = PRINT_MAX_COLUMNS }: { baseYmd: string; maxColumns?: number },
): SummaryDay[][] {
  const byLabel = new Map(days.map(d => [d.date.label, d]));
  const surveyDays: SurveyDay[] = days.map(d => ({ date: d.date, periods: d.columns.map(c => c.period), tabNames: [] }));
  const layout = buildSurveyLayout(surveyDays, { baseYmd });
  const weeks: SummaryDay[][] = layout.weeks
    .map(w => w.days.map(ld => (ld.survey ? byLabel.get(ld.survey.date.label) : undefined)).filter((d): d is SummaryDay => !!d))
    .filter(w => w.length > 0);
  const unplaced = layout.unplaced.map(sd => byLabel.get(sd.date.label)).filter((d): d is SummaryDay => !!d);
  if (unplaced.length > 0) weeks.push(unplaced);
  const pages: SummaryDay[][] = [];
  let current: SummaryDay[] = [];
  let count = 0;
  const width = (w: SummaryDay[]) => w.reduce((n, d) => n + d.columns.length, 0);
  weeks.forEach(w => {
    const n = width(w);
    if (current.length > 0 && count + n > maxColumns) {
      pages.push(current);
      current = [];
      count = 0;
    }
    current = current.concat(w);
    count += n;
  });
  if (current.length > 0) pages.push(current);
  return pages;
}

/** 集計の説明 (表の下に出す) */
export function summaryStatsNote(gapMinutes: number): string {
  return `○の日数 = ○ が 1 つでもある日 / △の日数 = ○ は無く △ がある日 / 出勤日数 = バイト出勤表と同じ数え方 (続いていれば何コマでも 1、${gapMinutes} 分以上あいたら別の出勤)`;
}

// ─── まとめて組む (印刷・Excel の入口) ─────────────────────────

export interface ProjectSummaryOptions {
  /** 範囲 (summaryRangeOptions の key)。Excel は全期間 ('all') */
  rangeKey?: string;
  onlyPartTime: boolean;
  showUnanswered: boolean;
  partTimeNames?: readonly string[] | null;
  retiredNames?: readonly string[] | null;
  gapMinutes?: number;
}

/**
 * project から出勤可能まとめを組む。回答済みかは全期間の調査で決める (画面の
 * answeredTeacherNames と同じ。枠で絞っても「未回答」の扱いを変えない)
 */
export function buildProjectAvailabilitySummary(
  project: Pick<Project, 'teachers' | 'subjects' | 'tabs' | 'dates' | 'periods' | 'frames'>,
  opts: ProjectSummaryOptions,
): { summary: AvailabilitySummary; selection: SummaryTeacherSelection } {
  const allDays = computeSurveyDays(project);
  const answeredNames = answeredTeacherNames(project.teachers, allDays);
  const assigned = collectAssignedLessons(project);
  const selection = selectSummaryTeachers({
    teachers: project.teachers || [],
    subjects: project.subjects,
    retiredNames: opts.retiredNames,
    partTimeNames: opts.partTimeNames,
    onlyPartTime: opts.onlyPartTime,
    showUnanswered: opts.showUnanswered,
    answeredNames,
    assigned,
  });
  const rangeKey = opts.rangeKey || 'all';
  const days = buildSummaryDays(rangeKey === 'all' ? allDays : surveyDaysForRange(project, rangeKey));
  const summary = buildAvailabilitySummary({ days, selection, answeredNames, assigned, gapMinutes: opts.gapMinutes });
  return { summary, selection };
}

/**
 * バイト出勤表の「空き時間」(この端末で選んでいる値。既定 60 分)。出勤日数の
 * 数え方をバイト出勤表とそろえるために読む (書き換えはしない)
 */
export function readAttendanceGapMinutes(storage: Pick<Storage, 'getItem'> | null | undefined = typeof localStorage === 'undefined' ? null : localStorage): number {
  try {
    const raw = storage?.getItem(LS.partTimeAttendanceGapMinutes);
    return raw == null ? DEFAULT_GAP_MINUTES : sanitizeGapMinutes(JSON.parse(raw));
  } catch {
    return DEFAULT_GAP_MINUTES;
  }
}
