import { useMemo } from 'react';
import { useProjectContext } from '../contexts/projectContextValue';
import { useHostData } from '../contexts/hostDataContext';
import { planSeniorKoshuImport } from '../utils/seniorKoshuImport';

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 本体の「🎓 高校・予備校の講習」に未取り込みの予定があることを時間割の上で知らせる
// (2026-12-01)。時間割グリッドの重なり・NG は他学年セッション (取り込んだもの) だけを
// 見ているので、本体に講習を足して取り込みを忘れると、講師別 (1日) では「重」なのに
// グリッドでは何も出ずに入れられてしまう (2026 冬期の 12/25 半田「予備校 私大数学(D)」)。
//
// 数え方は取り込みの画面と同じ計画 (utils/seniorKoshuImport.planSeniorKoshuImport):
// 新しく取り込む・入れ直す (toAdd) と、本体から無くなったのに残っているもの (staleIds)。
// 取り込めば 0 になって消える。ここからは取り込まない (取り込みは画面で中身を見てから)。
export default function SeniorKoshuSyncNotice({ onOpenImport }: { onOpenImport: () => void }) {
  const { project } = useProjectContext();
  const { seniorKoshuItems } = useHostData();
  const plan = useMemo(
    () => planSeniorKoshuImport(project, seniorKoshuItems, { todayYmd: todayYmd() }),
    [project, seniorKoshuItems],
  );
  const pending = plan.toAdd.length;
  const stale = plan.staleIds.length;
  if (pending === 0 && stale === 0) return null;
  const reimport = plan.changedIds.length;
  const fresh = pending - reimport;
  const detail = [
    fresh > 0 ? `新しく ${fresh} 件` : '',
    reimport > 0 ? `入れ直し ${reimport} 件` : '',
  ].filter(Boolean).join('・');
  return (
    <section
      aria-label="高校・予備校の講習の未取り込み"
      className="flex flex-wrap items-center gap-2 mb-2 px-3 py-2 bg-builder-warning-soft border border-builder-warning-border rounded no-print text-sm text-builder-ink"
    >
      <span role="status">
        🎓 {pending > 0 && (
          <>本体の高校・予備校の講習に<strong>未取り込み {pending} 件</strong>{detail && pending !== fresh ? ` (${detail})` : ''}</>
        )}
        {pending > 0 && stale > 0 && ' / '}
        {stale > 0 && <>本体から無くなった他学年セッションが <strong>{stale} 件</strong>残っています</>}
        <span className="text-xs text-builder-ink-muted">
          {' '}— 取り込むまで、時間割の重なり・NG に入りません (講師別 (1日) には出ています)
        </span>
      </span>
      <button
        type="button"
        onClick={onOpenImport}
        className="px-2 py-1 text-xs font-bold rounded bg-builder-primary text-white hover:bg-builder-primary-hover"
      >📅 講師不在・NG の取り込み欄を開く</button>
    </section>
  );
}
