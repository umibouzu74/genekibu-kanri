// 出勤可能まとめのテスト用の project (2026 冬期の形)。availabilitySummaryLayout.test.js と
// availabilitySummaryExport.test.js が共有する。アプリからは import しない
import { makeKey } from './scheduleKey';

export const P = (id, label, extra = {}) => ({ id, label, ...extra });
export const teacher = (name, subjects, extra = {}) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });

// 2026 冬期 (見本の形): 冬期講習 = 昼 1〜3限 (中3) + 夜 1〜3限 (中1・2)、直前ポイント演習 = 夜の 1〜3限、
// 弱点補強演習 = 土曜の 1〜5限。「1限」が 4 種類ある
export const PERIODS = [
  P(1, '1限 (13:00~14:00)'), P(2, '2限 (14:10~15:10)'), P(3, '3限 (15:20~16:20)'),
  P(4, '1限 (18:30~19:15)'), P(5, '2限 (19:25~20:10)'), P(6, '3限 (20:20~21:05)'),
  P(7, '1限 (18:00~19:00)'), P(8, '2限 (19:10~20:10)'), P(9, '3限 (20:20~21:20)'),
  P(10, '1限 (9:00~10:05)'), P(11, '2限 (10:15~11:20)'), P(12, '3限 (11:30~12:35)'),
  P(13, '4限 (13:20~14:25)'), P(14, '5限 (14:35~15:40)'),
];
export const DATES = [P(1, '12/25(金)'), P(2, '1/6(水)'), P(3, '1/7(木)'), P(4, '1/9(土)'), P(5, '1/12(火)')];

export function summaryFixtureProject(overrides = {}) {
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
