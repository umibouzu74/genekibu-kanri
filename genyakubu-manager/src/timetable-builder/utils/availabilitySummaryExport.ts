// 出勤可能まとめの Excel (2026-12-01。2026-12-18 に紙面と同じ B4 縦の並びへ作り直し)。
//
// 中身は 🖨 印刷と同じ buildAvailabilitySummaryPrintJob (utils/availabilitySummaryLayout) を
// そのまま書く。Excel 用に別の計算・並べ方を書き起こさない:
//
//   - 行 = 日付 × 時限 (日付の古い順、月〜土の週ごと。週の頭に濃い帯、最後に週の計)、
//     列 = 講師 (画面の一覧と同じ並び・絞り込み) + 右端に空き○ (0 は赤)
//   - 日付のセルは縦に結合して「1/14」「（木）」+ 枠の名前 (枠の色の字)。土曜は青、日の最初の行の
//     上に太線、昼と夜の間は点線。時間は「昼1 13:00」「1限 18:00」(紙面と同じ書き方)
//   - マス: 入っている = 「3S 数」太字 + 黒の枠 + 科目の色、○ = 緑、△ = 橙、× = 字なしの灰色、
//     未記入 = 小さい「？」、△・×・未記入なのに入っている = 赤の太枠 + 頭に「△」「×」「未」+ メモ
//   - 下に期間全体の集計と調査票の備考 (○の日数・入れたコマ・出勤日数は数値 + 表示形式)
//   - 講師が 12 人を超えたら紙面と同じく教科のまとまりでシートを分ける (splitTeacherSheets)。
//     集計は各シートの講師の分
//   - 全期間 (範囲の選択は印刷だけ)
//
// 印刷の設定: B4 縦、見出しの行 (4 行目 = 日付・時間・講師名・空き○) を各ページに繰り返し、
// 下にページ番号。**fitToPage にしない** — Excel は fitToPage を有効にすると手動の改ページを
// 無視する (CLAUDE.md の通常時間割作成の Excel と同じ)。講師の列の幅から横 1 ページに収まる
// 固定の倍率を見積もり、週の切れ目で改ページする (1 週が 1 ページに入らないときだけ日の切れ目)。
import ExcelJS from 'exceljs';
import { SUMMARY_ALERT_TEXT } from './availabilitySummary';
import type { ProjectSummaryOptions, SummaryCell, SummaryRow } from './availabilitySummary';
import {
  buildAvailabilitySummaryPrintJob,
  printWeeksRangeText,
  subjectShort,
  summaryPrintStatsNote,
  weekTotals,
} from './availabilitySummaryLayout';
import type {
  AvailabilitySummaryPrintJob,
  SummaryPrintDay,
  SummaryPrintWeek,
  SummaryTeacherSheet,
} from './availabilitySummaryLayout';
import { AVAILABILITY_SUMMARY_FRAME_TONES } from './availabilitySummaryPrintStyle';
import { getSubjectColor } from './constants';
import { buildExcelFilename, downloadWorkbook, hexToArgb } from './excelExport';
import type { Project } from '../types';

const GOTHIC = 'ＭＳ Ｐゴシック';

// 紙面 (availabilitySummaryPrintStyle) と同じ色
export const SUMMARY_EXCEL_COLORS = {
  ink: 'FF1A1A2E',
  band: 'FF2D3142',
  grid: 'FFC8C8C8',
  rule: 'FF888888',
  dash: 'FF777777',
  head: 'FFEEF0F4',
  dateFill: 'FFFAFAFA',
  sumFill: 'FFF3F4F6',
  muted: 'FF555555',
  okFont: 'FF2A7A4A',
  okFill: 'FFF1FAF1',
  maybeFont: 'FFC2410C',
  maybeFill: 'FFFFF7E0',
  ngFill: 'FFE6E6E6',
  blankFont: 'FF999999',
  alert: 'FFC03030',
  sat: 'FF1D4ED8',
  sun: 'FFC03030',
  white: 'FFFFFFFF',
  /** 科目の色が引けないときの入っているマス */
  lessonFill: 'FFDBEAFE',
} as const;
const C = SUMMARY_EXCEL_COLORS;

const ALERT_MARK: Record<'ng' | 'maybe' | 'blank', string> = { ng: '×', maybe: '△', blank: '未' };

// ─── 用紙と倍率 ────────────────────────────────────────────

/** B4 (JIS 257 × 364 mm) の寸法 (インチ) */
const B4_PORTRAIT_IN = { width: 257 / 25.4, height: 364 / 25.4 };
const MARGINS_IN = { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 };
/** exceljs の paperSize (12 = B4 (JIS)) */
const PAPER_SIZE_B4 = 12 as ExcelJS.PaperSize;

const WIDTH_DATE = 9;
const WIDTH_TIME = 10;
const WIDTH_FREE = 6;
const WIDTH_EXTRA = 12;
/** 集計の表の数の列 (○の日数・入れたコマ・出勤日数) に要る幅 */
const WIDTH_STAT_MIN = 9;
const TEACHER_WIDTH_MIN = 7;
const TEACHER_WIDTH_MAX = 13;
/** 集計の表に要る列 (講師 2 列 + 数 3 列 + 備考 3 列) */
const STATS_MIN_COLS = 8;

const HEIGHT = {
  title: 24,
  meta: 15,
  legend: 28,
  head: 20,
  headUnanswered: 30,
  band: 18,
  period: 18,
  lessonLine: 12,
  weekSum: 26,
  spacer: 8,
  statsRow: 18,
  statsRowUnanswered: 26,
  memoLine: 12,
  note: 28,
} as const;

/** 列の幅 (文字数) → 画面の px (Excel の既定のフォントで 1 文字 7px + 余白 5px) */
const colPx = (width: number) => width * 7 + 5;

/**
 * 講師の列の幅: B4 縦の横幅を講師で分ける (紙面と同じく講師が少なければ広く)。
 * 0.95 は倍率の見積もりと同じ安全のぶん
 */
export function summaryTeacherColumnWidth(teacherCount: number): number {
  const availPx = (B4_PORTRAIT_IN.width - MARGINS_IN.left - MARGINS_IN.right) * 96 * 0.95;
  const fixedPx = colPx(WIDTH_DATE) + colPx(WIDTH_TIME) + colPx(WIDTH_FREE);
  const per = (availPx - fixedPx) / Math.max(1, teacherCount);
  const width = Math.floor(((per - 5) / 7) * 2) / 2;
  return Math.max(TEACHER_WIDTH_MIN, Math.min(TEACHER_WIDTH_MAX, width));
}

/** 横 1 ページに収まる倍率 (%)。fitToPage を使わないので見積もる */
export function estimateSummaryScale(colWidths: readonly number[]): number {
  const availWidth = B4_PORTRAIT_IN.width - MARGINS_IN.left - MARGINS_IN.right;
  const neededWidth = colWidths.reduce((n, w) => n + colPx(w), 0) / 96;
  if (neededWidth <= 0) return 100;
  const scale = Math.floor(Math.min(1, availWidth / neededWidth) * 0.95 * 100);
  return Math.max(10, Math.min(100, scale));
}

// ─── 改ページ ─────────────────────────────────────────────

export interface SummaryRowBlock {
  start: number;
  end: number;
  /** ブロックが 1 ページに入らないときに切ってよい所 (日の切れ目)。start〜end を隙間なく覆う */
  parts?: Array<{ start: number; end: number }>;
}

/**
 * まとまり (週) が途中で割れないように、入りきらないまとまりの前で改ページする行を決める。
 * 1 ページに入らない週は日の切れ目で切る (1 日も入らなければ Excel に任せる)。2 ページ目からは
 * 見出しの行 (印刷タイトル) が上に付くので、その高さを引いて詰める。改ページする行
 * (その行の後で改ページ) を返す
 */
export function planSummaryPageBreaks(
  heightOf: (row: number) => number,
  blocks: readonly SummaryRowBlock[],
  { pageHeightPt, titleHeightPt }: { pageHeightPt: number; titleHeightPt: number },
): number[] {
  const sum = (from: number, to: number) => {
    let n = 0;
    for (let r = from; r <= to; r++) n += heightOf(r);
    return n;
  };
  const breaks: number[] = [];
  let used = blocks.length > 0 ? sum(1, blocks[0].start - 1) : 0;
  let placed = false;
  const place = (start: number, end: number) => {
    const h = sum(start, end);
    if (placed && used + h > pageHeightPt) {
      breaks.push(start - 1);
      used = titleHeightPt;
    }
    used += h;
    placed = true;
  };
  blocks.forEach(b => {
    const h = sum(b.start, b.end);
    const fitsHere = used + h <= pageHeightPt;
    const fitsFresh = titleHeightPt + h <= pageHeightPt;
    if (fitsHere || fitsFresh || !b.parts || b.parts.length === 0) place(b.start, b.end);
    else b.parts.forEach(p => place(p.start, p.end));
  });
  return breaks;
}

// ─── セルの書き方 ──────────────────────────────────────────

type Font = Partial<ExcelJS.Font>;
type Side = 'top' | 'bottom' | 'left' | 'right';

function fill(argb: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function font(extra: Font = {}): Font {
  return { name: GOTHIC, size: 9, color: { argb: C.ink }, ...extra };
}

const line = (style: ExcelJS.BorderStyle, argb: string): ExcelJS.Border => ({ style, color: { argb } });
const GRID = line('thin', C.grid);
const RULE = line('medium', C.rule);
const DAY_RULE = line('medium', C.band);
const BAND_DASH = line('dashed', C.dash);
const LESSON_BOX = line('medium', C.ink);
const ALERT_BOX = line('thick', C.alert);

function box(b: ExcelJS.Border): Partial<ExcelJS.Borders> {
  return { top: b, bottom: b, left: b, right: b };
}

/** 線の強さ (入っているマスの枠を細い線で上書きしないように) */
function strength(b: Partial<ExcelJS.Border> | undefined): number {
  switch (b?.style) {
    case undefined: return 0;
    case 'thick': return 3;
    case 'medium': return 2;
    default: return 1;
  }
}

function replaceSide(cell: ExcelJS.Cell, side: Side, b: ExcelJS.Border) {
  const current = cell.border?.[side];
  // 細い線 (罫線・点線) は上書きする。太い線は、より太い線でだけ上書きする
  if (strength(current) <= 1 || strength(b) > strength(current)) cell.border = { ...(cell.border || {}), [side]: b };
}

const OPPOSITE: Record<Side, { dr: number; dc: number; side: Side }> = {
  top: { dr: -1, dc: 0, side: 'bottom' },
  bottom: { dr: 1, dc: 0, side: 'top' },
  left: { dr: 0, dc: -1, side: 'right' },
  right: { dr: 0, dc: 1, side: 'left' },
};

/** セルの一辺の線 (隣のセルの向かいの辺もそろえる。隣が罫線の無いセルなら触らない) */
function setEdge(ws: ExcelJS.Worksheet, r: number, c: number, side: Side, b: ExcelJS.Border) {
  replaceSide(ws.getCell(r, c), side, b);
  const o = OPPOSITE[side];
  if (r + o.dr < 1 || c + o.dc < 1) return;
  const other = ws.getCell(r + o.dr, c + o.dc);
  if (other.border && Object.keys(other.border).length > 0) replaceSide(other, o.side, b);
}

function lessonLines(cell: SummaryCell): string[] {
  return cell.lessons.map(l => [l.classLabels.join('・'), subjectShort(l.subject)].filter(Boolean).join(' '));
}

/** 講師 × 時間のマス (紙面の SlotCell と同じ見せ方) */
function writeSlotCell(ws: ExcelJS.Worksheet, r: number, c: number, cell: SummaryCell | undefined, subjectColors: Project['subjectColors']) {
  const target = ws.getCell(r, c);
  target.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  target.border = box(GRID);
  if (cell && cell.lessons.length > 0) {
    const text = lessonLines(cell).join('\n');
    const hex = getSubjectColor(cell.lessons[0].subject, subjectColors);
    target.fill = fill(hex && /^#[0-9a-f]{6}$/i.test(hex) ? hexToArgb(hex) : C.lessonFill);
    if (cell.alert) {
      target.value = {
        richText: [
          { text: `${ALERT_MARK[cell.alert]} `, font: font({ size: 8, bold: true, color: { argb: C.alert } }) },
          { text, font: font({ size: 10, bold: true, color: { argb: C.alert } }) },
        ],
      };
      target.border = box(ALERT_BOX);
      target.note = SUMMARY_ALERT_TEXT[cell.alert];
    } else {
      target.value = text;
      target.font = font({ size: 10, bold: true });
      target.border = box(LESSON_BOX);
    }
    return;
  }
  switch (cell?.mark) {
    case 'ok':
      target.value = '○';
      target.font = font({ size: 10, color: { argb: C.okFont } });
      target.fill = fill(C.okFill);
      return;
    case 'maybe':
      target.value = '△';
      target.font = font({ size: 10, bold: true, color: { argb: C.maybeFont } });
      target.fill = fill(C.maybeFill);
      return;
    case 'ng':
      target.fill = fill(C.ngFill);
      return;
    default:
      target.value = '？';
      target.font = font({ size: 7.5, color: { argb: C.blankFont } });
  }
}

function headCell(ws: ExcelJS.Worksheet, r: number, c: number, value: ExcelJS.CellValue, size = 9) {
  const cell = ws.getCell(r, c);
  cell.value = value;
  cell.font = font({ size, bold: true });
  cell.fill = fill(C.head);
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = { ...box(GRID), bottom: line('medium', C.band) };
}

/** 名前 (未回答なら下に小さく「未回答」) */
function nameValue(row: SummaryRow): ExcelJS.CellValue {
  if (row.answered) return row.teacher.name;
  return {
    richText: [
      { text: row.teacher.name, font: font({ size: 10, bold: true }) },
      { text: '\n未回答', font: font({ size: 7, color: { argb: C.muted } }) },
    ],
  };
}

function bandRow(ws: ExcelJS.Worksheet, r: number, lastCol: number, text: string) {
  ws.mergeCells(r, 1, r, lastCol);
  const cell = ws.getCell(r, 1);
  cell.value = text;
  cell.font = font({ size: 10, bold: true, color: { argb: C.white } });
  cell.fill = fill(C.band);
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(r).height = HEIGHT.band;
}

function legendRichText(): ExcelJS.RichText[] {
  return [
    { text: '3S 数', font: font({ bold: true }) },
    { text: ' = 入っている授業（クラス・教科、黒の枠）\u3000', font: font() },
    { text: '○', font: font({ color: { argb: C.okFont } }) },
    { text: ' 入れる・空き\u3000', font: font() },
    { text: '△', font: font({ bold: true, color: { argb: C.maybeFont } }) },
    { text: ' 相談\u3000灰色 = ×（入れない）\u3000', font: font() },
    { text: '？', font: font({ color: { argb: C.blankFont } }) },
    { text: ' 未記入\u3000', font: font() },
    { text: '赤の太枠', font: font({ bold: true, color: { argb: C.alert } }) },
    {
      text: ` = ${SUMMARY_ALERT_TEXT.maybe}・${SUMMARY_ALERT_TEXT.ng}・${SUMMARY_ALERT_TEXT.blank}（頭に「△」「×」「未」）\u3000右端「空き○」= その時間に ○ でまだ入っていない人数`,
      font: font(),
    },
  ];
}

function dateRichText(day: SummaryPrintDay): ExcelJS.RichText[] {
  const color = day.weekday === 6 ? C.sat : day.weekday === 0 ? C.sun : C.ink;
  const parts: ExcelJS.RichText[] = [{ text: day.dateText, font: font({ size: 12, bold: true, color: { argb: color } }) }];
  if (day.weekdayText) parts.push({ text: `\n（${day.weekdayText}）`, font: font({ size: 9, color: { argb: color } }) });
  day.frames.forEach(f => {
    const tone = AVAILABILITY_SUMMARY_FRAME_TONES[f.tone % AVAILABILITY_SUMMARY_FRAME_TONES.length];
    parts.push({ text: `\n${f.name}`, font: font({ size: 7.5, bold: true, color: { argb: hexToArgb(tone) } }) });
  });
  return parts;
}

// ─── シート ───────────────────────────────────────────────

export interface SummarySheetLayout {
  /** 週ごとの行 (帯の行・日ごとの最初と最後の行・週の計の行) */
  weeks: Array<{ key: string; bandRow: number; days: Array<{ label: string; start: number; end: number }>; sumRow: number }>;
  /** 集計の表の帯の行 */
  statsRow: number;
  /** 右端 (空き○) の列 */
  freeCol: number;
  /** 改ページした行 (その行の後で改ページ) */
  breaks: number[];
  scale: number;
}

function writeDay(ws: ExcelJS.Worksheet, start: number, day: SummaryPrintDay, rows: SummaryRow[], job: AvailabilitySummaryPrintJob, freeCol: number) {
  const end = start + day.rows.length - 1;
  day.rows.forEach((pr, i) => {
    const r = start + i;
    const time = ws.getCell(r, 2);
    time.value = {
      richText: [
        { text: pr.label, font: font({ bold: true }) },
        ...(pr.time ? [{ text: ` ${pr.time}`, font: font({ size: 8, color: { argb: C.muted } }) }] : []),
      ],
    };
    time.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    time.border = box(GRID);
    let lines = 1;
    rows.forEach((row, ti) => {
      const cell = row.cells.get(pr.column.key);
      writeSlotCell(ws, r, 3 + ti, cell, job.subjectColors);
      lines = Math.max(lines, cell?.lessons.length ?? 0);
    });
    const free = job.summary.slotCounts.get(pr.column.key)?.free ?? 0;
    const freeCell = ws.getCell(r, freeCol);
    freeCell.value = free;
    freeCell.font = font({ bold: true, color: { argb: free === 0 ? C.alert : C.okFont } });
    freeCell.alignment = { horizontal: 'center', vertical: 'middle' };
    freeCell.border = box(GRID);
    ws.getRow(r).height = lines > 1 ? Math.max(HEIGHT.period, lines * HEIGHT.lessonLine + 6) : HEIGHT.period;
  });

  // 日付のセル (縦に結合)。中身 (日付・曜日・枠) が入る高さまで行を広げる
  if (end > start) ws.mergeCells(start, 1, end, 1);
  const date = ws.getCell(start, 1);
  date.value = { richText: dateRichText(day) };
  date.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  date.fill = fill(C.dateFill);
  for (let r = start; r <= end; r++) ws.getCell(r, 1).border = box(GRID);
  const needed = 16 + (day.weekdayText ? 12 : 0) + day.frames.length * 11 + 6;
  let total = 0;
  for (let r = start; r <= end; r++) total += ws.getRow(r).height ?? HEIGHT.period;
  if (total < needed) {
    const extra = (needed - total) / day.rows.length;
    for (let r = start; r <= end; r++) ws.getRow(r).height = Math.ceil((ws.getRow(r).height ?? HEIGHT.period) + extra);
  }

  // 罫線: 日付・時間の列の右と空き○の列の左は太め、昼と夜の間は点線、日の最初の行の上は太線
  for (let r = start; r <= end; r++) {
    setEdge(ws, r, 1, 'right', RULE);
    setEdge(ws, r, 2, 'right', RULE);
    setEdge(ws, r, freeCol, 'left', RULE);
  }
  day.rows.forEach((pr, i) => {
    if (!pr.bandStart) return;
    for (let c = 2; c <= freeCol; c++) setEdge(ws, start + i, c, 'top', BAND_DASH);
  });
  for (let c = 1; c <= freeCol; c++) setEdge(ws, start, c, 'top', DAY_RULE);
}

function writeWeekSum(ws: ExcelJS.Worksheet, r: number, week: SummaryPrintWeek, rows: SummaryRow[], freeCol: number) {
  for (let c = 1; c <= freeCol; c++) {
    const cell = ws.getCell(r, c);
    cell.fill = fill(C.sumFill);
    cell.border = box(GRID);
  }
  ws.mergeCells(r, 1, r, 2);
  const label = ws.getCell(r, 1);
  label.value = {
    richText: [
      { text: '週の計', font: font({ bold: true }) },
      { text: '\nコマ／出勤日', font: font({ size: 7, color: { argb: C.muted } }) },
    ],
  };
  label.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  rows.forEach((row, i) => {
    const cell = ws.getCell(r, 3 + i);
    const t = weekTotals(row, week);
    if (t.koma === 0) {
      cell.value = '—';
      cell.font = font({ bold: true, color: { argb: C.alert } });
    } else {
      cell.value = {
        richText: [
          { text: String(t.koma), font: font({ bold: true }) },
          { text: 'コマ／', font: font({ size: 7 }) },
          { text: String(t.attendanceDays), font: font({ bold: true }) },
          { text: '日', font: font({ size: 7 }) },
        ],
      };
    }
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  for (let c = 1; c <= freeCol; c++) setEdge(ws, r, c, 'top', DAY_RULE);
  setEdge(ws, r, 2, 'right', RULE);
  setEdge(ws, r, freeCol, 'left', RULE);
  ws.getRow(r).height = HEIGHT.weekSum;
}

/** 備考の行の高さ (幅に入る文字数で折り返しを見積もる。全角を 2 と数える) */
function memoHeight(memo: string, widthChars: number): number {
  const perLine = Math.max(8, Math.floor(widthChars * 1.15));
  const lines = memo.split('\n').reduce((n, l) => {
    const w = [...l].reduce((a, ch) => a + (/[\x20-\x7e]/.test(ch) ? 1 : 2), 0);
    return n + Math.max(1, Math.ceil(w / perLine));
  }, 0);
  return Math.max(HEIGHT.statsRow, lines * HEIGHT.memoLine + 6);
}

/** 期間全体の集計と調査票の備考。行の位置を返す */
function writeStats(ws: ExcelJS.Worksheet, start: number, job: AvailabilitySummaryPrintJob, rows: SummaryRow[], widths: readonly number[], lastCol: number) {
  let row = start;
  bandRow(ws, row, lastCol, `期間全体の集計（${printWeeksRangeText(job.weeks)}）`);
  row++;
  const headRow = row;
  ['講師', '', '○の日数', '入れたコマ', '出勤日数'].forEach((v, i) => headCell(ws, row, 1 + i, v));
  for (let c = 6; c <= lastCol; c++) headCell(ws, row, c, c === 6 ? '調査票の備考' : '');
  ws.mergeCells(row, 1, row, 2);
  ws.mergeCells(row, 6, row, lastCol);
  ws.getRow(row).height = HEIGHT.statsRow;
  row++;
  const memoOf = new Map(job.summary.memos.map(m => [m.name, m.memo] as const));
  const memoWidth = widths.slice(5, lastCol).reduce((n, w) => n + w, 0);
  const teacherRows: number[] = [];
  rows.forEach(r => {
    teacherRows.push(row);
    for (let c = 1; c <= lastCol; c++) ws.getCell(row, c).border = box(GRID);
    ws.mergeCells(row, 1, row, 2);
    const name = ws.getCell(row, 1);
    name.value = nameValue(r);
    name.font = font({ size: 10, bold: true });
    name.fill = fill(C.dateFill);
    name.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    const stats: Array<[number, string, boolean]> = [
      [r.stats.okDays, '0"日"', false],
      [r.stats.koma, '0"コマ"', true],
      [r.stats.attendanceDays, '0"日"', true],
    ];
    stats.forEach(([v, numFmt, bold], i) => {
      const cell = ws.getCell(row, 3 + i);
      cell.value = v;
      cell.numFmt = numFmt;
      cell.font = font({ size: 10, bold });
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    ws.mergeCells(row, 6, row, lastCol);
    const memo = memoOf.get(r.teacher.name) || '';
    const memoCell = ws.getCell(row, 6);
    memoCell.value = memo || null;
    memoCell.font = font();
    memoCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    ws.getRow(row).height = Math.max(memoHeight(memo, memoWidth), r.answered ? HEIGHT.statsRow : HEIGHT.statsRowUnanswered);
    row++;
  });
  const noteRow = row;
  ws.mergeCells(row, 1, row, lastCol);
  const note = ws.getCell(row, 1);
  note.value = summaryPrintStatsNote(job.summary.gapMinutes);
  note.font = font({ size: 8, color: { argb: C.muted } });
  note.alignment = { vertical: 'top', wrapText: true };
  ws.getRow(row).height = HEIGHT.note;
  return { start, headRow, teacherRows, noteRow };
}

function writeSheet(ws: ExcelJS.Worksheet, job: AvailabilitySummaryPrintJob, sheet: SummaryTeacherSheet, multi: boolean): SummarySheetLayout {
  const rows = sheet.rows;
  const freeCol = 3 + rows.length;
  const tableLastCol = Math.max(freeCol, STATS_MIN_COLS);
  const teacherWidth = summaryTeacherColumnWidth(rows.length);
  const widths: number[] = [WIDTH_DATE, WIDTH_TIME, ...rows.map(() => teacherWidth), WIDTH_FREE];
  while (widths.length < tableLastCol) widths.push(WIDTH_EXTRA);
  // 集計の表の数の列 (3〜5 列目) は講師が少なくても見出しが入る幅に
  for (let i = 2; i <= 4; i++) widths[i] = Math.max(widths[i], WIDTH_STAT_MIN);
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  // 1〜3 行目: 表題・期間・凡例、4 行目: 列の見出し (印刷のときは各ページに繰り返す)
  ws.mergeCells(1, 1, 1, tableLastCol);
  const title = ws.getCell(1, 1);
  title.value = multi && sheet.label ? `${job.title}\u3000${sheet.label}` : job.title;
  title.font = font({ size: 14, bold: true });
  title.alignment = { vertical: 'middle' };
  ws.getRow(1).height = HEIGHT.title;
  ws.mergeCells(2, 1, 2, tableLastCol);
  const meta = ws.getCell(2, 1);
  meta.value = job.meta;
  meta.font = font({ color: { argb: C.muted } });
  ws.getRow(2).height = HEIGHT.meta;
  ws.mergeCells(3, 1, 3, tableLastCol);
  const legend = ws.getCell(3, 1);
  legend.value = { richText: legendRichText() };
  legend.alignment = { vertical: 'top', wrapText: true };
  ws.getRow(3).height = HEIGHT.legend;

  headCell(ws, 4, 1, '日付');
  headCell(ws, 4, 2, '時間');
  rows.forEach((r, i) => headCell(ws, 4, 3 + i, nameValue(r), 10));
  headCell(ws, 4, freeCol, '空き○', 8);
  ws.getRow(4).height = rows.some(r => !r.answered) ? HEIGHT.headUnanswered : HEIGHT.head;

  const layout: SummarySheetLayout = { weeks: [], statsRow: 0, freeCol, breaks: [], scale: 100 };
  const blocks: SummaryRowBlock[] = [];
  let row = 5;
  job.weeks.forEach(week => {
    const bandAt = row;
    bandRow(ws, row, freeCol, week.label);
    row++;
    const days = week.days.map(day => {
      const start = row;
      writeDay(ws, start, day, rows, job, freeCol);
      row += day.rows.length;
      return { label: day.day.date.label, start, end: row - 1 };
    });
    const sumRow = row;
    writeWeekSum(ws, sumRow, week, rows, freeCol);
    row++;
    // 週と週の間の空き (週の最後に付ける。ページの終わりに来ても目立たない)
    ws.getRow(row).height = HEIGHT.spacer;
    const weekEnd = row;
    row++;
    layout.weeks.push({ key: week.key, bandRow: bandAt, days, sumRow });
    // 帯は最初の日に、週の計は最後の日に付けて切る (帯・週の計だけが別の紙へ行かないように)
    blocks.push({
      start: bandAt,
      end: weekEnd,
      parts: days.map((d, i) => ({ start: i === 0 ? bandAt : d.start, end: i === days.length - 1 ? weekEnd : d.end })),
    });
  });

  const stats = writeStats(ws, row, job, rows, widths, tableLastCol);
  layout.statsRow = stats.start;
  // 集計: 帯・見出しは最初の講師に、説明は最後の講師に付けて切る
  const last = stats.teacherRows.length - 1;
  blocks.push({
    start: stats.start,
    end: stats.noteRow,
    parts: stats.teacherRows.map((r, i) => ({ start: i === 0 ? stats.start : r, end: i === last ? stats.noteRow : r })),
  });

  const scale = estimateSummaryScale(widths);
  layout.scale = scale;
  // 日付・時間の列と見出しの行を固定 (画面で下へ・右へ送っても読める)
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: false }];
  ws.pageSetup = {
    paperSize: PAPER_SIZE_B4,
    orientation: 'portrait',
    // 固定の倍率 + 週の切れ目の改ページ (fitToPage にすると手動の改ページが効かない)
    fitToPage: false,
    scale,
    horizontalCentered: true,
    margins: { ...MARGINS_IN },
    printTitlesRow: '4:4',
  };
  ws.headerFooter = {
    oddFooter: multi && sheet.label ? `&C&P / &N&R${sheet.label.replace(/&/g, '&&')}` : '&C&P / &N',
  };
  const heightOf = (r: number) => ws.getRow(r).height ?? 15;
  const pageHeightPt = (B4_PORTRAIT_IN.height - MARGINS_IN.top - MARGINS_IN.bottom) * 72 / (scale / 100);
  layout.breaks = planSummaryPageBreaks(heightOf, blocks, { pageHeightPt, titleHeightPt: heightOf(4) });
  layout.breaks.forEach(r => ws.getRow(r).addPageBreak());
  return layout;
}

/** シート名 (31 文字まで・使えない文字は全角に) */
function sheetNameFor(label: string, index: number, count: number): string {
  if (count <= 1) return '出勤可能まとめ';
  const map: Record<string, string> = { '/': '／', '\\': '＼', '?': '？', '*': '＊', '[': '［', ']': '］', ':': '：' };
  return `${index + 1} ${label || '講師'}`.replace(/[/\\?*[\]:]/g, ch => map[ch] || '_').slice(0, 31);
}

/**
 * 紙面と同じ中身 (buildAvailabilitySummaryPrintJob) から Excel を組む。講師が多くて紙面を
 * 分けるときはシートも分ける。layouts はテスト用 (行の位置・改ページ)
 */
export function buildAvailabilitySummaryWorkbook(job: AvailabilitySummaryPrintJob): { workbook: ExcelJS.Workbook; layouts: SummarySheetLayout[] } {
  const workbook = new ExcelJS.Workbook();
  const multi = job.sheets.length > 1;
  const layouts = job.sheets.map((sheet, i) => writeSheet(workbook.addWorksheet(sheetNameFor(sheet.label, i, job.sheets.length)), job, sheet, multi));
  return { workbook, layouts };
}

/**
 * 全期間の出勤可能まとめを Excel で落とす。出す講師・日が無ければ何もせず empty を返す
 * (呼び出し側が知らせる)
 */
export async function downloadAvailabilitySummaryExcel(
  project: Project,
  opts: ProjectSummaryOptions & { today?: Date },
): Promise<{ teachers: number; columns: number; sheets: number; empty: boolean }> {
  const job = buildAvailabilitySummaryPrintJob(project, { ...opts, range: { key: 'all', label: '全期間' } });
  if (!job) return { teachers: 0, columns: 0, sheets: 0, empty: true };
  const { workbook } = buildAvailabilitySummaryWorkbook(job);
  await downloadWorkbook(workbook, buildExcelFilename(project, '出勤可能まとめ'));
  return { teachers: job.summary.rows.length, columns: job.summary.columns.length, sheets: job.sheets.length, empty: false };
}
