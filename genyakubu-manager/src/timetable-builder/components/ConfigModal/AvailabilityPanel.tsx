import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { usePlanning } from '../../contexts/planningContextValue';
import { profileFlagText } from '../../utils/teacherProfileHints';
import { planBulkFill, surveyPeriods, surveyWeekdays, type BulkRest } from '../../utils/availabilityBulk';
import { useProjectContext } from '../../contexts/projectContextValue';
import { useUI } from '../../contexts/uiContextValue';
import { groupTeachersBySubject } from '../../utils/groupTeachersBySubject';
import {
  AVAILABILITY_SYMBOL,
  AVAILABILITY_WORD,
  answeredTeacherNames,
  buildSurveyLayout,
  collectSlotAvailability,
  computeSurveyDays,
  countTeacherAvailability,
  getAvailabilityMark,
  hasAvailability,
  isSurveyTeacher,
  periodShortLabel,
  periodTimeText,
  surveyCells,
} from '../../utils/availability';
import type { AvailabilityCell, SurveyDay, SurveyLayoutWeek } from '../../utils/availability';
import { projectBaseYmd } from '../../utils/courseDates';
import { useHostData } from '../../contexts/hostDataContext';
import AvailabilitySummaryOutput from './AvailabilitySummaryOutput';
import type { AvailabilityMark, Entity, Teacher } from '../../types';

// 「🙋 出勤可能調査」タブ。講習期間に配る調査票 (どの日のどの時間に出られるか)
// の出力・回答の入力・「誰が入れるか」の一覧をまとめる。
//
//   - 📄 調査票: このプロジェクトの日付・時限・タブから紙面を組んで Excel に出す
//   - ✏️ 回答の入力: 講師を選び、調査票と同じ並び (週 × 曜日 × 時間帯) で
//     ○ / △ / × を付ける。戻ってきた紙を横に置いて同じ位置を押せばよい
//   - 👀 誰が入れるか: 講師 × (日付・時限) の一覧。列の下に ○ の人数、押すと
//     その時間の顔ぶれ (担当科目つき) を出す。🖨 印刷 / 📊 Excel で「出勤可能まとめ」
//     (入れたコマのクラス名・講師ごとの集計・備考つき、AvailabilitySummaryOutput)
//
// × は手動NG とは別に「導出される NG」として自動作成・違反チェック・Excel の
// ⚠NG に効く (utils/availability.ts の冒頭コメント)。○ と △ は表示だけ。

type Pen = AvailabilityMark | 'clear';

const loadSurveyExport = () => import('../../utils/availabilitySurveyExport');

const MARK_CLASS: Record<AvailabilityMark | 'blank', string> = {
  ok: 'bg-builder-success-soft text-builder-green border-builder-success-border',
  maybe: 'bg-builder-warning-soft text-builder-orange border-builder-warning-border',
  ng: 'bg-builder-danger-soft text-builder-red border-builder-danger-border',
  blank: 'bg-builder-surface text-builder-ink-ghost border-builder-border',
};

const PEN_OPTIONS: Array<{ pen: Pen; label: string; key: string }> = [
  { pen: 'ok', label: '○ 出られる', key: '1' },
  { pen: 'maybe', label: '△ 相談', key: '2' },
  { pen: 'ng', label: '× 出られない', key: '3' },
  { pen: 'clear', label: '消す', key: '0' },
];

const WEEKDAY_SHORT = ['日', '月', '火', '水', '木', '金', '土'];

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function markWord(mark: AvailabilityMark | null): string {
  return mark ? `${AVAILABILITY_SYMBOL[mark]} ${AVAILABILITY_WORD[mark]}` : '未記入';
}

// ペンでマスを押したときの次の記号。同じ記号のマスを押すと未記入へ戻す
// (付け間違いをその場で消せるように)。
function nextMarkFor(pen: Pen, current: AvailabilityMark | null): AvailabilityMark | null {
  if (pen === 'clear') return null;
  return current === pen ? null : pen;
}

// IME で変換中のキー入力か (isComposing / 旧ブラウザの keyCode 229)。変換確定の
// Enter・変換取り消しの Escape を欄の操作として扱わないため
function isImeComposing(e: React.KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229;
}

const VIEW_TABS = [['input', '✏️ 回答の入力'], ['overview', '👀 誰が入れるか']] as const;
type View = typeof VIEW_TABS[number][0];

export default function AvailabilityPanel() {
  const {
    project,
    setTeacherAvailability,
    clearTeacherAvailability,
    setTeacherAvailabilityMemo,
  } = useProjectContext();
  const { showConfirm, showToast } = useUI();

  const [view, setView] = useState<View>('input');
  const [pen, setPen] = useState<Pen>('ok');
  // マスを押したときはその瞬間のペンだけを見る。コールバックをペンごとに作り
  // 直さないよう ref にも持つ (一覧の行を memo のまま描き直さないため)
  const penRef = useRef<Pen>(pen);
  useEffect(() => { penRef.current = pen; }, [pen]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  // 本体のバイト管理にいる講師だけに絞る (調査は主にバイト向けなので、常勤が
  // 多いと一覧が長くなる)。本体の外で単体で描くときは出さない。
  // 初めは絞った状態 (2026-12-01、出勤可能まとめの印刷・Excel の既定を「バイトのみ」に
  // するため。バイト一覧が空なら絞らない)
  const [onlyPartTime, setOnlyPartTime] = useState(true);
  const { partTimeStaffNames, retiredTeacherNames } = useHostData();

  // 日付・時限・タブだけで決まる (回答を付けても作り直さない。一覧の行の memo が
  // 効くように)
  const surveyDays = useMemo(
    () => computeSurveyDays({ dates: project.dates, periods: project.periods, tabs: project.tabs }),
    [project.dates, project.periods, project.tabs],
  );
  const usedDays = useMemo(() => surveyDays.filter(sd => sd.periods.length > 0), [surveyDays]);
  const allCells = useMemo(() => surveyCells(surveyDays), [surveyDays]);
  const baseYmd = projectBaseYmd(project, todayYmd()) || todayYmd();
  const layout = useMemo(() => buildSurveyLayout(surveyDays, { baseYmd }), [surveyDays, baseYmd]);

  // 本体で「退職・非表示」の講師は調査に出さない (講習の講師マスタに残っていても)
  const retiredSet = useMemo(() => new Set(retiredTeacherNames || []), [retiredTeacherNames]);
  const surveyTeachers = useMemo(
    () => project.teachers.filter(t => isSurveyTeacher(t) && !retiredSet.has(t.name)),
    [project.teachers, retiredSet],
  );
  // 今の調査に回答済みの講師 (前の季節の日付に残った回答だけの人は未回答)
  const answeredNames = useMemo(() => answeredTeacherNames(surveyTeachers, surveyDays), [surveyTeachers, surveyDays]);
  const partTimeSet = useMemo(() => new Set(partTimeStaffNames || []), [partTimeStaffNames]);
  const partTimeCount = surveyTeachers.filter(t => partTimeSet.has(t.name)).length;
  const shownTeachers = useMemo(
    () => (onlyPartTime && partTimeCount > 0 ? surveyTeachers.filter(t => partTimeSet.has(t.name)) : surveyTeachers),
    [onlyPartTime, partTimeCount, surveyTeachers, partTimeSet],
  );
  const teacherGroups = useMemo(
    () => groupTeachersBySubject(shownTeachers, project.subjects),
    [shownTeachers, project.subjects],
  );
  // 表示順 (教科グループ順) の講師名。前へ / 次へ の移動に使う
  const orderedNames = useMemo(
    () => teacherGroups.flatMap(g => g.teachers.map(t => t.name)),
    [teacherGroups],
  );

  // 選択中の講師が消えた (改名・削除) / 未選択なら先頭へ
  useEffect(() => {
    if (selectedName && orderedNames.includes(selectedName)) return;
    setSelectedName(orderedNames[0] ?? null);
  }, [orderedNames, selectedName]);

  const selected = surveyTeachers.find(t => t.name === selectedName) || null;

  // 一覧の講師名から入力へ移ったとき、フォーカスを入力の見出しへ移す (押した
  // ボタンは一覧ごと消えるので、そのままだとフォーカスが画面の外へ落ち、
  // 1/2/3/0 のペン切替も効かなくなる)
  const sheetHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusSheetRef = useRef(false);
  useEffect(() => {
    if (view !== 'input' || !focusSheetRef.current) return;
    focusSheetRef.current = false;
    sheetHeadingRef.current?.focus();
  });
  const openTeacher = useCallback((name: string) => {
    focusSheetRef.current = true;
    setSelectedName(name);
    setView('input');
  }, []);

  // ✏️ / 👀 の切り替え (タブ。左右・Home・End でも移れる)
  const viewTablistRef = useRef<HTMLDivElement>(null);
  const handleViewTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const i = VIEW_TABS.findIndex(([id]) => id === view);
    const n = VIEW_TABS.length;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
    const nextId = VIEW_TABS[next][0];
    setView(nextId);
    viewTablistRef.current?.querySelector<HTMLButtonElement>(`#availability-view-tab-${nextId}`)?.focus();
  };

  // パネル内のキー操作: 1/2/3/0 でペン切替。パネルの中にフォーカスがあるとき
  // だけ (window に付けると本体アプリのショートカットと干渉する)。入力欄は除く
  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const opt = PEN_OPTIONS.find(o => o.key === e.key);
    if (opt) setPen(opt.pen);
  };

  const applyToCell = useCallback((teacher: Teacher, cell: AvailabilityCell) => {
    const current = getAvailabilityMark(teacher, cell.date, cell.period);
    setTeacherAvailability(teacher.name, [cell], nextMarkFor(penRef.current, current));
  }, [setTeacherAvailability]);

  // 1 日分 (または任意のマス群) にペンを当てる。全部すでにペンの記号なら
  // 未記入へ戻す (1 マスのときと同じ切り替え)。
  const applyToCells = (teacher: Teacher, cells: AvailabilityCell[]) => {
    if (cells.length === 0) return;
    if (pen === 'clear') {
      setTeacherAvailability(teacher.name, cells, null);
      return;
    }
    const allSame = cells.every(c => getAvailabilityMark(teacher, c.date, c.period) === pen);
    setTeacherAvailability(teacher.name, cells, allSame ? null : pen);
  };

  const handleExport = async () => {
    setExporting(true);
    let mod;
    try {
      mod = await loadSurveyExport();
    } catch (err) {
      console.error('Excel module load failed', err);
      showToast('Excel出力ライブラリの読み込みに失敗しました', 'error');
      setExporting(false);
      return;
    }
    try {
      await mod.downloadAvailabilitySurveyExcel(project);
      showToast('出勤可能調査の調査票をダウンロードしました');
    } catch (err) {
      console.error('Excel generate failed', err);
      showToast('Excelファイルの生成に失敗しました', 'error');
    } finally {
      setExporting(false);
    }
  };

  const answeredCount = answeredNames.size;

  return (
    // キー操作はペン切替の補助 (ボタンでも切り替えられる)
    <div onKeyDown={handlePanelKeyDown}>
      <div className="bg-builder-info-soft p-3 mb-4 rounded text-sm text-builder-ink border border-builder-info-border">
        <strong>出勤可能調査:</strong> 講習期間に「どの日のどの時間に出られるか」を書いてもらう調査票です。<br />
        ① <strong>📄 調査票を出力</strong>して配る (紙・データ) → ② 戻ってきた紙を見ながら<strong>✏️ 回答の入力</strong>で ○△× を付ける →
        ③ <strong>👀 誰が入れるか</strong>で時間ごとの顔ぶれを確認。<br />
        <span className="text-xs">
          × は NG として自動作成・違反チェック・Excel の ⚠NG に効きます (手動NG とは別。NG の一括解除では消えません)。
          ○ と △ は時間割のセルの講師プルダウンに表示されます。
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || usedDays.length === 0}
          className="px-3 py-1.5 bg-builder-primary text-white rounded text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90"
          title="このプロジェクトの日付・時限・タブから調査票 (週ごと・月〜土) を組んで Excel で出力します"
        >
          {exporting ? '⏳ 出力中...' : '📄 調査票を出力 (Excel)'}
        </button>
        <span className="text-xs text-builder-ink-muted">
          授業のある日 {usedDays.length} 日 / 調査するマス {allCells.length} 個 / 回答済み {answeredCount} 名
        </span>
      </div>

      {usedDays.length === 0 ? (
        <div className="text-sm text-builder-ink-muted p-4 border border-dashed border-builder-border rounded">
          授業のある日・時限がまだありません。<strong>基本設定</strong>で日付と時限を登録し、各学年タブの「使う日・使う時限」を選んでください。
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <div ref={viewTablistRef} role="tablist" aria-label="出勤可能調査の表示" className="flex gap-1" onKeyDown={handleViewTabKeyDown}>
              {VIEW_TABS.map(([id, label]) => (
                <button
                  key={id}
                  id={`availability-view-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  aria-controls="availability-view-panel"
                  tabIndex={view === id ? 0 : -1}
                  onClick={() => setView(id)}
                  className={`px-3 py-1 rounded text-sm font-bold border ${view === id ? 'bg-builder-blue text-white border-builder-blue' : 'bg-builder-surface text-builder-ink border-builder-border hover:bg-builder-bg'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <PenPicker pen={pen} onChange={setPen} />
            {partTimeCount > 0 && (
              <label className="flex items-center gap-1 text-xs cursor-pointer" title="本体の「バイト管理」に登録されている講師だけを並べます">
                <input type="checkbox" checked={onlyPartTime} onChange={(e) => setOnlyPartTime(e.target.checked)} />
                バイトのみ ({partTimeCount} 名)
              </label>
            )}
          </div>

          <div id="availability-view-panel" role="tabpanel" aria-labelledby={`availability-view-tab-${view}`}>
            {view === 'input' ? (
              <>
                <TeacherPicker
                  groups={teacherGroups}
                  surveyDays={surveyDays}
                  selectedName={selectedName}
                  onSelect={setSelectedName}
                />
                {selected && (
                  // key は付けない (◀ / ▶ で講師を移るたびに作り直すと、押したボタンごと
                  // 消えてフォーカスが画面の外へ落ちる)。メモ欄だけ講師ごとに作り直す
                  <TeacherSheet
                    headingRef={sheetHeadingRef}
                    teacher={selected}
                    weeks={layout.weeks}
                    unplaced={layout.unplaced}
                    surveyDays={surveyDays}
                    allCells={allCells}
                    pen={pen}
                    orderedNames={orderedNames}
                    onSelect={setSelectedName}
                    onCell={(cell) => applyToCell(selected, cell)}
                    onCells={(cells) => applyToCells(selected, cells)}
                    onFillBlanks={(mark, cells) => {
                      setTeacherAvailability(selected.name, cells, mark);
                      showToast(`${selected.name}: 未記入 ${cells.length} マスを ${AVAILABILITY_SYMBOL[mark]} にしました`, 'success', 2500);
                    }}
                    onClear={async () => {
                      const ok = await showConfirm(
                        `${selected.name} の回答とメモをすべて消して「未回答」に戻しますか？\n(Undo で戻せます)`,
                        { title: '回答を消す', danger: true, confirmLabel: '消す' },
                      );
                      if (!ok) return;
                      clearTeacherAvailability(selected.name);
                      showToast(`${selected.name} の回答とメモを消しました`, 'success', 2500);
                    }}
                    onMemo={(memo) => setTeacherAvailabilityMemo(selected.name, memo)}
                    onBulk={(writes) => {
                      for (const w of writes) setTeacherAvailability(selected.name, w.cells, w.mark);
                      const n = writes.reduce((s, w) => s + w.cells.length, 0);
                      showToast(
                        n > 0
                          ? `${selected.name}: ${writes.map(w => `${AVAILABILITY_SYMBOL[w.mark]} ${w.cells.length} マス`).join('・')} にしました`
                          : `${selected.name}: 変わるマスはありませんでした`,
                        'success',
                        2500,
                      );
                    }}
                  />
                )}
              </>
            ) : (
              <AvailabilityOverview
                project={project}
                groups={teacherGroups}
                usedDays={usedDays}
                answeredNames={answeredNames}
                onCell={applyToCell}
                onOpenTeacher={openTeacher}
                renderOutput={(showUnanswered) => (
                  <AvailabilitySummaryOutput
                    project={project}
                    onlyPartTime={onlyPartTime}
                    showUnanswered={showUnanswered}
                    partTimeNames={partTimeStaffNames || []}
                    retiredNames={retiredTeacherNames || []}
                  />
                )}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ── ペン (付ける記号) ─────────────────────────────
// ラジオボタンの並び。Tab で入るのは選択中の 1 つだけで、矢印キーで移る
function PenPicker({ pen, onChange }: { pen: Pen; onChange: (pen: Pen) => void }) {
  const groupRef = useRef<HTMLDivElement>(null);
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const n = PEN_OPTIONS.length;
    const next = (PEN_OPTIONS.findIndex(o => o.pen === pen) + step + n) % n;
    onChange(PEN_OPTIONS[next].pen);
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={groupRef} role="radiogroup" aria-label="付ける記号" className="flex flex-wrap items-center gap-1 text-xs" onKeyDown={handleKeyDown}>
      <span className="text-builder-ink-muted mr-1">付ける記号:</span>
      {PEN_OPTIONS.map(opt => {
        const active = pen === opt.pen;
        // 「消す」は未記入マスの色 (薄いグレー) にすると押せないボタンに見えるので別の色
        const tone = opt.pen === 'clear'
          ? 'bg-builder-surface text-builder-ink-muted border-builder-border'
          : MARK_CLASS[opt.pen];
        return (
          <button
            key={opt.pen}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.pen)}
            title={`キー ${opt.key} でも切り替えられます (この画面の中で)`}
            className={`px-2 py-1 rounded border font-bold ${tone} ${active ? 'ring-2 ring-builder-blue' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ── 講師の選択 (教科グループ + 回答状況) ───────────
function TeacherPicker({ groups, surveyDays, selectedName, onSelect }: {
  groups: Array<{ key: string; label: string; teachers: Teacher[] }>;
  surveyDays: SurveyDay[];
  selectedName: string | null;
  onSelect: (name: string) => void;
}) {
  return (
    <div className="border border-builder-border rounded p-2 mb-3 bg-builder-surface-alt">
      <div className="text-xs text-builder-ink-muted mb-1">講師を選んで回答を入力します (未記入 = 回答はあるが書かれていないマス)</div>
      <div className="flex flex-col gap-1.5">
        {groups.map(group => (
          <div key={group.key} className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] font-bold text-builder-ink-muted w-16 shrink-0">{group.label}</span>
            {group.teachers.map(t => {
              const c = countTeacherAvailability(t, surveyDays);
              // 今の調査に記号が 1 つでもあれば回答済み (前の季節の回答だけなら未回答)
              const answered = c.ok + c.maybe + c.ng > 0;
              const active = t.name === selectedName;
              return (
                <button
                  key={t.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(t.name)}
                  className={`px-2 py-0.5 rounded border text-xs ${active ? 'bg-builder-info-soft border-builder-blue font-bold text-builder-ink' : 'bg-builder-surface border-builder-border text-builder-ink hover:bg-builder-bg'}`}
                  title={answered ? `○${c.ok} △${c.maybe} ×${c.ng} 未記入${c.blank}` : '未回答'}
                >
                  {t.name}
                  <span className="ml-1 text-[10px] font-normal">
                    {answered ? (
                      <>
                        <span className="text-builder-green">○{c.ok}</span>
                        {c.maybe > 0 && <span className="text-builder-orange"> △{c.maybe}</span>}
                        {c.ng > 0 && <span className="text-builder-red"> ×{c.ng}</span>}
                        {c.blank > 0 && <span className="text-builder-ink-muted"> ?{c.blank}</span>}
                      </>
                    ) : (
                      <span className="text-builder-ink-ghost">未回答</span>
                    )}
                  </span>
                  {t.availabilityMemo && <span className="ml-0.5" aria-label="メモあり">📝</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── 1 人分の回答 (調査票と同じ並び) ───────────────
function TeacherSheet({
  headingRef, teacher, weeks, unplaced, surveyDays, allCells, pen, orderedNames, onSelect,
  onCell, onCells, onFillBlanks, onClear, onMemo, onBulk,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  teacher: Teacher;
  weeks: SurveyLayoutWeek[];
  unplaced: SurveyDay[];
  surveyDays: SurveyDay[];
  allCells: AvailabilityCell[];
  pen: Pen;
  orderedNames: string[];
  onSelect: (name: string) => void;
  onCell: (cell: AvailabilityCell) => void;
  onCells: (cells: AvailabilityCell[]) => void;
  onFillBlanks: (mark: AvailabilityMark, cells: AvailabilityCell[]) => void;
  onClear: () => void;
  onMemo: (memo: string) => void;
  onBulk: (writes: Array<{ mark: AvailabilityMark; cells: AvailabilityCell[] }>) => void;
}) {
  const { profiles } = usePlanning();
  const profile = profiles.get(teacher.name);
  const counts = countTeacherAvailability(teacher, surveyDays);
  const blankCells = allCells.filter(c => !getAvailabilityMark(teacher, c.date, c.period));
  const idx = orderedNames.indexOf(teacher.name);
  const prevName = idx > 0 ? orderedNames[idx - 1] : null;
  const nextName = idx >= 0 && idx < orderedNames.length - 1 ? orderedNames[idx + 1] : null;
  // 今の調査に記号が 1 つでもあれば回答済み。前の季節の日付に残った回答だけの
  // 講師は未回答 (「未記入を × に」で全部 × にしない)。消すのは古い回答も含めて
  const answered = counts.ok + counts.maybe + counts.ng > 0;
  const hasAnyAnswer = hasAvailability(teacher);

  return (
    <div className="border border-builder-border rounded p-3 bg-builder-surface">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <button type="button" disabled={!prevName} onClick={() => prevName && onSelect(prevName)}
          className="px-2 py-0.5 text-xs border border-builder-border rounded disabled:opacity-40 hover:bg-builder-bg" aria-label="前の講師">◀</button>
        <h4 ref={headingRef} tabIndex={-1} className="font-bold text-builder-ink focus:outline-none">{teacher.name} の回答</h4>
        <button type="button" disabled={!nextName} onClick={() => nextName && onSelect(nextName)}
          className="px-2 py-0.5 text-xs border border-builder-border rounded disabled:opacity-40 hover:bg-builder-bg" aria-label="次の講師">▶</button>
        <span className="text-xs text-builder-ink-muted">
          {answered ? `○${counts.ok} △${counts.maybe} ×${counts.ng} / 未記入 ${counts.blank} (全 ${counts.total} マス)` : '未回答'}
        </span>
        <span className="flex-1" />
        <button type="button" disabled={blankCells.length === 0 || !answered}
          onClick={() => onFillBlanks('ng', blankCells)}
          title="○ だけ書いてある調査票のとき: 書かれていないマスを × (出られない) にします"
          className="px-2 py-0.5 text-xs border border-builder-danger-border text-builder-red rounded disabled:opacity-40 hover:bg-builder-danger-soft">
          未記入を × に ({answered ? blankCells.length : 0})
        </button>
        <button type="button" disabled={blankCells.length === 0}
          onClick={() => onFillBlanks('ok', blankCells)}
          title="× だけ書いてある調査票のとき: 書かれていないマスを ○ (出られる) にします"
          className="px-2 py-0.5 text-xs border border-builder-success-border text-builder-green rounded disabled:opacity-40 hover:bg-builder-success-soft">
          未記入を ○ に ({blankCells.length})
        </button>
        <button type="button" disabled={!hasAnyAnswer && !teacher.availabilityMemo} onClick={onClear}
          className="px-2 py-0.5 text-xs border border-builder-border text-builder-ink-muted rounded disabled:opacity-40 hover:bg-builder-bg">
          回答を消す
        </button>
      </div>
      <div className="text-[11px] text-builder-ink-muted mb-2">
        マスを押すと「付ける記号」が入ります (同じ記号のマスを押すと未記入へ)。日付の見出しを押すとその日を全部まとめて付けます。
      </div>
      {profile && (
        <div role="note" aria-label={`${teacher.name} の講師メモ`} className="text-xs border border-builder-border rounded bg-builder-bg p-2 mb-2 whitespace-pre-wrap">
          <span className="font-bold">📝 講師メモ (本体の講師管理)</span>
          {profileFlagText(profile) && <span className="ml-2 text-builder-ink-muted">{profileFlagText(profile)}</span>}
          {profile.memo && <div className="mt-1 text-builder-ink">{profile.memo}</div>}
        </div>
      )}
      <BulkWeekdayFill key={teacher.name} cells={allCells} teacher={teacher} onApply={onBulk} />

      <div className="overflow-x-auto">
        {weeks.map(week => (
          <WeekTable key={week.mondayYmd} week={week} teacher={teacher} pen={pen} onCell={onCell} onCells={onCells} />
        ))}
        {unplaced.length > 0 && (
          <div className="mt-2">
            <div className="text-xs font-bold text-builder-ink-muted mb-1">その他の日 (日付として読めない・ほかの日と同じ日付になるラベル)</div>
            <div className="flex flex-wrap gap-3">
              {unplaced.map(sd => (
                <div key={sd.date.id} className="border border-builder-border rounded p-1">
                  <div className="text-xs font-bold mb-1">{sd.date.label}</div>
                  {sd.periods.map(p => (
                    <SlotRow key={p.id} teacher={teacher} dateLabel={sd.date.label} period={p} onCell={onCell} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <MemoField key={teacher.name} value={teacher.availabilityMemo || ''} onCommit={onMemo} />
    </div>
  );
}

// ── 曜日 × 時限でまとめて付ける (「木曜の 1 限だけ ○、ほかは ×」) ───────────────
function BulkWeekdayFill({ cells, teacher, onApply }: {
  cells: AvailabilityCell[];
  teacher: Teacher;
  onApply: (writes: Array<{ mark: AvailabilityMark; cells: AvailabilityCell[] }>) => void;
}) {
  const weekdays = useMemo(() => surveyWeekdays(cells), [cells]);
  const periods = useMemo(() => surveyPeriods(cells), [cells]);
  const [open, setOpen] = useState(false);
  const [wd, setWd] = useState<string[]>([]);
  const [pd, setPd] = useState<string[]>([]);
  const [mark, setMark] = useState<AvailabilityMark>('ok');
  const [rest, setRest] = useState<BulkRest>('keep');
  if (cells.length === 0) return null;
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  const writes = planBulkFill(cells, { weekdays: wd, periods: pd, mark, rest }, c => getAvailabilityMark(teacher, c.date, c.period));
  const changeCount = writes.reduce((s, w) => s + w.cells.length, 0);
  const chip = (on: boolean) =>
    `px-2 py-0.5 text-xs border rounded ${on ? 'bg-builder-blue text-white border-builder-blue' : 'bg-builder-surface text-builder-ink border-builder-border hover:bg-builder-bg'}`;
  return (
    <div className="mb-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="px-2 py-0.5 text-xs border border-builder-border rounded hover:bg-builder-bg">
        🗓 曜日 × 時限でまとめて付ける
      </button>
      {open && (
        <div role="group" aria-label="曜日 × 時限でまとめて付ける" className="mt-1 border border-builder-border rounded p-2 space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-builder-ink-muted w-10">曜日</span>
            {weekdays.map(w => (
              <button key={w} type="button" aria-pressed={wd.includes(w)} onClick={() => setWd(l => toggle(l, w))} className={chip(wd.includes(w))}>{w}</button>
            ))}
            <span className="text-builder-ink-ghost">(選ばない = 全部の曜日)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-builder-ink-muted w-10">時限</span>
            {periods.map(p => (
              <button key={p} type="button" aria-pressed={pd.includes(p)} onClick={() => setPd(l => toggle(l, p))} className={chip(pd.includes(p))}>{p}</button>
            ))}
            <span className="text-builder-ink-ghost">(選ばない = 全部の時限)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              付ける記号
              <select value={mark} onChange={e => setMark(e.target.value as AvailabilityMark)} aria-label="付ける記号"
                className="border border-builder-border rounded px-1 py-0.5 bg-builder-surface">
                <option value="ok">{AVAILABILITY_SYMBOL.ok} 出られる</option>
                <option value="maybe">{AVAILABILITY_SYMBOL.maybe} 相談</option>
                <option value="ng">{AVAILABILITY_SYMBOL.ng} 出られない</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              ほかのマス
              <select value={rest} onChange={e => setRest(e.target.value as BulkRest)} aria-label="ほかのマス"
                className="border border-builder-border rounded px-1 py-0.5 bg-builder-surface">
                <option value="keep">そのまま</option>
                <option value="blankNg">未記入だけ ×</option>
                <option value="allNg">全部 ×</option>
              </select>
            </label>
            <button type="button" disabled={changeCount === 0} onClick={() => onApply(writes)}
              className="px-2 py-0.5 border border-builder-blue text-builder-blue rounded font-bold disabled:opacity-40 hover:bg-builder-info-soft">
              付ける ({changeCount} マス)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function WeekTable({ week, teacher, pen, onCell, onCells }: {
  week: SurveyLayoutWeek;
  teacher: Teacher;
  pen: Pen;
  onCell: (cell: AvailabilityCell) => void;
  onCells: (cells: AvailabilityCell[]) => void;
}) {
  const visibleBands = week.bandRows.map((rows, b) => ({ rows, b })).filter(x => x.rows > 0);
  const hasNotes = week.days.some(d => d.notes.length > 0);
  return (
    <table className="border-collapse text-xs mb-3 table-fixed" style={{ minWidth: week.days.length * 132 }}>
      <colgroup>
        {week.days.map(day => (
          <Fragment key={day.ymd}>
            <col style={{ width: 92 }} />
            <col style={{ width: 40 }} />
          </Fragment>
        ))}
      </colgroup>
      <thead>
        <tr>
          {week.days.map(day => {
            const label = `${day.month}/${day.day}(${WEEKDAY_SHORT[day.weekday]})`;
            const cells: AvailabilityCell[] = (day.survey?.periods || []).map(p => ({ date: day.survey!.date.label, period: p.label }));
            const isWeekend = day.weekday === 0 || day.weekday === 6;
            if (cells.length === 0) {
              return (
                <th key={day.ymd} colSpan={2} scope="col"
                  className={`border border-builder-border px-1 py-1 font-normal bg-builder-bg ${isWeekend ? 'text-builder-blue' : 'text-builder-ink-subtle'}`}>
                  {label}
                </th>
              );
            }
            return (
              <th key={day.ymd} colSpan={2} scope="col" className="border border-builder-border p-0 bg-builder-surface-alt">
                <button
                  type="button"
                  onClick={() => onCells(cells)}
                  className={`w-full px-1 py-1 font-bold hover:bg-builder-info-soft ${isWeekend ? 'text-builder-blue' : 'text-builder-ink'}`}
                  title={pen === 'clear' ? 'この日の回答を全部消す' : `この日を全部 ${AVAILABILITY_SYMBOL[pen]} にする (全部 ${AVAILABILITY_SYMBOL[pen]} なら未記入へ)`}
                  aria-label={`${label} を全部${pen === 'clear' ? '消す' : `${AVAILABILITY_SYMBOL[pen]}にする`}`}
                >
                  {label}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {visibleBands.map(({ rows, b }, bandIdx) => (
          <Fragment key={b}>
            {bandIdx > 0 && (
              <tr aria-hidden="true"><td colSpan={week.days.length * 2} className="h-1.5 p-0" /></tr>
            )}
            {Array.from({ length: rows }, (_, r) => (
              <tr key={r}>
                {week.days.map(day => {
                  const p = day.bandPeriods[b]?.[r];
                  if (!p || !day.survey) return <td key={day.ymd} colSpan={2} className="p-0" />;
                  const dateLabel = day.survey.date.label;
                  const mark = getAvailabilityMark(teacher, dateLabel, p.label);
                  return (
                    <Fragment key={day.ymd}>
                      <td className="border border-builder-border px-1 py-0.5 text-builder-ink whitespace-nowrap" title={p.label}>
                        {periodTimeText(p)}
                      </td>
                      <td className="border border-builder-border p-0">
                        <MarkButton
                          mark={mark}
                          onClick={() => onCell({ date: dateLabel, period: p.label })}
                          label={`${dateLabel} ${periodTimeText(p)}`}
                        />
                      </td>
                    </Fragment>
                  );
                })}
              </tr>
            ))}
          </Fragment>
        ))}
        {hasNotes && (
          <tr>
            {week.days.map(day => (
              <td key={day.ymd} colSpan={2} className="px-1 pt-0.5 text-[10px] text-builder-ink-muted align-top">
                {day.notes.map(n => <div key={n}>＊{n}</div>)}
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  );
}

function SlotRow({ teacher, dateLabel, period, onCell }: {
  teacher: Teacher; dateLabel: string; period: Entity; onCell: (cell: AvailabilityCell) => void;
}) {
  const mark = getAvailabilityMark(teacher, dateLabel, period.label);
  return (
    <div className="flex items-center gap-1 text-xs">
      <span className="w-24 whitespace-nowrap" title={period.label}>{periodTimeText(period)}</span>
      <span className="w-10">
        <MarkButton mark={mark} onClick={() => onCell({ date: dateLabel, period: period.label })} label={`${dateLabel} ${periodTimeText(period)}`} />
      </span>
    </div>
  );
}

function MarkButton({ mark, onClick, label, compact = false }: {
  mark: AvailabilityMark | null; onClick: () => void; label: string; compact?: boolean;
}) {
  const tone = MARK_CLASS[mark || 'blank'];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${markWord(mark)}`}
      title={`${label}: ${markWord(mark)}`}
      className={`w-full ${compact ? 'h-5 text-[11px]' : 'h-6 text-sm'} font-bold border-0 ${tone} hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-builder-blue focus-visible:ring-inset`}
    >
      {mark ? AVAILABILITY_SYMBOL[mark] : ''}
    </button>
  );
}

// メモ (draft 方式。blur / Enter で 1 回だけ保存)
function MemoField({ value, onCommit }: { value: string; onCommit: (memo: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft != null && draft.trim() !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="flex flex-col gap-1 text-xs mt-2 max-w-xl">
      <span className="text-builder-ink-muted">メモ (調査票の備考・聞き取ったこと)</span>
      <input
        type="text"
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setDraft(d => d ?? value)}
        onBlur={commit}
        onKeyDown={(e) => {
          // 変換確定の Enter では保存しない (「19じ」の確定で欄を抜けてしまう)
          if (e.key === 'Enter' && !isImeComposing(e)) e.currentTarget.blur();
          if (e.key === 'Escape') {
            if (isImeComposing(e)) return;
            e.stopPropagation();
            setDraft(null);
          }
        }}
        placeholder="例: 8/5 は 19:00 以降なら可 / 電話で確認 (7/10)"
        className="border border-builder-ink-ghost rounded px-2 py-1 bg-builder-surface text-builder-ink"
      />
    </label>
  );
}

// ── 誰が入れるか (講師 × 日付・時限) ───────────────
type OverviewProject = {
  teachers: Teacher[];
  tabs: Array<{ name: string; config: { classes: Entity[]; activeDateIds?: number[] | null; activePeriodIds?: number[] | null } }>;
};

const slotKey = (cell: AvailabilityCell) => `${cell.date}\u0000${cell.period}`;

function AvailabilityOverview({ project, groups, usedDays, answeredNames, onCell, onOpenTeacher, renderOutput }: {
  project: OverviewProject;
  groups: Array<{ key: string; label: string; teachers: Teacher[] }>;
  usedDays: SurveyDay[];
  answeredNames: ReadonlySet<string>;
  onCell: (teacher: Teacher, cell: AvailabilityCell) => void;
  onOpenTeacher: (name: string) => void;
  /** 出勤可能まとめの 🖨 印刷 / 📊 Excel (「回答のない講師も表示」を渡す) */
  renderOutput?: (showUnanswered: boolean) => React.ReactNode;
}) {
  const [showUnanswered, setShowUnanswered] = useState(false);
  const [focus, setFocus] = useState<AvailabilityCell | null>(null);
  // この一覧で記号を付けた講師は、回答が無くなっても行を残す (最後の ○ を消した
  // 瞬間に行が消えると、下の行がずれて隣の講師のマスを押してしまう)
  const [keptNames, setKeptNames] = useState<ReadonlySet<string>>(() => new Set());
  const handleCell = useCallback((teacher: Teacher, cell: AvailabilityCell) => {
    setKeptNames(prev => (prev.has(teacher.name) ? prev : new Set([...prev, teacher.name])));
    onCell(teacher, cell);
  }, [onCell]);
  // 人数のボタン (顔ぶれを閉じたらそこへフォーカスを戻す)
  const countButtons = useRef(new Map<string, HTMLButtonElement>());

  const visibleGroups = groups
    .map(g => ({ ...g, teachers: showUnanswered ? g.teachers : g.teachers.filter(t => answeredNames.has(t.name) || keptNames.has(t.name)) }))
    .filter(g => g.teachers.length > 0);
  const visibleTeachers = visibleGroups.flatMap(g => g.teachers);
  const allSurveyTeachers = groups.flatMap(g => g.teachers);
  const hiddenCount = allSurveyTeachers.length - visibleTeachers.length;
  const columnCount = usedDays.reduce((n, sd) => n + sd.periods.length, 0);

  // その (日付, 時限) に授業のあるタブ (タブの使う日・使う時限から)
  const tabsAt = (dateId: number, periodId: number) => project.tabs.filter(t => {
    const ds = t.config.activeDateIds;
    const ps = t.config.activePeriodIds;
    if (Array.isArray(ds) && !ds.includes(dateId)) return false;
    if (Array.isArray(ps) && !ps.includes(periodId)) return false;
    return true;
  });
  const classCount = (dateId: number, periodId: number): number =>
    tabsAt(dateId, periodId).reduce((sum, t) => sum + (t.config.classes?.length || 0), 0);

  const focusInfo = focus ? collectSlotAvailability(allSurveyTeachers, focus.date, focus.period, answeredNames) : null;
  const focusDay = focus ? usedDays.find(sd => sd.date.label === focus.date) : null;
  const focusPeriod = focusDay?.periods.find(p => p.label === focus?.period) || null;
  const closeFocus = () => {
    if (focus) countButtons.current.get(slotKey(focus))?.focus();
    setFocus(null);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-2 text-xs">
        <label className="flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={showUnanswered} onChange={(e) => setShowUnanswered(e.target.checked)} />
          回答のない講師も表示{hiddenCount > 0 && !showUnanswered ? ` (${hiddenCount} 名を非表示中)` : ''}
        </label>
        <span className="text-builder-ink-muted">マスを押すと「付ける記号」が入ります。下の人数を押すと、その時間の顔ぶれを出します。</span>
      </div>
      {renderOutput?.(showUnanswered)}

      {visibleTeachers.length === 0 ? (
        <div className="text-sm text-builder-ink-muted p-4 border border-dashed border-builder-border rounded">
          まだ回答がありません。「✏️ 回答の入力」で講師ごとに入力してください。
        </div>
      ) : (
        <div className="overflow-x-auto border border-builder-border rounded">
          <table className="border-collapse text-xs whitespace-nowrap">
            <thead>
              <tr>
                <th rowSpan={2} scope="col" className="sticky left-0 z-10 shadow-[inset_-1px_0_0_#bbbbbb] bg-builder-surface-alt border border-builder-border px-2 py-1 text-left">講師</th>
                {usedDays.map(sd => (
                  <th key={sd.date.id} colSpan={sd.periods.length} scope="colgroup"
                    className="border border-builder-border border-l-2 border-l-builder-ink-ghost bg-builder-surface-alt px-1 py-0.5"
                    title={sd.tabNames.join('・')}>
                    {sd.date.label}
                  </th>
                ))}
              </tr>
              <tr>
                {usedDays.map(sd => sd.periods.map((p, i) => (
                  <th key={`${sd.date.id}-${p.id}`} scope="col"
                    className={`border border-builder-border bg-builder-surface-alt px-0.5 font-normal text-[10px] min-w-[26px] ${i === 0 ? 'border-l-2 border-l-builder-ink-ghost' : ''}`}
                    title={`${p.label} (授業 ${classCount(sd.date.id, p.id)} クラス)`}>
                    {periodShortLabel(p)}
                  </th>
                )))}
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map(group => (
                <Fragment key={group.key}>
                  <tr>
                    {/* 横スクロールしても教科名が見えるよう、中の文字を sticky に */}
                    <td colSpan={1 + columnCount}
                      className="bg-builder-bg border border-builder-border px-2 py-0.5 text-[11px] font-bold text-builder-ink-muted">
                      <span className="sticky left-2 inline-block">━ {group.label}</span>
                    </td>
                  </tr>
                  {group.teachers.map(t => (
                    <OverviewRow key={t.name} teacher={t} usedDays={usedDays} onCell={handleCell} onOpenTeacher={onOpenTeacher} />
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className="sticky left-0 z-10 shadow-[inset_-1px_0_0_#bbbbbb] bg-builder-surface-alt border border-builder-border px-2 py-0.5 text-left">○ の人数</th>
                {usedDays.map(sd => sd.periods.map((p, i) => {
                  const cell = { date: sd.date.label, period: p.label };
                  const s = collectSlotAvailability(allSurveyTeachers, cell.date, cell.period, answeredNames);
                  const isFocus = focus?.date === cell.date && focus?.period === cell.period;
                  return (
                    <td key={`${sd.date.id}-${p.id}`}
                      className={`border border-builder-border p-0 text-center ${i === 0 ? 'border-l-2 border-l-builder-ink-ghost' : ''}`}>
                      <button type="button"
                        ref={(el) => {
                          if (el) countButtons.current.set(slotKey(cell), el);
                          else countButtons.current.delete(slotKey(cell));
                        }}
                        onClick={() => setFocus(isFocus ? null : cell)}
                        aria-pressed={isFocus}
                        aria-label={`${sd.date.label} ${periodTimeText(p)} に出られる人: ${s.ok.length} 名${s.maybe.length > 0 ? `、相談 ${s.maybe.length} 名` : ''}`}
                        className={`w-full px-0.5 leading-tight ${isFocus ? 'bg-builder-info-soft ring-2 ring-builder-blue ring-inset' : 'hover:bg-builder-bg'}`}>
                        <span className="font-bold text-builder-green">{s.ok.length}</span>
                        {s.maybe.length > 0 && <span className="block text-[9px] text-builder-orange">△{s.maybe.length}</span>}
                      </button>
                    </td>
                  );
                }))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* 読み上げの領域は常に置いておき、中身だけ入れ替える (領域ごと現れると
          最初の 1 回が読み上げられない) */}
      <div aria-live="polite">
        {focus && focusInfo && (
          <div className="mt-3 border border-builder-info-border bg-builder-info-soft rounded p-3 text-xs">
            <div className="flex items-center gap-2 mb-1">
              <strong className="text-sm">{focus.date} {focusPeriod ? periodTimeText(focusPeriod) : focus.period}</strong>
              {focusDay && focusPeriod && (
                <span className="text-builder-ink-muted">
                  授業 {classCount(focusDay.date.id, focusPeriod.id)} クラス ({tabsAt(focusDay.date.id, focusPeriod.id).map(t => t.name).join('・')})
                </span>
              )}
              <span className="flex-1" />
              <button type="button" onClick={closeFocus} className="text-builder-ink-muted hover:text-builder-ink" aria-label="閉じる">✕</button>
            </div>
            <SlotNames label="○ 出られる" tone="text-builder-green" teachers={focusInfo.ok} />
            <SlotNames label="△ 相談" tone="text-builder-orange" teachers={focusInfo.maybe} />
            <SlotNames label="× 出られない" tone="text-builder-red" teachers={focusInfo.ng} />
            <SlotNames label="? 未記入" tone="text-builder-ink-muted" teachers={focusInfo.blank} />
            <SlotNames label="未回答" tone="text-builder-ink-subtle" teachers={focusInfo.unanswered} />
          </div>
        )}
      </div>
    </div>
  );
}

// 一覧の 1 行 (講師 1 人)。回答を付けても描き直すのはその講師の行だけにする
// (講師 × 日付・時限で数千のボタンになるので、毎回全部を描き直すと 1 マスごとに
// 待たされる)。teacher は回答を変えた講師だけ新しいオブジェクトになる
const OverviewRow = memo(function OverviewRow({ teacher: t, usedDays, onCell, onOpenTeacher }: {
  teacher: Teacher;
  usedDays: SurveyDay[];
  onCell: (teacher: Teacher, cell: AvailabilityCell) => void;
  onOpenTeacher: (name: string) => void;
}) {
  return (
    <tr>
      <th scope="row" className="sticky left-0 z-10 shadow-[inset_-1px_0_0_#bbbbbb] bg-builder-surface border border-builder-border px-2 py-0 text-left font-bold">
        <button type="button" onClick={() => onOpenTeacher(t.name)}
          className="hover:underline text-builder-ink"
          title={t.availabilityMemo ? `メモ: ${t.availabilityMemo}` : 'この講師の回答を入力'}>
          {t.name}{t.availabilityMemo ? ' 📝' : ''}
        </button>
      </th>
      {usedDays.map(sd => sd.periods.map((p, i) => (
        <td key={`${sd.date.id}-${p.id}`}
          className={`border border-builder-border p-0 ${i === 0 ? 'border-l-2 border-l-builder-ink-ghost' : ''}`}>
          <MarkButton
            compact
            mark={getAvailabilityMark(t, sd.date.label, p.label)}
            onClick={() => onCell(t, { date: sd.date.label, period: p.label })}
            label={`${t.name} ${sd.date.label} ${periodTimeText(p)}`}
          />
        </td>
      )))}
    </tr>
  );
});

function SlotNames({ label, tone, teachers }: { label: string; tone: string; teachers: Teacher[] }) {
  if (teachers.length === 0) return null;
  return (
    <div className="flex gap-2 py-0.5">
      <span className={`w-28 shrink-0 font-bold whitespace-nowrap ${tone}`}>{label} {teachers.length}</span>
      <span className="text-builder-ink">
        {teachers.map(t => `${t.name}${t.subjects?.length ? `(${t.subjects.join('/')})` : ''}`).join('、')}
      </span>
    </div>
  );
}
