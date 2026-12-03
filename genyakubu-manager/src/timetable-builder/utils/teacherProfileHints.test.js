import { describe, expect, it } from 'vitest';
import { applyProfileClasses, flagMapFromProfiles, indexHostProfiles, namesWithFlag } from './teacherProfileHints';
import { planBulkFill, surveyPeriods, surveyWeekdays, weekdayOfDateLabel } from './availabilityBulk';
import { cellDateAttr, cellPeriodAttr } from './cellAttrs';

const teacher = (name, extra = {}) => ({ name, subjects: [], ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

describe('講師メモを講習で読む', () => {
  it('担当したい / 避けたいクラスを講師マスタへ写す (足すだけ・避けたいが優先・講師マスタにいない名前は写さない)', () => {
    const project = { teachers: [teacher('井上', { priorityClasses: ['1C'] }), teacher('片岡')] };
    const index = indexHostProfiles([
      { name: '井上', priorityClasses: ['3SS', '1C'], ngClasses: ['1C'] },
      { name: '片岡', priorityClasses: ['2S'] },
      { name: '外部', priorityClasses: ['3S'] },
    ]);
    const { project: next, changes } = applyProfileClasses(project, index);
    expect(next.teachers[0]).toMatchObject({ priorityClasses: ['3SS'], ngClasses: ['1C'] });
    expect(next.teachers[1]).toMatchObject({ priorityClasses: ['2S'], ngClasses: [] });
    expect(changes.map(c => c.teacher)).toEqual(['井上', '片岡']);
    // もう一度当てても変わらない
    expect(applyProfileClasses(next, index).changes).toEqual([]);
  });

  it('フラグの名前の集合', () => {
    const flags = flagMapFromProfiles(indexHostProfiles([{ name: '井上', flags: ['generous'] }, { name: '片岡', memo: 'x' }]));
    expect(flags).toEqual({ 井上: ['generous'] });
    expect(namesWithFlag(flags, [teacher('片岡'), teacher('井上')], 'generous')).toEqual(['井上']);
  });
});

describe('出勤可能調査の曜日 × 時限でまとめて付ける', () => {
  const cells = [
    { date: '1/14(木)', period: '1限' },
    { date: '1/14(木)', period: '2限' },
    { date: '1/15（金）', period: '1限' },
    { date: '1/21(木)', period: '1限' },
  ];
  it('木曜の 1 限だけ ○、ほかは全部 × (同じ記号のマスは書かない)', () => {
    expect(weekdayOfDateLabel('1/15（金）')).toBe('金');
    expect(surveyWeekdays(cells)).toEqual(['木', '金']);
    expect(surveyPeriods(cells)).toEqual(['1限', '2限']);
    const marks = { '1/21(木)|1限': 'ok', '1/15（金）|1限': 'ok' };
    const writes = planBulkFill(cells, { weekdays: ['木'], periods: ['1限'], mark: 'ok', rest: 'allNg' }, c => marks[`${c.date}|${c.period}`] || null);
    expect(writes).toEqual([
      { mark: 'ok', cells: [cells[0]] },
      { mark: 'ng', cells: [cells[1], cells[2]] },
    ]);
    // 未記入だけ × なら、○ の付いた金曜は変えない
    const blank = planBulkFill(cells, { weekdays: ['木'], periods: ['1限'], mark: 'ok', rest: 'blankNg' }, c => marks[`${c.date}|${c.period}`] || null);
    expect(blank[1]).toEqual({ mark: 'ng', cells: [cells[1]] });
  });
});

describe('セルの位置の属性', () => {
  it('日付は曜日を外し、時限は数字だけ', () => {
    expect(cellDateAttr('1/14(水)')).toBe('1/14');
    expect(cellDateAttr('12/25（金）')).toBe('12/25');
    expect(cellPeriodAttr('1限 (13:00~)')).toBe('1');
    expect(cellPeriodAttr('予備')).toBe('予備');
  });
});
