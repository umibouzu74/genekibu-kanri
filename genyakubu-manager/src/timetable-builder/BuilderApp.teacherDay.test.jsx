// @vitest-environment jsdom
// 講習時間割作成の「講師別（1日）」(2026-11-30)。ツールバーの表示の切替で、全タブ +
// 本体の高校・予備校の講習 + 通常授業を合算したタイムラインに切り替わるか。作成中の
// タブも出る・移動 / 重なりが既存の基準で強調される・切り替えても project を書かない。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import BuilderApp from './BuilderApp';
import { seasonStorage } from './utils/seasons';

const T = (name, ...subjects) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [] });
const project = {
  version: 4,
  name: '2026 冬期講習',
  createdAt: '2026-11-25T00:00:00.000Z',
  updatedAt: '2026-11-25T00:00:00.000Z',
  // 作成中 (本体の月間にはまだ出ない) でも、この画面では出す
  publishState: 'draft',
  teachers: [T('石原', '英語'), T('半田', '数学'), T('河野', '理科'), T('未定')],
  activeTabId: 1,
  dates: [{ id: 1, label: '1/4(月)' }, { id: 2, label: '1/8(金)' }],
  periods: [{ id: 1, label: '夜1限 (18:30~19:20)' }, { id: 2, label: '夜3限 (20:20~21:10)' }],
  tabs: [
    {
      id: 1,
      name: '中1・2',
      config: { classes: [{ id: 1, label: '1A' }], subjectCounts: {} },
      schedule: { 'd1-p1-c1': { subject: '英語', teacher: '石原' } },
    },
    {
      id: 2,
      name: '中3',
      config: { classes: [{ id: 1, label: '3S', room: '501' }], subjectCounts: {} },
      schedule: {
        'd1-p2-c1': { subject: '数学', teacher: '半田' },
        'd2-p1-c1': { subject: '数学', teacher: '半田' },
      },
    },
  ],
  subjects: ['英語', '数学', '理科'],
  subjectColors: {},
  combinedGroups: [],
  externalCounts: {},
  externalSessions: [],
  externalSessionPresets: [],
  snapshots: [],
};
// 本体の高校・予備校の講習 (utils/seniorKoshu.expandSeniorKoshu の形)。石原は亀井町の高校①
// (〜18:10) のあと 20 分で夜1限
const SENIOR = [
  {
    key: '1:2027-01-04', lessonId: 1, teacher: '石原', date: '2027-01-04', time: '16:40-18:10',
    termName: '高1・高2 Ⅱ期', periodName: '高校①', place: '亀井町', grade: '高1', course: '英語 総合', memo: '',
  },
  {
    key: '2:2027-01-04', lessonId: 2, teacher: '伊藤', date: '2027-01-04', time: '12:25-13:35',
    termName: '高3 Ⅱ期', periodName: '予備校3限', place: '本校', grade: '高3', course: '共通テスト英語', memo: '',
  },
];
// 本体の通常授業 (金曜)。1/8 は半田の講習の夜1限 (18:30〜19:20) と重なる
const SLOTS = [
  { id: 1, day: '金', time: '19:00-20:20', grade: '高2', cls: '', room: '亀21', subj: '高松高 文系数学', teacher: '半田', note: '' },
];
const SUBJECTS = [
  { id: 1, name: '英語', aliases: ['英'] },
  { id: 4, name: '数学', aliases: ['数'] },
  { id: 5, name: '理科', aliases: ['化学'] },
];
const KEY = seasonStorage('winter').storageKey;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('builder.onboarding_seen', '1');
  localStorage.setItem(KEY, JSON.stringify(project));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const open = (props = {}) =>
  render(
    <BuilderApp
      season="winter"
      seniorKoshuItems={SENIOR}
      regularSlots={SLOTS}
      subjects={SUBJECTS}
      teacherCategoriesByYear={{ 2026: { 石原: 'genyaku-fulltime', 半田: 'yobiko', 伊藤: 'yobiko' } }}
      {...props}
    />,
  );
const rowsOf = (subject) =>
  [...document.querySelectorAll(`.tdl-main .tdl-group[data-subject="${subject}"] .tdl-row[data-teacher]`)].map(
    (r) => r.dataset.teacher,
  );
const switchTo = (name) => fireEvent.click(screen.getByRole('radio', { name }));

describe('BuilderApp: 講師別（1日）', () => {
  it('表示の切替で、全タブ + 高校・予備校の講習を合算したタイムラインになる (作成中のタブも)', async () => {
    open();
    await screen.findByLabelText('強調表示');
    expect(screen.getByRole('radio', { name: '時間割' })).toHaveAttribute('aria-checked', 'true');
    const before = localStorage.getItem(KEY);

    switchTo('講師別（1日）');
    expect(screen.getByRole('radio', { name: '講師別（1日）' })).toHaveAttribute('aria-checked', 'true');
    // 今日以降で最初の講習の日 (1/4)
    expect(screen.getByLabelText('表示する日')).toHaveValue('2027-01-04');
    expect(screen.getByRole('heading', { name: /2027年1月4日\(月\) 講師別タイムライン/ })).toBeInTheDocument();
    // 中1・2 のタブ (石原)・中3 のタブ (半田)・高校・予備校の講習 (石原・伊藤) が 1 枚に
    expect(rowsOf('英語')).toEqual(['石原', '伊藤']);
    expect(rowsOf('数学')).toEqual(['半田']);
    const ishihara = document.querySelector('.tdl-row[data-teacher="石原"]');
    expect([...ishihara.querySelectorAll('.tdl-bar')].map((b) => b.querySelector('.tdl-bar-text').textContent)).toEqual([
      '高1 英語 総合',
      '1A',
    ]);
    // 作成中のタブのコマには「作」
    expect(within(ishihara).getByText('作')).toBeInTheDocument();
    // 亀井町 (〜18:10) → 本校 (18:30〜) は 20 分 = 移動が間に合わない (時間割の NG:移動と同じ基準)
    expect(ishihara.querySelector('.tdl-link').dataset.travel).toBe('ng');
    expect(screen.getByText(/のあと 20分で/, { selector: '.tdl-notices span' })).toBeInTheDocument();

    // 時間割のグリッドとその操作は出さない (タブ・強調・自動作成・時間割の印刷)
    expect(screen.queryByRole('tablist', { name: '学年タブ' })).toBeNull();
    expect(screen.queryByLabelText('強調表示')).toBeNull();
    expect(document.querySelector('.print-container')).toBeNull();
    expect(screen.queryByRole('button', { name: '🖨️ まとめて' })).toBeNull();
    expect(screen.queryByRole('button', { name: /自動作成/ })).toBeNull();
    // 切り替えただけでは project を書かない (閲覧者でも保存が走らない)
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(sessionStorage.getItem('builder.view_mode')).toBe('teacherDay');

    switchTo('時間割');
    expect(await screen.findByLabelText('強調表示')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: '学年タブ' })).toBeInTheDocument();
    expect(document.querySelector('.tdl-day')).toBeNull();
  });

  it('通常授業の動いている日は通常授業も合算し、講習のコマとの重なりを強調する', async () => {
    sessionStorage.setItem('builder.view_mode', 'teacherDay');
    sessionStorage.setItem('builder.teacher_day.winter', JSON.stringify({ date: '2027-01-08' }));
    open();
    // 前に見ていた表示・日付で開く
    expect(await screen.findByLabelText('表示する日')).toHaveValue('2027-01-08');
    const handa = document.querySelector('.tdl-row[data-teacher="半田"]');
    const bars = [...handa.querySelectorAll('.tdl-bar')];
    expect(bars.map((b) => b.querySelector('.tdl-bar-text').textContent)).toEqual(['3S', '高2 高松高']);
    expect(bars.every((b) => b.classList.contains('tdl-bar--overlap'))).toBe(true);
    // 通常授業は教室から亀井町
    expect(within(bars[1]).getByText('亀')).toBeInTheDocument();
    expect(screen.getByText(/時間が重なっています/, { selector: '.tdl-notices span' })).toBeInTheDocument();
  });

  it('全員表示で、講習の講師マスタの講師 (「未定」以外) をコマが無くても担当科目のところに出す', async () => {
    sessionStorage.setItem('builder.view_mode', 'teacherDay');
    open();
    await screen.findByLabelText('表示する日');
    expect(rowsOf('理科')).toEqual([]);
    fireEvent.click(screen.getByLabelText('全員表示'));
    expect(rowsOf('理科')).toEqual(['河野']);
    expect(document.querySelector('.tdl-row[data-teacher="未定"]')).toBeNull();
  });
});
