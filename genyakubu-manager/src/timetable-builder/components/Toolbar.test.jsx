// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import Toolbar from './Toolbar';
import { ProjectContext } from '../contexts/projectContextValue';
import { UIContext } from '../contexts/uiContextValue';
import { EMPTY_PLANNING, PlanningContext } from '../contexts/planningContextValue';
import { makeKey } from '../utils/scheduleKey';

// jsdom は scrollIntoView 未実装なので prototype に spy を生やす。
// 各テストで上書きすると次のテストに mock が漏れるため、保存&復元する。
let originalScrollIntoView;
let scrollSpy;
beforeEach(() => {
  originalScrollIntoView = Element.prototype.scrollIntoView;
  scrollSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollSpy;
});
afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
  cleanup();
});

const defaultAnalysis = () => ({
  errorKeys: [],
  conflictMap: {},
  subjectOrders: {},
  dailySubjectMap: {},
  teacherDailyCounts: {},
  tabErrorCounts: {},
  violations: {
    teacherConflict: { count: 0, firstKey: null },
    teacherNgAssigned: { count: 0, firstKey: null },
    subjectDup: { count: 0, firstKey: null },
    subjectOver: { count: 0, firstKey: null },
    teacherOverDaily: { count: 0, items: [] },
  },
  infeasibilities: {
    noTeacherForSlot: { count: 0, items: [] },
    subjectCapacityShortage: { count: 0, items: [] },
  },
});

// 必要な context value を mock してから Toolbar を render する。
// projectOverrides.analysis は defaultAnalysis() に対する shallow merge
// (violations 等の必須フィールドを毎テストで書き直さなくて良いように)。
function renderToolbar({ projectOverrides = {}, uiOverrides = {}, props = {}, planning = EMPTY_PLANNING } = {}) {
  const { analysis: analysisOverride, ...restProjectOverrides } = projectOverrides;
  const projectValue = {
    analysis: { ...defaultAnalysis(), ...analysisOverride },
    dashboard: { progress: 0, filled: 0, total: 100 },
    historyIndex: 0,
    history: [{}],
    undo: vi.fn(),
    redo: vi.fn(),
    handleClearUnlocked: vi.fn(),
    // SnapshotMenu (Toolbar 内に同梱) が参照する最小 context。
    project: { snapshots: [], teachers: [] },
    activeTab: { id: 1, name: 'メイン' },
    currentSchedule: {},
    currentConfig: { dates: [], periods: [], classes: [] },
    saveSnapshot: vi.fn(),
    applySnapshot: vi.fn(),
    renameSnapshot: vi.fn(),
    removeSnapshot: vi.fn(),
    // E2b: 修正提案のワンクリック適用が参照する。
    toggleTeacherNg: vi.fn(),
    updateGenerationParams: vi.fn(),
    ...restProjectOverrides,
  };
  const uiValue = {
    showConfirm: vi.fn().mockResolvedValue(true),
    showToast: vi.fn(),
    showInput: vi.fn().mockResolvedValue(null),
    ...uiOverrides,
  };
  const defaultProps = {
    isCompact: false,
    setIsCompact: vi.fn(),
    showSummary: false,
    setShowSummary: vi.fn(),
    setShowConfig: vi.fn(),
    isGenerating: false,
    generateProgress: null,
    onGenerate: vi.fn(),
    ...props,
  };

  const utils = render(
    <PlanningContext.Provider value={planning}>
      <ProjectContext.Provider value={projectValue}>
        <UIContext.Provider value={uiValue}>
          <Toolbar {...defaultProps} />
        </UIContext.Provider>
      </ProjectContext.Provider>
    </PlanningContext.Provider>,
  );
  return { ...utils, projectValue, uiValue, props: defaultProps };
}

describe('Toolbar', () => {
  it('errorKeys が空のときは ✨ OK を表示', () => {
    renderToolbar();
    expect(screen.getByText(/✨ OK/)).toBeInTheDocument();
  });

  it('errorKeys がある時は ⚠️N件 ボタンを表示する', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: ['k1', 'k2', 'k3'],
          conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 3, firstKey: 'k1' },
            subjectDup: { count: 0, firstKey: null },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 0, items: [] },
          },
        },
      },
    });
    expect(screen.getByText(/⚠️ 3件/)).toBeInTheDocument();
  });

  it('種別が teacherConflict のみのとき、⚠️N件 クリックで即スクロール (popover を開かない)', () => {
    const errorKey = makeKey(1, 2, 3);
    const target = document.createElement('div');
    target.id = `select-1-2-3-cell`;
    document.body.appendChild(target);

    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: [errorKey],
          conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 1, firstKey: errorKey },
            subjectDup: { count: 0, firstKey: null },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    // popover は開かない
    expect(screen.queryByRole('dialog', { name: '違反の内訳' })).not.toBeInTheDocument();
    document.body.removeChild(target);
  });

  it('違反種別が複数あるとき、⚠️N件 クリックで popover が開き内訳を表示する', () => {
    const key1 = makeKey(1, 1, 1);
    const key2 = makeKey(1, 2, 1);
    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: [key1],
          conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 1, firstKey: key1 },
            subjectDup: { count: 2, firstKey: key2 },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 1, items: [{ date: '12/25(木)', teacher: '堀上', total: 7, max: 6 }] },
          },
        },
      },
    });
    // ⚠️合計件数 (1 + 2 + 1) = 4
    fireEvent.click(screen.getByText(/⚠️ 4件/));
    const popover = screen.getByRole('dialog', { name: '違反の内訳' });
    expect(popover).toBeInTheDocument();
    expect(screen.getByText('講師重複')).toBeInTheDocument();
    expect(screen.getByText('同一クラス×同日に同一科目')).toBeInTheDocument();
    expect(screen.getByText(/講師日上限超/)).toBeInTheDocument();
    expect(screen.getByText(/7\/6/)).toBeInTheDocument();
  });

  it('講師日上限超が 5 件超のとき「他 N 件を表示」で全件展開できる (N3e)', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      date: '12/25(木)', teacher: `講師${i + 1}`, total: 7, max: 6,
    }));
    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: [makeKey(1, 1, 1)],
          conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 1, firstKey: makeKey(1, 1, 1) },
            subjectDup: { count: 1, firstKey: null },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 7, items },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️/));
    // 既定は先頭 5 件 + 展開ボタン
    expect(screen.queryByText(/講師6/)).toBeNull();
    const expandBtn = screen.getByRole('button', { name: '▼ 他 2 件を表示' });
    fireEvent.click(expandBtn);
    expect(screen.getByText(/講師6/)).toBeInTheDocument();
    expect(screen.getByText(/講師7/)).toBeInTheDocument();
    // 折りたたみに戻せる
    fireEvent.click(screen.getByRole('button', { name: '▲ 折りたたむ' }));
    expect(screen.queryByText(/講師6/)).toBeNull();
  });

  it('popover 内の「→」クリックで該当セルへスクロールして popover が閉じる', () => {
    const key = makeKey(2, 3, 1);
    const target = document.createElement('div');
    target.id = `select-2-3-1-cell`;
    document.body.appendChild(target);

    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: [], conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 0, firstKey: null },
            subjectDup: { count: 1, firstKey: key },
            subjectOver: { count: 1, firstKey: key },
            teacherOverDaily: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 2件/));
    // 種別 2 つ + 「→」も 2 つ
    const jumpBtns = screen.getAllByTitle('最初の該当セルへ移動');
    expect(jumpBtns).toHaveLength(2);
    fireEvent.click(jumpBtns[0]);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    // popover が閉じている
    expect(screen.queryByRole('dialog', { name: '違反の内訳' })).not.toBeInTheDocument();
    document.body.removeChild(target);
  });

  it('popover 外クリックで popover が閉じる', () => {
    const key = makeKey(1, 1, 1);
    renderToolbar({
      projectOverrides: {
        analysis: {
          errorKeys: [], conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, tabErrorCounts: {},
          violations: {
            teacherConflict: { count: 1, firstKey: key },
            subjectDup: { count: 1, firstKey: key },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 2件/));
    expect(screen.getByRole('dialog', { name: '違反の内訳' })).toBeInTheDocument();
    // 外側 (document.body) を mousedown
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog', { name: '違反の内訳' })).not.toBeInTheDocument();
  });

  it('progress を 0-100% で表示する', () => {
    renderToolbar({
      projectOverrides: {
        dashboard: { progress: 73, filled: 7, total: 10 },
        analysis: { errorKeys: [], conflictMap: {}, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {} },
      },
    });
    expect(screen.getByText('73%')).toBeInTheDocument();
  });

  it('historyIndex が 0 のとき undo は disabled', () => {
    renderToolbar({ projectOverrides: { historyIndex: 0, history: [{}] } });
    const undoBtn = screen.getByTitle('元に戻す (Undo)');
    expect(undoBtn).toBeDisabled();
  });

  it('history の末尾なら redo は disabled', () => {
    renderToolbar({ projectOverrides: { historyIndex: 0, history: [{}] } });
    const redoBtn = screen.getByTitle('やり直す (Redo)');
    expect(redoBtn).toBeDisabled();
  });

  it('生成クリアボタン: confirm に OK で handleClearUnlocked を呼ぶ', async () => {
    const handleClearUnlocked = vi.fn();
    const showConfirm = vi.fn().mockResolvedValue(true);
    renderToolbar({
      projectOverrides: { handleClearUnlocked },
      uiOverrides: { showConfirm },
    });
    fireEvent.click(screen.getByTitle(/ロックされていないセルを全てクリア/));
    // showConfirm は Promise なので microtask を待つ
    await vi.waitFor(() => expect(showConfirm).toHaveBeenCalled());
    await vi.waitFor(() => expect(handleClearUnlocked).toHaveBeenCalled());
  });

  it('生成クリアボタン: confirm をキャンセルすると handleClearUnlocked を呼ばない', async () => {
    const handleClearUnlocked = vi.fn();
    const showConfirm = vi.fn().mockResolvedValue(false);
    renderToolbar({
      projectOverrides: { handleClearUnlocked },
      uiOverrides: { showConfirm },
    });
    fireEvent.click(screen.getByTitle(/ロックされていないセルを全てクリア/));
    await vi.waitFor(() => expect(showConfirm).toHaveBeenCalled());
    expect(handleClearUnlocked).not.toHaveBeenCalled();
  });

  it('isGenerating=true のとき生成ボタンは disabled + 進捗表示', () => {
    // current=1 は「1 案完了」= 現在 2 案目を探索中。ライブ行の「案 N 探索中」
    // と同じ基準で (2/3) を表示する
    renderToolbar({ props: { isGenerating: true, generateProgress: { current: 1, total: 3 } } });
    const genBtn = screen.getByText(/生成中 \(2\/3\)/).closest('button');
    expect(genBtn).toBeDisabled();
  });

  it('全案完了直後 (current=total) は total を超えて表示しない', () => {
    renderToolbar({ props: { isGenerating: true, generateProgress: { current: 3, total: 3 } } });
    expect(screen.getByText(/生成中 \(3\/3\)/)).toBeInTheDocument();
  });

  it('生成中かつ onCancelGenerate ありで「✕ 中止」ボタンを表示し、クリックで呼ぶ', () => {
    const onCancelGenerate = vi.fn();
    renderToolbar({ props: { isGenerating: true, generateProgress: { current: 1, total: 3 }, onCancelGenerate } });
    const cancelBtn = screen.getByTitle('自動作成を中止する');
    expect(cancelBtn).toBeInTheDocument();
    fireEvent.click(cancelBtn);
    expect(onCancelGenerate).toHaveBeenCalledTimes(1);
  });

  it('生成中でなければ「✕ 中止」ボタンは描画しない', () => {
    renderToolbar({ props: { isGenerating: false, onCancelGenerate: vi.fn() } });
    expect(screen.queryByTitle('自動作成を中止する')).not.toBeInTheDocument();
  });

  it('生成中に live 進捗 (充填数・探索回数) を表示する (E2f)', () => {
    renderToolbar({ props: {
      isGenerating: true,
      generateProgress: { current: 1, total: 3 },
      generateLive: { index: 0, filledCount: 12, totalSlots: 30, iterations: 123456 },
    } });
    expect(screen.getByText(/案/)).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument(); // 充填数
    expect(screen.getByText('123,456')).toBeInTheDocument(); // 探索回数 (locale 区切り)
  });

  it('生成中でも generateLive が null なら live 行を出さない', () => {
    renderToolbar({ props: { isGenerating: true, generateProgress: { current: 1, total: 3 }, generateLive: null } });
    expect(screen.queryByText(/探索 /)).not.toBeInTheDocument();
  });

  it('onShowHelp が渡されると ❓ヘルプ ボタンを表示し、クリックで呼ぶ', () => {
    const onShowHelp = vi.fn();
    renderToolbar({ props: { onShowHelp } });
    const helpBtn = screen.getByTitle('操作ガイドを表示');
    expect(helpBtn).toBeInTheDocument();
    fireEvent.click(helpBtn);
    expect(onShowHelp).toHaveBeenCalledTimes(1);
  });

  it('onShowHelp が無ければ ❓ヘルプ ボタンは描画しない', () => {
    renderToolbar();
    expect(screen.queryByTitle('操作ガイドを表示')).not.toBeInTheDocument();
  });

  // ─── a11y (D5a) ────────────────────────────────────────────────

  it('進捗バーに role="progressbar" + aria-valuenow が付く', () => {
    renderToolbar({
      projectOverrides: { dashboard: { progress: 42, filled: 4, total: 10 } },
    });
    const bar = screen.getByRole('progressbar', { name: '完成度' });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
  });

  // ─── D1c-C: 静的 infeasibility ─────────────────────────────────

  it('infeasibilities が 1 件以上ある時、popover に「設定の問題」セクションを表示する', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          infeasibilities: {
            noTeacherForSlot: { count: 1, items: [{ date: '12/25', period: '1限', subject: '英語' }] },
            subjectCapacityShortage: { count: 1, items: [{ subject: '数学', demand: 30, capacity: 12, teacherCount: 1 }] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 2件/));
    expect(screen.getByRole('dialog', { name: '違反の内訳' })).toBeInTheDocument();
    expect(screen.getByText(/設定の問題 \(2件\)/)).toBeInTheDocument();
    expect(screen.getByText(/12\/25 1限 の英語/)).toBeInTheDocument();
    expect(screen.getByText(/数学.*必要 30 コマ.*12/)).toBeInTheDocument();
  });

  it('infeasibility に suggestions があれば 💡 修正提案を表示する (E1g)', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          infeasibilities: {
            noTeacherForSlot: {
              count: 1,
              items: [{
                date: '12/25', period: '1限', subject: '英語',
                suggestions: [
                  { text: '堀上 の 12/25 1限 の NG を解除', action: { type: 'releaseNg', teacherName: '堀上', date: '12/25', period: '1限' } },
                  { text: '別の時限なら担当可能: 2限' },
                ],
              }],
            },
            subjectCapacityShortage: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    expect(screen.getByText('堀上 の 12/25 1限 の NG を解除')).toBeInTheDocument();
    expect(screen.getByText('別の時限なら担当可能: 2限')).toBeInTheDocument();
  });

  it('修正提案の「適用」で releaseNg → toggleTeacherNg を呼ぶ (E2b)', () => {
    const toggleTeacherNg = vi.fn();
    renderToolbar({
      projectOverrides: {
        project: { snapshots: [], teachers: [{ name: '堀上', ngSlots: ['12/25-1限'] }, { name: '石原' }] },
        toggleTeacherNg,
        analysis: {
          infeasibilities: {
            noTeacherForSlot: {
              count: 1,
              items: [{
                date: '12/25', period: '1限', subject: '英語',
                suggestions: [{ text: '堀上 の NG を解除', action: { type: 'releaseNg', teacherName: '堀上', date: '12/25', period: '1限' } }],
              }],
            },
            subjectCapacityShortage: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    fireEvent.click(screen.getByTitle('この修正を適用する'));
    expect(toggleTeacherNg).toHaveBeenCalledWith(0, '12/25', '1限');
  });

  it('releaseNg: 既に NG でない講師には toggleTeacherNg を呼ばない (冪等, E2b)', () => {
    const toggleTeacherNg = vi.fn();
    renderToolbar({
      projectOverrides: {
        project: { snapshots: [], teachers: [{ name: '堀上', ngSlots: [] }] },
        toggleTeacherNg,
        analysis: {
          infeasibilities: {
            noTeacherForSlot: {
              count: 1,
              items: [{
                date: '12/25', period: '1限', subject: '英語',
                suggestions: [{ text: '堀上 の NG を解除', action: { type: 'releaseNg', teacherName: '堀上', date: '12/25', period: '1限' } }],
              }],
            },
            subjectCapacityShortage: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    fireEvent.click(screen.getByTitle('この修正を適用する'));
    expect(toggleTeacherNg).not.toHaveBeenCalled();
  });

  it('修正提案の「適用」で setMaxDaily → updateGenerationParams を呼ぶ (E2b)', () => {
    const updateGenerationParams = vi.fn();
    renderToolbar({
      projectOverrides: {
        updateGenerationParams,
        analysis: {
          infeasibilities: {
            noTeacherForSlot: { count: 0, items: [] },
            subjectCapacityShortage: {
              count: 1,
              items: [{
                subject: '英語', demand: 50, capacity: 36, teacherCount: 1,
                suggestions: [{ text: '1日コマ数上限を 6 → 9 に上げる', action: { type: 'setMaxDaily', value: 9 } }],
              }],
            },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    fireEvent.click(screen.getByTitle('この修正を適用する'));
    expect(updateGenerationParams).toHaveBeenCalledWith({ maxDailyHours: 9 });
  });

  it('infeasibilities 単独 (violations は全 0) でも popover が開く', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          infeasibilities: {
            noTeacherForSlot: { count: 0, items: [] },
            subjectCapacityShortage: { count: 1, items: [{ subject: '英語', demand: 16, capacity: 6, teacherCount: 1 }] },
          },
        },
      },
    });
    // totalViolationCount は infeasItems.length のみ = 1
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    expect(screen.getByRole('dialog', { name: '違反の内訳' })).toBeInTheDocument();
    expect(screen.getByText(/設定の問題/)).toBeInTheDocument();
  });

  it('teacherNgAssigned があれば popover に「NG設定違反」行を表示する', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          violations: {
            teacherConflict: { count: 0, firstKey: null },
            teacherNgAssigned: { count: 2, firstKey: 'k_ng' },
            subjectDup: { count: 0, firstKey: null },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 0, items: [] },
          },
        },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 2件/));
    expect(screen.getByRole('dialog', { name: '違反の内訳' })).toBeInTheDocument();
    expect(screen.getByText(/NG設定違反/)).toBeInTheDocument();
  });
});

describe('Toolbar — NG に当たっている割当の一覧', () => {
  const NG_ITEMS = [
    { tabId: 1, tabName: '中３', key: 'd2-p1-c6', dateLabel: '12/26(土)', periodLabel: '1限 (13:00~14:00)', classLabels: ['3C'], subject: '理科', teacher: '滝澤', reasons: ['予備校３限 理科基礎 12:25〜13:35'] },
    { tabId: 2, tabName: '中1・中2', key: 'd1-p2-c1', dateLabel: '12/25(金)', periodLabel: '2限', classLabels: ['1S'], subject: '英語', teacher: '小松', reasons: ['手動NG'] },
  ];
  const ngAnalysis = {
    ngViolationList: NG_ITEMS,
    violations: {
      teacherConflict: { count: 0, firstKey: null },
      teacherNgAssigned: { count: 1, firstKey: 'd2-p1-c6' },
      subjectDup: { count: 0, firstKey: null },
      subjectOver: { count: 0, firstKey: null },
      teacherOverDaily: { count: 0, items: [] },
    },
  };

  it('割当を理由つきで並べ、このタブの行はセルへ、ほかのタブの行はタブを切り替えて飛ぶ', () => {
    const switchTab = vi.fn();
    renderToolbar({
      projectOverrides: {
        analysis: ngAnalysis,
        switchTab,
        project: { snapshots: [], teachers: [], activeTabId: 1 },
      },
    });
    fireEvent.click(screen.getByText(/⚠️ 1件/));
    expect(screen.getByText('NG に当たっている割当 (1件)')).toBeInTheDocument();
    expect(screen.getByText('12/26(土) 1限 3C 理科 滝澤')).toBeInTheDocument();
    expect(screen.getByText('NG: 予備校３限 理科基礎 12:25〜13:35')).toBeInTheDocument();
    // ほかのタブの行はタブ名つき
    expect(screen.getByText('中1・中2 12/25(金) 2限 1S 英語 小松')).toBeInTheDocument();

    const el = document.createElement('div');
    el.id = 'select-2-1-6-cell';
    document.body.appendChild(el);
    fireEvent.click(screen.getByRole('button', { name: '12/26(土) 1限 3C 理科 滝澤 のセルへ移動' }));
    expect(scrollSpy).toHaveBeenCalled();
    expect(switchTab).not.toHaveBeenCalled();
    el.remove();

    fireEvent.click(screen.getByText(/⚠️ 1件/));
    fireEvent.click(screen.getByRole('button', { name: '中1・中2 12/25(金) 2限 1S 英語 小松 のセルへ移動' }));
    expect(switchTab).toHaveBeenCalledWith(2);
  });
});

describe('Toolbar — 強調表示 (L2a 講師 / L2g 教科)', () => {
  const project = {
    snapshots: [],
    subjects: ['英語', '数学', '国語'],
    teachers: [{ name: '堀上' }, { name: '田中' }],
  };

  it('教科 (科目マスタの順) と講師の optgroup を出し、値は s: / t: のキー', () => {
    renderToolbar({
      projectOverrides: { project },
      props: { highlightKey: '', setHighlightKey: vi.fn() },
    });
    const select = screen.getByLabelText('強調表示');
    const groups = [...select.querySelectorAll('optgroup')];
    expect(groups.map(g => g.label)).toEqual(['教科', '講師']);
    expect([...groups[0].querySelectorAll('option')].map(o => [o.value, o.textContent])).toEqual([
      ['s:英語', '英語'],
      ['s:数学', '数学'],
      ['s:国語', '国語'],
    ]);
    expect([...groups[1].querySelectorAll('option')].map(o => o.value)).toEqual(['t:堀上', 't:田中']);
    // 先頭は「強調なし」
    expect(select.querySelector('option').value).toBe('');
    expect(select.querySelector('option').textContent).toBe('👁 強調表示');
  });

  it('教科・講師を選ぶとそのキー、なしへ戻すと空文字で通知する', () => {
    const setHighlightKey = vi.fn();
    renderToolbar({
      projectOverrides: { project },
      props: { highlightKey: '', setHighlightKey },
    });
    const select = screen.getByLabelText('強調表示');
    fireEvent.change(select, { target: { value: 's:国語' } });
    expect(setHighlightKey).toHaveBeenLastCalledWith('s:国語');
    fireEvent.change(select, { target: { value: 't:堀上' } });
    expect(setHighlightKey).toHaveBeenLastCalledWith('t:堀上');
    fireEvent.change(select, { target: { value: '' } });
    expect(setHighlightKey).toHaveBeenLastCalledWith('');
  });

  it('選んでいるキーを select の値に出す', () => {
    renderToolbar({
      projectOverrides: { project },
      props: { highlightKey: 's:数学', setHighlightKey: vi.fn() },
    });
    expect(screen.getByLabelText('強調表示').value).toBe('s:数学');
  });

  it('setHighlightKey が無ければ select を出さない (後方互換)', () => {
    renderToolbar();
    expect(screen.queryByLabelText('強調表示')).toBeNull();
  });
});

describe('Toolbar — まとめて印刷 (L2h)', () => {
  it('onOpenBatchPrint があれば 🖨️ 印刷の隣に「🖨️ まとめて」を出し、押すと開く', () => {
    const onOpenBatchPrint = vi.fn();
    renderToolbar({ props: { onOpenBatchPrint } });
    const print = screen.getByRole('button', { name: /🖨️ 印刷/ });
    const batch = screen.getByRole('button', { name: '🖨️ まとめて' });
    expect(print.nextElementSibling).toBe(batch);
    fireEvent.click(batch);
    expect(onOpenBatchPrint).toHaveBeenCalledTimes(1);
  });

  it('無ければ出さない', () => {
    renderToolbar();
    expect(screen.queryByRole('button', { name: '🖨️ まとめて' })).toBeNull();
  });
});

describe('Toolbar — 講師通算上限超の popover 表示 (L3b)', () => {
  it('teacherOverTotal がバッジ件数に加算され、popover に内訳が出る', () => {
    renderToolbar({
      projectOverrides: {
        analysis: {
          violations: {
            teacherConflict: { count: 0, firstKey: null },
            teacherNgAssigned: { count: 0, firstKey: null },
            subjectDup: { count: 0, firstKey: null },
            subjectOver: { count: 0, firstKey: null },
            teacherOverDaily: { count: 0, items: [] },
            teacherOverTotal: { count: 1, items: [{ teacher: '堀上', total: 9, max: 8, firstKey: null }] },
          },
        },
      },
    });
    const badge = screen.getByText('⚠️ 1件');
    fireEvent.click(badge);
    expect(screen.getByText(/講師通算上限超/)).toBeInTheDocument();
    expect(screen.getByText(/9\/8/)).toBeInTheDocument();
  });
});

describe('Toolbar — 注意 (本校 ⇄ 亀井町の移動、違反には数えない)', () => {
  const caution = {
    tabId: 1, tabName: 'メイン', key: makeKey(4, 4, 1), dateLabel: '1/6(水)', periodLabel: '夜3限 (20:20~21:10)',
    classLabels: ['1A'], subject: '英語', teacher: '半田', labels: ['移動30分', '亀井町から戻り'],
    reasons: ['移動30分: 高1・高2 Ⅱ期 高校② 18:20〜19:50 (亀井町) のあと 30分'],
  };
  const planning = { ...EMPTY_PLANNING, travelCautionList: [caution] };

  it('違反が無くても注意があれば「注意 N件」を出し、内訳の「注意」の項目に理由つきで並べる', () => {
    renderToolbar({ planning, projectOverrides: { project: { snapshots: [], teachers: [], activeTabId: 1 } } });
    expect(screen.queryByText(/✨ OK/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /注意 1件/ }));
    const dialog = screen.getByRole('dialog', { name: '注意の内訳' });
    expect(dialog.textContent).toContain('注意 (1件、違反には数えません)');
    expect(dialog.textContent).toContain('1/6(水) 夜3限 1A 英語 半田');
    expect(dialog.textContent).toContain('注意: 移動30分: 高1・高2 Ⅱ期 高校② 18:20〜19:50 (亀井町) のあと 30分');
  });

  it('違反があるときは件数に注意を足さない (⚠️ N件 ・注意M)', () => {
    renderToolbar({
      planning,
      projectOverrides: {
        analysis: {
          errorKeys: ['k1'],
          violations: { ...defaultAnalysis().violations, teacherConflict: { count: 1, firstKey: 'k1' } },
        },
      },
    });
    const btn = screen.getByRole('button', { name: /⚠️ 1件 ・注意1/ });
    // 講師重複だけでも、注意があれば即スクロールせずに内訳を開く
    fireEvent.click(btn);
    expect(screen.getByRole('dialog', { name: '違反の内訳' }).textContent).toContain('注意 (1件');
  });
});

describe('Toolbar — 状況をテキストで', () => {
  it('押すとタブごとの状況のテキストを出し、閉じるで消える', () => {
    renderToolbar({
      projectOverrides: {
        project: {
          name: '冬期',
          snapshots: [],
          teachers: [],
          dates: [{ id: 1, label: '1/14(水)' }],
          periods: [{ id: 1, label: '1限 (16:30~17:20)' }],
          tabs: [{ id: 1, name: '中3', config: { classes: [{ id: 1, label: '3S' }], subjectCounts: {} }, schedule: {} }],
          combinedGroups: [],
        },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '📋 状況をテキストで' }));
    const pre = screen.getByTestId('koshu-status-text');
    expect(pre.textContent).toContain('# 講習時間割の状況 — 冬期');
    expect(pre.textContent).toContain('## 中3 — 空き 1 / 全 1 コマ');
    expect(pre.textContent).toContain('1/14(水) 1限 3S');
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(screen.queryByTestId('koshu-status-text')).toBeNull();
  });
});
