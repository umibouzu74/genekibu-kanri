import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildAvailabilitySummaryWorkbook, SUMMARY_MARK_COLORS } from './availabilitySummaryExport';
import { buildProjectAvailabilitySummary } from './availabilitySummary';
import { makeKey } from './scheduleKey';

const P = (id, label, extra = {}) => ({ id, label, ...extra });
const teacher = (name, subjects, extra = {}) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

function project() {
  return {
    name: '2026 冬期講習 中123',
    updatedAt: '2026-12-01T00:00:00.000Z',
    dates: [P(1, '12/25(金)'), P(2, '12/26(土)')],
    periods: [P(1, '1限 (13:00~14:00)'), P(2, '1限 (18:30~19:30)')],
    subjects: ['数学'],
    combinedGroups: [],
    teachers: [
      teacher('半田', ['数学'], {
        availability: { '12/25(金)': { '1限 (13:00~14:00)': 'ok', '1限 (18:30~19:30)': 'ng' } },
        availabilityMemo: '水曜は不可',
      }),
      teacher('杉原', ['数学'], { availability: { '12/26(土)': { '1限 (13:00~14:00)': 'maybe' } } }),
    ],
    tabs: [{
      id: 1,
      name: '中3',
      config: { classes: [P(1, '3B')], subjectCounts: {} },
      schedule: {
        [makeKey(1, 1, 1)]: { subject: '数学', teacher: '半田' },
        [makeKey(1, 2, 1)]: { subject: '数学', teacher: '半田' },
      },
    }],
  };
}

function workbook() {
  const { summary } = buildProjectAvailabilitySummary(project(), { onlyPartTime: false, showUnanswered: false });
  return buildAvailabilitySummaryWorkbook(summary, { projectName: '2026 冬期講習 中123', teacherScope: '全講師', today: new Date(2026, 11, 1, 12) });
}

describe('buildAvailabilitySummaryWorkbook', () => {
  it('全期間を 1 シート。見出しの行 (1〜4 行目) と講師名の列を固定', () => {
    const wb = workbook();
    expect(wb.worksheets).toHaveLength(1);
    const ws = wb.worksheets[0];
    expect(ws.views[0]).toMatchObject({ state: 'frozen', xSplit: 1, ySplit: 4 });
    expect(ws.getCell(1, 1).value).toContain('出勤可能まとめ — 2026 冬期講習 中123（全講師）');
    expect(ws.getCell(3, 2).value).toBe('12/25(金)');
    expect(ws.getCell(4, 2).value).toBe('1限 13:00〜');
    expect(ws.getCell(4, 3).value).toBe('1限 18:30〜');
    expect(ws.getCell(3, 6).value).toBe('○の日数');
    expect(ws.getCell(3, 9).value).toBe('出勤日数');
  });

  it('マスは「○ 3B」で画面と同じ色、× なのに入っているマスは赤の太枠', () => {
    const ws = workbook().worksheets[0];
    // 5 行目 = 教科の見出し、6 行目 = 半田
    expect(ws.getCell(6, 1).value).toBe('半田');
    const ok = ws.getCell(6, 2);
    expect(ok.value).toBe('○ 3B');
    expect(ok.fill.fgColor.argb).toBe(SUMMARY_MARK_COLORS.ok.fill);
    expect(ok.border.top.style).toBe('thin');
    const ng = ws.getCell(6, 3);
    expect(ng.value).toBe('× 3B');
    expect(ng.border.top.style).toBe('thick');
    expect(ng.note).toBe('× なのに入っている');
    // 集計 (○の日数 / △の日数 / 入れたコマ / 出勤日数): 13:00 と 18:30 は別の出勤
    expect([6, 7, 8, 9].map(c => ws.getCell(6, c).value)).toEqual([1, 0, 2, 2]);
    expect(ws.getCell(7, 1).value).toBe('杉原');
    expect(ws.getCell(7, 4).value).toBe('△');
    expect(ws.getCell(7, 4).fill.fgColor.argb).toBe(SUMMARY_MARK_COLORS.maybe.fill);
  });

  it('○ / △ の人数の行と備考メモ', async () => {
    const ws = workbook().worksheets[0];
    expect(ws.getCell(8, 1).value).toBe('○ の人数');
    expect(ws.getCell(8, 2).value).toBe(1);
    expect(ws.getCell(9, 1).value).toBe('△ の人数');
    expect(ws.getCell(9, 4).value).toBe(1);
    const values = [];
    ws.eachRow(row => row.eachCell(cell => values.push(String(cell.value))));
    expect(values).toContain('水曜は不可');
    // 書き出して読み直せる
    const buf = await workbook().xlsx.writeBuffer();
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(buf);
    expect(back.worksheets[0].getCell(6, 2).value).toBe('○ 3B');
  });
});
