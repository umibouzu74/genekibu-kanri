// 出勤可能まとめの Excel (2026-12-01)。表の中身は utils/availabilitySummary
// (印刷と同じ)。全期間を 1 シートに出し、見出しの行 (日付・時限) と講師名の列を
// 固定する。マスの色は画面 (👀 誰が入れるか) の ○ / △ / × と同じ。× や未記入なのに
// 入っているマスは赤の太枠。右端に講師ごとの集計、下に ○ の人数と備考メモ。
import ExcelJS from 'exceljs';
import {
  SUMMARY_ALERT_TEXT,
  buildProjectAvailabilitySummary,
  summaryCellText,
  summaryStatsNote,
} from './availabilitySummary';
import type { AvailabilitySummary, ProjectSummaryOptions, SummaryCell } from './availabilitySummary';
import { buildExcelFilename, downloadWorkbook } from './excelExport';
import type { AvailabilityMark, Project } from '../types';

const GOTHIC = 'ＭＳ Ｐゴシック';

// 画面の色 (tailwind.config.js の builder-* トークン)
export const SUMMARY_MARK_COLORS: Record<AvailabilityMark | 'blank', { fill: string; font: string }> = {
  ok: { fill: 'FFE8F5E8', font: 'FF2A7A4A' },
  maybe: { fill: 'FFFFFBE6', font: 'FFC2410C' },
  ng: { fill: 'FFFFF5F5', font: 'FFC03030' },
  blank: { fill: 'FFFFFFFF', font: 'FF1A1A2E' },
};
const ARGB_BORDER = 'FFBBBBBB';
const ARGB_HEADER = 'FFF2F2F2';
const ARGB_GROUP = 'FFF0F1F3';
const ARGB_ALERT = 'FFC03030';
const ARGB_MUTED = 'FF666666';

const THIN: ExcelJS.Border = { style: 'thin', color: { argb: ARGB_BORDER } };
const BOX: Partial<ExcelJS.Borders> = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const ALERT: ExcelJS.Border = { style: 'thick', color: { argb: ARGB_ALERT } };
const ALERT_BOX: Partial<ExcelJS.Borders> = { top: ALERT, bottom: ALERT, left: ALERT, right: ALERT };

const STAT_HEADERS = ['○の日数', '△の日数', '入れたコマ', '出勤日数'] as const;

export interface SummaryWorkbookMeta {
  projectName: string;
  /** 「バイトのみ」/「全講師」 */
  teacherScope: string;
  today?: Date;
}

function fill(argb: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function dateText(d: Date): string {
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function styleCellFor(cell: ExcelJS.Cell, summaryCell: SummaryCell | undefined) {
  const tone = SUMMARY_MARK_COLORS[summaryCell?.mark || 'blank'];
  cell.value = summaryCellText(summaryCell) || null;
  cell.fill = fill(tone.fill);
  cell.font = { name: GOTHIC, size: 9, bold: !!summaryCell?.alert || (summaryCell?.lessons.length ?? 0) > 0, color: { argb: summaryCell?.alert ? ARGB_ALERT : tone.font } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = summaryCell?.alert ? ALERT_BOX : BOX;
  if (summaryCell?.alert) cell.note = SUMMARY_ALERT_TEXT[summaryCell.alert];
}

export function buildAvailabilitySummaryWorkbook(summary: AvailabilitySummary, meta: SummaryWorkbookMeta): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('出勤可能まとめ');
  const columns = summary.columns;
  const firstSlotCol = 2;
  const statCol = firstSlotCol + columns.length;
  const lastCol = statCol + STAT_HEADERS.length - 1;

  // 1 行目: 表題、2 行目: 凡例
  ws.mergeCells(1, 1, 1, Math.max(lastCol, 2));
  const title = ws.getCell(1, 1);
  title.value = `出勤可能まとめ — ${meta.projectName}（${meta.teacherScope}） 出力日 ${dateText(meta.today || new Date())}`;
  title.font = { name: GOTHIC, size: 12, bold: true };
  ws.mergeCells(2, 1, 2, Math.max(lastCol, 2));
  const legend = ws.getCell(2, 1);
  legend.value = `○ 出られる / △ 相談 / × 出られない / 空欄 未記入 / クラス名 = 担当として入れたコマ / 赤の太枠 = ${SUMMARY_ALERT_TEXT.ng}・${SUMMARY_ALERT_TEXT.maybe}・${SUMMARY_ALERT_TEXT.blank}`;
  legend.font = { name: GOTHIC, size: 9, color: { argb: ARGB_MUTED } };

  // 3・4 行目: 見出し (日付 / 時限)
  const head = (r: number, c: number, value: string, opts: { size?: number } = {}) => {
    const cell = ws.getCell(r, c);
    cell.value = value;
    cell.font = { name: GOTHIC, size: opts.size ?? 9, bold: true };
    cell.fill = fill(ARGB_HEADER);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = BOX;
  };
  ws.mergeCells(3, 1, 4, 1);
  head(3, 1, '講師');
  let col = firstSlotCol;
  summary.days.forEach(day => {
    const span = day.columns.length;
    if (span > 1) ws.mergeCells(3, col, 3, col + span - 1);
    head(3, col, day.date.label);
    for (let i = 1; i < span; i++) ws.getCell(3, col + i).border = BOX;
    day.columns.forEach((c, i) => head(4, col + i, c.heading, { size: 8 }));
    col += span;
  });
  STAT_HEADERS.forEach((label, i) => {
    ws.mergeCells(3, statCol + i, 4, statCol + i);
    head(3, statCol + i, label);
  });
  ws.getRow(4).height = 26;

  // 講師の行 (教科のまとまりの見出し行を挟む)
  let row = 5;
  summary.groups.forEach(group => {
    ws.mergeCells(row, 1, row, lastCol);
    const g = ws.getCell(row, 1);
    g.value = `━ ${group.label}`;
    g.font = { name: GOTHIC, size: 9, bold: true, color: { argb: ARGB_MUTED } };
    g.fill = fill(ARGB_GROUP);
    row++;
    group.rows.forEach(r => {
      const name = ws.getCell(row, 1);
      name.value = r.answered ? r.teacher.name : `${r.teacher.name}（未回答）`;
      name.font = { name: GOTHIC, size: 10, bold: true };
      name.alignment = { vertical: 'middle', wrapText: true };
      name.border = BOX;
      columns.forEach((c, i) => styleCellFor(ws.getCell(row, firstSlotCol + i), r.cells.get(c.key)));
      const stats = [r.stats.okDays, r.stats.maybeDays, r.stats.koma, r.stats.attendanceDays];
      stats.forEach((v, i) => {
        const cell = ws.getCell(row, statCol + i);
        cell.value = v;
        cell.font = { name: GOTHIC, size: 10, bold: i >= 2 };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = BOX;
      });
      row++;
    });
  });

  // ○ / △ の人数 (画面の一覧の一番下の行と同じ)
  const countRow = (label: string, pick: 'ok' | 'maybe', tone: string) => {
    const name = ws.getCell(row, 1);
    name.value = label;
    name.font = { name: GOTHIC, size: 9, bold: true };
    name.fill = fill(ARGB_HEADER);
    name.border = BOX;
    columns.forEach((c, i) => {
      const cell = ws.getCell(row, firstSlotCol + i);
      const n = summary.slotCounts.get(c.key)?.[pick] ?? 0;
      cell.value = n;
      cell.font = { name: GOTHIC, size: 9, bold: true, color: { argb: tone } };
      cell.fill = fill(ARGB_HEADER);
      cell.alignment = { horizontal: 'center' };
      cell.border = BOX;
    });
    row++;
  };
  countRow('○ の人数', 'ok', SUMMARY_MARK_COLORS.ok.font);
  countRow('△ の人数', 'maybe', SUMMARY_MARK_COLORS.maybe.font);

  row++;
  ws.mergeCells(row, 1, row, Math.max(lastCol, 2));
  const note = ws.getCell(row, 1);
  note.value = summaryStatsNote(summary.gapMinutes);
  note.font = { name: GOTHIC, size: 9, color: { argb: ARGB_MUTED } };
  row += 2;

  // 備考 (調査票のメモ)
  const memoHead = ws.getCell(row, 1);
  memoHead.value = '備考';
  memoHead.font = { name: GOTHIC, size: 10, bold: true };
  row++;
  if (summary.memos.length === 0) {
    ws.getCell(row, 1).value = '(メモのある講師はいません)';
    ws.getCell(row, 1).font = { name: GOTHIC, size: 9, color: { argb: ARGB_MUTED } };
  }
  const memoLastCol = Math.max(Math.min(lastCol, firstSlotCol + 20), firstSlotCol);
  summary.memos.forEach(m => {
    const name = ws.getCell(row, 1);
    name.value = m.name;
    name.font = { name: GOTHIC, size: 10, bold: true };
    name.alignment = { vertical: 'top' };
    name.border = BOX;
    ws.mergeCells(row, firstSlotCol, row, memoLastCol);
    const memo = ws.getCell(row, firstSlotCol);
    memo.value = m.memo;
    memo.font = { name: GOTHIC, size: 10 };
    memo.alignment = { vertical: 'top', wrapText: true };
    memo.border = BOX;
    row++;
  });

  ws.getColumn(1).width = 14;
  for (let i = 0; i < columns.length; i++) ws.getColumn(firstSlotCol + i).width = 7.5;
  for (let i = 0; i < STAT_HEADERS.length; i++) ws.getColumn(statCol + i).width = 9;
  // 見出しの行 (1〜4 行目) と講師名の列を固定
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 4 }];
  ws.pageSetup = {
    paperSize: 8 as ExcelJS.PaperSize, // A3
    orientation: 'landscape',
    fitToPage: false,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    printTitlesRow: '3:4',
    printTitlesColumn: 'A:A',
  };
  return workbook;
}

export async function downloadAvailabilitySummaryExcel(project: Project, opts: ProjectSummaryOptions) {
  const { summary, selection } = buildProjectAvailabilitySummary(project, { ...opts, rangeKey: 'all' });
  const workbook = buildAvailabilitySummaryWorkbook(summary, {
    projectName: project.name || '講習',
    teacherScope: selection.partTimeOnly ? 'バイトのみ' : '全講師',
  });
  await downloadWorkbook(workbook, buildExcelFilename(project, '出勤可能まとめ'));
  return { teachers: summary.rows.length, columns: summary.columns.length };
}
