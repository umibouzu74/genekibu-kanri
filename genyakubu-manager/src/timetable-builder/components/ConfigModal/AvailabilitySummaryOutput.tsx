import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useUI } from '../../contexts/uiContextValue';
import {
  SUMMARY_ALERT_TEXT,
  buildProjectAvailabilitySummary,
  lessonsText,
  paginateSummaryDays,
  readAttendanceGapMinutes,
  summaryRangeOptions,
  summaryStatsNote,
} from '../../utils/availabilitySummary';
import type { AvailabilitySummary, SummaryCell, SummaryDay } from '../../utils/availabilitySummary';
import { AVAILABILITY_SYMBOL } from '../../utils/availability';
import { projectBaseYmd } from '../../utils/courseDates';
import { formatPrintDateJa } from '../../utils/printHeader';
import {
  AVAILABILITY_SUMMARY_PRINTING_CLASS,
  AVAILABILITY_SUMMARY_PRINT_STYLE,
} from '../../utils/availabilitySummaryPrintStyle';
import type { Project } from '../../types';

// 「👀 誰が入れるか」の 🖨 印刷 / 📊 Excel (出勤可能まとめ、2026-12-01)。表の中身は
// utils/availabilitySummary (Excel と共有)。講師の絞り方は画面の「バイトのみ」
// 「回答のない講師も表示」をそのまま受け取る。
//
// 印刷は window.print() 系統 (popup を使わない)。設定のモーダルは no-print なので、紙面は
// body 直下の印刷専用の欄 (portal) に描き、印刷の間だけ body に印を付けてアプリを紙面から
// 外す (utils/availabilitySummaryPrintStyle)。欄は afterprint で片付ける (iPad の Safari は
// print() がすぐ返るので、返った直後には消さない)。

const loadSummaryExport = () => import('../../utils/availabilitySummaryExport');

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type OutputProject = Pick<Project, 'name' | 'teachers' | 'subjects' | 'tabs' | 'dates' | 'periods' | 'frames' | 'updatedAt'>;

interface PrintJob {
  summary: AvailabilitySummary;
  pages: SummaryDay[][];
  title: string;
  scope: string;
  printedAt: string;
}

export default function AvailabilitySummaryOutput({
  project,
  onlyPartTime,
  showUnanswered,
  partTimeNames,
  retiredNames,
}: {
  project: OutputProject;
  onlyPartTime: boolean;
  showUnanswered: boolean;
  partTimeNames: readonly string[];
  retiredNames: readonly string[];
}) {
  const { showToast } = useUI();
  const rangeOptions = useMemo(
    () => summaryRangeOptions({ frames: project.frames, tabs: project.tabs }),
    [project.frames, project.tabs],
  );
  const [rangeKey, setRangeKey] = useState('all');
  const activeRange = rangeOptions.find(o => o.key === rangeKey) || rangeOptions[0];
  const [job, setJob] = useState<PrintJob | null>(null);
  const [exporting, setExporting] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  // モーダルを閉じたら印を外す (afterprint を待たずに)
  useEffect(() => () => { cleanupRef.current?.(); }, []);

  const options = {
    onlyPartTime,
    showUnanswered,
    partTimeNames,
    retiredNames,
  };

  const handlePrint = () => {
    const gapMinutes = readAttendanceGapMinutes();
    const { summary, selection } = buildProjectAvailabilitySummary(project, { ...options, rangeKey: activeRange.key, gapMinutes });
    if (summary.rows.length === 0 || summary.columns.length === 0) {
      showToast('印刷する講師・日がありません (絞り込みを確かめてください)', 'error');
      return;
    }
    const baseYmd = projectBaseYmd(project, todayYmd()) || todayYmd();
    const rangeLabel = activeRange.key === 'all' ? '' : `（${activeRange.label}）`;
    cleanupRef.current?.();
    flushSync(() => setJob({
      summary,
      pages: paginateSummaryDays(summary.days, { baseYmd }),
      title: `出勤可能まとめ — ${project.name || '講習'}${rangeLabel}`,
      scope: selection.partTimeOnly ? 'バイトのみ' : '全講師',
      printedAt: formatPrintDateJa(new Date()),
    }));
    const body = document.body;
    body.classList.add(AVAILABILITY_SUMMARY_PRINTING_CLASS);
    const done = () => {
      body.classList.remove(AVAILABILITY_SUMMARY_PRINTING_CLASS);
      cleanupRef.current = null;
      setJob(null);
    };
    window.addEventListener('afterprint', done, { once: true });
    cleanupRef.current = () => {
      window.removeEventListener('afterprint', done);
      body.classList.remove(AVAILABILITY_SUMMARY_PRINTING_CLASS);
    };
    window.print();
  };

  const handleExcel = async () => {
    setExporting(true);
    let mod: Awaited<ReturnType<typeof loadSummaryExport>>;
    try {
      mod = await loadSummaryExport();
    } catch (err) {
      console.error('Excel module load failed', err);
      showToast('Excel出力ライブラリの読み込みに失敗しました', 'error');
      setExporting(false);
      return;
    }
    try {
      const res = await mod.downloadAvailabilitySummaryExcel(project as Project, { ...options, gapMinutes: readAttendanceGapMinutes() });
      showToast(`出勤可能まとめ (講師 ${res.teachers} 名・全期間) をダウンロードしました`);
    } catch (err) {
      console.error('Excel generate failed', err);
      showToast('Excelファイルの生成に失敗しました', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 mb-2 text-xs" role="group" aria-label="出勤可能まとめの出力">
      <span className="font-bold text-builder-ink">出勤可能まとめ:</span>
      {rangeOptions.length > 1 && (
        <label className="flex items-center gap-1">
          印刷する範囲
          <select
            value={activeRange.key}
            onChange={(e) => setRangeKey(e.target.value)}
            className="border border-builder-border rounded px-1 py-0.5 bg-builder-surface text-builder-ink text-xs"
          >
            {rangeOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
      )}
      <button
        type="button"
        onClick={handlePrint}
        className="px-2 py-1 rounded border border-builder-border bg-builder-surface text-builder-ink text-xs font-bold hover:bg-builder-bg"
        title="講師 × 日付・時限の ○△× と入れたコマ、講師ごとの集計、備考を印刷します (横向き。週ごとに改ページ)"
      >
        🖨 印刷
      </button>
      <button
        type="button"
        onClick={handleExcel}
        disabled={exporting}
        className="px-2 py-1 rounded border border-builder-border bg-builder-surface text-builder-ink text-xs font-bold hover:bg-builder-bg disabled:opacity-50 disabled:cursor-wait"
        title="全期間を 1 シートの Excel に出します (見出しの行と講師名の列は固定)"
      >
        {exporting ? '⏳ 出力中...' : '📊 Excel'}
      </button>
      <span className="text-builder-ink-muted">
        いまの「バイトのみ」「回答のない講師も表示」で絞った講師を出します (回答のない講師も、時間割に入っていれば出します)。
      </span>
      {job && createPortal(<AvailabilitySummarySheets job={job} />, document.body)}
    </div>
  );
}

// ── 紙面 ───────────────────────────────────────────

function markClass(cell: SummaryCell | undefined): string {
  return `avs-mark-${cell?.mark || 'blank'}`;
}

function SlotCell({ cell, dayStart }: { cell: SummaryCell | undefined; dayStart: boolean }) {
  const lessons = lessonsText(cell?.lessons);
  const cls = [markClass(cell), dayStart ? 'avs-day-start' : '', cell?.alert ? 'avs-alert' : ''].filter(Boolean).join(' ');
  return (
    <td className={cls} data-alert={cell?.alert || undefined} title={cell?.alert ? SUMMARY_ALERT_TEXT[cell.alert] : undefined}>
      {cell?.mark && <span className="avs-sym">{AVAILABILITY_SYMBOL[cell.mark]}</span>}
      {cell?.mark && lessons ? ' ' : ''}
      {lessons && <span className="avs-cls">{lessons}</span>}
    </td>
  );
}

function rangeText(days: SummaryDay[]): string {
  if (days.length === 0) return '';
  const first = days[0].date.label;
  const last = days[days.length - 1].date.label;
  return first === last ? first : `${first}〜${last}`;
}

function SheetHead({ job, days }: { job: PrintJob; days?: SummaryDay[] }) {
  return (
    <header className="avs-head">
      <h1 className="avs-title">{job.title}</h1>
      <p className="avs-meta">
        {job.scope}{days ? ` ／ ${rangeText(days)}` : ''} ／ 印刷日 {job.printedAt}
      </p>
      {days && (
        <p className="avs-legend">
          <span><span className="avs-sample avs-mark-ok">○</span> 出られる</span>
          <span><span className="avs-sample avs-mark-maybe">△</span> 相談</span>
          <span><span className="avs-sample avs-mark-ng">×</span> 出られない</span>
          <span><span className="avs-sample avs-mark-blank">&nbsp;</span> 未記入</span>
          <span>クラス名 = 担当として入れたコマ</span>
          <span>赤枠 = {SUMMARY_ALERT_TEXT.ng}・{SUMMARY_ALERT_TEXT.blank}</span>
        </p>
      )}
    </header>
  );
}

export function AvailabilitySummarySheets({ job }: { job: PrintJob }) {
  const { summary } = job;
  return (
    <div className="avs-print-root" data-testid="availability-summary-print">
      <style>{AVAILABILITY_SUMMARY_PRINT_STYLE}</style>
      {job.pages.map((days, pageIndex) => {
        const cols = days.flatMap(d => d.columns.map((c, i) => ({ col: c, dayStart: i === 0 })));
        return (
          <section key={pageIndex} className="avs-sheet">
            <SheetHead job={job} days={days} />
            <table className="avs-table">
              <colgroup>
                <col style={{ width: '22mm' }} />
                {cols.map(({ col }) => <col key={col.key} />)}
              </colgroup>
              <thead>
                <tr>
                  <th rowSpan={2} scope="col" className="avs-name">講師</th>
                  {days.map(d => (
                    <th key={d.date.id} colSpan={d.columns.length} scope="colgroup" className="avs-day">{d.date.label}</th>
                  ))}
                </tr>
                <tr>
                  {cols.map(({ col, dayStart }) => (
                    <th key={col.key} scope="col" className={`avs-period${dayStart ? ' avs-day-start' : ''}`}>{col.heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.groups.map(group => (
                  <Fragment key={group.key}>
                    <tr className="avs-group"><td colSpan={1 + cols.length}>━ {group.label}</td></tr>
                    {group.rows.map(r => (
                      <tr key={r.teacher.name}>
                        <th scope="row" className="avs-name">
                          {r.teacher.name}
                          {!r.answered && <small>未回答</small>}
                        </th>
                        {cols.map(({ col, dayStart }) => (
                          <SlotCell key={col.key} cell={r.cells.get(col.key)} dayStart={dayStart} />
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
                <tr className="avs-count">
                  <th scope="row" className="avs-name">○ の人数</th>
                  {cols.map(({ col, dayStart }) => {
                    const n = summary.slotCounts.get(col.key) || { ok: 0, maybe: 0 };
                    return (
                      <td key={col.key} className={dayStart ? 'avs-day-start' : undefined}>
                        <span className="avs-ok-n">{n.ok}</span>
                        {n.maybe > 0 && <span className="avs-maybe-n">△{n.maybe}</span>}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </section>
        );
      })}
      <section className="avs-sheet avs-stats">
        <SheetHead job={job} />
        <h2 className="avs-section-title">講師ごとの集計（{rangeText(summary.days)}）</h2>
        <table className="avs-table avs-stats-table">
          <thead>
            <tr>
              <th scope="col" className="avs-name">講師</th>
              <th scope="col">○の日数</th>
              <th scope="col">△の日数</th>
              <th scope="col">入れたコマ</th>
              <th scope="col">出勤日数</th>
            </tr>
          </thead>
          <tbody>
            {summary.groups.map(group => (
              <Fragment key={group.key}>
                <tr className="avs-group"><td colSpan={5}>━ {group.label}</td></tr>
                {group.rows.map(r => (
                  <tr key={r.teacher.name}>
                    <th scope="row" className="avs-name">{r.teacher.name}{!r.answered && <small>未回答</small>}</th>
                    <td className="avs-num">{r.stats.okDays}</td>
                    <td className="avs-num">{r.stats.maybeDays}</td>
                    <td className="avs-num">{r.stats.koma}</td>
                    <td className="avs-num">{r.stats.attendanceDays}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        <p className="avs-note">{summaryStatsNote(summary.gapMinutes)}</p>
        <h2 className="avs-section-title">備考</h2>
        {summary.memos.length === 0 ? (
          <p className="avs-note">メモのある講師はいません。</p>
        ) : (
          <dl className="avs-memos">
            {summary.memos.map(m => (
              <Fragment key={m.name}>
                <dt>{m.name}</dt>
                <dd>{m.memo}</dd>
              </Fragment>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}
