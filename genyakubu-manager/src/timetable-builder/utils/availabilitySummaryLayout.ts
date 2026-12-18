// 出勤可能まとめの紙面の並べ方 (2026-12-18、B4 縦に作り直し)。
//
// 以前は「縦 = 講師、横 = 日付 × 時限」で 30 列ごとに横向き 1 枚だった (バイト 9 人だと紙の
// 上だけを使い、時限の列が細い)。紙面は縦横を入れ替える:
//
//   - 行 = 日付 × 時限 (日付の古い順。枠 = 冬期講習・直前ポイント・弱点補強 をまたいで混ぜる)、
//     列 = 講師 (画面の一覧と同じ並び・絞り込み)、右端に空き○
//   - 月〜土の週 (buildSurveyLayout の週。調査票・入力画面と同じ) ごとにまとめ、週の最後に
//     週の計 (講師ごとのコマ数 / 出勤日数 = SummaryRow.dayStats を足すだけ)
//   - 時限の書き方: 1 つの枠の時限に同じ短い名前 (「1限」) が 2 つ以上あれば、その枠の時限は
//     時間帯 (groupPeriodsIntoBands) で「昼1」「夜1」にする (冬期講習の昼と夜)。ほかは「1限」。
//     その日に夜しか無い日も、同じ枠なら「夜1」(紙の上で昼の 1 限と取り違えない)。
//     枠の無い project・枠に入っていないタブの日は、その日の時限の中で同じ判定をする
//     (季節の全部の時限を 1 まとめにすると、午前の土曜と昼の講習が 1 つの時間帯につながる)
//
// 表の中身 (○△×・入っている授業・集計) は utils/availabilitySummary が決める。ここは
// 並べ方だけで、紙面用に別の計算を書き起こさない。
import { buildSurveyLayout, groupPeriodsIntoBands, periodShortLabel } from './availability';
import type { SurveyDay } from './availability';
import { formatHHmm, getPeriodTimeRange } from './timeRange';
import { activePeriodsForTab } from './scheduleKey';
import { frameIdsUsingDate, projectFrames, tabsOfFrame } from './frames';
import { buildProjectAvailabilitySummary } from './availabilitySummary';
import type {
  AvailabilitySummary,
  ProjectSummaryOptions,
  SummaryColumn,
  SummaryDay,
  SummaryDayStats,
  SummaryRangeOption,
  SummaryRow,
} from './availabilitySummary';
import { projectBaseYmd } from './courseDates';
import type { Entity, Project } from '../types';

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

type LayoutProject = Pick<Project, 'frames' | 'tabs' | 'dates' | 'periods' | 'publishState'>;

// ─── 時限の書き方 ─────────────────────────────────────────

/** 時間帯の呼び方 (まとまりの最初の時限の開始時刻で決める) */
export function bandPrefix(startMin: number | null | undefined): string {
  if (startMin == null) return '';
  if (startMin < 12 * 60) return '午前';
  if (startMin < 17 * 60) return '昼';
  return '夜';
}

export interface PeriodRowLabel {
  /** 「昼1」「1限」 */
  label: string;
  /** 「13:00」「9:00」。時刻の読めない時限は '' */
  time: string;
  /** 時間帯 (「昼」「夜」)。時間帯で書き分けない時限は '' */
  band: string;
}

/** 開始時刻「9:00」「13:00」(時限のラベルから読む。読めなければ '') */
export function periodStartText(period: Entity): string {
  const range = getPeriodTimeRange(period);
  const hhmm = range ? formatHHmm(range.startMin) : null;
  return hhmm ? hhmm.replace(/^0(\d)/, '$1') : '';
}

/**
 * ひとまとまりの時限 (1 つの枠のタブが使う時限) の書き方。短い名前が重ならなければ「1限」の
 * まま。重なれば時間帯ごとに「昼1」「夜1」(「N限」の N を使う。それ以外の名前はそのまま)
 */
export function labelPeriodGroup(periods: readonly Entity[]): Map<number, PeriodRowLabel> {
  const out = new Map<number, PeriodRowLabel>();
  const shorts = new Map<number, string>();
  const seen = new Map<string, number>();
  periods.forEach(p => {
    const short = periodShortLabel(p);
    shorts.set(p.id, short);
    seen.set(short, (seen.get(short) || 0) + 1);
  });
  const ambiguous = [...seen.values()].some(n => n > 1);
  if (!ambiguous) {
    periods.forEach(p => out.set(p.id, { label: shorts.get(p.id) || p.label, time: periodStartText(p), band: '' }));
    return out;
  }
  groupPeriodsIntoBands([...periods]).forEach(band => {
    const prefix = bandPrefix(getPeriodTimeRange(band[0])?.startMin);
    band.forEach((p, i) => {
      const short = shorts.get(p.id) || p.label;
      const num = short.match(/^(\d+)\s*時?限$/)?.[1];
      // 「N限」は「昼N」、時刻だけの名前は時間帯の中の順番、ほかの名前 (「補習」) はそのまま
      const label = !prefix ? short : num ? `${prefix}${num}` : /^\d{1,2}[:：]\d{2}$/.test(short) ? `${prefix}${i + 1}` : short;
      out.set(p.id, { label, time: periodStartText(p), band: prefix });
    });
  });
  return out;
}

/**
 * 枠ごとに、その枠のタブが使う時限の書き方。枠をまたいで同じ時限 (同じ id) があれば、
 * それぞれの枠の書き方を持つ。枠に入っていないタブの時限は持たない (日ごとに決める)
 */
export function periodLabelsByFrame(project: LayoutProject): Map<number, Map<number, PeriodRowLabel>> {
  const out = new Map<number, Map<number, PeriodRowLabel>>();
  projectFrames(project).map(f => f.id).forEach(id => {
    const ids = new Set<number>();
    tabsOfFrame(project, id).forEach(t => activePeriodsForTab(project.periods, t).forEach(p => ids.add(p.id)));
    if (ids.size === 0) return;
    out.set(id, labelPeriodGroup((project.periods || []).filter(p => ids.has(p.id))));
  });
  return out;
}

// ─── 枠のタグ ────────────────────────────────────────────

export interface SummaryFrameTag {
  id: number;
  /** 「直前ポイント」(枠の名前の末尾の「演習」を落とす) */
  name: string;
  /** 色の番号 (枠の並び順) */
  tone: number;
}

/** 「直前ポイント演習」→「直前ポイント」。落とすと空になる名前はそのまま */
export function frameShortName(name: string): string {
  const s = String(name || '').trim();
  return s.replace(/\s*演習$/, '') || s;
}

// ─── 週・日・時間の行 ──────────────────────────────────────

export interface SummaryPeriodRow {
  column: SummaryColumn;
  label: string;
  time: string;
  /** その日の中で時間帯が変わる最初の行 (昼 → 夜)。紙面ではこの行の上を点線に */
  bandStart: boolean;
}

export interface SummaryPrintDay {
  day: SummaryDay;
  /** 「1/14」(週に置けない日は日付のラベル) */
  dateText: string;
  /** 「木」(週に置けない日は '') */
  weekdayText: string;
  /** 0 = 日 .. 6 = 土。週に置けない日は null */
  weekday: number | null;
  frames: SummaryFrameTag[];
  rows: SummaryPeriodRow[];
}

export interface SummaryPrintWeek {
  key: string;
  /** 「1/11（月）〜 1/16（土）の週」 */
  label: string;
  days: SummaryPrintDay[];
}

function ymdText(ymd: string): { md: string; weekday: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { md: `${m}/${d}`, weekday: new Date(y, m - 1, d, 12).getDay() };
}

/**
 * 紙面の週 (月〜土。日曜に授業があれば日曜まで)。週は buildSurveyLayout と同じ (調査票・入力画面と
 * 同じ区切り)、週の中は日付順。週に置けない日 (読めないラベル) は最後に「日付の読めない日」
 * として並べる (黙って落とさない)。rangeFrameId を渡すとタグはその枠だけ
 */
export function buildSummaryPrintWeeks(
  days: readonly SummaryDay[],
  project: LayoutProject,
  { baseYmd, rangeFrameId }: { baseYmd: string; rangeFrameId?: number | null },
): SummaryPrintWeek[] {
  const byLabel = new Map(days.map(d => [d.date.label, d] as const));
  const surveyDays: SurveyDay[] = days.map(d => ({ date: d.date, periods: d.columns.map(c => c.period), tabNames: [] }));
  const layout = buildSurveyLayout(surveyDays, { baseYmd });
  const frames = projectFrames(project);
  const toneOf = new Map(frames.map((f, i) => [f.id, i] as const));
  const labelsByFrame = periodLabelsByFrame(project);

  const printDay = (day: SummaryDay, dateText: string, weekday: number | null): SummaryPrintDay => {
    // その日を使う枠 (範囲が枠なら、その枠だけ)
    const dayFrames = frameIdsUsingDate(project, day.date.label)
      .filter(id => rangeFrameId === undefined || id === rangeFrameId)
      .filter((id): id is number => id != null);
    const tags: SummaryFrameTag[] = dayFrames
      .map(id => frames.find(f => f.id === id))
      .filter((f): f is NonNullable<typeof f> => !!f)
      .map(f => ({ id: f.id, name: frameShortName(f.name), tone: toneOf.get(f.id) ?? 0 }));
    // 時限の書き方はその日を使う枠のもの。枠に無い時限はその日の時限の中で決める
    let dayLabels: Map<number, PeriodRowLabel> | null = null;
    const labelOf = (period: Entity): PeriodRowLabel => {
      const found = dayFrames.map(id => labelsByFrame.get(id)?.get(period.id)).find(Boolean);
      if (found) return found;
      dayLabels ??= labelPeriodGroup(day.columns.map(c => c.period));
      return dayLabels.get(period.id) || { label: periodShortLabel(period), time: periodStartText(period), band: '' };
    };
    let prevBand = '';
    const rows = day.columns.map((column, i) => {
      const lab = labelOf(column.period);
      const bandStart = i > 0 && lab.band !== '' && prevBand !== '' && lab.band !== prevBand;
      prevBand = lab.band;
      return { column, label: lab.label, time: lab.time, bandStart };
    });
    return { day, dateText, weekdayText: weekday == null ? '' : WEEKDAY_JA[weekday], weekday, frames: tags, rows };
  };

  const weeks: SummaryPrintWeek[] = layout.weeks
    .map(w => {
      const placed = w.days
        .filter(ld => ld.survey && byLabel.has(ld.survey.date.label))
        .map(ld => printDay(byLabel.get(ld.survey!.date.label)!, `${ld.month}/${ld.day}`, ld.weekday));
      const first = ymdText(w.days[0].ymd);
      const last = ymdText(w.days[w.days.length - 1].ymd);
      const label = `${first.md}（${WEEKDAY_JA[first.weekday]}）〜 ${last.md}（${WEEKDAY_JA[last.weekday]}）の週`;
      return { key: w.mondayYmd, label, days: placed };
    })
    .filter(w => w.days.length > 0);
  const unplaced = layout.unplaced
    .map(sd => byLabel.get(sd.date.label))
    .filter((d): d is SummaryDay => !!d)
    .map(d => printDay(d, d.date.label, null));
  if (unplaced.length > 0) weeks.push({ key: 'unplaced', label: '日付の読めない日', days: unplaced });
  return weeks;
}

/** 週の計: 講師ごとの入れたコマ数・出勤日数 (日ごとの集計を足すだけ) */
export function weekTotals(row: SummaryRow, week: Pick<SummaryPrintWeek, 'days'>): SummaryDayStats {
  return week.days.reduce<SummaryDayStats>((acc, d) => {
    const s = row.dayStats.get(d.day.date.label);
    return s ? { koma: acc.koma + s.koma, attendanceDays: acc.attendanceDays + s.attendanceDays } : acc;
  }, { koma: 0, attendanceDays: 0 });
}

// ─── 講師の列が多いとき ────────────────────────────────────

/** B4 縦で講師名とマスが読める列の数の目安 */
export const PRINT_MAX_TEACHERS = 12;

export interface SummaryTeacherSheet {
  /** 教科のまとまりの名前 (1 枚に全員が入るときは '') */
  label: string;
  rows: SummaryRow[];
}

/**
 * 講師の列が maxTeachers を超えるときは、教科のまとまり (画面の一覧と同じ) の切れ目で紙を分ける
 * (縦は B4 縦のまま、日付 × 時限を繰り返す)。まとまりは前から詰め、1 つで超えるまとまりは
 * maxTeachers 人ずつに分ける
 */
export function splitTeacherSheets(
  groups: AvailabilitySummary['groups'],
  maxTeachers = PRINT_MAX_TEACHERS,
): SummaryTeacherSheet[] {
  const nonEmpty = groups.filter(g => g.rows.length > 0);
  const total = nonEmpty.reduce((n, g) => n + g.rows.length, 0);
  if (total <= maxTeachers) return total === 0 ? [] : [{ label: '', rows: nonEmpty.flatMap(g => g.rows) }];
  const pieces: Array<{ label: string; rows: SummaryRow[] }> = [];
  nonEmpty.forEach(g => {
    const n = Math.ceil(g.rows.length / maxTeachers);
    for (let i = 0; i < n; i++) {
      pieces.push({ label: n > 1 ? `${g.label}（${i + 1}/${n}）` : g.label, rows: g.rows.slice(i * maxTeachers, (i + 1) * maxTeachers) });
    }
  });
  const sheets: SummaryTeacherSheet[] = [];
  let labels: string[] = [];
  let rows: SummaryRow[] = [];
  for (const p of pieces) {
    if (rows.length > 0 && rows.length + p.rows.length > maxTeachers) {
      sheets.push({ label: labels.join('・'), rows });
      labels = [];
      rows = [];
    }
    labels.push(p.label);
    rows = rows.concat(p.rows);
  }
  if (rows.length > 0) sheets.push({ label: labels.join('・'), rows });
  return sheets;
}

/** 範囲の日付の表示「12/25〜3/6」(週に置いた日の最初と最後) */
export function printWeeksRangeText(weeks: readonly SummaryPrintWeek[]): string {
  const days = weeks.flatMap(w => w.days);
  if (days.length === 0) return '';
  const first = days[0].dateText;
  const last = days[days.length - 1].dateText;
  return first === last ? first : `${first}〜${last}`;
}

/** 紙面に出てくる枠の名前 (枠の並び順、重なりなし) */
export function printWeeksFrameNames(weeks: readonly SummaryPrintWeek[]): string[] {
  const byId = new Map<number, SummaryFrameTag>();
  weeks.forEach(w => w.days.forEach(d => d.frames.forEach(f => byId.set(f.id, f))));
  return [...byId.values()].sort((a, b) => a.tone - b.tone).map(f => f.name);
}

/** 集計の説明 (紙面の最後の表の下) */
export function summaryPrintStatsNote(gapMinutes: number): string {
  return `○の日数＝○が 1 つでもある日 ／ 出勤日数＝バイト出勤表と同じ数え方（続いていれば何コマでも 1 日、${gapMinutes} 分以上あいたら別の出勤）`;
}

/** 科目の略「数学」→「数」(2 文字の科目は頭の 1 文字、ほかはそのまま) */
export function subjectShort(subject: string): string {
  const s = String(subject || '').trim();
  return s.length === 2 ? s[0] : s;
}

// ─── 紙面の中身をまとめて組む (🖨 印刷の入口) ─────────────────────

type PrintJobProject = Pick<
  Project,
  'name' | 'teachers' | 'subjects' | 'tabs' | 'dates' | 'periods' | 'frames' | 'updatedAt' | 'publishState' | 'subjectColors'
>;

function todayYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface AvailabilitySummaryPrintJob {
  summary: AvailabilitySummary;
  weeks: SummaryPrintWeek[];
  sheets: SummaryTeacherSheet[];
  /** 「2026 冬期講習 中123 出勤可能まとめ（バイト 9名）」(間は全角の空白) */
  title: string;
  /** 「12/25〜3/6（冬期講習・直前ポイント・弱点補強） 2026/12/18 時点」(間は全角の空白) */
  meta: string;
  subjectColors: Project['subjectColors'];
}

function stampText(d: Date): string {
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} 時点`;
}

/**
 * 紙面の中身を組む (🖨 印刷の入口)。表は buildProjectAvailabilitySummary、並べ方は上の関数。
 * 範囲 (全期間 / 枠) は画面の「印刷する範囲」。講師・日が無ければ null
 */
export function buildAvailabilitySummaryPrintJob(
  project: PrintJobProject,
  opts: ProjectSummaryOptions & { range: SummaryRangeOption; today?: Date },
): AvailabilitySummaryPrintJob | null {
  const { range, today = new Date(), ...summaryOpts } = opts;
  const { summary, selection } = buildProjectAvailabilitySummary(project, { ...summaryOpts, rangeKey: range.key });
  if (summary.rows.length === 0 || summary.columns.length === 0) return null;
  const todayText = todayYmd(today);
  const baseYmd = projectBaseYmd(project, todayText) || todayText;
  const rangeFrameId = range.key === 'all'
    ? undefined
    : range.key === 'frame:none' ? null : Number(range.key.slice('frame:'.length));
  const weeks = buildSummaryPrintWeeks(summary.days, project, { baseYmd, rangeFrameId });
  const frameNames = printWeeksFrameNames(weeks);
  const rangeLabel = range.key === 'all' ? '' : `（${range.label}）`;
  const scope = selection.partTimeOnly ? 'バイト' : '全講師';
  return {
    summary,
    weeks,
    sheets: splitTeacherSheets(summary.groups),
    title: `${project.name || '講習'}${rangeLabel}\u3000出勤可能まとめ（${scope} ${summary.rows.length}名）`,
    meta: [
      `${printWeeksRangeText(weeks)}${frameNames.length > 0 ? `（${frameNames.join('・')}）` : ''}`,
      stampText(today),
    ].join('\u3000'),
    subjectColors: project.subjectColors,
  };
}

