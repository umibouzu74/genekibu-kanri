import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import {
  buildAvailabilitySummaryWorkbook,
  downloadAvailabilitySummaryExcel,
  estimateSummaryScale,
  planSummaryPageBreaks,
  summaryTeacherColumnWidth,
  SUMMARY_EXCEL_COLORS as C,
} from './availabilitySummaryExport';
import { buildAvailabilitySummaryPrintJob } from './availabilitySummaryLayout';
import { summaryFixtureProject, teacher } from './availabilitySummaryTestUtils';

vi.mock('./excelExport', async (importOriginal) => ({
  ...(await importOriginal()),
  downloadWorkbook: vi.fn().mockResolvedValue(undefined),
}));

const TODAY = new Date(2026, 11, 18, 12);

function jobOf(p = summaryFixtureProject(), opts = {}) {
  return buildAvailabilitySummaryPrintJob(p, {
    onlyPartTime: false,
    showUnanswered: true,
    range: { key: 'all', label: '全期間' },
    today: TODAY,
    ...opts,
  });
}

function build(p) {
  const { workbook, layouts } = buildAvailabilitySummaryWorkbook(jobOf(p));
  return { workbook, ws: workbook.worksheets[0], layout: layouts[0] };
}

/** セルの文字 (richText はつなげる) */
function text(cell) {
  const v = cell.value;
  if (v && typeof v === 'object' && Array.isArray(v.richText)) return v.richText.map(r => r.text).join('');
  return v == null ? '' : String(v);
}

describe('buildAvailabilitySummaryWorkbook (紙面と同じ B4 縦の並び)', () => {
  it('1 シート。見出しの行と日付・時間の列を固定、B4 縦・固定の倍率・見出しの行を各ページに', () => {
    const { workbook, ws, layout } = build();
    expect(workbook.worksheets).toHaveLength(1);
    expect(ws.name).toBe('出勤可能まとめ');
    expect(ws.views[0]).toMatchObject({ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: false });
    expect(ws.pageSetup).toMatchObject({ paperSize: 12, orientation: 'portrait', fitToPage: false, printTitlesRow: '4:4' });
    expect(ws.pageSetup.scale).toBe(layout.scale);
    expect(layout.scale).toBeGreaterThan(80);
    expect(ws.headerFooter.oddFooter).toBe('&C&P / &N');
  });

  it('表題・期間は紙面と同じ。4 行目 = 日付 / 時間 / 講師 / 空き○', () => {
    const { ws, layout } = build();
    expect(text(ws.getCell(1, 1))).toBe('2026 冬期講習 中123\u3000出勤可能まとめ（全講師 2名）');
    expect(text(ws.getCell(2, 1))).toBe('12/25〜1/12（冬期講習・直前ポイント・弱点補強）\u30002026/12/18 時点');
    expect(text(ws.getCell(3, 1))).toContain('赤の太枠');
    const head = [1, 2, 3, 4, 5].map(c => text(ws.getCell(4, c)));
    expect(head).toEqual(['日付', '時間', '福江', '杉原', '空き○']);
    expect(layout.freeCol).toBe(5);
  });

  it('行 = 日付 × 時限を週ごと: 帯 → 日 (日付のセルは縦に結合) → 週の計', () => {
    const { ws, layout } = build();
    expect(layout.weeks.map(w => text(ws.getCell(w.bandRow, 1)))).toEqual([
      '12/21（月）〜 12/26（土）の週',
      '1/4（月）〜 1/9（土）の週',
      '1/11（月）〜 1/16（土）の週',
    ]);
    const [week1, week2] = layout.weeks;
    expect(week1.days).toEqual([{ label: '12/25(金)', start: 6, end: 11 }]);
    expect(ws.getCell(6, 1).isMerged).toBe(true);
    expect(ws.getCell(11, 1).master.address).toBe('A6');
    expect(text(ws.getCell(6, 1))).toBe('12/25\n（金）\n冬期講習');
    // 枠の名前は枠の色の字
    expect(ws.getCell(6, 1).value.richText[2].font.color.argb).toBe('FF475569');
    const times = [6, 7, 8, 9, 10, 11].map(r => text(ws.getCell(r, 2)));
    expect(times).toEqual(['昼1 13:00', '昼2 14:10', '昼3 15:20', '夜1 18:30', '夜2 19:25', '夜3 20:20']);
    // 土曜は青
    const sat = week2.days.find(d => d.label === '1/9(土)');
    expect(ws.getCell(sat.start, 1).value.richText[0].font.color.argb).toBe(C.sat);
  });

  it('日の最初の行の上は太線、昼と夜の間は点線', () => {
    const { ws } = build();
    // 12/25 の最初の行 (6 行目) の ○ のマス (杉原) と、夜1 (9 行目)
    expect(ws.getCell(6, 4).border.top.style).toBe('medium');
    expect(ws.getCell(9, 4).border.top.style).toBe('dashed');
    expect(ws.getCell(8, 4).border.bottom.style).toBe('dashed');
    expect(ws.getCell(7, 4).border.top.style).toBe('thin');
  });

  it('マス: 入っている = 「3A・3B 数」太字 + 黒の枠 + 科目の色、○ / △ / 未記入、空き○', () => {
    const { ws, layout } = build();
    const fukue = ws.getCell(6, 3);
    expect(text(fukue)).toBe('3A・3B 数');
    expect(fukue.font.bold).toBe(true);
    expect(fukue.fill.fgColor.argb).toBe('FFFEE2E2'); // 数学の既定の色
    expect(fukue.border.left).toMatchObject({ style: 'medium' });
    const ok = ws.getCell(6, 4);
    expect(text(ok)).toBe('○');
    expect(ok.fill.fgColor.argb).toBe(C.okFill);
    // 12/25 昼3: どちらも未記入
    expect(text(ws.getCell(8, 3))).toBe('？');
    // 空き○: 昼1 は杉原 1 人、昼2 は 0 (赤)
    expect(ws.getCell(6, layout.freeCol).value).toBe(1);
    expect(ws.getCell(7, layout.freeCol).value).toBe(0);
    expect(ws.getCell(7, layout.freeCol).font.color.argb).toBe(C.alert);
  });

  it('△・未記入なのに入っているマスは赤の太枠 + 頭に印 + メモ', () => {
    const { ws, layout } = build();
    // 12/25 昼2: 福江は未記入なのに入っている
    const blank = ws.getCell(7, 3);
    expect(text(blank)).toBe('未 3A 数');
    expect(blank.border.top).toMatchObject({ style: 'thick', color: { argb: C.alert } });
    expect(blank.note).toBe('未記入なのに入っている');
    // 1/12 1限: △ なのに入っている
    const jan12 = layout.weeks[2].days[0];
    const maybe = ws.getCell(jan12.start, 3);
    expect(text(maybe)).toBe('△ 3A 数');
    expect(maybe.note).toBe('△ なのに入っている');
    expect(maybe.border.left.style).toBe('thick');
  });

  it('週の計: 「3コマ／2日」、入っていない週は赤の「—」', () => {
    const { ws, layout } = build();
    const [week1, week2] = layout.weeks;
    expect(text(ws.getCell(week1.sumRow, 1))).toBe('週の計\nコマ／出勤日');
    expect(text(ws.getCell(week1.sumRow, 3))).toBe('3コマ／2日');
    expect(text(ws.getCell(week2.sumRow, 3))).toBe('—');
    expect(ws.getCell(week2.sumRow, 3).font.color.argb).toBe(C.alert);
    expect(text(ws.getCell(week2.sumRow, 4))).toBe('1コマ／1日');
  });

  it('最後に期間全体の集計と調査票の備考 (数は数値 + 表示形式)', () => {
    const p = summaryFixtureProject();
    p.teachers[0].availabilityMemo = '水曜は不可';
    const { ws, layout } = build(p);
    const r = layout.statsRow;
    expect(text(ws.getCell(r, 1))).toBe('期間全体の集計（12/25〜1/12）');
    expect([1, 3, 4, 5, 6].map(c => text(ws.getCell(r + 1, c)))).toEqual(['講師', '○の日数', '入れたコマ', '出勤日数', '調査票の備考']);
    expect(text(ws.getCell(r + 2, 1))).toBe('福江');
    expect([3, 4, 5].map(c => ws.getCell(r + 2, c).value)).toEqual([1, 4, 3]);
    expect(ws.getCell(r + 2, 4).numFmt).toBe('0"コマ"');
    expect(ws.getCell(r + 2, 6).value).toBe('水曜は不可');
    expect(text(ws.getCell(r + 3, 1))).toBe('杉原');
    expect(text(ws.getCell(r + 4, 1))).toContain('出勤日数＝バイト出勤表と同じ数え方');
  });

  it('未回答の講師は名前の下に「未回答」', () => {
    const p = summaryFixtureProject();
    p.teachers.push(teacher('奥村', ['数学']));
    const job = jobOf(p, { showUnanswered: true });
    const { workbook } = buildAvailabilitySummaryWorkbook(job);
    const ws = workbook.worksheets[0];
    const names = job.sheets[0].rows.map(r => r.teacher.name);
    const col = 3 + names.indexOf('奥村');
    expect(text(ws.getCell(4, col))).toBe('奥村\n未回答');
    expect(ws.getRow(4).height).toBeGreaterThan(20);
  });

  it('講師が 12 人を超えたら紙面と同じく教科のまとまりでシートを分ける', () => {
    const p = summaryFixtureProject();
    for (let i = 0; i < 11; i++) p.teachers.push(teacher(`数${i}`, ['数学'], { availability: { '12/25(金)': { '1限 (13:00~14:00)': 'ok' } } }));
    for (let i = 0; i < 3; i++) p.teachers.push(teacher(`理${i}`, ['理科'], { availability: { '12/25(金)': { '1限 (13:00~14:00)': 'ok' } } }));
    const job = jobOf(p);
    expect(job.sheets.length).toBeGreaterThan(1);
    const { workbook } = buildAvailabilitySummaryWorkbook(job);
    expect(workbook.worksheets.map(ws => ws.name)).toEqual(job.sheets.map((s, i) => `${i + 1} ${s.label.replace(/\//g, '／')}`));
    workbook.worksheets.forEach((ws, i) => {
      expect(text(ws.getCell(1, 1))).toBe(`${job.title}\u3000${job.sheets[i].label}`);
      expect(ws.headerFooter.oddFooter).toContain(`&R${job.sheets[i].label}`);
      const names = [];
      for (let c = 3; text(ws.getCell(4, c)) !== '空き○'; c++) names.push(text(ws.getCell(4, c)));
      expect(names).toEqual(job.sheets[i].rows.map(r => r.teacher.name));
    });
  });

  it('週の切れ目で改ページする (1 週が 1 ページに入らなければ日の切れ目)', () => {
    // 冬期講習の昼と夜を 6 日続ける (1 週 = 36 行) と、1 ページに 1 週ずつ
    const p = summaryFixtureProject();
    const dates = ['12/21(月)', '12/22(火)', '12/23(水)', '12/24(木)', '12/25(金)', '12/26(土)', '12/28(月)', '12/29(火)', '12/30(水)', '1/4(月)', '1/5(火)', '1/6(水)', '1/7(木)', '1/8(金)', '1/9(土)'];
    p.dates = dates.map((label, i) => ({ id: i + 1, label }));
    p.tabs = p.tabs.slice(0, 2).map(t => ({ ...t, config: { ...t.config, activeDateIds: p.dates.map(d => d.id) } }));
    const { ws, layout } = build(p);
    expect(layout.weeks).toHaveLength(3);
    // 改ページはどれも週の最後の行 (週と週の間の空き行) の後
    const weekEnds = layout.weeks.map(w => w.sumRow + 1);
    expect(layout.breaks.length).toBeGreaterThan(0);
    layout.breaks.forEach(b => expect([...weekEnds, layout.statsRow - 1]).toContain(b));
    expect(ws.rowBreaks.map(b => b.id)).toEqual(layout.breaks);
  });

  it('Excel で開き直せる', async () => {
    const { workbook } = build();
    const buf = await workbook.xlsx.writeBuffer();
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(buf);
    const ws = wb2.worksheets[0];
    expect(text(ws.getCell(4, 3))).toBe('福江');
    expect(ws.getCell(7, 3).note).toBeTruthy();
    expect(ws.pageSetup.paperSize).toBe(12);
  });
});

describe('planSummaryPageBreaks', () => {
  const heightOf = () => 10;

  it('入りきらない週の前で改ページ。2 ページ目からは見出しの行の高さを引く', () => {
    // 1〜4 行目 = 見出し (40)、週 A = 5〜14 (100)、週 B = 15〜24 (100)、週 C = 25〜30 (60)
    const blocks = [{ start: 5, end: 14 }, { start: 15, end: 24 }, { start: 25, end: 30 }];
    expect(planSummaryPageBreaks(heightOf, blocks, { pageHeightPt: 200, titleHeightPt: 10 })).toEqual([14]);
    // 2 ページ目: 見出し 10 + 週 B 100 + 週 C 60 = 170 ≤ 200
    expect(planSummaryPageBreaks(heightOf, blocks, { pageHeightPt: 160, titleHeightPt: 10 })).toEqual([14, 24]);
  });

  it('1 ページに入らない週は日の切れ目で切る', () => {
    const blocks = [
      { start: 5, end: 6 },
      { start: 7, end: 30, parts: [{ start: 7, end: 14 }, { start: 15, end: 22 }, { start: 23, end: 30 }] },
    ];
    // 1 ページ目: 見出し 40 + 20 + 80 (最初の日) = 140 ≤ 150、次の日は入らない
    expect(planSummaryPageBreaks(heightOf, blocks, { pageHeightPt: 150, titleHeightPt: 10 })).toEqual([14, 22]);
  });
});

describe('列の幅と倍率', () => {
  it('講師が少ないほど列を広く (上限あり)、12 人でも横 1 ページに収まる倍率', () => {
    expect(summaryTeacherColumnWidth(2)).toBe(13);
    expect(summaryTeacherColumnWidth(9)).toBeGreaterThan(summaryTeacherColumnWidth(12));
    const widths12 = [9, 10, ...Array(12).fill(summaryTeacherColumnWidth(12)), 6];
    expect(estimateSummaryScale(widths12)).toBeGreaterThanOrEqual(85);
  });
});

describe('downloadAvailabilitySummaryExcel', () => {
  it('出す講師・日が無ければ落とさずに empty を返す', async () => {
    const p = summaryFixtureProject({ teachers: [] });
    const res = await downloadAvailabilitySummaryExcel(p, { onlyPartTime: false, showUnanswered: true });
    expect(res).toEqual({ teachers: 0, columns: 0, sheets: 0, empty: true });
  });

  it('講師の数・シートの数を返す', async () => {
    const res = await downloadAvailabilitySummaryExcel(summaryFixtureProject(), { onlyPartTime: false, showUnanswered: true });
    expect(res).toMatchObject({ teachers: 2, sheets: 1, empty: false });
  });
});
