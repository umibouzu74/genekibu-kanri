import { describe, expect, it } from 'vitest';
import { buildProjectStatusText } from './projectStatusText';
import { makeKey } from './scheduleKey';

const T = (name, extra = {}) => ({ name, subjects: ['英語', '数学'], ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

const project = () => ({
  name: '2026冬期',
  teachers: [T('小松', { availability: { '1/14(水)': { '1限 (16:30~17:20)': 'maybe' } } }), T('川井')],
  dates: [{ id: 1, label: '1/14(水)' }, { id: 2, label: '1/15(木)' }],
  periods: [{ id: 1, label: '1限 (16:30~17:20)' }],
  activeTabId: 1,
  tabs: [
    {
      id: 1,
      name: '中1・中2',
      config: { classes: [{ id: 1, label: '1S' }], subjectCounts: {} },
      schedule: {
        [makeKey(1, 1, 1)]: { subject: '英語', teacher: '小松' },
        [makeKey(2, 1, 1)]: { subject: '数学', teacher: '' },
      },
    },
    {
      id: 2,
      name: '中3',
      config: { classes: [{ id: 2, label: '3S' }], subjectCounts: {} },
      schedule: {
        [makeKey(1, 1, 2)]: { subject: '英語', teacher: '川井' },
        [makeKey(2, 1, 2)]: { subject: '数学', teacher: '川井' },
      },
    },
  ],
  subjects: ['英語', '数学'],
  combinedGroups: [],
});

describe('講習時間割の状況のテキスト', () => {
  it('タブごとに空きコマ・違反・△ のコマを並べ、問題の無いタブは「問題なし」', () => {
    const ng = {
      tabId: 1, tabName: '中1・中2', key: makeKey(1, 1, 1), dateLabel: '1/14(水)', periodLabel: '1限 (16:30~17:20)',
      classLabels: ['1S'], subject: '英語', teacher: '小松', reasons: ['手動NG'],
    };
    const dup = { ...ng, reasons: ['同じ日に 2 回 (1限・3限)'], ruleId: 0, kind: 'subjectDup', level: 'warning' };
    const text = buildProjectStatusText(project(), {
      ngList: [ng],
      subjectDupItems: [dup],
      streakViolations: [{ teacher: '川井', dateLabels: ['1/14(水)', '1/15(木)'], maxDays: 1 }],
    }, { generatedAt: '12/3 10:00' });
    const lines = text.split('\n');
    expect(lines[0]).toBe('# 講習時間割の状況 — 2026冬期 (12/3 10:00 時点)');
    expect(lines[1]).toBe('タブ 2 個 / 空きコマ 計 1');
    expect(text).toContain('## 連続出勤日数の上限超 (全タブ)\n- 川井: 1/14(水)・1/15(木) の 2 日続けて (上限 1 日)');
    expect(text).toContain('## 中1・中2 — 空き 1 / 全 2 コマ');
    expect(text).toContain('- 空きコマ (講師の入っていないコマ) (1 件)\n  - 1/15(木) 1限 1S (数学、講師なし)');
    expect(text).toContain('- NG に当たっている割当 (1 件)\n  - 1/14(水) 1限 1S 英語 小松 — 手動NG');
    expect(text).toContain('- 同じクラス・同じ日に同じ科目 (⚠2回) (1 件)');
    expect(text).toContain('- △ (出勤可能調査で相談) のコマ (1 件)\n  - 1/14(水) 1限 1S 英語 小松');
    expect(text).toContain('## 中3 — 空き 0 / 全 2 コマ\n- 問題なし');
  });

  it('長い一覧は 40 件で切って残りの件数を書く', () => {
    const p = project();
    p.dates = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, label: `1/${i + 1}` }));
    p.tabs = [{ ...p.tabs[0], schedule: {} }];
    const text = buildProjectStatusText(p, {});
    expect(text).toContain('- 空きコマ (講師の入っていないコマ) (45 件)');
    expect(text).toContain('  - …ほか 5 件');
  });
});
