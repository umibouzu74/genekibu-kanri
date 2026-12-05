import { usePlanning } from '../contexts/planningContextValue';
import { makeKey } from '../utils/scheduleKey';
import { useProjectContext } from '../contexts/projectContextValue';
import { useUI } from '../contexts/uiContextValue';
import { makeNgKey } from '../utils/scheduleKey';
import { scrollToCellByKey } from '../utils/scrollToCell';
import { INFEASIBILITY_KINDS } from '../utils/fixSuggestions';
import { useDismissablePopover } from '../hooks/useDismissablePopover';
import { useUndoRedoFeedback } from '../hooks/useUndoRedoFeedback';
import SnapshotMenu from './SnapshotMenu';
import ProjectStatusDialog from './ProjectStatusDialog';
import NgViolationList from './NgViolationList';
import { useJumpToCell } from '../hooks/useJumpToCell';
import { highlightKeyOf } from '../utils/highlight';
import { BUILDER_VIEW_MODES, type BuilderViewMode } from '../utils/viewMode';
import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

interface ToolbarProps {
  isCompact: boolean;
  setIsCompact: Dispatch<SetStateAction<boolean>>;
  showSummary: boolean;
  setShowSummary: Dispatch<SetStateAction<boolean>>;
  setShowConfig: Dispatch<SetStateAction<boolean>>;
  isGenerating: boolean;
  generateProgress: { current: number; total: number };
  generateElapsedMs: number;
  generateLive: { index: number; iterations: number; filledCount: number; totalSlots: number } | null;
  onGenerate: () => void;
  onCancelGenerate: () => void;
  onShowHelp: () => void;
  /**
   * L2a / L2g: グリッド上の強調表示。値は 's:教科' / 't:講師' ('' = なし。
   * utils/highlight の parseHighlightKey で読む)
   */
  highlightKey?: string;
  setHighlightKey?: Dispatch<SetStateAction<string>>;
  /** L2h: まとめて印刷のダイアログを開く (無ければボタンを出さない) */
  onOpenBatchPrint?: () => void;
  /**
   * 表示の切替 (時間割 / 講師別 (1日)。utils/viewMode)。setViewMode が無ければ切替を
   * 出さない。講師別の間は、時間割のグリッドだけに効く操作 (強調・縮小・印刷・まとめて・
   * 生成クリア・自動作成) を出さない (印刷は講師別の表の側にある)
   */
  viewMode?: BuilderViewMode;
  setViewMode?: (mode: BuilderViewMode) => void;
}

export default function Toolbar({
  isCompact,
  setIsCompact,
  showSummary,
  setShowSummary,
  setShowConfig,
  isGenerating,
  generateProgress,
  generateElapsedMs,
  generateLive,
  onGenerate,
  onCancelGenerate,
  onShowHelp,
  highlightKey = '',
  setHighlightKey,
  onOpenBatchPrint,
  viewMode = 'grid',
  setViewMode,
}: ToolbarProps) {
  const isGridView = viewMode === 'grid';
  const {
    analysis,
    dashboard,
    historyIndex,
    history,
    handleClearUnlocked,
    project,
    toggleTeacherNg,
    updateGenerationParams,
  } = useProjectContext();
  const planning = usePlanning();
  const { showConfirm, showToast } = useUI();
  // N2f: undo/redo は内容 toast + 該当セルスクロール付きで使う
  const { undoWithFeedback: undo, redoWithFeedback: redo } = useUndoRedoFeedback();

  // E2b: 修正提案のワンクリック適用。action 種別ごとに対応する dispatch を呼ぶ。
  const applyFix = (action) => {
    if (!action) return;
    if (action.type === 'releaseNg') {
      const idx = (project?.teachers || []).findIndex(t => t.name === action.teacherName);
      if (idx < 0) {
        showToast?.('対象の講師が見つかりません', 'error', 3000);
        return;
      }
      // toggleTeacherNg はトグルなので、二度押し / 再計算前クリックで NG を
      // 付け直さないよう、現在 NG のときだけ解除する (冪等化, review F3)。
      const k = makeNgKey(action.date, action.period);
      if (!(project?.teachers?.[idx]?.ngSlots || []).includes(k)) {
        showToast?.(`${action.teacherName} の ${action.date} ${action.period} は既に NG ではありません`, 'warning', 2500);
        return;
      }
      toggleTeacherNg?.(idx, action.date, action.period);
      showToast?.(`${action.teacherName} の ${action.date} ${action.period} の NG を解除しました`, 'success', 2500);
    } else if (action.type === 'setMaxDaily') {
      updateGenerationParams?.({ maxDailyHours: action.value });
      showToast?.(`1日コマ数上限を ${action.value} に変更しました`, 'success', 2500);
    }
  };
  const { violations, infeasibilities } = analysis;
  // 種別ごとのラベル文言・informational 判定 (バッジに数えない種別) は
  // INFEASIBILITY_KINDS レジストリ (utils/fixSuggestions.js, F2m) に集約。
  const infeasItems = INFEASIBILITY_KINDS.flatMap(def =>
    (infeasibilities?.[def.key]?.items || []).map(it => ({
      kind: def.kind,
      ...(def.informational ? { informational: true } : {}),
      label: def.label(it),
      suggestions: it.suggestions || [],
    })));

  // popover の開閉と外側クリック検知 (F2l: 共有フック)
  const { open: popoverOpen, setOpen: setPopoverOpen, ref: popoverRef } = useDismissablePopover();

  // N3e: 切り詰めリスト (講師日上限超 / 通算上限超 / 設定の問題) の展開状態。
  // 従来は「他 N 件」がプレーンテキストで、隠れた違反の中身を確認できなかった。
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [showStatusText, setShowStatusText] = useState(false);
  const toggleSection = (key: string) =>
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  useEffect(() => {
    if (!popoverOpen) setExpandedSections({});
  }, [popoverOpen]);

  const handleClearClick = async () => {
    const ok = await showConfirm(
      "表示中のロックされていないセルを全てクリアしますか？\n(「使う日・使う時限」から外して非表示になっているコマは温存されます)",
      { title: "生成クリア", danger: true, confirmLabel: "クリア" },
    );
    if (ok) handleClearUnlocked();
  };

  // 該当セルへのスクロールは SnapshotMenu の差分ジャンプと共有 (N2g)
  const scrollToKey = scrollToCellByKey;
  const jumpToCell = useJumpToCell();

  // popover に表示すべき violation 種別 (count > 0 のみ)
  const popoverRows = [];
  if (violations.teacherConflict.count > 0) {
    popoverRows.push({
      kind: 'teacherConflict',
      label: '講師重複',
      count: violations.teacherConflict.count,
      firstKey: violations.teacherConflict.firstKey,
    });
  }
  // NG に当たっている割当は 1 件ずつ理由つきで並べる (下の一覧)。一覧の無い
  // (部分 mock の) analysis では従来の件数の行に戻す
  const ngList = analysis.ngViolationList;
  const ngItemsHere = (ngList || []).filter(it => it.tabId === project?.activeTabId);
  const ngItemsOther = (ngList || []).filter(it => it.tabId !== project?.activeTabId);
  if (violations.teacherNgAssigned?.count > 0 && !ngList) {
    popoverRows.push({
      kind: 'teacherNgAssigned',
      label: 'NG設定違反 (後付けNG)',
      count: violations.teacherNgAssigned.count,
      firstKey: violations.teacherNgAssigned.firstKey,
    });
  }
  // ⚠2回 は全タブの一覧 (planning.subjectDupItems) で出す。一覧の無い (部分 mock の)
  // planning では従来の件数の行
  const subjectDupItems = planning.subjectDupItems || [];
  if (violations.subjectDup.count > 0 && subjectDupItems.length === 0) {
    popoverRows.push({
      kind: 'subjectDup',
      label: '同一クラス×同日に同一科目',
      count: violations.subjectDup.count,
      firstKey: violations.subjectDup.firstKey,
    });
  }
  if (violations.subjectOver.count > 0) {
    popoverRows.push({
      kind: 'subjectOver',
      label: '科目クォータ超過',
      count: violations.subjectOver.count,
      firstKey: violations.subjectOver.firstKey,
    });
  }
  const teacherOverItems = violations.teacherOverDaily.items;
  // L3b: 通算上限超過 (講師別 maxTotalHours)。?. は violations を部分 mock
  // するテストとの互換のため
  const teacherOverTotalItems = violations.teacherOverTotal?.items || [];
  // informational (quotaCellMismatch) はバッジの件数に数えない
  const countedInfeasItems = infeasItems.filter(it => !it.informational);
  // NG 違反は一覧で出すときも popoverRows に入らないので別に足す (セルの数)
  const ngCountInList = ngList ? (violations.teacherNgAssigned?.count || 0) : 0;
  // B2: 連続出勤日数の上限を超えたところ (全タブ。本体の所属で対象を決める)
  const streakItems = planning.streakViolations;
  // 注意 (違反には数えない): 場所の違う授業 (亀井町) との間が短い / 予備校部の亀井町から戻り
  const cautionItems = planning.travelCautionList || [];
  // 方針のチェック (utils/policyRules): 違反は件数に数え、警告・注意は数えない
  const policyFindings = planning.policyFindings || [];
  const policyViolations = policyFindings.filter(f => f.level === 'violation');
  const policyWarnings = policyFindings.filter(f => f.level === 'warning');
  const policyCautions = policyFindings.filter(f => f.level === 'caution');
  // ⚠2回 は従来どおり違反に数える (件数は今のタブの analysis のまま)
  const subjectDupCount = subjectDupItems.length > 0 ? violations.subjectDup.count : 0;
  const cautionCount = cautionItems.length + policyWarnings.length + policyCautions.length;
  const totalViolationCount =
    popoverRows.reduce((s, r) => s + r.count, 0) + ngCountInList + teacherOverItems.length +
    teacherOverTotalItems.length + countedInfeasItems.length + streakItems.length +
    policyViolations.length + subjectDupCount;
  // 種別が teacherConflict 1 つだけ (subjectDup / subjectOver / teacherOverDaily /
  // カウント対象の infeasItems が全て 0) の場合は popover を開かず即スクロール
  // する (旧挙動互換)。informational は fast path を妨げない。
  const isOnlyTeacherConflict =
    violations.teacherConflict.count > 0 &&
    (violations.teacherNgAssigned?.count || 0) === 0 &&
    violations.subjectDup.count === 0 &&
    violations.subjectOver.count === 0 &&
    teacherOverItems.length === 0 &&
    teacherOverTotalItems.length === 0 &&
    streakItems.length === 0 &&
    cautionCount === 0 &&
    policyViolations.length === 0 &&
    subjectDupItems.length === 0 &&
    countedInfeasItems.length === 0;

  // 進捗 (と違反の内訳) と、ボタン群を別の箱にする (2026-12-05)。ボタン群はスクロールしても
  // 画面の上に残し (koshu-sticky-toolbar、tailwind.css。高さは hooks/useStickyStack が測る)、
  // 進捗はプロジェクト名の行と一緒に流れる。sticky はその親 (BuilderApp の枠) の中で効くので、
  // 2 つは Fragment で並べて枠の直下に置く
  return (
    <>
    <div className="flex items-center gap-3 mb-2 bg-builder-surface px-3 py-1.5 rounded border border-builder-border shadow-sm no-print">
        <div className="text-xs font-bold text-builder-ink-muted">進捗</div>
        <div
          role="progressbar"
          aria-label="完成度"
          aria-valuenow={dashboard.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="flex-1 h-3 bg-builder-border rounded-full overflow-hidden relative"
        >
          <div className="h-full bg-builder-blue transition-all duration-500" style={{ width: `${dashboard.progress}%` }}></div>
        </div>
        <div className="text-sm font-bold text-builder-blue w-12 text-right">{dashboard.progress}%</div>
        {totalViolationCount > 0 || cautionCount > 0 ? (
          <div className="relative ml-2" ref={popoverRef}>
            {totalViolationCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  if (isOnlyTeacherConflict) {
                    scrollToKey(violations.teacherConflict.firstKey);
                    return;
                  }
                  setPopoverOpen((v) => !v);
                }}
                aria-haspopup="dialog"
                aria-expanded={popoverOpen}
                className="text-xs bg-builder-danger-soft text-builder-red px-2 py-1 rounded border border-builder-danger-border font-bold animate-pulse hover:bg-builder-danger-border"
                title="違反の内訳を開く"
              >
                ⚠️ {totalViolationCount}件{cautionCount > 0 ? ` ・注意${cautionCount}` : ''}
              </button>
            ) : (
              // 違反は無いが注意がある (移動30分・亀井町から戻り)。注意は違反の件数に数えない
              <button
                type="button"
                onClick={() => setPopoverOpen((v) => !v)}
                aria-haspopup="dialog"
                aria-expanded={popoverOpen}
                className="text-xs bg-builder-warning-soft text-builder-orange px-2 py-1 rounded border border-builder-warning-border font-bold hover:bg-builder-warning-border"
                title="注意の内訳を開く (違反には数えません)"
              >
                {cautionItems.length > 0 ? '🚗' : '📏'} 注意 {cautionCount}件
              </button>
            )}
            {popoverOpen && (
              <div
                role="dialog"
                aria-label={totalViolationCount > 0 ? '違反の内訳' : '注意の内訳'}
                // right-0: バッジは進捗バーの右端にあるので、左揃えだと内訳の大半が
                // 画面の外にはみ出していた (横スクロールも出ていた)
                className="absolute z-50 top-full right-0 mt-1 w-80 max-h-96 overflow-y-auto bg-builder-surface border border-builder-border rounded shadow-lg p-3 text-builder-ink"
              >
                <div className="text-xs font-bold text-builder-ink-muted mb-2">{totalViolationCount > 0 ? '違反の内訳' : '注意の内訳'}</div>
                <ul className="space-y-1.5 text-xs">
                  {popoverRows.map((row) => (
                    <li key={row.kind} className="flex items-center justify-between gap-2">
                      <span className="flex-1 min-w-0 truncate">{row.label}</span>
                      <span className="font-bold text-builder-red">{row.count}件</span>
                      {row.firstKey && (
                        <button
                          type="button"
                          onClick={() => { scrollToKey(row.firstKey); setPopoverOpen(false); }}
                          className="px-1.5 py-0.5 border border-builder-border rounded text-builder-ink-muted hover:bg-builder-surface-alt"
                          title="最初の該当セルへ移動"
                        >→</button>
                      )}
                    </li>
                  ))}
                  {ngList && violations.teacherNgAssigned?.count > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1">
                        NG に当たっている割当 ({ngItemsHere.length}件)
                      </div>
                      <div className="pl-2">
                        <NgViolationList
                          items={[...ngItemsHere, ...ngItemsOther]}
                          activeTabId={project?.activeTabId ?? null}
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                        {ngItemsOther.length > 0 && (
                          <div className="mt-1 text-[11px] text-builder-ink-muted">
                            ほかのタブの {ngItemsOther.length} 件も含みます (タブ名つき)
                          </div>
                        )}
                      </div>
                    </li>
                  )}
                  {teacherOverItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border">
                      <div className="font-bold mb-1">講師日上限超 ({teacherOverItems.length}件)</div>
                      <ul className="space-y-0.5 pl-2 text-builder-ink-muted">
                        {(expandedSections.overDaily ? teacherOverItems : teacherOverItems.slice(0, 5)).map((it) => (
                          <li key={`${it.date}-${it.teacher}`} className="flex items-center justify-between gap-2">
                            <span className="flex-1 min-w-0 truncate">
                              {it.teacher} {it.date}: <span className="font-bold text-builder-red">{it.total}/{it.max}</span>
                            </span>
                            {it.firstKey && (
                              <button
                                type="button"
                                onClick={() => { scrollToKey(it.firstKey); setPopoverOpen(false); }}
                                className="px-1.5 py-0.5 border border-builder-border rounded text-builder-ink-muted hover:bg-builder-surface-alt"
                                title="該当先生の最初のセルへ移動"
                              >→</button>
                            )}
                          </li>
                        ))}
                        {teacherOverItems.length > 5 && (
                          <li>
                            <button
                              type="button"
                              onClick={() => toggleSection('overDaily')}
                              aria-expanded={!!expandedSections.overDaily}
                              className="italic underline text-builder-blue hover:text-builder-blue-hover"
                            >
                              {expandedSections.overDaily ? '▲ 折りたたむ' : `▼ 他 ${teacherOverItems.length - 5} 件を表示`}
                            </button>
                          </li>
                        )}
                      </ul>
                    </li>
                  )}
                  {streakItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border">
                      <div className="font-bold mb-1">連続出勤日数の上限超 ({streakItems.length}件)</div>
                      <ul className="space-y-0.5 pl-2 text-builder-ink-muted">
                        {streakItems.map((it) => (
                          <li key={`streak-${it.ruleId}-${it.teacher}-${it.dateLabels[0]}`} className="flex items-center justify-between gap-2">
                            <span className="flex-1 min-w-0">
                              {it.teacher}: {it.dateLabels.join('・')} <span className="font-bold text-builder-red">{it.dateLabels.length}日連続 (上限 {it.maxDays})</span>
                            </span>
                            {it.firstCell && (
                              <button
                                type="button"
                                onClick={() => {
                                  const c = it.firstCell!;
                                  jumpToCell(c.tabId, makeKey(c.dateId, c.periodId, c.classId));
                                  setPopoverOpen(false);
                                }}
                                aria-label={`${it.teacher} の連続の最初のセルへ移動`}
                                className="px-1.5 py-0.5 border border-builder-border rounded text-builder-ink-muted hover:bg-builder-surface-alt"
                                title="連続の最初の日のセルへ移動"
                              >→</button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  )}
                  {subjectDupItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1">同じクラス・同じ日に同じ科目 (⚠2回、{subjectDupItems.length}件)</div>
                      <div className="pl-2">
                        <NgViolationList
                          items={subjectDupItems}
                          activeTabId={project?.activeTabId ?? null}
                          reasonPrefix="警告"
                          tone="warning"
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                      </div>
                    </li>
                  )}
                  {policyViolations.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1">方針の違反 ({policyViolations.length}件)</div>
                      <div className="pl-2">
                        <NgViolationList
                          items={policyViolations}
                          activeTabId={project?.activeTabId ?? null}
                          reasonPrefix="方針"
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                      </div>
                    </li>
                  )}
                  {policyWarnings.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1 text-builder-orange">方針の警告 ({policyWarnings.length}件、違反には数えません)</div>
                      <div className="pl-2">
                        <NgViolationList
                          items={policyWarnings}
                          activeTabId={project?.activeTabId ?? null}
                          reasonPrefix="警告"
                          tone="warning"
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                      </div>
                    </li>
                  )}
                  {policyCautions.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1 text-builder-orange">方針の注意 ({policyCautions.length}件、違反には数えません)</div>
                      <div className="pl-2">
                        <NgViolationList
                          items={policyCautions}
                          activeTabId={project?.activeTabId ?? null}
                          reasonPrefix="注意"
                          tone="warning"
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                      </div>
                    </li>
                  )}
                  {cautionItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border first:pt-0 first:mt-0 first:border-t-0">
                      <div className="font-bold mb-1 text-builder-orange">
                        注意 ({cautionItems.length}件、違反には数えません)
                      </div>
                      <div className="mb-1 text-[11px] text-builder-ink-muted">
                        亀井町など場所の違う授業との間が短いコマ (移動◯分) と、予備校部の先生が亀井町のあとに本校へ戻るコマ (亀井町から戻り)
                      </div>
                      <div className="pl-2">
                        <NgViolationList
                          items={cautionItems}
                          activeTabId={project?.activeTabId ?? null}
                          reasonPrefix="注意"
                          tone="warning"
                          onJump={(it) => { jumpToCell(it.tabId, it.key); setPopoverOpen(false); }}
                        />
                      </div>
                    </li>
                  )}
                  {teacherOverTotalItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border">
                      <div className="font-bold mb-1">講師通算上限超 ({teacherOverTotalItems.length}件)</div>
                      <ul className="space-y-0.5 pl-2 text-builder-ink-muted">
                        {(expandedSections.overTotal ? teacherOverTotalItems : teacherOverTotalItems.slice(0, 5)).map((it) => (
                          <li key={`total-${it.teacher}`} className="flex items-center justify-between gap-2">
                            <span className="flex-1 min-w-0 truncate">
                              {it.teacher} 通算: <span className="font-bold text-builder-red">{it.total}/{it.max}</span>
                            </span>
                            {it.firstKey && (
                              <button
                                type="button"
                                onClick={() => { scrollToKey(it.firstKey); setPopoverOpen(false); }}
                                className="px-1.5 py-0.5 border border-builder-border rounded text-builder-ink-muted hover:bg-builder-surface-alt"
                                title="該当先生の最初のセルへ移動"
                              >→</button>
                            )}
                          </li>
                        ))}
                        {teacherOverTotalItems.length > 5 && (
                          <li>
                            <button
                              type="button"
                              onClick={() => toggleSection('overTotal')}
                              aria-expanded={!!expandedSections.overTotal}
                              className="italic underline text-builder-blue hover:text-builder-blue-hover"
                            >
                              {expandedSections.overTotal ? '▲ 折りたたむ' : `▼ 他 ${teacherOverTotalItems.length - 5} 件を表示`}
                            </button>
                          </li>
                        )}
                      </ul>
                    </li>
                  )}
                  {infeasItems.length > 0 && (
                    <li className="pt-1.5 mt-1.5 border-t border-builder-border">
                      <div className="font-bold mb-1 text-builder-red">設定の問題 ({infeasItems.length}件)</div>
                      <ul className="space-y-1 pl-2 text-builder-ink-muted">
                        {(expandedSections.infeas ? infeasItems : infeasItems.slice(0, 8)).map((it, i) => (
                          <li key={`infeas-${i}`} className="text-[11px]">
                            <div>{it.label}</div>
                            {it.suggestions.length > 0 && (
                              <ul className="mt-0.5 pl-2 space-y-0.5">
                                {it.suggestions.map((s, j) => (
                                  <li key={j} className="text-builder-blue flex items-start gap-1">
                                    <span aria-hidden="true">💡</span>
                                    <span className="flex-1">{s.text}</span>
                                    {s.action && (
                                      <button
                                        type="button"
                                        onClick={() => applyFix(s.action)}
                                        className="ml-1 px-1.5 py-0.5 border border-builder-blue rounded text-builder-blue hover:bg-builder-info-soft whitespace-nowrap"
                                        title="この修正を適用する"
                                      >適用</button>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                        {infeasItems.length > 8 && (
                          <li>
                            <button
                              type="button"
                              onClick={() => toggleSection('infeas')}
                              aria-expanded={!!expandedSections.infeas}
                              className="italic underline text-builder-blue hover:text-builder-blue-hover"
                            >
                              {expandedSections.infeas ? '▲ 折りたたむ' : `▼ 他 ${infeasItems.length - 8} 件を表示`}
                            </button>
                          </li>
                        )}
                      </ul>
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        ) : <span className="ml-2 text-xs text-builder-green font-bold">✨ OK</span>}
    </div>
    <div className="koshu-sticky-toolbar flex flex-wrap items-center justify-end gap-x-4 gap-y-2 mb-4 p-2 bg-builder-surface-alt border border-builder-border rounded no-print">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {/* 表示の切替: 時間割 (組む画面) / 講師別 (1日) (全タブを合算した閲覧・印刷用)。
            2 つから 1 つを選ぶものなので aria-pressed ではなく radiogroup */}
        {setViewMode && (
          <div role="radiogroup" aria-label="表示" className="flex items-center rounded border border-builder-blue overflow-hidden shadow-sm">
            {BUILDER_VIEW_MODES.map(m => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={viewMode === m.key}
                onClick={() => setViewMode(m.key)}
                title={m.title}
                className={`px-3 py-2 text-sm font-bold ${viewMode === m.key ? 'bg-builder-blue text-white' : 'bg-builder-surface text-builder-blue hover:bg-builder-info-soft'}`}
              >{m.label}</button>
            ))}
          </div>
        )}
        {/* L2a / L2g: 強調表示。選んだ教科・講師のセルをグリッド上で強調し、
            ほかを薄く出す (印刷にもそのまま出る)。タブを切り替えても保つ */}
        {isGridView && setHighlightKey && (
          <select
            value={highlightKey}
            onChange={(e) => setHighlightKey(e.target.value)}
            aria-label="強調表示"
            title="選んだ教科・講師のセルを強調表示します (印刷すると見出しに強調の対象が出ます)"
            className={`px-2 py-2 border rounded shadow-sm text-sm max-w-[9rem] ${highlightKey ? 'bg-builder-info-soft border-builder-blue text-builder-blue font-bold' : 'bg-builder-surface border-builder-border text-builder-ink-muted'}`}
          >
            <option value="">👁 強調表示</option>
            <optgroup label="教科">
              {(project?.subjects || []).map(s => (
                <option key={s} value={highlightKeyOf('subject', s)}>{s}</option>
              ))}
            </optgroup>
            <optgroup label="講師">
              {(project?.teachers || []).map(t => (
                <option key={t.name} value={highlightKeyOf('teacher', t.name)}>{t.name}</option>
              ))}
            </optgroup>
          </select>
        )}
        {isGridView && (
          <button onClick={() => setIsCompact(!isCompact)} className="flex items-center gap-1 px-3 py-2 bg-builder-surface border border-builder-border text-builder-ink-muted rounded hover:bg-builder-surface-alt shadow-sm text-sm" title="表示サイズを切り替え">
            {isCompact ? "🔍 標準" : "📏 縮小"}
          </button>
        )}
        <div className="h-6 w-px bg-builder-border mx-1"></div>
        <button onClick={undo} disabled={historyIndex === 0} className="px-3 py-2 text-sm text-builder-ink-muted hover:bg-builder-bg disabled:opacity-30 border border-builder-border rounded shadow-sm" title="元に戻す (Undo)">↩️</button>
        <button onClick={redo} disabled={historyIndex === history.length - 1} className="px-3 py-2 text-sm text-builder-ink-muted hover:bg-builder-bg disabled:opacity-30 border border-builder-border rounded shadow-sm" title="やり直す (Redo)">↪️</button>
        <div className="h-6 w-px bg-builder-border mx-1"></div>
        <SnapshotMenu />
        {isGridView && <button
          onClick={() => setShowSummary(!showSummary)}
          aria-pressed={!!showSummary}
          className={`flex items-center gap-1 px-3 py-2 rounded shadow-sm text-sm font-bold border ${showSummary ? 'bg-builder-blue text-white border-builder-blue hover:bg-builder-blue-hover' : 'bg-builder-surface text-builder-blue border-builder-blue hover:bg-builder-info-soft'}`}
          title={showSummary ? '講師別コマ数の集計を閉じる' : '講師別コマ数の集計を表示'}
        >
          📊 集計{showSummary ? ' ✓' : ''}
        </button>}
        <button onClick={() => setShowConfig(true)} className="flex items-center gap-1 px-3 py-2 bg-builder-ink text-white rounded hover:bg-builder-primary-hover shadow-sm text-sm font-bold" title="講師・科目・NG設定など">⚙️ 設定</button>
        {isGridView && <button onClick={() => window.print()} className="flex items-center gap-1 px-3 py-2 bg-builder-surface border border-builder-border text-builder-ink-muted rounded hover:bg-builder-surface-alt shadow-sm text-sm" title="ブラウザの印刷ダイアログを開く (いま見ているタブを、いま選んでいる強調のまま)">🖨️ 印刷</button>}
        {isGridView && onOpenBatchPrint && (
          <button
            type="button"
            onClick={onOpenBatchPrint}
            className="flex items-center gap-1 px-3 py-2 bg-builder-surface border border-builder-border text-builder-ink-muted rounded hover:bg-builder-surface-alt shadow-sm text-sm"
            title="タブ × 教科をまとめて印刷 (1 組 1 枚、A3 縦)"
          >🖨️ まとめて</button>
        )}
        <button type="button" onClick={() => setShowStatusText(true)} className="flex items-center gap-1 px-3 py-2 bg-builder-surface border border-builder-border text-builder-ink-muted rounded hover:bg-builder-surface-alt shadow-sm text-sm" title="タブごとの空きコマ・違反・△ のコマをテキストで表示・コピー">📋 状況をテキストで</button>
        {showStatusText && <ProjectStatusDialog onClose={() => setShowStatusText(false)} />}
        {onShowHelp && (
          <button onClick={onShowHelp} className="flex items-center gap-1 px-3 py-2 bg-builder-surface border border-builder-border text-builder-ink-muted rounded hover:bg-builder-surface-alt shadow-sm text-sm" title="操作ガイドを表示">❓ ヘルプ</button>
        )}
        {isGridView && <div className="h-6 w-px bg-builder-border mx-1"></div>}
        {/* 生成クリア・自動作成・中止はまとめて折り返す (自動作成だけが 3 行目に
            取り残されないように) */}
        {isGridView && <div className="flex flex-wrap items-center gap-2">
        <button onClick={handleClearClick} className="flex items-center gap-1 px-3 py-2 bg-builder-danger-soft text-builder-red border border-builder-danger-border rounded hover:bg-builder-danger-border shadow-sm text-sm font-bold" title="ロックされていないセルを全てクリア">🗑️ 生成クリア</button>
        <button onClick={onGenerate} disabled={isGenerating} className={`flex items-center gap-1 px-4 py-2 text-white rounded shadow-sm text-sm font-bold transition-colors ${isGenerating ? "bg-builder-primary opacity-60 cursor-not-allowed" : "bg-builder-primary hover:bg-builder-primary-hover"}`}>
          {isGenerating ? (
            <>
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
              {/* current は「完了した案の数」。ライブ行の「案 N 探索中」と
                  基準を揃え、探索中の案番号 (完了数+1、上限 total) を出す */}
              生成中 ({Math.min((generateProgress?.current || 0) + 1, generateProgress?.total || 1)}/{generateProgress?.total || 1})
              {generateElapsedMs > 0 && (
                <span className="font-normal tabular-nums" aria-label="経過時間">
                  {' '}⏱ {(generateElapsedMs / 1000).toFixed(1)}s
                </span>
              )}
            </>
          ) : "🧙‍♂️ 自動作成"}
        </button>
        {isGenerating && onCancelGenerate && (
          <button
            onClick={onCancelGenerate}
            className="flex items-center gap-1 px-3 py-2 bg-builder-danger-soft text-builder-red border border-builder-danger-border rounded hover:bg-builder-danger-border shadow-sm text-sm font-bold"
            title="自動作成を中止する"
          >
            ✕ 中止
          </button>
        )}
        </div>}
      </div>
      {isGenerating && generateLive && (
        <div
          className="w-full text-xs text-builder-ink-muted bg-builder-surface border border-builder-border rounded px-3 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1"
          aria-live="polite"
        >
          <span>案 <span className="font-bold text-builder-ink">{(generateLive.index ?? 0) + 1}</span> 探索中</span>
          {generateLive.totalSlots > 0 && (
            <span>
              充填 <span className="font-bold text-builder-blue tabular-nums">{generateLive.filledCount}</span>
              {' / '}{generateLive.totalSlots} コマ
            </span>
          )}
          <span>探索 <span className="font-bold tabular-nums">{(generateLive.iterations ?? 0).toLocaleString()}</span> 回</span>
        </div>
      )}
    </div>
    </>
  );
}
