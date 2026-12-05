import { UsualTeachersProvider } from './contexts/usualTeachersContext';
import { usePlanning } from './contexts/planningContextValue';
import { buildPlanningHints } from './utils/planningHints';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import './tailwind.css';
import { ProjectProvider } from './contexts/ProjectContext';
import { UIProvider } from './contexts/UIContext';
import { useUI } from './contexts/uiContextValue';
import { useProjectContext } from './contexts/projectContextValue';
import { HostDataContext, type HostData } from './contexts/hostDataContext';
import { runGeneratorInWorker } from './logic/runGenerator';
import Header from './components/Header';
import TabBar from './components/TabBar';
import Toolbar from './components/Toolbar';
import ScheduleTable from './components/ScheduleTable';
import TeacherDayView from './components/TeacherDayView';
import { readViewMode, writeViewMode, type BuilderViewMode } from './utils/viewMode';
import CourseEventNotice from './components/CourseEventNotice';
import SummaryPanel from './components/SummaryPanel';
import ContextMenu from './components/ContextMenu';
import ConfigModal from './components/ConfigModal';
import SeniorKoshuSyncNotice from './components/SeniorKoshuSyncNotice';
import { SENIOR_KOSHU_IMPORT_ANCHOR } from './utils/seniorKoshuImport';
import OnboardingOverlay from './components/OnboardingOverlay';
import SeasonBar, { type SeasonProjects } from './components/SeasonBar';
import SeasonStartPanel from './components/SeasonStartPanel';
import { STORAGE_KEY_PROJECT_LEGACY, STORAGE_KEY_ONBOARDING_SEEN, STORAGE_KEY_VIEW_COMPACT, STORAGE_KEY_VIEW_SUMMARY, resolveGenerationParams, resolveBaseSeed } from './utils/constants';
import { KOSHU_SEASONS, defaultKoshuSeason, koshuSeasonDef, notifyBuilderProjectSaved, seasonStorage, type KoshuSeason } from './utils/seasons';
import { removeStaleLegacyCopies } from './utils/seasonProject';
import PrintSheetHeading from './components/PrintSheetHeading';
import BatchPrintDialog from './components/BatchPrintDialog';
import BatchPrintSheets from './components/BatchPrintSheets';
import { useBatchPrint } from './hooks/useBatchPrint';
import { batchItemLabel } from './utils/batchPrint';
import type { BatchPrintItem } from './utils/batchPrint';
import { isHighlightStale, parseHighlightKey } from './utils/highlight';
import { BUILDER_PRINT_STYLE } from './utils/builderPrintStyle';
import { countFatalInfeasibilities } from './utils/fixSuggestions';
import { computeGenerationFingerprint } from './utils/generationFingerprint';
import { checkStorageHealth, checkOriginStorageHealth, formatBytes } from './utils/storageHealth';
import { dedupePatterns } from './utils/patternDedupe';
import { usePersistedToggle } from './hooks/usePersistedToggle';
import { useUndoRedoFeedback } from './hooks/useUndoRedoFeedback';
import { computeRectKeys } from './utils/cellSelection';
import { useTabPresence } from './hooks/useTabPresence';
import { useStickyStack } from './hooks/useStickyStack';
import type { GeneratorHandle } from './logic/runGenerator';
import type { GenerationResult } from './logic/autoGenerator';
import { isExternalOnlyDate } from './utils/externalSessionShape';
import type { GeneratedPattern } from './components/SummaryPanel';
import type { BuilderContextMenuState, CellClipboard } from './components/ContextMenu';
import type { Project } from './types';

function ScheduleApp({ season }: { season: KoshuSeason }) {
  const { project, currentConfig, bulkClearCells, bulkSetLockCells, loadError, analysis, syncEvent } = useProjectContext();
  const seasonDef = koshuSeasonDef(season);
  const { showToast, showConfirm } = useUI();
  const planningCtx = usePlanning();
  // N2f: undo/redo は「何が戻ったか」の toast + 該当セルスクロール付きで使う
  const { undoWithFeedback: undo, redoWithFeedback: redo } = useUndoRedoFeedback();

  // 自動生成の案の数はユーザ設定 (project.numPatterns) を尊重 (E2e)。
  const { numPatterns: NUM_PATTERNS, generationSeed: GENERATION_SEED } = resolveGenerationParams(project);

  useEffect(() => {
    const base = '時間割作成くん';
    const previousTitle = document.title;
    document.title = `${project.name || seasonDef.label} - ${base}`;
    return () => {
      // Builder アンマウント時に親アプリの title へ戻す
      document.title = previousTitle;
    };
  }, [project.name, seasonDef.label]);

  // 初期マウント時に load error があれば toast で通知 (一度のみ)。
  // 起動時のサイレント失敗を可視化するため。
  useEffect(() => {
    if (loadError) {
      showToast(
        `プロジェクトの読み込みに失敗しました。デフォルト設定で起動します。(${loadError})`,
        'error',
        8000,
      );
    }
    // loadError は初期マウントで決定された静的値なので deps に入れない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 起動時に保存サイズを概算し、localStorage 上限に近づいていたら警告 (E6c)。
  // データ消失 (silent な保存失敗) の予防。マウント時 1 回のみ。
  // N1g: 上限は origin 単位で効く (親アプリ・テンプレート等と共有) ため、
  // project 単体の概算に加えて origin 全体の実使用量も見る。
  useEffect(() => {
    const { warn, bytes } = checkStorageHealth(project);
    const origin = checkOriginStorageHealth();
    if (warn) {
      showToast(
        `保存データが大きくなっています (約 ${formatBytes(bytes)})。不要なスナップショットやタブを整理するか、JSON 書き出しでバックアップしてください。`,
        'warning',
        8000,
      );
    } else if (origin?.warn) {
      showToast(
        `このブラウザの保存領域全体が上限に近づいています (約 ${formatBytes(origin.bytes)}、時間割以外のデータ含む)。保存が失敗する前に、JSON 書き出しでバックアップしておくことをおすすめします。`,
        'warning',
        8000,
      );
    }
    // 起動時 1 回のみ。project の逐次変化では再警告しない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Firebase 同期イベントの通知 (E6a)。エラー系は useHistoryStack 側で
  // 失敗エピソードごとに 1 回へ絞られている。remote-apply は発生ごとに
  // 届くため、他端末が連続編集している間に toast が積み上がらないよう
  // ここで間引く (適用自体は毎回行われる — 間引くのは通知だけ)。
  const lastRemoteApplyToastAtRef = useRef(0);
  useEffect(() => {
    if (!syncEvent) return;
    if (syncEvent.kind === 'remote-apply') {
      const now = Date.now();
      if (now - lastRemoteApplyToastAtRef.current < 8000) return;
      lastRemoteApplyToastAtRef.current = now;
      showToast('☁️ 他の端末で保存された時間割を反映しました (この端末の未保存の編集と Undo 履歴は破棄されます)', 'success', 5000);
    } else if (syncEvent.kind === 'sync-auth') {
      showToast('クラウドへの書込が拒否されました。管理者ログインが必要です。編集はこの端末に保存されていますが、他の端末でクラウドが更新されると失われることがあります (管理者でログインしているのに出るときは、システムの担当者に知らせてください)。', 'warning', 8000);
    } else if (syncEvent.kind === 'sync-stale') {
      showToast('クラウド上の時間割データがこのアプリより新しい形式のため、同期を一時停止しました。ページを再読み込みして最新版に更新してください。', 'warning', 8000);
    } else {
      showToast('クラウド同期に失敗しました (編集はこの端末に保存されています)。', 'warning', 6000);
    }
  }, [syncEvent, showToast]);

  // 同一ブラウザで同じ季節を複数タブ開いた時に一度だけ警告 (E6d)。autosave の
  // 相互上書き予防。季節ごとに保存先が別なので、別の季節を開いているタブとは競合しない
  useTabPresence(
    useCallback(() => {
      showToast(
        `${seasonDef.label}を別のタブでも開いています。複数タブで編集すると保存が競合し、変更が失われることがあります。1 つのタブに絞ることをおすすめします。`,
        'warning',
        8000,
      );
    }, [showToast, seasonDef.label]),
    seasonStorage(season).presenceChannel,
  );

  // N2a: セルの複数選択。Ctrl(⌘)+クリックでトグル、Shift+クリックで
  // アンカーからの矩形選択。選択中は一括操作バーを表示する。
  // キーはタブ内ローカルなので、タブ切替で必ずクリアする (下の effect)。
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const selectionAnchorRef = useRef<string | null>(null);
  const clearSelection = useCallback(() => {
    selectionAnchorRef.current = null;
    setSelectedKeys(prev => (prev.size > 0 ? new Set<string>() : prev));
  }, []);
  useEffect(() => {
    clearSelection();
  }, [project.activeTabId, clearSelection]);
  const handleCellSelect = useCallback((e: { shiftKey: boolean }, key: string) => {
    if (e.shiftKey && selectionAnchorRef.current) {
      const rect = computeRectKeys(currentConfig, selectionAnchorRef.current, key);
      setSelectedKeys(new Set(rect));
    } else {
      selectionAnchorRef.current = key;
      setSelectedKeys(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    }
  }, [currentConfig]);
  const handleBulkClear = useCallback(async () => {
    const keys = [...selectedKeys];
    const ok = await showConfirm(
      `選択中の ${keys.length} セルの割当をクリアしますか？\n(ロック中のセルは温存されます。Undo で戻せます)`,
      { title: '選択セルの一括クリア', danger: true, confirmLabel: 'クリア' },
    );
    if (!ok) return;
    bulkClearCells(keys);
    showToast(`${keys.length} セルを対象にクリアしました (ロック中は温存)`, 'success', 3000);
  }, [selectedKeys, showConfirm, bulkClearCells, showToast]);
  const handleBulkLock = useCallback((locked: boolean) => {
    bulkSetLockCells([...selectedKeys], locked);
    showToast(locked ? `${selectedKeys.size} セルをロックしました` : `${selectedKeys.size} セルのロックを解除しました`, 'success', 2500);
  }, [selectedKeys, bulkSetLockCells, showToast]);

  // Ctrl+Z / Ctrl+Shift+Z キーボードショートカット
  useEffect(() => {
    const handleKeyDown = (e) => {
      // input / textarea 内ではテキスト編集のネイティブ undo と競合するため無効化。
      // N1d: SELECT は除外しない — セル編集は全て <select> で onChange 後も
      // フォーカスが残るため、ここで return すると「変更 → 即 Ctrl+Z」が
      // 無反応になる。select にネイティブ undo は無いので通してよい。
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      // Shift 押下時は e.key が大文字 ('Z') になるため必ず小文字化して比較する。
      // 'z' と直接比較すると Ctrl+Shift+Z (redo) が一度も発火しない。
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'z' && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Escape' && !e.isComposing) {
        // N2a: セル選択の解除 (popover/modal の Escape と共存して問題ない)
        clearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, clearSelection]);

  const [showConfig, setShowConfig] = useState(false);
  // 設定を開いたときのタブと欄 (null = 基本設定から)。閉じたら戻す
  const [configOpenAt, setConfigOpenAt] = useState<{ tab: string; sectionId?: string } | null>(null);
  // N2h: 表示トグルはリロード後も維持する (明示操作の永続化)
  const [showSummary, setShowSummary] = usePersistedToggle(STORAGE_KEY_VIEW_SUMMARY, false);
  const [generatedPatterns, setGeneratedPatterns] = useState<GeneratedPattern[]>([]);
  // 生成元タブ ({id, name})。結果パネルはタブ切替後も表示されたままなので、
  // 「この案を採用」はアクティブタブではなく必ずこのタブへ適用する。
  const [generatedForTab, setGeneratedForTab] = useState<{ id: number; name: string } | null>(null);
  // 生成開始時点の config fingerprint (F2n/F2p)。project 変化のたびに
  // 再計算して一致しなくなったら生成結果を破棄する (下の effect)。
  const [generatedFingerprint, setGeneratedFingerprint] = useState<string | null>(null);
  // L1e: この結果を生成した baseSeed。結果パネルに表示し、⚙️自動生成の
  // 「乱数 seed」に入力すれば同じ設定で同じ案を再現できる。
  const [generatedSeed, setGeneratedSeed] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateProgress, setGenerateProgress] = useState({ current: 0, total: NUM_PATTERNS });
  // E2f: 生成の経過時間。生成中は interval で更新し、完了時に総時間を確定する。
  const [generateElapsedMs, setGenerateElapsedMs] = useState(0);
  const genStartRef = useRef(0);
  // E2f live: 探索の途中経過 (案番号 / 充填数 / 探索回数)。null = 未通知。
  const [generateLive, setGenerateLive] = useState<{ index: number; iterations: number; filledCount: number; totalSlots: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<BuilderContextMenuState | null>(null);
  const [clipboard, setClipboard] = useState<CellClipboard | null>(null);
  const [isCompact, setIsCompact] = usePersistedToggle(STORAGE_KEY_VIEW_COMPACT, false);
  // 表示の切替: 時間割 (タブごとのグリッド) / 講師別 (1日) (全タブ + 高校・予備校の講習 +
  // 通常授業を合算した閲覧・印刷用のタイムライン)。project には持たせない (切り替えるたびに
  // 保存が走らないように。閲覧者も切り替えられる)。リロードでは保つ (sessionStorage)
  const [viewMode, setViewModeState] = useState<BuilderViewMode>(() => readViewMode());
  const setViewMode = useCallback((mode: BuilderViewMode) => {
    setViewModeState(mode);
    writeViewMode(mode);
    // グリッドの上の操作 (右クリックメニュー・複数選択) は持ち越さない
    setContextMenu(null);
    clearSelection();
  }, [clearSelection]);
  const isGridView = viewMode === 'grid';
  // 縦のスクロールはページの 1 本だけ。タブの行とツールバーを上に固定し、その高さを
  // CSS 変数で表の見出しへ渡す (hooks/useStickyStack)
  const builderRootRef = useRef<HTMLDivElement>(null);
  useStickyStack(builderRootRef, viewMode);
  // L2a / L2g: 強調表示。選んだ教科 ('s:国語') / 講師 ('t:堀上') のセルをグリッド上で
  // 強調する (集計パネルとグリッドの往復を減らす。教科は紙で教科ごとに確かめるため)。
  // '' = なし。localStorage には保存しない。タブを切り替えても保つ (教科を選んだまま
  // タブを巡回して刷るため)
  const [highlightKey, setHighlightKey] = useState('');
  const highlight = useMemo(() => parseHighlightKey(highlightKey), [highlightKey]);

  // §M: 強調中の教科・講師がリネーム / 削除されると、全セルが薄表示のまま
  // 一致ゼロの「幽霊状態」になる (select の値も options に無い)。マスタに
  // 無くなったら強調を解除する。
  useEffect(() => {
    if (isHighlightStale(highlight, project)) setHighlightKey('');
  }, [project, highlight]);

  // L2h: まとめて印刷。タブも強調も切り替えずに、印刷専用の欄へ組ごとに描いて刷る
  const [showBatchPrint, setShowBatchPrint] = useState(false);
  const { items: batchItems, progress: batchProgress, run: runBatchPrint, abort: abortBatchPrint } = useBatchPrint();
  const handleStartBatchPrint = useCallback(async (items: BatchPrintItem[]) => {
    const tabName = (id: number) => project.tabs.find(t => t.id === id)?.name || '';
    const result = await runBatchPrint(items, {
      label: (it) => batchItemLabel(tabName(it.tabId), it.highlight),
      beforePrint: () => setShowBatchPrint(false),
    });
    if (result.status === 'aborted') showToast('まとめて印刷を中断しました', 'warning', 3000);
    else if (result.status === 'printed') showToast(`まとめて印刷: ${result.count} 枚分を印刷ダイアログに送りました`, 'success', 4000);
  }, [runBatchPrint, project.tabs, showToast]);
  // 初回起動なら true。LocalStorage 読込失敗時は安全側で false (邪魔しない)
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY_ONBOARDING_SEEN) !== '1';
    } catch {
      return false;
    }
  });

  // ConfigModal の focus trap が onClose の identity 変化で再初期化されない
  // よう stable callback にする (useFocusTrap 側の ref 化と二重の防御)。
  const handleCloseConfig = useCallback(() => {
    setShowConfig(false);
    setConfigOpenAt(null);
  }, []);
  // 時間割の上の「高校・予備校の講習に未取り込み」から、講師不在・NG の取り込み欄を開く
  const openSeniorKoshuImport = useCallback(() => {
    setConfigOpenAt({ tab: 'absence-ng', sectionId: SENIOR_KOSHU_IMPORT_ANCHOR });
    setShowConfig(true);
  }, []);

  const handleCloseOnboarding = useCallback(({ dontShowAgain }: { dontShowAgain?: boolean } = {}) => {
    setShowOnboarding(false);
    if (dontShowAgain) {
      try {
        window.localStorage.setItem(STORAGE_KEY_ONBOARDING_SEEN, '1');
      } catch {
        // private mode 等での失敗は無視 (次回も表示されるだけ)
      }
    }
  }, []);
  // 起動中の worker handle を ref で保持 (アンマウント時にキャンセル)
  const generationRef = useRef<GeneratorHandle | null>(null);

  // JSON 読込・全リセットで project が丸ごと入れ替わったら生成結果を破棄する。
  // ScheduleApp は unmount されないため、放置すると旧プロジェクト由来の案を
  // 「この案を採用」で新プロジェクトへ書き込めてしまう (tabId は両者とも
  // 1 始まりの連番で衝突するため reducer の存在チェックを通過する)。
  // createdAt は同一プロジェクト内の編集では変わらない識別子。
  useEffect(() => {
    setGeneratedPatterns([]);
    setGeneratedForTab(null);
    setGeneratedFingerprint(null);
    // 旧プロジェクト相手に走っている生成も止める (完了後に旧案が届くのを防ぐ)
    if (generationRef.current) {
      generationRef.current.cancel();
      generationRef.current = null;
      setIsGenerating(false);
      setGenerateLive(null);
    }
  }, [project.createdAt]);

  // F2n/F2p: 生成後に案の前提となる構造 (使う日・時限・クラス・クォータ・
  // 合同・生成制約) が変わったら生成結果を破棄する。タブ削除も fingerprint
  // が null になるためここで検出される (削除 → 同 ID 再作成の間に必ず
  // 「ID 不在」の render を挟むので、ID 再利用による別タブへの誤適用も防ぐ)。
  // teachers / 外部コマ / schedule の変更では破棄しない (fingerprint の
  // 対象外。理由は utils/generationFingerprint.js を参照)。
  useEffect(() => {
    if (generatedPatterns.length === 0 || !generatedForTab) return;
    const current = computeGenerationFingerprint(project, generatedForTab.id);
    if (current !== generatedFingerprint) {
      setGeneratedPatterns([]);
      setGeneratedForTab(null);
      setGeneratedFingerprint(null);
      showToast('設定が変更されたため、以前の生成結果を破棄しました。必要なら再度 🧙‍♂️ 自動作成してください。', 'warning', 4000);
    }
  }, [project, generatedPatterns.length, generatedForTab, generatedFingerprint, showToast]);

  const handleGenerate = useCallback(async () => {
    // L1h: 静的に「完全解は出ない」と分かっている設定 (担当講師ゼロ /
    // capacity 不足 / コマ数 > 使う日数) なら、数秒〜数十秒の生成を走らせる
    // 前に確認する。informational な種別 (未定のみ等) は生成可能なので
    // 数えない (K2d)。データは Toolbar の ⚠️ popover と同じ。
    const fatalCount = countFatalInfeasibilities(analysis?.infeasibilities);
    if (fatalCount > 0) {
      const ok = await showConfirm(
        `設定に解けない問題が ${fatalCount} 件あり、このままでは完全解を生成できません` +
          `(ツールバーの「⚠️」から詳細と修正提案を確認できます)。\n\n` +
          `可能な範囲まで埋めた部分解の生成を試しますか？`,
        { title: '解けない設定の検出', confirmLabel: '生成する' },
      );
      if (!ok) return;
    }

    // 多重起動を防ぐため、既に走っているなら一旦キャンセル
    generationRef.current?.cancel();

    setIsGenerating(true);
    setGeneratedPatterns([]);
    const forTab = project.tabs.find(t => t.id === project.activeTabId) || project.tabs[0];
    setGeneratedForTab(forTab ? { id: forTab.id, name: forTab.name } : null);
    setGeneratedFingerprint(forTab ? computeGenerationFingerprint(project, forTab.id) : null);
    setGenerateProgress({ current: 0, total: NUM_PATTERNS });
    genStartRef.current = Date.now();
    setGenerateElapsedMs(0);
    setGenerateLive(null);

    // L1e: seed 設定 (非 0) があればそれを使い、0 (既定) は実行ごとに
    // ランダム。使った値は結果パネルに表示して再現可能にする。
    // §M: 表示 seed は必ず ⚙️ の入力上限内に収める (resolveBaseSeed 参照)。
    const baseSeed = resolveBaseSeed(GENERATION_SEED, Date.now());
    setGeneratedSeed(baseSeed);

    const results: GenerationResult[] = [];
    // onError と done.then が両方走った時に「生成エラー」+「条件を見直してください」
    // の二重 toast が出ないよう、エラー発生フラグで done 側の文言を抑制する
    let errored = false;
    const handle = runGeneratorInWorker({
      project,
      activeTabId: project.activeTabId,
      // 普段の担当・講師の使い方・連続出勤日数の上限 (B1・B3・B2)
      planning: {
        ...buildPlanningHints(project, project.activeTabId, planningCtx.usual, planningCtx.categories, analysis?.regularBusy, planningCtx.flags),
        ...(planningCtx.policyHints.length ? { policies: planningCtx.policyHints } : {}),
      },
      numPatterns: NUM_PATTERNS,
      baseSeed,
      onPattern: (index, result) => {
        results[index] = result;
        setGenerateProgress({ current: index + 1, total: NUM_PATTERNS });
      },
      // 探索の途中経過 (間引き済) を live 表示用 state に反映 (E2f)
      onProgress: (index, progress) => {
        setGenerateLive({ index, ...progress });
      },
      onError: (msg) => {
        errored = true;
        showToast(`生成エラー: ${msg}`, "error", 5000);
      },
    });

    generationRef.current = handle;

    handle.done.then(() => {
      // この handle が走っている間に新しい生成が始まっていたら (cancel された)
      // ここでの state 更新は skip。新しい handle の done が代わりに UI を更新する。
      if (generationRef.current !== handle) return;

      const patterns = dedupePatterns(
        results
          .filter(Boolean)
          .map(r => ({
            schedule: r.solution || r.bestPartial,
            isPartial: r.solution === null,
            filledCount: r.solution ? r.totalSlots : r.filledCount,
            totalSlots: r.totalSlots,
            // E2f: 生成の手応え (探索回数 / 上限到達 / 詰まりセル)
            iterations: r.iterations,
            hitLimit: r.hitLimit,
            stuckSlot: r.stuckSlot,
          }))
          .filter(r => r.schedule !== null)
          // 完全解を先頭に、部分解は充填数の多い順 (P2)。生成順のままだと
          // 完全解が 3 列目に埋もれて部分解を採用してしまいやすい。
          .sort((a, b) => (Number(a.isPartial) - Number(b.isPartial)) || (b.filledCount - a.filledCount)),
      );

      // 生成にかかった総時間を確定 (E2f)
      setGenerateElapsedMs(genStartRef.current ? Date.now() - genStartRef.current : 0);

      if (patterns.length > 0) {
        setGeneratedPatterns(patterns);
        const hasPartial = patterns.some(p => p.isPartial);
        if (hasPartial) {
          showToast("一部の案は完全解が見つからなかったため、可能な範囲で埋めた部分解です。", "warning", 5000);
        }
      } else if (!errored) {
        // onError 経由のエラー toast は既に出ているので、それ以外の "パターン 0" のみ
        showToast("パターンを生成できませんでした。条件を見直してください。", "error", 5000);
      }
      setIsGenerating(false);
      setGenerateLive(null);
      generationRef.current = null;
    });
  }, [project, showToast, showConfirm, analysis, NUM_PATTERNS, GENERATION_SEED, planningCtx.usual, planningCtx.categories, planningCtx.flags, planningCtx.policyHints]);

  // ユーザ操作による生成キャンセル。worker を止め、done.then の state 更新を
  // skip させてから isGenerating を解除する。既存セルはそのまま残す。
  const handleCancelGenerate = useCallback(() => {
    const handle = generationRef.current;
    if (!handle) return;
    // generationRef を先に null にすると done.then の guard
    // (generationRef.current !== handle) が真になり state 更新が skip される。
    generationRef.current = null;
    handle.cancel();
    setIsGenerating(false);
    setGenerateProgress({ current: 0, total: NUM_PATTERNS });
    setGenerateLive(null);
    showToast('自動作成を中止しました', 'warning', 2000);
  }, [showToast, NUM_PATTERNS]);

  // アンマウント時に進行中の生成をキャンセル (リーク防止)
  useEffect(() => {
    return () => {
      generationRef.current?.cancel();
      generationRef.current = null;
    };
  }, []);

  // 生成中だけ経過時間を 100ms 間隔で更新する (E2f)。完了/中止で停止。
  useEffect(() => {
    if (!isGenerating) return undefined;
    const id = setInterval(() => {
      if (genStartRef.current) setGenerateElapsedMs(Date.now() - genStartRef.current);
    }, 100);
    return () => clearInterval(id);
  }, [isGenerating]);

  const handleContextMenu = (
    e: { preventDefault: () => void; clientX: number; clientY: number },
    dateId: number | null,
    periodId: number | null,
    classId: number | null,
    type: BuilderContextMenuState['type'] = null,
    val: string | null = null,
  ) => {
    e.preventDefault();
    // ContextMenu は position:fixed (viewport 基準) なので clientX/Y を使う。
    // pageX/Y だとページがスクロールしている分だけメニューが下にずれる。
    setContextMenu({ x: e.clientX, y: e.clientY, dateId, periodId, classId, type, val });
  };

  const handleContextMenuClose = (copiedData?: CellClipboard | null) => {
    if (copiedData && copiedData.subject) {
      setClipboard(copiedData);
    }
    setContextMenu(null);
  };

  // 印刷スタイルは utils/builderPrintStyle.ts に集約 (A3縦・全列収め・
  // 日付単位の改ページ制御)。no-print の除去は親アプリのグローバル
  // @media print が担う。

  // L1f: 印刷見出し用。生成結果パネル等と違い「今表示しているタブ」を刷る。
  const activeTabForPrint = project.tabs.find(t => t.id === project.activeTabId) || project.tabs[0];

  // 親アプリ (app-main) が既に padding と背景色を提供しているので、ここでは
  // ラッパに padding/背景を載せない。font-sans のみ Builder スコープで宣言。
  return (
    // koshu-builder: 罫線ユーティリティの土台を講習側だけに当てる印 (tailwind.css)
    <div ref={builderRootRef} className={`font-sans builder-root koshu-builder ${batchItems ? 'builder-batch-printing' : ''}`} onClick={() => setContextMenu(null)}>
      {/* 講師別 (1日) の紙面は横向き (TeacherDayBoard が自分の @page を出す)。時間割の
          A3 縦の @page が同時にあると後ろに書いた方が勝つので、時間割のときだけ出す */}
      {isGridView && <style>{BUILDER_PRINT_STYLE}</style>}

      <Header />
      {/* 講師別 (1日) は全タブを合算するので、タブの切替は出さない。
          タブの行はスクロールしても画面の上に残す (koshu-sticky-tabs、tailwind.css) */}
      {isGridView && <div className="koshu-sticky-tabs"><TabBar /></div>}

      {/* 講師別 (1日) は 1 日 = 1 枚に収めるので、紙面では枠の余白・罫・最低の高さを外す */}
      <div className={`bg-builder-surface p-4 rounded-b-lg rounded-tr-lg shadow-sm border border-builder-border min-h-[600px] ${isGridView ? '' : 'builder-teacher-day-surface'}`}>
        <Toolbar
          isCompact={isCompact}
          setIsCompact={setIsCompact}
          showSummary={showSummary}
          setShowSummary={setShowSummary}
          setShowConfig={setShowConfig}
          isGenerating={isGenerating}
          generateProgress={generateProgress}
          generateElapsedMs={generateElapsedMs}
          generateLive={generateLive}
          onGenerate={handleGenerate}
          onCancelGenerate={handleCancelGenerate}
          onShowHelp={() => setShowOnboarding(true)}
          highlightKey={highlightKey}
          setHighlightKey={setHighlightKey}
          onOpenBatchPrint={() => setShowBatchPrint(true)}
          viewMode={viewMode}
          setViewMode={setViewMode}
        />

        {!isGridView && <TeacherDayView season={season} />}

        {isGridView && <SummaryPanel
          showSummary={showSummary}
          generatedPatterns={generatedPatterns}
          setGeneratedPatterns={setGeneratedPatterns}
          generatedElapsedMs={generateElapsedMs}
          generatedForTab={generatedForTab}
          generatedSeed={generatedSeed}
        />}

        {showConfig && (
          <ConfigModal
            onClose={handleCloseConfig}
            season={season}
            initialTab={configOpenAt?.tab}
            focusSectionId={configOpenAt?.sectionId}
          />
        )}
        {showBatchPrint && (
          <BatchPrintDialog
            onClose={() => setShowBatchPrint(false)}
            onStart={handleStartBatchPrint}
            progress={batchProgress}
            onAbort={abortBatchPrint}
          />
        )}

        {/* L1f: 印刷専用の見出し。Header (プロジェクト名) と TabBar (学年) は
            no-print のため、これが無いと紙面が無記名になり、複数学年を刷った
            ときにどの紙がどの学年か分からない。L2g: 強調の対象と凡例も出す */}
        {/* builder-main-sheet: まとめて印刷の間は紙面に出さない (builderPrintStyle) */}
        {isGridView && <PrintSheetHeading
          projectName={project.name || seasonDef.label}
          highlight={highlight}
          className="hidden print:block mb-2 builder-main-sheet"
        />}

        {/* N2a: 複数選択中の一括操作バー */}
        {isGridView && selectedKeys.size > 0 && (
          <div
            role="toolbar"
            aria-label="選択セルの一括操作"
            className="flex flex-wrap items-center gap-2 mb-2 px-3 py-2 bg-builder-info-soft border border-builder-info-border rounded no-print text-sm"
          >
            <span className="font-bold text-builder-ink">☑️ {selectedKeys.size} セル選択中</span>
            <button
              type="button"
              onClick={handleBulkClear}
              className="px-2 py-1 bg-builder-surface border border-builder-danger-border text-builder-red rounded hover:bg-builder-danger-soft text-xs font-bold"
              title="選択セルの割当をクリア (ロック中は温存、Undo 可)"
            >🧹 クリア</button>
            <button
              type="button"
              onClick={() => handleBulkLock(true)}
              className="px-2 py-1 bg-builder-surface border border-builder-border text-builder-ink rounded hover:bg-builder-surface-alt text-xs font-bold"
              title="選択セルをロック (空セルは「空けておく」の指定になります)"
            >🔒 ロック</button>
            <button
              type="button"
              onClick={() => handleBulkLock(false)}
              className="px-2 py-1 bg-builder-surface border border-builder-border text-builder-ink rounded hover:bg-builder-surface-alt text-xs font-bold"
              title="選択セルのロックを解除"
            >🔓 解除</button>
            <button
              type="button"
              onClick={clearSelection}
              className="px-2 py-1 text-builder-ink-muted hover:text-builder-ink text-xs underline"
            >✕ 選択解除 (Esc)</button>
            <span className="text-[11px] text-builder-ink-muted">
              Ctrl(⌘)+クリックで追加/除外・Shift+クリックで範囲選択
            </span>
          </div>
        )}

        {/* 日付がまだ無いタブ (季節を新しく始めた直後など) は表がまっさらになるので、
            どこで日付を作るかを出す。日付はあるがこのタブで使う日を選んでいないときは
            そう出し分ける */}
        {isGridView && currentConfig.dates.length === 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-2 px-3 py-2 bg-builder-warning-soft border border-builder-warning-border rounded no-print text-sm text-builder-ink">
            <span role="status">
              {/* 外部授業だけの日は講習の日ではないので数えない (作り直した直後に外部授業だけの日しか無い) */}
              {(project.dates || []).filter(d => !isExternalOnlyDate(d)).length === 0
                ? <>📅 まだ講習の日付がありません。⚙️ 設定 &gt; 基本設定 の「⚡ 期間から自動生成」で日付を作ってください。</>
                : <>📅 「{activeTabForPrint?.name}」で使う日が選ばれていません。⚙️ 設定 &gt; 基本設定 の「使う日」で選んでください。</>}
            </span>
            <button
              type="button"
              onClick={() => setShowConfig(true)}
              className="px-2 py-1 text-xs font-bold rounded bg-builder-primary text-white hover:bg-builder-primary-hover"
            >⚙️ 設定を開く</button>
          </div>
        )}

        {/* 本体の高校・予備校の講習に未取り込みの予定 (あるときだけ。取り込むまでグリッドの
            重なり・NG に入らない) */}
        {isGridView && <SeniorKoshuSyncNotice onOpenImport={openSeniorKoshuImport} />}

        {/* 本体の行事予定 (講習) とタブの使う日の食い違い (あるときだけ) */}
        {isGridView && <CourseEventNotice />}

        {isGridView && <ScheduleTable
          isCompact={isCompact}
          onContextMenu={handleContextMenu}
          highlight={highlight}
          selectedKeys={selectedKeys}
          onCellSelect={handleCellSelect}
          className="builder-main-sheet"
        />}

        {/* L2h: まとめて印刷の紙面 (印刷専用の欄。印刷が終わると消える) */}
        {isGridView && batchItems && (
          <BatchPrintSheets
            items={batchItems}
            projectName={project.name || seasonDef.label}
            isCompact={isCompact}
          />
        )}
      </div>

      <ContextMenu
        contextMenu={contextMenu}
        clipboard={clipboard}
        onClose={handleContextMenuClose}
      />

      <OnboardingOverlay open={showOnboarding} onClose={handleCloseOnboarding} />
    </div>
  );
}

// 季節 1 つぶんの作業領域。季節を切り替えると key で作り直す (保存先も変わる)。
// その季節の project の出どころは開いた時点の状態で決める (開いた後の購読の
// 変化 = 自分の保存の echo では作り直さない):
//   - ready   … この端末にあればそれ (loadInitialProject)。無ければクラウドの値
//   - legacy  … 季節に分ける前の単一 project をこの季節へ移す (この端末の旧キーは、
//               移した project より新しくなければ消す。クラウドの旧ノードは消さない)
//   - missing … 始め方 (SeasonStartPanel) を出す。選ぶとその project で開く。この端末に
//               使われなかった旧キー (この季節のもの) があれば、それから始めることもできる
//   - loading … クラウドを読めるまで待つ。長く読めない (オフライン) ときは、この端末に
//               残っている季節に分ける前の project を人が選べば開ける (localFallback)
// どの状態でも、この端末にその季節のキーがあればそれを開く (別のタブで先に移した /
// 作った季節を、このタブの古い状態のまま上書きしない)。
// seasonProjects が無い (単体で描く) ときは、この端末の値 (無ければ初期値) で開く
function SeasonWorkspace({
  season,
  seasonProjects,
  hostData,
}: {
  season: KoshuSeason;
  seasonProjects?: SeasonProjects;
  hostData: HostData;
}) {
  const { showToast } = useUI();
  const def = koshuSeasonDef(season);
  const storage = useMemo(() => seasonStorage(season), [season]);
  const entry = seasonProjects?.[season];
  const [started, setStarted] = useState<Project | null>(null);
  // オフラインで、この端末に残っている控えから始めると人が選んだ project
  const [fallback, setFallback] = useState<Project | null>(null);
  const [opened, setOpened] = useState<{ initialProject: Project | null; fromLegacy: boolean } | null>(null);
  // 始め方を出したか (人が選ぶ前に別のタブ・ほかの端末でこの季節ができて開いたら知らせる)
  const shownStartRef = useRef(false);

  // 開ける状態なら、その出どころ。開いたら 1 回だけ opened に控えて以後は変えない
  const candidate = useMemo(() => {
    if (started) return { initialProject: started, fromLegacy: false };
    if (!seasonProjects || hasLocalProject(storage.storageKey)) return { initialProject: null, fromLegacy: false };
    if (entry?.status === 'ready') return { initialProject: entry.project ?? null, fromLegacy: false };
    if (entry?.status === 'legacy' && entry.project) return { initialProject: entry.project, fromLegacy: true };
    if (fallback) return { initialProject: fallback, fromLegacy: true };
    return null;
  }, [started, fallback, seasonProjects, entry, storage.storageKey]);
  const decided = opened ?? candidate;
  useEffect(() => {
    if (opened || !candidate) return;
    setOpened(candidate);
    if (shownStartRef.current && !started && !fallback) {
      showToast(`${def.label}は別のタブかほかの端末で作られたので、その時間割を開きました`, 'warning', 7000);
    }
  }, [opened, candidate, started, fallback, def.label, showToast]);

  // 単一 project を移したら知らせ、この端末の旧キーのうち移した project より新しくない
  // ものを消す (新しい控え = クラウドに届かなかった編集は残す)。子 (ProjectProvider) の
  // effect が先に走るので、ここに来た時点でこの季節のキーは書かれている
  const legacyReference = opened?.fromLegacy ? opened.initialProject : null;
  useEffect(() => {
    if (!legacyReference) return;
    if (hasLocalProject(storage.storageKey) && removeStaleLegacyCopies(legacyReference) > 0) {
      // 本体の購読 (hooks/useBuilderProjects) に旧キーを読み直させる
      notifyBuilderProjectSaved(STORAGE_KEY_PROJECT_LEGACY);
    }
    const others = KOSHU_SEASONS.filter(s => s.key !== season).map(s => s.label).join('・');
    showToast(
      `これまでの講習時間割を${def.label}として開きました。${others}は、上の切替から別の時間割として作れます`,
      'success',
      7000,
    );
  }, [legacyReference, storage.storageKey, season, def.label, showToast]);

  const handleStart = useCallback((project: Project, message: string) => {
    // 始め方を選んでいる間に、別のタブがこの季節を作っていたらそちらを開く (上書きしない)
    if (hasLocalProject(storage.storageKey)) {
      setOpened({ initialProject: null, fromLegacy: false });
      showToast(`${def.label}は別のタブで先に作られていたので、その時間割を開きました`, 'warning', 7000);
      return;
    }
    setStarted(project);
    showToast(message, 'success', 7000);
  }, [showToast, storage.storageKey, def.label]);

  // 読み込みが長いとき (オフラインなど) に出す案内
  const isLoading = !decided && entry?.status !== 'missing';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isLoading) return undefined;
    const id = setTimeout(() => setSlow(true), SLOW_LOADING_MS);
    return () => clearTimeout(id);
  }, [isLoading]);

  const showingStart = !decided && entry?.status === 'missing';
  useEffect(() => {
    if (showingStart) shownStartRef.current = true;
  }, [showingStart]);

  if (!decided) {
    const localFallback = entry?.localFallback ?? null;
    if (entry?.status === 'missing') {
      return (
        // 始め方の確認 (SeasonCopyDialog) が本体で退職・非表示の講師を見る
        <HostDataContext.Provider value={hostData}>
          <SeasonStartPanel
            season={season}
            seasonProjects={seasonProjects}
            onStart={handleStart}
            localFallback={localFallback}
            onStartFromLocal={() => setFallback(localFallback)}
          />
        </HostDataContext.Provider>
      );
    }
    // 読み上げの領域 (role="status") は文だけ。ボタンを入れると、出たときにボタンの
    // 名前や説明まで読み直される
    return (
      <div className="bg-builder-surface p-6 rounded-lg border border-builder-border text-sm text-builder-ink-muted space-y-3">
        <div role="status">☁️ {def.label}の時間割を読み込んでいます…</div>
        {slow && (
          <div className="text-builder-ink space-y-2">
            <p role="status">クラウドから読めていません (オフラインかもしれません)。つながると自動で開きます。</p>
            {localFallback && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFallback(localFallback)}
                  className="px-3 py-1.5 text-sm font-bold rounded border border-builder-border bg-builder-surface text-builder-ink hover:bg-builder-surface-alt"
                >この端末に残っている「{localFallback.name || def.label}」を開く</button>
                <span className="text-xs text-builder-ink-muted">
                  この端末に最後に保存した内容で始めます。直した内容は、つながったときにクラウドの
                  {def.label}の時間割を上書きします (ほかの端末で作っていた場合も、こちらの内容になります)
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    // 本体のデータは ProjectProvider より外 (通常授業との講師の重なり = 自動NG を
    // ProjectProvider が本体のデータから導出する。hooks/useRegularBusy)
    <HostDataContext.Provider value={hostData}>
      <ProjectProvider storage={storage} initialProject={decided.initialProject}>
        <UsualTeachersProvider>
          <ScheduleApp season={season} />
        </UsualTeachersProvider>
      </ProjectProvider>
    </HostDataContext.Provider>
  );
}

// 読み込み中の画面で、オフラインの案内を出すまでの時間
const SLOW_LOADING_MS = 10000;

function hasLocalProject(storageKey: string): boolean {
  try {
    return localStorage.getItem(storageKey) != null;
  } catch {
    return false;
  }
}

// 本体 (App.jsx) から受け取るもの:
// - season / onSeasonChange: 開いている講習の季節 (春期 / 夏期 / 冬期)。App が持つ
//   (サイドバー・メインメニュー・Cmd+K から季節を指定して開くため)
// - seasonProjects: 季節ごとの project の状態 (hooks/useBuilderProjects)
// - 読み取り専用のデータ (他校舎の授業の取り込み・出勤可能調査のバイト絞り込み用。
//   contexts/hostDataContext)
// 単体で描くとき (テスト) は季節を自前で持ち、データは空のまま
export default function BuilderApp({
  season: seasonProp,
  onSeasonChange,
  seasonProjects,
  offsiteLessons = EMPTY_HOST_LIST,
  holidays = EMPTY_HOST_LIST,
  partTimeStaffNames = EMPTY_HOST_NAMES,
  retiredTeacherNames = EMPTY_HOST_NAMES,
  specialEvents = EMPTY_HOST_LIST,
  seniorKoshuItems = EMPTY_HOST_LIST,
  regularSlots = EMPTY_HOST_LIST,
  regularTimetables = EMPTY_HOST_LIST,
  teacherCategoriesByYear = EMPTY_HOST_CATEGORIES,
  examPeriods = EMPTY_HOST_LIST,
  biweeklyAnchors = EMPTY_HOST_LIST,
  substitutes = EMPTY_HOST_LIST,
  adjustments = EMPTY_HOST_LIST,
  daySchedules = EMPTY_HOST_LIST,
  displayCutoff,
  teacherAways = EMPTY_HOST_LIST,
  subjects = EMPTY_HOST_LIST,
  teacherKana = EMPTY_HOST_KANA,
  teacherSubjects = EMPTY_HOST_TEACHER_SUBJECTS,
  partTimeStaff = EMPTY_HOST_LIST,
  extraLessons = EMPTY_HOST_LIST,
  teacherProfiles = EMPTY_HOST_LIST,
}: Partial<HostData> & {
  season?: KoshuSeason;
  onSeasonChange?: (season: KoshuSeason) => void;
  seasonProjects?: SeasonProjects;
} = {}) {
  const [ownSeason, setOwnSeason] = useState<KoshuSeason>(() => defaultKoshuSeason());
  const season = seasonProp ?? ownSeason;
  const changeSeason = onSeasonChange ?? setOwnSeason;
  const hostData = useMemo(
    () => ({
      offsiteLessons,
      holidays,
      partTimeStaffNames,
      retiredTeacherNames,
      specialEvents,
      seniorKoshuItems,
      regularSlots,
      regularTimetables,
      teacherCategoriesByYear,
      examPeriods,
      biweeklyAnchors,
      substitutes,
      adjustments,
      daySchedules,
      displayCutoff,
      teacherAways,
      subjects,
      teacherKana,
      teacherSubjects,
      partTimeStaff,
      extraLessons,
      teacherProfiles,
    }),
    [
      offsiteLessons, holidays, partTimeStaffNames, retiredTeacherNames, specialEvents, seniorKoshuItems,
      regularSlots, regularTimetables, teacherCategoriesByYear,
      examPeriods, biweeklyAnchors, substitutes, adjustments, daySchedules, displayCutoff, teacherAways,
      subjects, teacherKana, teacherSubjects, partTimeStaff, extraLessons, teacherProfiles,
    ],
  );
  // 季節ごとに作り直すのは作業領域だけ (key)。UIProvider も中に入れて作り直すので、
  // 開いたままの確認ダイアログが、季節を切り替えた後に前の季節の操作 (リセット・
  // 作り直し) を実行しない。切替バーは作り直さない (押したボタンからフォーカスが
  // 外れないように。切替バーは useUI を使わない)
  return (
    // koshu-builder: 罫線・ボタンの土台を講習側だけに当てる印 (tailwind.css)
    <div className="font-sans builder-root koshu-builder">
      <SeasonBar season={season} onSeasonChange={changeSeason} seasonProjects={seasonProjects} />
      <UIProvider key={season}>
        <SeasonWorkspace season={season} seasonProjects={seasonProjects} hostData={hostData} />
      </UIProvider>
    </div>
  );
}

const EMPTY_HOST_LIST: unknown[] = [];
const EMPTY_HOST_CATEGORIES: Record<number, Record<string, string>> = {};
const EMPTY_HOST_NAMES: string[] = [];
const EMPTY_HOST_KANA: Record<string, string> = {};
const EMPTY_HOST_TEACHER_SUBJECTS: Record<string, number[]> = {};
