// 出勤可能調査の「曜日 × 時限でまとめて付ける」(2026-12-03)。
// 「木曜の 1 限だけ ○、ほかは ×」のような回答を 1 回で入れる (AvailabilityPanel)。
// 曜日は日付ラベル「1/14(木)」の括弧の中から読む。曜日の読めない日付は、曜日を
// 選んだときは対象にしない (選ばなければ全部の日)
import type { AvailabilityMark } from '../types';
import type { AvailabilityCell } from './availabilityShape';

const WEEKDAY_ORDER = ['月', '火', '水', '木', '金', '土', '日'];

/** 日付ラベルの曜日 (「1/14(木)」「1/14（木）」→ "木")。読めなければ null */
export function weekdayOfDateLabel(label: string): string | null {
  const m = String(label || '').match(/[（(]\s*([月火水木金土日])/);
  return m ? m[1] : null;
}

/** 調査の対象マスに出てくる曜日 (月 → 日の順) */
export function surveyWeekdays(cells: readonly AvailabilityCell[]): string[] {
  const set = new Set<string>();
  for (const c of cells) {
    const w = weekdayOfDateLabel(c.date);
    if (w) set.add(w);
  }
  return WEEKDAY_ORDER.filter(w => set.has(w));
}

/** 調査の対象マスに出てくる時限 (最初に出てきた順) */
export function surveyPeriods(cells: readonly AvailabilityCell[]): string[] {
  const out: string[] = [];
  for (const c of cells) if (!out.includes(c.period)) out.push(c.period);
  return out;
}

export type BulkRest = 'keep' | 'blankNg' | 'allNg';

export interface BulkFillOptions {
  /** 空 = すべての曜日 */
  weekdays: readonly string[];
  /** 空 = すべての時限 */
  periods: readonly string[];
  mark: AvailabilityMark;
  /** 選んだ曜日・時限以外: そのまま / 未記入だけ × / 全部 × */
  rest: BulkRest;
}

/**
 * まとめて付けるときの書き込み (記号ごとのマスの並び)。markOf は今の記号 (未記入は null)。
 * 書き込みの要らないマス (同じ記号) は入れない
 */
export function planBulkFill(
  cells: readonly AvailabilityCell[],
  opts: BulkFillOptions,
  markOf: (cell: AvailabilityCell) => AvailabilityMark | null,
): Array<{ mark: AvailabilityMark; cells: AvailabilityCell[] }> {
  const wd = new Set(opts.weekdays);
  const pd = new Set(opts.periods);
  const target: AvailabilityCell[] = [];
  const rest: AvailabilityCell[] = [];
  for (const c of cells) {
    const w = weekdayOfDateLabel(c.date);
    const inWeekday = wd.size === 0 || (w != null && wd.has(w));
    const inPeriod = pd.size === 0 || pd.has(c.period);
    const cur = markOf(c);
    if (inWeekday && inPeriod) {
      if (cur !== opts.mark) target.push(c);
    } else if (opts.rest === 'allNg' ? cur !== 'ng' : opts.rest === 'blankNg' ? cur == null : false) {
      rest.push(c);
    }
  }
  const out: Array<{ mark: AvailabilityMark; cells: AvailabilityCell[] }> = [];
  if (target.length) out.push({ mark: opts.mark, cells: target });
  if (rest.length) out.push({ mark: 'ng', cells: rest });
  return out;
}
