import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useUI } from '../../contexts/uiContextValue';
import { SUMMARY_ALERT_TEXT, readAttendanceGapMinutes, summaryRangeOptions } from '../../utils/availabilitySummary';
import type { SummaryCell, SummaryRow } from '../../utils/availabilitySummary';
import {
  buildAvailabilitySummaryPrintJob,
  printWeeksRangeText,
  subjectShort,
  summaryPrintStatsNote,
  weekTotals,
} from '../../utils/availabilitySummaryLayout';
import type {
  AvailabilitySummaryPrintJob,
  SummaryPrintDay,
  SummaryPrintWeek,
  SummaryTeacherSheet,
} from '../../utils/availabilitySummaryLayout';
import { getSubjectColor } from '../../utils/constants';
import {
  AVAILABILITY_SUMMARY_FRAME_TONES,
  AVAILABILITY_SUMMARY_PRINTING_CLASS,
  AVAILABILITY_SUMMARY_PRINT_STYLE,
} from '../../utils/availabilitySummaryPrintStyle';
import type { Project } from '../../types';

// 「👀 誰が入れるか」の 🖨 印刷 / 📊 Excel (出勤可能まとめ、2026-12-01)。表の中身は
// utils/availabilitySummary (Excel と共有)。講師の絞り方は画面の「バイトのみ」
// 「回答のない講師も表示」をそのまま受け取る。
//
// 紙面 (2026-12-18 に作り直し) は B4 縦。行 = 日付 × 時限 (日付の古い順、月〜土の週ごと)、
// 列 = 講師 + 空き○。並べ方は utils/availabilitySummaryLayout、CSS は
// utils/availabilitySummaryPrintStyle。講師が多いとき (12 人超) は教科のまとまりで紙を分ける。
//
// 印刷は window.print() 系統 (popup を使わない)。設定のモーダルは no-print なので、紙面は
// body 直下の印刷専用の欄 (portal) に描き、印刷の間だけ body に印を付けてアプリを紙面から
// 外す (utils/availabilitySummaryPrintStyle)。欄は afterprint で片付ける (iPad の Safari は
// print() がすぐ返るので、返った直後には消さない)。

const loadSummaryExport = () => import('../../utils/availabilitySummaryExport');

type OutputProject = Pick<
  Project,
  'name' | 'teachers' | 'subjects' | 'tabs' | 'dates' | 'periods' | 'frames' | 'updatedAt' | 'publishState' | 'subjectColors'
>;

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
  const [job, setJob] = useState<AvailabilitySummaryPrintJob | null>(null);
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
    const printJob = buildAvailabilitySummaryPrintJob(project, { ...options, range: activeRange, gapMinutes: readAttendanceGapMinutes() });
    if (!printJob) {
      showToast('印刷する講師・日がありません (絞り込みを確かめてください)', 'error');
      return;
    }
    cleanupRef.current?.();
    flushSync(() => setJob(printJob));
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
      if (res.empty) showToast('出す講師・日がありません (絞り込みを確かめてください)', 'error');
      else showToast(`出勤可能まとめ (講師 ${res.teachers} 名・全期間${res.sheets > 1 ? `・教科ごとに ${res.sheets} シート` : ''}) をダウンロードしました`);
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
        title="日付・時限 × 講師の ○△× と入れたコマ、週の計、講師ごとの集計と備考を印刷します (B4 縦。日の途中では改ページしません)"
      >
        🖨 印刷
      </button>
      <button
        type="button"
        onClick={handleExcel}
        disabled={exporting}
        className="px-2 py-1 rounded border border-builder-border bg-builder-surface text-builder-ink text-xs font-bold hover:bg-builder-bg disabled:opacity-50 disabled:cursor-wait"
        title="全期間を印刷と同じ並び (B4 縦、行 = 日付 × 時限、列 = 講師) の Excel に出します。印刷すると週の切れ目で改ページします"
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

const ALERT_MARK: Record<'ng' | 'maybe' | 'blank', string> = { ng: '×', maybe: '△', blank: '未' };

function LessonLines({ cell }: { cell: SummaryCell }) {
  return (
    <>
      {cell.lessons.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          <span className="avs-cls">{l.classLabels.join('・')}</span>
          {l.subject && <span className="avs-sb">{subjectShort(l.subject)}</span>}
        </Fragment>
      ))}
    </>
  );
}

function SlotCell({ cell, subjectColors }: { cell: SummaryCell | undefined; subjectColors: AvailabilitySummaryPrintJob['subjectColors'] }) {
  if (cell && cell.lessons.length > 0) {
    const bg = getSubjectColor(cell.lessons[0].subject, subjectColors);
    return (
      <td
        className={`avs-as${cell.alert ? ' avs-alert' : ''}`}
        style={bg ? { backgroundColor: bg } : undefined}
        data-alert={cell.alert || undefined}
        title={cell.alert ? SUMMARY_ALERT_TEXT[cell.alert] : undefined}
      >
        {cell.alert && <span className="avs-am">{ALERT_MARK[cell.alert]}</span>}
        <LessonLines cell={cell} />
      </td>
    );
  }
  switch (cell?.mark) {
    case 'ok': return <td className="avs-ok">○</td>;
    case 'maybe': return <td className="avs-mb">△</td>;
    case 'ng': return <td className="avs-ng" aria-label="×" />;
    default: return <td className="avs-bl">？</td>;
  }
}

function SheetHead({ job }: { job: AvailabilitySummaryPrintJob }) {
  return (
    <header className="avs-head">
      <h1 className="avs-title">{job.title}</h1>
      <p className="avs-meta">{job.meta}</p>
      <div className="avs-legend">
        <span className="avs-lg">
          <span className="avs-sw avs-as" style={{ backgroundColor: '#dbeafe' }}>3S<span className="avs-sb">数</span></span>
          入っている授業（クラス・教科）
        </span>
        <span className="avs-lg"><span className="avs-sw avs-ok">○</span>入れる・空き</span>
        <span className="avs-lg"><span className="avs-sw avs-mb">△</span>相談</span>
        <span className="avs-lg"><span className="avs-sw avs-ng">&nbsp;</span>×（入れない）</span>
        <span className="avs-lg"><span className="avs-sw avs-bl">？</span>未記入</span>
        <span className="avs-lg">
          <span className="avs-sw avs-as avs-alert" style={{ backgroundColor: '#dbeafe' }}>
            <span className="avs-am">△</span>3B<span className="avs-sb">理</span>
          </span>
          △・×・未記入なのに入っている
        </span>
        <span className="avs-lg">右端「空き○」＝その時間に○でまだ入っていない人数</span>
      </div>
    </header>
  );
}

function DayBody({ day, rows, job, footer }: {
  day: SummaryPrintDay;
  rows: SummaryRow[];
  job: AvailabilitySummaryPrintJob;
  /** 週の最後の日の下に続ける行 (週の計。日と同じ <tbody> に入れて、週の計だけが次の紙へ送られないように) */
  footer?: ReactNode;
}) {
  const dayClass = day.weekday === 6 ? ' avs-sat' : day.weekday === 0 ? ' avs-sun' : '';
  return (
    <tbody className="avs-day">
      {day.rows.map((r, i) => {
        const free = job.summary.slotCounts.get(r.column.key)?.free ?? 0;
        const cls = [i === 0 ? 'avs-dstart' : '', r.bandStart ? 'avs-band-start' : ''].filter(Boolean).join(' ');
        return (
          <tr key={r.column.key} className={cls || undefined}>
            {i === 0 && (
              <td className={`avs-date${dayClass}`} rowSpan={day.rows.length}>
                <div className="avs-dd">{day.dateText}</div>
                {day.weekdayText && <div className="avs-wd">（{day.weekdayText}）</div>}
                {day.frames.map(f => (
                  <div key={f.id} className={`avs-tag avs-tone-${f.tone % AVAILABILITY_SUMMARY_FRAME_TONES.length}`}>{f.name}</div>
                ))}
              </td>
            )}
            <td className="avs-time"><b>{r.label}</b>{r.time ? ` ${r.time}` : ''}</td>
            {rows.map(row => <SlotCell key={row.teacher.name} cell={row.cells.get(r.column.key)} subjectColors={job.subjectColors} />)}
            <td className={`avs-free${free === 0 ? ' avs-zero' : ''}`}>{free}</td>
          </tr>
        );
      })}
      {footer}
    </tbody>
  );
}

function WeekSumRow({ week, rows }: { week: SummaryPrintWeek; rows: SummaryRow[] }) {
  return (
    <tr className="avs-wsum">
      <td colSpan={2}>週の計<br /><span>コマ／出勤日</span></td>
      {rows.map(row => {
        const t = weekTotals(row, week);
        return t.koma === 0
          ? <td key={row.teacher.name} className="avs-zero">—</td>
          : (
            <td key={row.teacher.name}>
              {t.koma}<span className="avs-u">コマ</span>／{t.attendanceDays}<span className="avs-u">日</span>
            </td>
          );
      })}
      <td />
    </tr>
  );
}

function WeekTable({ week, sheet, job }: { week: SummaryPrintWeek; sheet: SummaryTeacherSheet; job: AvailabilitySummaryPrintJob }) {
  return (
    <section className="avs-week">
      <div className="avs-wl">
        <span>{week.label}</span>
        {sheet.label && <span className="avs-wl-sub">{sheet.label}</span>}
      </div>
      <table className="avs-table">
        <colgroup>
          <col className="avs-c-date" />
          <col className="avs-c-time" />
          {sheet.rows.map(r => <col key={r.teacher.name} />)}
          <col className="avs-c-free" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">日付</th>
            <th scope="col">時間</th>
            {sheet.rows.map(r => (
              <th key={r.teacher.name} scope="col" className="avs-tn">
                {r.teacher.name}
                {!r.answered && <small>未回答</small>}
              </th>
            ))}
            <th scope="col" className="avs-fr">空き○</th>
          </tr>
        </thead>
        {week.days.map((day, i) => (
          <DayBody
            key={day.day.date.id}
            day={day}
            rows={sheet.rows}
            job={job}
            footer={i === week.days.length - 1 ? <WeekSumRow week={week} rows={sheet.rows} /> : undefined}
          />
        ))}
      </table>
    </section>
  );
}

function StatsTable({ job }: { job: AvailabilitySummaryPrintJob }) {
  const { summary } = job;
  const memoOf = new Map(summary.memos.map(m => [m.name, m.memo] as const));
  return (
    <section className="avs-summary">
      <div className="avs-wl"><span>期間全体の集計（{printWeeksRangeText(job.weeks)}）</span></div>
      <table className="avs-st">
        <colgroup>
          <col style={{ width: '22mm' }} />
          <col style={{ width: '20mm' }} />
          <col style={{ width: '22mm' }} />
          <col style={{ width: '20mm' }} />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">講師</th>
            <th scope="col">○の日数</th>
            <th scope="col">入れたコマ</th>
            <th scope="col">出勤日数</th>
            <th scope="col">調査票の備考</th>
          </tr>
        </thead>
        <tbody>
          {summary.rows.map(r => (
            <tr key={r.teacher.name}>
              <th scope="row">{r.teacher.name}{!r.answered && <small>未回答</small>}</th>
              <td>{r.stats.okDays}日</td>
              <td>{r.stats.koma}コマ</td>
              <td>{r.stats.attendanceDays}日</td>
              <td className="avs-memo">{memoOf.get(r.teacher.name) || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="avs-note">{summaryPrintStatsNote(summary.gapMinutes)}</p>
    </section>
  );
}

export function AvailabilitySummarySheets({ job }: { job: AvailabilitySummaryPrintJob }) {
  return (
    <div className="avs-print-root" data-testid="availability-summary-print">
      <style>{AVAILABILITY_SUMMARY_PRINT_STYLE}</style>
      {job.sheets.map((sheet, i) => (
        <section key={i} className="avs-sheet">
          {i === 0 && <SheetHead job={job} />}
          {i > 0 && <h2 className="avs-sheet-title">{`${job.title}\u3000${sheet.label}`}</h2>}
          {job.weeks.map(week => <WeekTable key={week.key} week={week} sheet={sheet} job={job} />)}
        </section>
      ))}
      <StatsTable job={job} />
    </div>
  );
}
