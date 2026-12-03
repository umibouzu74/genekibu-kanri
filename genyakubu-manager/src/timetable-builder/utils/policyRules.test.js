import { describe, expect, it } from 'vitest';
import { buildPolicyHints, computePolicyFindings, computeSubjectDupItems, policyMisfit, resolvePolicyRules } from './policyRules';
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

  it('2コマ連続: バイトの 3 コマ連続は違反、1 コマだけは注意、1日3コマ以上OK は違反にしない', () => {
    const three = (t) => ({
      [makeKey(1, 1, 1)]: { subject: '英語', teacher: t },
      [makeKey(1, 2, 1)]: { subject: '数学', teacher: t },
      [makeKey(1, 3, 1)]: { subject: '国語', teacher: t },
    });
    const rules = [{ id: 1, kind: 'pairShift', categories: ['part-time'] }];
    const p = project({ ...three('川井'), [makeKey(2, 1, 2)]: { subject: '英語', teacher: '井上' } }, rules);
    const f = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART));
    expect(f.map(x => [x.level, x.teacher, x.dateLabel])).toEqual([
      ['violation', '川井', '1/14(水)'],
      ['caution', '井上', '1/15(木)'],
    ]);
    expect(f[0].key).toBe(makeKey(1, 3, 1));
    const exempt = computePolicyFindings(p, resolvePolicyRules(p, CATS, PART, { 川井: ['threePlus'] }));
    expect(exempt.map(x => x.teacher)).toEqual(['井上']);
    // 自動作成へ渡す手がかり
    expect(buildPolicyHints(resolvePolicyRules(p, CATS, PART, { 川井: ['threePlus'] }))).toEqual([
      { kind: 'pairShift', mode: 'avoid', teachers: ['川井', '井上'], tabIds: null, windowPeriodIds: [1, 2, 3], threePlus: ['川井'] },
    ]);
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

  it('自動作成の判定: 3 コマ連続になる / すぐ前の時限に入っていない', () => {
    const order = [1, 2, 3];
    expect(policyMisfit({ kind: 'pairShift', threePlus: [] }, '川井', 3, order, new Set([1, 2]))).toBe(true);
    expect(policyMisfit({ kind: 'pairShift', threePlus: [] }, '川井', 2, order, new Set([1]))).toBe(false);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 1, order, undefined)).toBe(false);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 3, order, new Set([1]))).toBe(true);
    expect(policyMisfit({ kind: 'earlyPeriods', threePlus: [] }, '小松', 2, order, new Set([1]))).toBe(false);
  });
});
