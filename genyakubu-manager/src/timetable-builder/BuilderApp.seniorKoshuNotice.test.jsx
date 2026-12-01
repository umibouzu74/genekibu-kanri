// @vitest-environment jsdom
// 本体の「高校・予備校の講習」の未取り込みを時間割の上で知らせる (2026-12-01)。
// 本体に講習を足したまま取り込んでいないと「未取り込み N 件」が出て、そこから講師不在・NG の
// 取り込み欄へ飛べ、取り込めば消える。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import BuilderApp from './BuilderApp';
import { seasonStorage } from './utils/seasons';

const T = (name) => ({ name, subjects: ['数学'], ngSlots: [], ngClasses: [], priorityClasses: [] });
const project = {
  version: 4,
  name: '2026 冬期講習 中123',
  createdAt: '2026-11-25T00:00:00.000Z',
  updatedAt: '2026-11-25T00:00:00.000Z',
  teachers: [T('半田')],
  activeTabId: 1,
  dates: [{ id: 1, label: '12/25(金)' }],
  periods: [{ id: 1, label: '3限 (15:20~16:20)' }],
  tabs: [{
    id: 1,
    name: '中3',
    config: { classes: [{ id: 1, label: '3B' }], subjectCounts: { 数学: 1 } },
    schedule: { 'd1-p1-c1': { subject: '数学', teacher: '半田' } },
  }],
  subjects: ['数学'],
  subjectColors: {},
  combinedGroups: [],
  externalCounts: {},
  externalSessions: [],
  externalSessionPresets: [],
  snapshots: [],
};
// 本体の expandSeniorKoshu の 1 件 (予備校 Ⅰ期 私大数学(D) 14:40-16:10)
const ITEMS = [{
  key: '1:2:3:2026-12-25',
  teacher: '半田',
  date: '2026-12-25',
  time: '14:40-16:10',
  termName: '予備校 Ⅰ期',
  periodName: '予備校3限',
  place: '本校',
  grade: '高3',
  course: '私大数学(D)',
}];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('builder.onboarding_seen', '1');
  localStorage.setItem(seasonStorage('winter').storageKey, JSON.stringify(project));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('BuilderApp: 高校・予備校の講習の未取り込み', () => {
  it('未取り込みの件数を出し、取り込み欄へ飛び、取り込んだら消える', async () => {
    render(<BuilderApp season="winter" seniorKoshuItems={ITEMS} />);
    await screen.findByLabelText('強調表示');
    const notice = screen.getByRole('region', { name: '高校・予備校の講習の未取り込み' });
    expect(notice.textContent).toContain('本体の高校・予備校の講習に未取り込み 1 件');
    // 取り込む前は時間割の NG にならない
    expect(document.getElementById('select-1-1-1-cell').textContent).not.toContain('NG設定違反');

    fireEvent.click(within(notice).getByRole('button', { name: /講師不在・NG の取り込み欄を開く/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('tab', { name: '📅 講師不在・NG' })).toHaveAttribute('aria-selected', 'true');
    const section = screen.getByRole('region', { name: /本体の「高校・予備校の講習」を取り込む/ });
    expect(document.activeElement).toBe(section);
    fireEvent.click(within(section).getByRole('button', { name: '取り込む' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '設定を閉じる' }));

    expect(screen.queryByRole('region', { name: '高校・予備校の講習の未取り込み' })).toBeNull();
    // 取り込んだら時間割でも NG (予備校 14:40-16:10 と 3限 15:20〜 が重なる)
    expect(document.getElementById('select-1-1-1-cell').textContent).toContain('NG設定違反');
  });

  it('本体に予定が無ければ何も出さない', async () => {
    render(<BuilderApp season="winter" />);
    await screen.findByLabelText('強調表示');
    expect(screen.queryByRole('region', { name: '高校・予備校の講習の未取り込み' })).toBeNull();
  });
});
