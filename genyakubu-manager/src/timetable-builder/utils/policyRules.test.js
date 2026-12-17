import { describe, expect, it } from 'vitest';
import {
  buildPolicyHints,
  computePolicyFindings,
  computeSubjectDupItems,
  pairShiftTooLongByTime,
  policyMisfit,
  regularDaySpans,
  resolvePolicyRules,
} from './policyRules';
import { normalizePolicyRules } from './policyRuleShape';
import { makeKey } from './scheduleKey';

const T = (name) => ({ name, subjects: ['英語', '数学', '国語'], ngSlots: [], ngClasses: [], priorityClasses: [] });

const project = (schedule, rules) => ({
  name: 'x',
  teachers: [T('小松'), T('川井'), T('井上'), T('未定')],
  dates: [{ id: 1, label: '1/14(水)' }, { id: 2, label: '1/15(木)' }],
  periods: [
    { id: 3, label: '3限 (19:40~20:30)' },
    { id: 1, label: '1限 (16:30~17:20)' },
    { id: 2, label: '2限 (18:40~19:30)' },
  ],
  activeTabId: 1,
  tabs: [{ id: 1, name: '中1・中2', config: { classes: [{ id: 1, label: '1S' }, { id: 2, label: '2S' }], subjectCounts: {} }, schedule }],
  subjects: ['英語', '数学', '国語'],
  combinedGroups: [],
  policyRules: rules,
});
const CATS = { 小松: 'yobiko', 川井: 'genyaku-parttime', 井上: 'genyaku-parttime' };
const PART = ['川井', '井上'];

describe('方針のチェック', () => {
  it('ルールの形をそろえる (知らない種類・対象のいないルールは落とす、既定の自動作成の扱いは持たない)', () => {
    expect(normalizePolicyRules([
      { kind: 'earlyPeriods', categories: ['yobiko'], fromTime: '18:30', solver: 'avoid' },
      { kind: 'pairShift', categories: [] },
      { kind: 'nope', categories: ['yobiko'] },
      { kind: 'pairShift', teachers: ['川井'], solver: 'block', tabIds: [1] },
    ])).toEqual([
      { id: 1, kind: 'earlyPeriods', categories: ['yobiko'], fromTime: '18:30' },
      { id: 2, kind: 'pairShift', teachers: ['川井'], tabIds: [1], solver: 'block' },
    ]);
  });

  it('早い時限から: 夜 (18:30〜) の 1 コマは 2限、2 コマなら 2限・3限。外れたら警告', () => {
    const p = project(
      {
        [makeKey(1, 3, 1)]: { subject: '英語', teacher: '小松' }, // 1/14 3限だけ → 2限のはず
        [makeKey(2, 2, 1)]: { subject: '英語', teacher: '小松' }, // 1/15 2限 → よい
        [makeKey(1, 1, 1)]: { subject: '数学', teacher: '小松' }, // 夕方 (時間帯の外) は数えない
      },
      [{ id: 1, kind: 'earlyPeriods', categories: ['yobiko'], fromTime: '18:30' }],
    );
    const f = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ level: 'warning', teacher: '小松', dateLabel: '1/14(水)', key: makeKey(1, 3, 1), classLabels: ['1S'] });
    expect(f[0].reasons[0]).toBe('早い時限から: 1コマなら 2限 (いまは 3限)');
  });

  it('2コマ連続: 1 回の出勤で 3 コマ以上は違反 (本体の授業も数える)、1日3コマ以上OK は違反にしない', () => {
    const rules = [{ id: 1, kind: 'pairShift', categories: ['part-time'] }];
    // 川井 1/14 2限 (18:40〜19:30)・3限 (19:40〜20:30) + 通常授業 20:35〜 = 1 回の出勤で 3 コマ
    const p = project({
      [makeKey(1, 2, 1)]: { subject: '英語', teacher: '川井' },
      [makeKey(1, 3, 1)]: { subject: '数学', teacher: '川井' },
    }, rules);
    const busy = { 川井: { '1/14(水)': [{ time: '20:35-21:25', label: '中2AB 英語' }] } };
    const f = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART), busy);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ level: 'violation', teacher: '川井', dateLabel: '1/14(水)', key: makeKey(1, 3, 1) });
    expect(f[0].reasons).toEqual(['3コマ連続 (2限・3限・通常20:35)。2コマ連続の方針']);
    // 通常授業が無ければ 2 コマでよい
    expect(computePolicyFindings(p, resolvePolicyRules(p, CATS, PART))).toEqual([]);
    // 講師メモの「1日3コマ以上OK」
    expect(computePolicyFindings(p, resolvePolicyRules(p, CATS, PART, { 川井: ['threePlus'] }), busy)).toEqual([]);
    // 講習 1 コマ + 通常授業 2 コマも 3 コマ (講習のセルを指す)
    const p1 = project({ [makeKey(1, 2, 1)]: { subject: '英語', teacher: '川井' } }, rules);
    const busy2 = { 川井: { '1/14(水)': [{ time: '19:40-20:30', label: '中2AB 英語' }, { time: '20:35-21:25', label: '中2C 英語' }] } };
    const f1 = computePolicyFindings(p1, resolvePolicyRules(p1, CATS, PART), busy2);
    expect(f1.map(x => [x.level, x.key, x.reasons[0]])).toEqual([
      ['violation', makeKey(1, 2, 1), '3コマ連続 (2限・通常19:40・通常20:35)。2コマ連続の方針'],
    ]);
    // 自動作成へ渡す手がかり (空き時間を渡すと「2コマ連続」に付く)
    expect(buildPolicyHints(resolvePolicyRules(p, CATS, PART, { 川井: ['threePlus'] }))).toEqual([
      { kind: 'pairShift', mode: 'avoid', teachers: ['川井', '井上'], tabIds: null, windowPeriodIds: [1, 2, 3], threePlus: ['川井'] },
    ]);
    expect(buildPolicyHints(resolvePolicyRules(p, CATS, PART), 90)[0].gapMinutes).toBe(90);
  });

  it('2コマ連続: 間が 1 時間以上あくと別の出勤 (講習だけでも、1 コマだけの出勤は注意)', () => {
    const rules = [{ id: 1, kind: 'pairShift', categories: ['part-time'] }];
    // 川井 1/14 1限 (16:30〜17:20) と 2限・3限: 1限のあと 80 分あく = 2 回の出勤
    const p = project({
      [makeKey(1, 1, 1)]: { subject: '英語', teacher: '川井' },
      [makeKey(1, 2, 1)]: { subject: '数学', teacher: '川井' },
      [makeKey(1, 3, 1)]: { subject: '国語', teacher: '川井' },
      [makeKey(2, 1, 2)]: { subject: '英語', teacher: '井上' },
    }, rules);
    const f = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART));
    expect(f.map(x => [x.level, x.teacher, x.key, x.reasons[0]])).toEqual([
      ['caution', '川井', makeKey(1, 1, 1), '1 コマだけの出勤 (ほかの授業と 60 分以上あき、その日 2 回の出勤)'],
      ['caution', '井上', makeKey(2, 1, 2), 'その日 1 コマだけ (2コマ連続の方針)'],
    ]);
  });

  it('2コマ連続: 講習 1 コマのすぐ前後 (間 60 分未満) に通常授業があれば注意を出さない', () => {
    const rules = [{ id: 1, kind: 'pairShift', categories: ['part-time'] }];
    // 井上 1/15 2限 (18:40〜19:30) だけ
    const p = project({ [makeKey(2, 2, 2)]: { subject: '英語', teacher: '井上' } }, rules);
    const resolved = resolvePolicyRules(p, CATS, PART);
    const reasons = (busy, gap) => computePolicyFindings(p, resolved, busy, gap).map(x => x.reasons[0]);
    expect(reasons(null)).toEqual(['その日 1 コマだけ (2コマ連続の方針)']);
    // 19:40 からの通常授業 (間 10 分) → 通常授業 1 コマ + 講習 1 コマでよい
    expect(reasons({ 井上: { '1/15(木)': [{ time: '19:40-20:30', label: '中2C 英語' }] } })).toEqual([]);
    // 前の追加授業 (間 40 分) も同じ
    expect(reasons({ 井上: { '1/15(木)': [{ time: '17:00-18:00', label: '中1 補講', extra: true }] } })).toEqual([]);
    // 間が 60 分以上 = 別の出勤 (その日 2 回)
    expect(reasons({ 井上: { '1/15(木)': [{ time: '20:30-21:20', label: '中2C 英語' }] } })).toEqual([
      '1 コマだけの出勤 (ほかの授業と 60 分以上あき、その日 2 回の出勤)',
    ]);
    // 別の日・不在・時刻の読めない授業は数えない
    expect(reasons({ 井上: { '1/14(水)': [{ time: '19:40-20:30', label: '中2C 英語' }] } })).toEqual(['その日 1 コマだけ (2コマ連続の方針)']);
    expect(reasons({ 井上: { '1/15(木)': [{ time: '', label: '1/15 (研修)', absence: true }, { time: '3限', label: '中2C 英語' }] } })).toEqual([
      'その日 1 コマだけ (2コマ連続の方針)',
    ]);
    // 空き時間はバイト出勤表の値に合わせる (90 分なら 20:30〜 も同じ出勤)
    expect(reasons({ 井上: { '1/15(木)': [{ time: '20:30-21:20', label: '中2C 英語' }] } }, 90)).toEqual([]);
  });

  it('2コマ連続: 時刻の読めない時限があるときは従来どおり時限の並びで数える', () => {
    const rules = [{ id: 1, kind: 'pairShift', categories: ['part-time'] }];
    const p = {
      ...project({
        [makeKey(1, 1, 1)]: { subject: '英語', teacher: '川井' },
        [makeKey(1, 2, 1)]: { subject: '数学', teacher: '川井' },
        [makeKey(1, 3, 1)]: { subject: '国語', teacher: '川井' },
      }, rules),
      periods: [{ id: 1, label: 'A' }, { id: 2, label: 'B' }, { id: 3, label: 'C' }],
    };
    const f = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART));
    expect(f.map(x => [x.level, x.key])).toEqual([['violation', makeKey(1, 3, 1)]]);
  });

  it('同じクラス・同じ日に同じ科目 (⚠2回) の 2 回目のセルを全タブから', () => {
    const p = project({
      [makeKey(1, 1, 1)]: { subject: '英語', teacher: '小松' },
      [makeKey(1, 3, 1)]: { subject: '英語', teacher: '川井' },
      [makeKey(1, 2, 2)]: { subject: '英語', teacher: '井上' },
    }, []);
    const items = computeSubjectDupItems(p);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: makeKey(1, 3, 1), classLabels: ['1S'], subject: '英語', teacher: '川井', reasons: ['同じ日に 2 回 (1限・3限)'] });
  });

  it('自動作成の判定 (時刻): 入れると 1 回の出勤 (本体の授業も) が 3 コマ以上になるか', () => {
    const range = { 1: { startMin: 990, endMin: 1040 }, 2: { startMin: 1120, endMin: 1170 }, 3: { startMin: 1180, endMin: 1230 } };
    const pr = (id) => range[id] || null;
    // 2限・3限 + 通常授業 20:35〜 → 3限を入れると 3 コマ
    const regular = regularDaySpans({ 川井: { '1/14(水)': [{ time: '20:35-21:25', label: 'x' }] } }, '川井', '1/14(水)');
    expect(pairShiftTooLongByTime(3, [2], pr, regular)).toBe(true);
    expect(pairShiftTooLongByTime(3, [2], pr, [])).toBe(false);
    // 1限 (16:30〜17:20) は 2限と 80 分あく = 別の出勤
    expect(pairShiftTooLongByTime(1, [2, 3], pr, [])).toBe(false);
    expect(pairShiftTooLongByTime(1, [2, 3], pr, [], 90)).toBe(true);
    // 時刻の読めない時限があれば null (時限の並びに任せる)
    expect(pairShiftTooLongByTime(4, [2], pr, [])).toBeNull();
  });

  it('自動作成の判定: 3 コマ連続になる / すぐ前の時限に入っていない', () => {
    const order = [1, 2, 3];
    expect(policyMisfit({ kind: 'pairShift', threePlus: [] }, '川井', 3, order, new Set([1, 2]))).toBe(true);
    expect(policyMisfit({ kind: 'pairShift', threePlus: [] }, '川井', 2, order, new Set([1]))).toBe(false);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 1, order, undefined)).toBe(false);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 3, order, new Set([1]))).toBe(true);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 2, order, new Set([1]))).toBe(false);
  });
});
