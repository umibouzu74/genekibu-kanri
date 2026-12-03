import { useEffect, useRef, useState } from 'react';
import { useProjectContext } from '../../contexts/projectContextValue';
import { useUI } from '../../contexts/uiContextValue';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import BasicSettings from './BasicSettings';
import TeacherManager from './TeacherManager';
import ClassPriority from './ClassPriority';
import AbsenceNgPanel from './AbsenceNgPanel';
import AvailabilityPanel from './AvailabilityPanel';
import SubjectColorSettings from './SubjectColorSettings';
import SubjectManager from './SubjectManager';
import CombinedGroupSettings from './CombinedGroupSettings';
import GenerationSettings from './GenerationSettings';
import TemplateManager from './TemplateManager';
import FrameSettings from './FrameSettings';
import CourseEventLinks from '../CourseEventLinks';
import { KOSHU_SEASONS, koshuSeasonDef, suggestSeasonProjectName, type KoshuSeason } from '../../utils/seasons';
import { buildFreshSeasonProject } from '../../utils/seasonStart';
import { useHostData } from '../../contexts/hostDataContext';
import { applyProfileClasses, indexHostProfiles } from '../../utils/teacherProfileHints';
import SeasonCopyDialog, { type SeasonCopyChoice } from '../SeasonCopyDialog';
import TimetableCopyDialog from '../TimetableCopyDialog';

const TITLE_ID = 'builder-config-modal-title';

// タブ定義 (id / ラベル)。tablist の左右矢印ナビ (E1b) はこの順序に従う。
const TABS = [
  ['basic', '基本設定'],
  ['subjects', '📚 科目'],
  ['classes', '🏫 クラス優先度'],
  ['absence-ng', '📅 講師不在・NG'],
  ['availability', '🙋 出勤可能調査'],
  ['combined', '🔗 合同授業'],
  ['colors', '🎨 科目カラー'],
  ['generation', '⚡ 自動生成'],
  ['templates', '🗂 テンプレート'],
];

// season: 開いている講習の季節 (リセット・作り直しはこの季節の時間割だけ)。
// 単体で描くテストでは省略できる
// initialTab / focusSectionId: 開いたときのタブと、そのタブの中で見せる欄の id
// (時間割の上の「未取り込み」の知らせから講師不在・NG の取り込み欄へ飛ぶ、2026-12-01)
export default function ConfigModal({ onClose, season, initialTab, focusSectionId }: {
  onClose: () => void;
  season?: KoshuSeason;
  initialTab?: string;
  focusSectionId?: string;
}) {
  const [configTab, setConfigTab] = useState(() => (initialTab && TABS.some(([id]) => id === initialTab) ? initialTab : 'basic'));
  const { project, handleResetAll, updateProjectName, pushHistory } = useProjectContext();
  const { showConfirm, showToast } = useUI();
  const { teacherProfiles: hostTeacherProfiles } = useHostData();
  const seasonLabel = season ? koshuSeasonDef(season).label : '講習';
  // 名前の例 (季節に合わせる。作り直しの名前の案と同じ「2026 冬期講習」の形)
  const nameExample = `例: ${suggestSeasonProjectName(season ?? 'winter')}`;
  const [projectNameInput, setProjectNameInput] = useState(project.name || "");
  const dialogRef = useRef(null);

  // F5k: モーダルを開いたまま project.name が外から変わる経路がある
  // (テンプレート適用 / リセット / undo)。draft を同期しないと古い名前を
  // 表示し続け、フィールドに触れて blur しただけで新しい名前を旧名で
  // 上書きしてしまう。編集途中の draft は外部変更が勝つ (保守的挙動)。
  useEffect(() => {
    setProjectNameInput(project.name || "");
  }, [project.name]);
  const tablistRef = useRef(null);

  // Escape で閉じる + Tab フォーカスを dialog 内に閉じ込める (E1b focus trap)。
  useFocusTrap(dialogRef, { onClose });

  // 開いたときに見せる欄へスクロールしてフォーカスを移す (focus trap の最初の
  // フォーカスより後に動くよう、useFocusTrap の後ろに置く)。開いたときの 1 回だけ
  const focusSectionRef = useRef(focusSectionId);
  useEffect(() => {
    const id = focusSectionRef.current;
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView?.({ block: 'start' });
    el.focus?.({ preventScroll: true });
  }, []);

  // tablist の左右/Home/End 矢印ナビ。フォーカスをそのタブボタンへ移して選択する。
  const handleTablistKeyDown = (e) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const currentIndex = TABS.findIndex(([id]) => id === configTab);
    let nextIndex = currentIndex;
    if (e.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = TABS.length - 1;
    const nextId = TABS[nextIndex][0];
    setConfigTab(nextId);
    // 次のタブボタンへフォーカス移動 (roving tabindex)
    const nextBtn = tablistRef.current?.querySelector(`#builder-config-tab-${nextId}`);
    nextBtn?.focus();
  };

  const handleProjectNameBlur = () => {
    const trimmed = projectNameInput.trim();
    if (trimmed !== (project.name || "")) {
      updateProjectName(trimmed);
    }
  };

  const handleResetClick = async () => {
    const others = KOSHU_SEASONS.filter(s => s.key !== season).map(s => s.label).join('・');
    const ok = await showConfirm(
      `${seasonLabel}の時間割のデータをすべて削除して初期値に戻しますか？\n` +
        (season ? `ほかの季節 (${others}) の時間割はそのままです。\n` : '') +
        `この操作は元に戻せません。`,
      { title: "データリセット", danger: true, confirmLabel: "リセット" },
    );
    if (ok) handleResetAll();
  };

  // 去年の同じ季節の時間割を、今年の講習用に作り直す (設定だけ残す)。
  // プリセットの時刻・写さない講師は SeasonCopyDialog で選ぶ。作り直す前の
  // 時間割は控え (previousTimetable) に残し、日付を作ってから「📋 前の講習の
  // 時間割を写す」で使う。作り直した後は Ctrl+Z で戻せる (project/replace = 履歴に積む)
  const [rebuildOpen, setRebuildOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const handleRebuildConfirm = ({ name: chosenName, presets, dropTeachers }: SeasonCopyChoice) => {
    setRebuildOpen(false);
    const name = chosenName || project.name || '';
    // 本体の講師メモの担当したい / 避けたいクラスも講師マスタへ写す (足すだけ)
    pushHistory(applyProfileClasses(
      buildFreshSeasonProject(project, { name, presets, dropTeachers, carryTimetable: true }),
      indexHostProfiles(hostTeacherProfiles),
    ).project);
    showToast(
      `「${name}」に作り直しました。基本設定の「⚡ 期間から自動生成」で日付を作ってから、「📋 前の講習の時間割を写す」で去年の時間割を写せます`,
      'success',
      8000,
    );
  };

  return (
    <div
      // z-[1000]: 本体のサイドバー (position:fixed, z-index 999) より上に出す。
      // z-50 だとサイドバーの下に潜り、狭い画面でタイトル・先頭のタブが隠れていた
      className="fixed inset-0 bg-black/50 z-[1000] flex justify-center items-center p-4 no-print"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        className="bg-builder-surface w-full max-w-5xl h-[85vh] rounded-lg shadow-2xl flex flex-col overflow-hidden animate-fade-in"
      >
        <div className="p-4 border-b border-builder-border flex justify-between items-center bg-builder-surface-alt">
          <h2 id={TITLE_ID} className="font-bold text-lg text-builder-ink">⚙️ 設定メニュー</h2>
          <button onClick={onClose} aria-label="設定を閉じる" className="text-2xl font-bold text-builder-ink-muted hover:text-builder-ink">×</button>
        </div>
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="設定カテゴリ"
          onKeyDown={handleTablistKeyDown}
          className="flex gap-4 px-6 pt-4 border-b border-builder-border overflow-x-auto"
        >
          {TABS.map(([id, label]) => {
            const selected = configTab === id;
            return (
              <button
                key={id}
                id={`builder-config-tab-${id}`}
                role="tab"
                aria-selected={selected}
                aria-controls="builder-config-tabpanel"
                tabIndex={selected ? 0 : -1}
                onClick={() => setConfigTab(id)}
                className={`pb-2 text-sm font-bold whitespace-nowrap ${selected ? 'text-builder-blue border-b-2 border-builder-blue' : 'text-builder-ink-muted'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div
          id="builder-config-tabpanel"
          role="tabpanel"
          aria-labelledby={`builder-config-tab-${configTab}`}
          className="flex-1 overflow-y-auto p-6"
        >
          {configTab === 'subjects' ? (
            <SubjectManager />
          ) : configTab === 'generation' ? (
            <GenerationSettings />
          ) : configTab === 'templates' ? (
            <TemplateManager />
          ) : configTab === 'combined' ? (
            <CombinedGroupSettings />
          ) : configTab === 'colors' ? (
            <SubjectColorSettings />
          ) : configTab === 'absence-ng' ? (
            <AbsenceNgPanel onCloseModal={onClose} />
          ) : configTab === 'availability' ? (
            <AvailabilityPanel />
          ) : configTab === 'classes' ? (
            <ClassPriority />
          ) : (
            <>
              <div className="mb-6 p-4 bg-builder-info-soft border border-builder-info-border rounded">
                <label htmlFor="builder-project-name" className="block text-sm font-bold text-builder-ink mb-1">プロジェクト名</label>
                <input
                  id="builder-project-name"
                  className="w-full border border-builder-border rounded px-3 py-2 text-sm focus:outline-none focus:border-builder-blue"
                  value={projectNameInput}
                  onChange={(e) => setProjectNameInput(e.target.value)}
                  onBlur={handleProjectNameBlur}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  placeholder={nameExample}
                />
                {project.createdAt && (
                  <div className="mt-2 text-xs text-builder-ink-muted">
                    作成日: {new Date(project.createdAt).toLocaleDateString('ja-JP')}
                    {project.updatedAt && <> / 更新日: {new Date(project.updatedAt).toLocaleDateString('ja-JP')}</>}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-builder-ink-muted">
                  <button
                    type="button"
                    onClick={() => setRebuildOpen(true)}
                    className="px-2 py-1 text-xs font-bold rounded border border-builder-border bg-builder-surface text-builder-ink hover:bg-builder-surface-alt"
                  >🔄 次の{seasonLabel}用に作り直す…</button>
                  <span>講師・学年タブ・科目・時限を残して、日付と時間割を空にします (毎年同じ季節の時間割を使い回すとき)</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-builder-ink-muted">
                  <button
                    type="button"
                    onClick={() => setCopyOpen(true)}
                    className="px-2 py-1 text-xs font-bold rounded border border-builder-border bg-builder-surface text-builder-ink hover:bg-builder-surface-alt"
                  >📋 前の講習の時間割を写す…</button>
                  <span>
                    作り直す前の時間割 (控え) か、保存した JSON から、科目・講師を N 日目 → N 日目に写します
                    {project.previousTimetable && ` (控え:「${project.previousTimetable.name || '名前なし'}」)`}
                  </span>
                </div>
              </div>
              {/* 季節の中の枠 (冬期講習 / 直前ポイント演習…) */}
              <FrameSettings />
              {/* 本体の行事予定 (講習) とタブの結び付け (食い違いの確認に使う) */}
              <section aria-labelledby="builder-course-events-title" className="mb-6 p-4 border border-builder-border rounded bg-builder-surface space-y-2">
                <h3 id="builder-course-events-title" className="font-bold text-builder-ink">📚 本体の行事予定 (講習) との対応</h3>
                <CourseEventLinks />
              </section>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <BasicSettings />
                <TeacherManager />
              </div>
            </>
          )}
          {rebuildOpen && (
            <SeasonCopyDialog
              mode="rebuild"
              source={project}
              sourceLabel={`「${project.name || seasonLabel}」`}
              seasonLabel={seasonLabel}
              defaultName={season ? suggestSeasonProjectName(season) : project.name || ''}
              onConfirm={handleRebuildConfirm}
              onCancel={() => setRebuildOpen(false)}
            />
          )}
          {copyOpen && <TimetableCopyDialog onClose={() => setCopyOpen(false)} />}
          <div className="mt-6 border-t border-builder-border pt-4 text-right">
            <button onClick={handleResetClick} className="text-xs text-builder-red hover:underline">⚠️ {seasonLabel}のデータをリセット</button>
          </div>
        </div>
      </div>
    </div>
  );
}
