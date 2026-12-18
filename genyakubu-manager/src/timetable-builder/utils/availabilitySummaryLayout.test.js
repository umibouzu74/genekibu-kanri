import { describe, expect, it } from 'vitest';
import { buildProjectAvailabilitySummary } from './availabilitySummary';
import {
  buildSummaryPrintWeeks,
  frameShortName,
  labelPeriodGroup,
  printWeeksFrameNames,
  printWeeksRangeText,
  splitTeacherSheets,
  subjectShort,
  weekTotals,
} from './availabilitySummaryLayout';
import { makeKey } from './scheduleKey';

const P = (id, label, extra = {}) => ({ id, label, ...extra });
const teacher = (name, subjects, extra = {}) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

// 2026 冬期 (見本の形): 冬期講習 = 昼 1〜3限 (中3) + 夜 1〜3限 (中1・2)、直前ポイント演習 = 夜の 1〜3限、
// 弱点補強演習 = 土曜の 1〜5限。「1限」が 4 種類ある
const PERIODS = [
  P(1, '1限 (13:00~14:00)'), P(2, '2限 (14:10~15:10)'), P(3, '3限 (15:20~16:20)'),
  P(4, '1限 (18:30~19:15)'), P(5, '2限 (19:25~20:10)'), P(6, '3限 (20:20~21:05)'),
  P(7, '1限 (18:00~19:00)'), P(8, '2限 (19:10~20:10)'), P(9, '3限 (20:20~21:20)'),
  P(10, '1限 (9:00~10:05)'), P(11, '2限 (10:15~11:20)'), P(12, '3限 (11:30~12:35)'),
  P(13, '4限 (13:20~14:25)'), P(14, '5限 (14:35~15:40)'),
];
const DATES = [P(1, '12/25(金)'), P(2, '1/6(水)'), P(3, '1/7(木)'), P(4, '1/9(土)'), P(5, '1/12(火)')];

function project(overrides = {}) {
  const tab = (id, name, frameId, activeDateIds, activePeriodIds, schedule = {}) => ({
    id,
    name,
    schedule,
    config: { classes: [P(1, '3A'), P(2, '3B')], subjectCounts: {}, frameId, activeDateIds, activePeriodIds },
  });
  return {
    name: '2026 冬期講習 中123',
    updatedAt: '2026-12-18T00:00:00.000Z',
    dates: DATES,
    periods: PERIODS,
    subjects: ['数学', '理科'],
    combinedGroups: [],
    frames: [
      { id: 10, name: '冬期講習', periodIds: [1, 2, 3, 4, 5, 6] },
      { id: 11, name: '直前ポイント演習', periodIds: [7, 8, 9] },
      { id: 12, name: '弱点補強演習', periodIds: [10, 11, 12, 13, 14] },
    ],
    teachers: [
      teacher('福江', ['数学'], {
        availability: { '12/25(金)': { '1限 (13:00~14:00)': 'ok', '1限 (18:30~19:15)': 'ok' }, '1/12(火)': { '1限 (18:00~19:00)': 'maybe' } },
      }),
      teacher('杉原', ['理科'], { availability: { '12/25(金)': { '1限 (13:00~14:00)': 'ok' } } }),
    ],
    tabs: [
      tab(1, '中3', 10, [1, 3], [1, 2, 3], {
        // 12/25 昼1 3A・3B 合同 + 昼2 3A (福江)、1/7 昼1 3A (杉原)
        [makeKey(1, 1, 1)]: { subject: '数学', teacher: '福江' },
        [makeKey(1, 1, 2)]: { subject: '数学', teacher: '福江' },
        [makeKey(1, 2, 1)]: { subject: '数学', teacher: '福江' },
        [makeKey(3, 1, 1)]: { subject: '理科', teacher: '杉原' },
      }),
      tab(2, '中1・2', 10, [1, 2], [4, 5, 6], {
        // 12/25 夜3 (福江) → 12/25 は昼と夜で 2 回の出勤
        [makeKey(1, 6, 1)]: { subject: '数学', teacher: '福江' },
      }),
      tab(3, '中3 直前', 11, [5], [7, 8, 9], {
        // 1/12 1限 △ なのに入っている
        [makeKey(5, 7, 1)]: { subject: '数学', teacher: '福江' },
      }),
      tab(4, '土曜', 12, [4], [10, 11, 12, 13, 14]),
    ],
    ...overrides,
  };
}

function weeksOf(p = project(), { rangeKey = 'all', rangeFrameId } = {}) {
  const { summary } = buildProjectAvailabilitySummary(p, { onlyPartTime: false, showUnanswered: true, rangeKey });
  return { summary, weeks: buildSummaryPrintWeeks(summary.days, p, { baseYmd: '2026-12-18', rangeFrameId }) };
}

const rowLabels = (day) => day.rows.map(r => `${r.label} ${r.time}`);

describe('buildSummaryPrintWeeks', () => {
  it('日付の古い順に、月〜土の週でまとめる (枠をまたいで混ぜる)', () => {
    const { weeks } = weeksOf();
    expect(weeks.map(w => w.label)).toEqual([
      '12/21（月）〜 12/26（土）の週',
      '1/4（月）〜 1/9（土）の週',
      '1/11（月）〜 1/16（土）の週',
    ]);
    expect(weeks.map(w => w.days.map(d => `${d.dateText}${d.weekdayText}`))).toEqual([
      ['12/25金'],
      ['1/6水', '1/7木', '1/9土'],
      ['1/12火'],
    ]);
    expect(weeks[1].days[2].weekday).toBe(6);
    expect(printWeeksRangeText(weeks)).toBe('12/25〜1/12');
  });

  it('冬期講習 (枠の中に「1限」が 2 つ) は昼と夜で「昼1」「夜1」。夜だけの日も「夜1」', () => {
    const { weeks } = weeksOf();
    const dec25 = weeks[0].days[0];
    expect(rowLabels(dec25)).toEqual(['昼1 13:00', '昼2 14:10', '昼3 15:20', '夜1 18:30', '夜2 19:25', '夜3 20:20']);
    // 昼3 と 夜1 の間だけ点線
    expect(dec25.rows.map(r => r.bandStart)).toEqual([false, false, false, true, false, false]);
    expect(rowLabels(weeks[1].days[0])).toEqual(['夜1 18:30', '夜2 19:25', '夜3 20:20']);
    expect(weeks[1].days[0].rows.some(r => r.bandStart)).toBe(false);
    expect(rowLabels(weeks[1].days[1])).toEqual(['昼1 13:00', '昼2 14:10', '昼3 15:20']);
  });

  it('ほかの枠は「1限 18:00」。昼休みをはさむ土曜も 1〜5限のまま (点線なし)', () => {
    const { weeks } = weeksOf();
    const sat = weeks[1].days[2];
    expect(rowLabels(sat)).toEqual(['1限 9:00', '2限 10:15', '3限 11:30', '4限 13:20', '5限 14:35']);
    expect(sat.rows.some(r => r.bandStart)).toBe(false);
    expect(rowLabels(weeks[2].days[0])).toEqual(['1限 18:00', '2限 19:10', '3限 20:20']);
  });

  it('日付の下に枠のタグ (「演習」を落とした名前・枠の並びの色)', () => {
    const { weeks } = weeksOf();
    expect(weeks[0].days[0].frames).toEqual([{ id: 10, name: '冬期講習', tone: 0 }]);
    expect(weeks[1].days[2].frames).toEqual([{ id: 12, name: '弱点補強', tone: 2 }]);
    expect(weeks[2].days[0].frames).toEqual([{ id: 11, name: '直前ポイント', tone: 1 }]);
    // 見出しの枠の名前は枠の並び順 (日付順ではない)
    expect(printWeeksFrameNames(weeks)).toEqual(['冬期講習', '直前ポイント', '弱点補強']);
  });

  it('印刷する範囲を枠にすると、その枠の日とタグだけ', () => {
    const { weeks } = weeksOf(project(), { rangeKey: 'frame:11', rangeFrameId: 11 });
    expect(weeks.map(w => w.days.map(d => d.dateText))).toEqual([['1/12']]);
    expect(weeks[0].days[0].frames.map(f => f.name)).toEqual(['直前ポイント']);
  });

  it('週の計: 講師ごとのコマ数・出勤日数は日ごとの集計を足したもの (昼と夜は 2 回)', () => {
    const { summary, weeks } = weeksOf();
    const fukue = summary.rows.find(r => r.teacher.name === '福江');
    expect(weekTotals(fukue, weeks[0])).toEqual({ koma: 3, attendanceDays: 2 });
    expect(weekTotals(fukue, weeks[1])).toEqual({ koma: 0, attendanceDays: 0 });
    expect(weekTotals(fukue, weeks[2])).toEqual({ koma: 1, attendanceDays: 1 });
    const total = weeks.reduce((n, w) => n + weekTotals(fukue, w).koma, 0);
    expect(total).toBe(fukue.stats.koma);
  });

  it('空き○ は ○ でまだどこにも入っていない人数、△ なのに入っているマスに印', () => {
    const { summary } = weeksOf();
    // 12/25 昼1: 福江 ○ (入っている)・杉原 ○ (空き) → 1、夜1: 福江 ○ (空き) → 1
    expect(summary.slotCounts.get('12/25(金)-1限 (13:00~14:00)').free).toBe(1);
    expect(summary.slotCounts.get('12/25(金)-1限 (18:30~19:15)').free).toBe(1);
    const fukue = summary.rows.find(r => r.teacher.name === '福江');
    expect(fukue.cells.get('1/12(火)-1限 (18:00~19:00)').alert).toBe('maybe');
  });

  it('枠の無い project は日ごと: 同じ「1限」が昼と夜にある日は「昼1」「夜1」、ほかの日は「1限」', () => {
    const p = project({ frames: undefined });
    p.tabs = p.tabs.map(t => ({ ...t, config: { ...t.config, frameId: undefined } }));
    const { weeks } = weeksOf(p);
    expect(weeks[0].days[0].frames).toEqual([]);
    expect(rowLabels(weeks[0].days[0])).toEqual(['昼1 13:00', '昼2 14:10', '昼3 15:20', '夜1 18:30', '夜2 19:25', '夜3 20:20']);
    // 季節の時限を全部まとめると、土曜の午前と講習の昼が 1 つの時間帯につながってしまう
    expect(rowLabels(weeks[1].days[0])).toEqual(['1限 18:30', '2限 19:25', '3限 20:20']);
    expect(rowLabels(weeks[1].days[2])).toEqual(['1限 9:00', '2限 10:15', '3限 11:30', '4限 13:20', '5限 14:35']);
  });

  it('日付の読めないラベルは最後に「日付の読めない日」として並べる (落とさない)', () => {
    const p = project({ dates: [...DATES, P(6, '補習日')] });
    p.tabs[3].config.activeDateIds = [4, 6];
    const { weeks } = weeksOf(p);
    const last = weeks[weeks.length - 1];
    expect(last.label).toBe('日付の読めない日');
    expect(last.days.map(d => [d.dateText, d.weekday])).toEqual([['補習日', null]]);
  });
});

describe('labelPeriodGroup', () => {
  it('短い名前が重ならなければそのまま、時刻は頭の 0 を落とす', () => {
    const labels = labelPeriodGroup([P(1, '1限 (9:00~10:00)'), P(2, '補習')]);
    expect(labels.get(1)).toEqual({ label: '1限', time: '9:00', band: '' });
    expect(labels.get(2)).toEqual({ label: '補習', time: '', band: '' });
  });

  it('重なれば時間帯で書き分け、「N限」でない名前は残す', () => {
    const labels = labelPeriodGroup([P(1, '1限 (13:00~14:00)'), P(2, '補習 (14:10~15:00)'), P(3, '1限 (18:30~19:30)')]);
    expect(labels.get(1).label).toBe('昼1');
    expect(labels.get(2).label).toBe('補習');
    expect(labels.get(3).label).toBe('夜1');
  });
});

describe('splitTeacherSheets', () => {
  const rows = (n, prefix) => Array.from({ length: n }, (_, i) => ({ teacher: { name: `${prefix}${i}` } }));
  const g = (label, n) => ({ key: label, label, rows: rows(n, label) });

  it('12 人までは 1 枚 (見出しなし)', () => {
    const sheets = splitTeacherSheets([g('英語', 5), g('数学', 7)]);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].label).toBe('');
    expect(sheets[0].rows).toHaveLength(12);
  });

  it('超えたら教科のまとまりの切れ目で分け、前から詰める', () => {
    const sheets = splitTeacherSheets([g('英語', 5), g('数学', 5), g('国語', 4)]);
    expect(sheets.map(s => [s.label, s.rows.length])).toEqual([['英語・数学', 10], ['国語', 4]]);
  });

  it('1 つのまとまりで超えるときは 12 人ずつ', () => {
    const sheets = splitTeacherSheets([g('数学', 14), g('理科', 3)]);
    expect(sheets.map(s => [s.label, s.rows.length])).toEqual([['数学（1/2）', 12], ['数学（2/2）・理科', 5]]);
  });
});

describe('名前の略', () => {
  it('枠の名前は末尾の「演習」を落とす', () => {
    expect(frameShortName('直前ポイント演習')).toBe('直前ポイント');
    expect(frameShortName('冬期講習')).toBe('冬期講習');
    expect(frameShortName('演習')).toBe('演習');
  });

  it('科目は 2 文字なら頭の 1 文字', () => {
    expect(subjectShort('数学')).toBe('数');
    expect(subjectShort('理科')).toBe('理');
    expect(subjectShort('理科基礎')).toBe('理科基礎');
  });
});
