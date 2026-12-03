import { useMemo, useRef, useState } from 'react';
import { useProjectContext } from '../contexts/projectContextValue';
import { usePlanning } from '../contexts/planningContextValue';
import { useUI } from '../contexts/uiContextValue';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { buildProjectStatusText } from '../utils/projectStatusText';

// 講習時間割の状況をテキストで出す (2026-12-03、utils/projectStatusText)。Claude in Chrome などが
// ページの文字として読める <pre id="koshu-status-text"> と、コピーのボタン
export default function ProjectStatusDialog({ onClose }: { onClose: () => void }) {
  const { project, analysis } = useProjectContext();
  const planning = usePlanning();
  const { showToast } = useUI();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, { onClose });
  const [stamp] = useState(() => {
    const d = new Date();
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const text = useMemo(
    () => buildProjectStatusText(project, {
      ngList: analysis?.ngViolationList,
      policyFindings: planning.policyFindings,
      subjectDupItems: planning.subjectDupItems,
      streakViolations: planning.streakViolations,
      travelCautions: planning.travelCautionList,
    }, { generatedAt: stamp }),
    [project, analysis, planning, stamp],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('状況のテキストをコピーしました', 'success', 2000);
    } catch {
      showToast('コピーできませんでした。テキストを選んでコピーしてください', 'error', 3000);
    }
  };
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 no-print" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="講習時間割の状況 (テキスト)"
        className="bg-builder-surface rounded shadow-xl p-4 w-[min(860px,95vw)] max-h-[85vh] flex flex-col gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <h2 className="font-bold text-builder-ink flex-1">📋 講習時間割の状況 (テキスト)</h2>
          <button type="button" onClick={copy} className="px-3 py-1 text-sm border border-builder-border rounded hover:bg-builder-surface-alt">コピー</button>
          <button type="button" onClick={onClose} className="px-3 py-1 text-sm border border-builder-border rounded hover:bg-builder-surface-alt">閉じる</button>
        </div>
        <p className="text-xs text-builder-ink-muted">タブごとの空きコマ・違反 (NG・方針・⚠2回)・△ のコマ。違反の数え方は ⚠ の内訳と同じです。</p>
        <pre
          id="koshu-status-text"
          data-testid="koshu-status-text"
          className="flex-1 overflow-auto text-xs whitespace-pre-wrap border border-builder-border rounded p-2 bg-builder-bg text-builder-ink"
        >{text}</pre>
      </div>
    </div>
  );
}
