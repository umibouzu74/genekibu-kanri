import { describe, expect, it } from 'vitest';
import {
  buildProjectAvailabilitySummary,
  collectAssignedLessons,
  lessonsText,
  paginateSummaryDays,
  readAttendanceGapMinutes,
  selectSummaryTeachers,
  summaryCellText,
  summaryPeriodHeading,
  summaryRangeOptions,
  surveyDaysForRange,
} from './availabilitySummary';
import { buildSummaryDays } from './availabilitySummary';
import { computeSurveyDays } from './availability';
import { makeKey } from './scheduleKey';

const P = (id, label, extra = {}) => ({ id, label, ...extra });

// 昼 (1〜3限) と夜 (5限) の時限。3限と5限の間は 2 時間以上あく
const PERIODS = [
  P(1, '1限 (13:00~14:00)'),
  P(2, '2限 (14:10~15:10)'),
  P(3, '3限 (15:20~16:20)'),
  P(5, '1限 (18:30~19:30)'),
];

const teacher = (name, subjects, extra = {}) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

function project(overrides = {}) {
  return {
    name: '2026 冬期講習 中123',
    updatedAt: '2026-12-01T00:00:00.000Z',
    dates: [P(1, '12/25(金)'), P(2, '12/26(土)'), P(3, '12/28(月)')],
    periods: PERIODS,
    subjects: ['英語', '数学'],
    combinedGroups: [],
    teachers: [
      teacher('半田', ['数学'], {
        availability: {
          '12/25(金)': { '1限 (13:00~14:00)': 'ok', '2限 (14:10~15:10)': 'ok', '3限 (15:20~16:20)': 'ng', '1限 (18:30~19:30)': 'maybe' },
          '12/26(土)': { '1限 (13:00~14:00)': 'maybe' },
        },
        availabilityMemo: '2月以降の予定は全くあてになりません',
      }),
      teacher('石原', ['英語']),
      teacher('片岡', ['英語'], { availability: { '12/28(月)': { '1限 (13:00~14:00)': 'ok' } } }),
      teacher('未定', ['英語', '数学']),
    ],
    tabs: [{
      id: 1,
      name: '中3',
      config: { classes: [P(1, '3A'), P(2, '3B')], subjectCounts: {} },
      schedule: {
        // 12/25: 1限 3A・3B 合同 (1 コマ) + 2限 3B + 夜 3A → 昼のかたまり + 夜 = 2 出勤
        [makeKey(1, 1, 1)]: { subject: '数学', teacher: '半田' },
        [makeKey(1, 1, 2)]: { subject: '数学', teacher: '半田' },
        [makeKey(1, 2, 2)]: { subject: '数学', teacher: '半田' },
        [makeKey(1, 3, 1)]: { subject: '数学', teacher: '半田' },
        [makeKey(1, 5, 1)]: { subject: '数学', teacher: '半田' },
        // 12/26: 3限 (未記入なのに入っている)
        [makeKey(2, 3, 2)]: { subject: '数学', teacher: '半田' },
        // 石原は回答なし (未回答) だが入っている
        [makeKey(3, 1, 1)]: { subject: '英語', teacher: '石原' },
        [makeKey(3, 2, 1)]: { subject: '英語', teacher: '未定' },
      },
    }],
    ...overrides,
  };
}

describe('collectAssignedLessons', () => {
  it('同じ日・時限・講師・科目 (合同) は 1 コマ、未定は数えない', () => {
    const idx = collectAssignedLessons(project());
    const handa = idx.get('半田');
    expect(lessonsText(handa.get('12/25(金)-1限 (13:00~14:00)'))).toBe('3A・3B');
    expect(lessonsText(handa.get('12/25(金)-2限 (14:10~15:10)'))).toBe('3B');
    expect(idx.has('未定')).toBe(false);
  });

  it('タブの使う日・時限の外のセルは数えない', () => {
    const p = project();
    p.tabs[0].config.activeDateIds = [1, 2];
    const idx = collectAssignedLessons(p);
    expect(idx.has('石原')).toBe(false);
  });

  it('丸ごと合同のクラスは「3A・3B」の 1 クラス', () => {
    const p = project();
    p.tabs[0].config.classes = [P(1, '3A'), P(2, '3B', { mergedInto: 1 })];
    const idx = collectAssignedLessons(p);
    expect(lessonsText(idx.get('半田').get('12/25(金)-2限 (14:10~15:10)'))).toBe('');
    expect(lessonsText(idx.get('半田').get('12/25(金)-1限 (13:00~14:00)'))).toBe('3A・3B');
  });
});

describe('selectSummaryTeachers', () => {
  const base = (p, extra = {}) => {
    const answered = new Set(['半田', '片岡']);
    return selectSummaryTeachers({
      teachers: p.teachers,
      subjects: p.subjects,
      onlyPartTime: false,
      showUnanswered: false,
      answeredNames: answered,
      assigned: collectAssignedLessons(p),
      ...extra,
    });
  };

  it('回答のない講師は外すが、時間割に入っていれば出す。未定は出さない', () => {
    const sel = base(project());
    const names = sel.groups.flatMap(g => g.teachers.map(t => t.name));
    expect(names).toEqual(expect.arrayContaining(['半田', '石原', '片岡']));
    expect(names).not.toContain('未定');
    const p2 = project();
    p2.tabs[0].schedule = {};
    const sel2 = base(p2);
    expect(sel2.groups.flatMap(g => g.teachers.map(t => t.name))).not.toContain('石原');
    expect(sel2.hiddenUnanswered).toBe(1);
  });

  it('バイトのみ: バイト一覧の講師だけ (一覧に居なければ絞らない)。退職は出さない', () => {
    const sel = base(project(), { onlyPartTime: true, partTimeNames: ['半田'] });
    expect(sel.partTimeOnly).toBe(true);
    expect(sel.groups.flatMap(g => g.teachers.map(t => t.name))).toEqual(['半田']);
    expect(sel.countTeachers.map(t => t.name)).toEqual(['半田']);
    const none = base(project(), { onlyPartTime: true, partTimeNames: ['本体だけの人'] });
    expect(none.partTimeOnly).toBe(false);
    const retired = base(project(), { retiredNames: ['半田'] });
    expect(retired.groups.flatMap(g => g.teachers.map(t => t.name))).not.toContain('半田');
  });
});

describe('buildProjectAvailabilitySummary', () => {
  const build = (p = project(), extra = {}) => buildProjectAvailabilitySummary(p, { onlyPartTime: false, showUnanswered: false, ...extra }).summary;

  it('マスは回答の記号 + 入れたクラス。× / 未記入なのに入っているマスに印', () => {
    const s = build();
    const handa = s.rows.find(r => r.teacher.name === '半田');
    expect(summaryCellText(handa.cells.get('12/25(金)-1限 (13:00~14:00)'))).toBe('○ 3A・3B');
    const ng = handa.cells.get('12/25(金)-3限 (15:20~16:20)');
    expect(summaryCellText(ng)).toBe('× 3A');
    expect(ng.alert).toBe('ng');
    const blank = handa.cells.get('12/26(土)-3限 (15:20~16:20)');
    expect(summaryCellText(blank)).toBe('3B');
    expect(blank.alert).toBe('blank');
    // 入っていない ○ は印なし
    expect(handa.cells.get('12/28(月)-1限 (13:00~14:00)').alert).toBeNull();
  });

  it('未回答の講師は未記入でも印を付けない (未回答と分けて出す)', () => {
    const s = build();
    const ishihara = s.rows.find(r => r.teacher.name === '石原');
    expect(ishihara.answered).toBe(false);
    const cell = ishihara.cells.get('12/28(月)-1限 (13:00~14:00)');
    expect(summaryCellText(cell)).toBe('3A');
    expect(cell.alert).toBeNull();
  });

  it('集計: ○の日数 / △の日数 (○ の無い日) / 入れたコマ (合同は 1) / 出勤日数 (昼と夜は 2、続けば 1)', () => {
    const s = build();
    const handa = s.rows.find(r => r.teacher.name === '半田');
    expect(handa.stats.okDays).toBe(1); // 12/25
    expect(handa.stats.maybeDays).toBe(1); // 12/26 (△ だけ)
    expect(handa.stats.koma).toBe(5); // 12/25: 1・2・3限 + 夜、12/26: 3限
    // 12/25: 昼 (13:00-16:20) + 夜 (18:30-) = 2、12/26: 1
    expect(handa.stats.attendanceDays).toBe(3);
  });

  it('空き時間を広くすると昼と夜が 1 回の出勤になる (バイト出勤表と同じ数え方)', () => {
    const s = build(project(), { gapMinutes: 180 });
    expect(s.rows.find(r => r.teacher.name === '半田').stats.attendanceDays).toBe(2);
  });

  it('○ の人数は画面と同じ講師 (バイトのみの後の全員) で数え、備考メモを並べる', () => {
    const s = build();
    expect(s.slotCounts.get('12/25(金)-1限 (13:00~14:00)')).toEqual({ ok: 1, maybe: 0 });
    expect(s.slotCounts.get('12/25(金)-1限 (18:30~19:30)')).toEqual({ ok: 0, maybe: 1 });
    expect(s.memos).toEqual([{ name: '半田', memo: '2月以降の予定は全くあてになりません' }]);
  });
});

describe('時限の見出し・範囲・ページ割り', () => {
  it('時限の見出しは「1限 13:00〜」(昼と夜の 1 限を見分ける)', () => {
    expect(summaryPeriodHeading(P(1, '1限 (13:00~14:00)'))).toBe('1限 13:00〜');
    expect(summaryPeriodHeading(P(5, '1限 (18:30~19:30)'))).toBe('1限 18:30〜');
    expect(summaryPeriodHeading(P(9, '補習'))).toBe('補習');
  });

  it('範囲: 枠ごとにその枠のタブの日だけ', () => {
    const p = project({
      frames: [{ id: 10, name: '冬期講習', periodIds: [1, 2, 3, 5] }, { id: 11, name: '弱点補強演習', periodIds: [1] }],
    });
    p.tabs = [
      { ...p.tabs[0], config: { ...p.tabs[0].config, frameId: 10, activeDateIds: [1, 2] } },
      { id: 2, name: '土曜', schedule: {}, config: { classes: [P(1, '3S')], subjectCounts: {}, frameId: 11, activeDateIds: [3], activePeriodIds: [1] } },
    ];
    expect(summaryRangeOptions(p).map(o => o.label)).toEqual(['全期間', '冬期講習', '弱点補強演習']);
    const days = surveyDaysForRange(p, 'frame:11').filter(d => d.periods.length > 0);
    expect(days.map(d => d.date.label)).toEqual(['12/28(月)']);
    expect(days[0].periods.map(x => x.id)).toEqual([1]);
    expect(summaryRangeOptions(project())).toEqual([{ key: 'all', label: '全期間' }]);
  });

  it('ページ割り: 1 枚に収まれば改ページしない。超えたら週 (月〜土) の切れ目で分ける', () => {
    const days = buildSummaryDays(computeSurveyDays(project()));
    // 12/25(金)・12/26(土) と 12/28(月) は別の週
    expect(paginateSummaryDays(days, { baseYmd: '2026-12-01' }).map(p => p.map(d => d.date.label))).toEqual([
      ['12/25(金)', '12/26(土)', '12/28(月)'],
    ]);
    expect(paginateSummaryDays(days, { baseYmd: '2026-12-01', maxColumns: 8 }).map(p => p.map(d => d.date.label))).toEqual([
      ['12/25(金)', '12/26(土)'],
      ['12/28(月)'],
    ]);
  });

  it('バイト出勤表の空き時間はこの端末の値を読む (無い・壊れていれば 60 分)', () => {
    const storage = (v) => ({ getItem: () => v });
    expect(readAttendanceGapMinutes(storage('90'))).toBe(90);
    expect(readAttendanceGapMinutes(storage(null))).toBe(60);
    expect(readAttendanceGapMinutes(storage('{'))).toBe(60);
    expect(readAttendanceGapMinutes(storage('7'))).toBe(60);
  });
});
