import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useProjectContext } from '../contexts/projectContextValue';
import { useUI } from '../contexts/uiContextValue';
import { makeKey } from '../utils/scheduleKey';
import { useLongPress } from '../hooks/useLongPress';
import ScheduleCell from './ScheduleCell';
import type { ReactNode, Ref, ThHTMLAttributes } from 'react';
import type { ClassEntity, DayStatus, ScheduleEntry } from '../types';
import type { BuilderContextMenuState } from './ContextMenu';
import { classRoomOf } from '../utils/classRoom';
import type { Highlight } from '../utils/highlight';
import { findVerticalScrollParent, isDocumentScroller } from '../utils/scrollParent';

type HeaderContextMenuHandler = (
  e: { preventDefault: () => void; clientX: number; clientY: number },
  dateId: number | null,
  periodId: number | null,
  classId: number | null,
  type?: BuilderContextMenuState['type'],
  val?: string | null,
) => void;

interface LongPressThProps extends ThHTMLAttributes<HTMLTableCellElement> {
  onLongPressOpen: (e: { preventDefault: () => void; clientX: number; clientY: number }) => void;
  children: ReactNode;
}

// 右クリック (onContextMenu) に加えてタッチ長押しでも同じメニューを開ける <th>。
// ヘッダ (日付/時限/クラス) の追加・名称変更・削除をタッチ端末から行うため (E1f)。
function LongPressTh({ onLongPressOpen, children, ...props }: LongPressThProps) {
  const lp = useLongPress(({ clientX, clientY }) =>
    onLongPressOpen({ preventDefault: () => {}, clientX, clientY }),
  );
  return <th {...props} {...lp}>{children}</th>;
}

// 日付ごとのステータスチェック (OK / 要確認 / 不備あり)。日付セル内・ラベル直下。
//
// - 不備あり: schedule からの自動判定 (読み取り専用)。その日の全セルに
//   科目+講師 (未定以外) が入ると自動で外れる。
// - OK / 要確認: 手動・互いに排他 (どちらかを付けるともう片方は外れる)。
//   再クリックで解除。タブ (学年) × 日付ごとに project へ保存され、
//   同期・Undo・JSON 書き出しに乗る。
// - 不備あり中は OK を選べない (矛盾するため無効化)。保存済みの OK は
//   不備あり中は表示から抑制するだけで消さない — セルを埋め直すと復元される。
//   要確認は不備あり中でも付けられる (講師調整中のメモ用途)。
function DayStatusChecks({ dateId, dateLabel, isCompact }: { dateId: number; dateLabel: string; isCompact: boolean }) {
  const { activeTab, setDayStatus, analysis } = useProjectContext();
  const isIncomplete = !!analysis?.incompleteDateIds?.has(dateId);
  const stored: DayStatus | null = activeTab?.dayStatuses?.[String(dateId)] ?? null;
  const okChecked = !isIncomplete && stored === 'ok';
  const checkChecked = stored === 'check';
  const toggle = (value: DayStatus) => setDayStatus(dateId, stored === value ? null : value);
  const rowClass = 'flex items-center gap-1 font-normal whitespace-nowrap';
  return (
    <div className={`mt-1 flex flex-col gap-0.5 ${isCompact ? 'text-[9px]' : 'text-[11px]'}`}>
      <label
        className={`${rowClass} ${isIncomplete
          ? 'cursor-not-allowed opacity-60 text-builder-ink-muted'
          : okChecked ? 'cursor-pointer text-builder-green font-bold' : 'cursor-pointer text-builder-ink-muted'}`}
        title={isIncomplete ? '全コマ (科目+講師) が埋まると選べます' : undefined}
      >
        <input
          type="checkbox"
          checked={okChecked}
          disabled={isIncomplete}
          onChange={() => toggle('ok')}
          aria-label={`${dateLabel} を OK にする`}
        />
        OK
      </label>
      <label className={`${rowClass} cursor-pointer ${checkChecked ? 'text-builder-orange font-bold' : 'text-builder-ink-muted'}`}>
        <input
          type="checkbox"
          checked={checkChecked}
          onChange={() => toggle('check')}
          aria-label={`${dateLabel} を要確認にする`}
        />
        要確認
      </label>
      <label
        className={`${rowClass} cursor-default ${isIncomplete ? 'text-builder-red font-bold' : 'text-builder-ink-muted'}`}
        title="自動判定: 全セルに科目と講師が入ると自動で外れます"
      >
        <input
          type="checkbox"
          checked={isIncomplete}
          disabled
          aria-label={`${dateLabel} の不備あり (自動判定)`}
        />
        不備あり
      </label>
    </div>
  );
}

// スティッキー列の幅定義（CSS変数として使用）
const COL_WIDTHS = {
  compact: { dateCol: '3.5rem', periodCol: '6rem' },
  normal:  { dateCol: '5rem',   periodCol: '8rem' },
};

type ColStyle = { left: number | string; width: string; minWidth: string };

// 列見出しの行。表の本物の <thead> と、ページのスクロールに付いて来る写し
// (HeadMetrics の widths を渡す) が同じものを描く。写しは列の幅を本物から測った値に
// そろえる (幅を決めるのは本物の表 = セルの中身)
function HeaderRow({ classes, isCompact, onContextMenu, dateColStyle, periodColStyle, widths, height, rowRef }: {
  classes: ClassEntity[];
  isCompact: boolean;
  onContextMenu: HeaderContextMenuHandler;
  dateColStyle: ColStyle;
  periodColStyle: ColStyle;
  widths?: number[];
  height?: number;
  rowRef?: Ref<HTMLTableRowElement>;
}) {
  const fixed = (i: number) => widths ? { width: widths[i], minWidth: widths[i], maxWidth: widths[i], boxSizing: 'border-box' as const } : null;
  return (
    <tr ref={rowRef} style={height ? { height } : undefined}>
      <th scope="col" className={`border-r border-builder-primary-hover sticky z-40 bg-builder-primary ${isCompact ? "p-1" : "p-3"}`}
        style={{ ...dateColStyle, ...fixed(0) }}>
        日付
      </th>
      <th scope="col" className={`border-r border-builder-primary-hover sticky z-40 bg-builder-primary ${isCompact ? "p-1" : "p-3"}`}
        style={{ ...periodColStyle, ...fixed(1) }}>
        時限
      </th>
      {classes.map((c, i) => (
        <LongPressTh key={c.id} scope="col" className={`border-r border-builder-primary-hover cursor-context-menu hover:bg-builder-primary-hover ${isCompact ? "p-1 min-w-[80px]" : "p-3 min-w-[140px]"}`}
          style={fixed(i + 2) ?? undefined}
          onContextMenu={(e) => onContextMenu(e, null, null, null, 'class', c.label)}
          onLongPressOpen={(e) => onContextMenu(e, null, null, null, 'class', c.label)}>
          {c.label}
          {/* 丸ごと合同 (B4): 従うクラスの名前も並べる */}
          {c.mergedWith?.length ? (
            <span className="block text-[10px] font-normal" title="丸ごと合同 (⚙ 設定 > 基本設定 の「クラスと教室」で外せます)">
              ・{c.mergedWith.map(x => x.label).join('・')} と合同
            </span>
          ) : null}
          {/* 教室 (クラス名とは別に持つ。⚙ 設定 > 基本設定 の「クラスと教室」) */}
          {classRoomOf(c) && (
            <span className="block text-[10px] font-normal opacity-80">{classRoomOf(c)}</span>
          )}
        </LongPressTh>
      ))}
    </tr>
  );
}

// 本物の表の見出しの寸法 (写しを重ねるため)。px は小数第 2 位まで
interface HeadMetrics { tableWidth: number; height: number; widths: number[] }
const round2 = (n: number) => Math.round(n * 100) / 100;
const sameMetrics = (a: HeadMetrics | null, b: HeadMetrics) =>
  !!a && a.tableWidth === b.tableWidth && a.height === b.height &&
  a.widths.length === b.widths.length && a.widths.every((w, i) => w === b.widths[i]);

interface ScheduleTableProps {
  isCompact: boolean;
  onContextMenu: HeaderContextMenuHandler;
  /** L2a / L2g: 強調表示する教科・講師 (null = なし) */
  highlight?: Highlight | null;
  /** N2a: 複数選択中のセル key 集合 */
  selectedKeys?: Set<string>;
  /** N2a: Ctrl/Shift+クリックでの選択操作 */
  onCellSelect?: (e: { shiftKey: boolean }, key: string) => void;
  /** L2h: まとめて印刷の紙面用 (セルのプルダウンを描かない。ScheduleCell の printOnly) */
  printOnly?: boolean;
  /** 外側の枠に足すクラス (L2h: 個別印刷の紙面の目印) */
  className?: string;
}

export default function ScheduleTable({ isCompact, onContextMenu, highlight = null, selectedKeys, onCellSelect, printOnly = false, className = '' }: ScheduleTableProps) {
  const highlightTeacher = highlight?.kind === 'teacher' ? highlight.value : null;
  const highlightSubject = highlight?.kind === 'subject' ? highlight.value : null;
  const { currentConfig, handleSwapCells } = useProjectContext();
  const { showToast } = useUI();
  const [dragSource, setDragSource] = useState<{ key: string; data: ScheduleEntry } | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  const handleDragStart = (e, k, d) => {
    if (d.locked || !d.subject) { e.preventDefault(); return; }
    setDragSource({ key: k, data: d });
    // Firefox は dragstart でデータ項目をセットしないと HTML5 drag 自体を
    // 開始しない (F5aa)。swap の実データは dragSource state で持ち回るので
    // 中身はキー文字列で十分。
    e.dataTransfer.setData('text/plain', k);
    e.dataTransfer.effectAllowed = "move";
    e.target.style.opacity = '0.5';
  };

  const handleDragOver = (e, tk, td) => {
    e.preventDefault();
    if (!dragSource || dragSource.key === tk || td.locked) {
      e.dataTransfer.dropEffect = "none";
    } else {
      e.dataTransfer.dropEffect = "move";
    }
    setDragOverKey(tk);
  };

  const handleDragLeave = () => {
    setDragOverKey(null);
  };

  const handleDrop = (e, tk, td) => {
    e.preventDefault();
    setDragOverKey(null);
    if (!dragSource || dragSource.key === tk) return;
    if (td.locked) {
      // 赤リングだけだと「掴んだのに動かない」無反応に見えるので理由を出す
      // (K3h。renameHeader の重複 reject と同じくフィードバックを揃える)
      showToast('ロックされたセルとは入れ替えできません', 'error', 2500);
      return;
    }
    handleSwapCells(dragSource.key, tk);
    setDragSource(null);
    e.target.style.opacity = '1';
  };

  const handleDragEnd = (e) => {
    e.target.style.opacity = '1';
    setDragSource(null);
    setDragOverKey(null);
  };

  // N2b: ドラッグ中の auto-scroll。掴んだ元と落とし先が同時に画面内に無いと届かないので、
  // dragover (ドラッグ中連続発火) で端に近づいたら少しずつスクロールする (端に近いほど速く)。
  // 縦はページ (本体の .app-main) のスクロール、横は表の横スクロール (.builder-sheet-scroll)。
  // 縦の上端は画面の上に固定した見出しの下端 (固定バーの裏ではなく、見えている所の端)
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const handleContainerDragOver = (e: { clientX: number; clientY: number }) => {
    const wrap = wrapRef.current;
    const el = scrollRef.current;
    if (!wrap || !el || !dragSource) return;
    const EDGE = 56;
    const step = (dist: number) => Math.ceil((EDGE - dist) / 3);
    const page = findVerticalScrollParent(wrap);
    const pageRect = isDocumentScroller(page)
      ? { top: 0, bottom: window.innerHeight }
      : page.getBoundingClientRect();
    const headBottom = headRef.current?.getBoundingClientRect().bottom ?? pageRect.top;
    const top = Math.max(pageRect.top, headBottom);
    if (e.clientY - top < EDGE) page.scrollTop -= step(Math.max(e.clientY - top, 0));
    else if (pageRect.bottom - e.clientY < EDGE) page.scrollTop += step(pageRect.bottom - e.clientY);
    const rect = el.getBoundingClientRect();
    if (e.clientX - rect.left < EDGE) el.scrollLeft -= step(e.clientX - rect.left);
    else if (rect.right - e.clientX < EDGE) el.scrollLeft += step(rect.right - e.clientX);
  };

  // 見出しの写し (画面だけ)。縦のスクロールはページの 1 本で、表は横にだけスクロールする。
  // 横スクロールの枠 (overflow-x: auto) の中の sticky はその枠に対して効くので、本物の
  // <thead> はページのスクロールに付いて来ない。そこで表の外 (枠の上) に見出しの写しを
  // 置いて固定バーの真下に sticky で貼り付け、横位置は枠の scrollLeft に合わせる。
  // 列の幅は本物の見出しのセルから測る (ResizeObserver。列の追加・改名・縮小表示・
  // セルの中身で幅が変わる)。測れないとき (jsdom・非表示) は写しを出さず本物だけ。
  // 本物の <thead> は紙面 (各ページで繰り返す) と読み上げのために残す (写しは aria-hidden)
  const tableRef = useRef<HTMLTableElement>(null);
  const headRowRef = useRef<HTMLTableRowElement>(null);
  const [head, setHead] = useState<HeadMetrics | null>(null);
  const classes = currentConfig.classes as ClassEntity[];
  // 列 (クラス) の増減で見張る <th> を付け替える。名前・中身で幅が変わるのは ResizeObserver が拾う
  const classKey = classes.map(c => c.id).join(',');
  useLayoutEffect(() => {
    if (printOnly) return undefined;
    const table = tableRef.current;
    const row = headRowRef.current;
    if (!table || !row) return undefined;
    const measure = () => {
      const tableRect = table.getBoundingClientRect();
      if (tableRect.width <= 0) {
        setHead(prev => (prev ? null : prev));
        return;
      }
      const lefts = Array.from(row.children).map(c => c.getBoundingClientRect().left - tableRect.left);
      const next: HeadMetrics = {
        tableWidth: round2(tableRect.width),
        height: round2(row.getBoundingClientRect().height),
        widths: lefts.map((l, i) => round2((i + 1 < lefts.length ? lefts[i + 1] : tableRect.width) - l)),
      };
      setHead(prev => (sameMetrics(prev, next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(table);
    for (const c of Array.from(row.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [printOnly, classKey, isCompact]);
  // 写しを描き直したら横位置を合わせる
  useLayoutEffect(() => {
    if (head && headRef.current && scrollRef.current) headRef.current.scrollLeft = scrollRef.current.scrollLeft;
  }, [head]);
  const syncHead = useCallback((e: { currentTarget: HTMLDivElement }) => {
    if (headRef.current) headRef.current.scrollLeft = e.currentTarget.scrollLeft;
  }, []);
  // 写しの上でのホイールの横移動 (トラックパッドの左右・Shift+ホイール) も表を動かす
  const handleHeadWheel = useCallback((e: { deltaX: number; deltaY: number; shiftKey: boolean }) => {
    const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
    if (dx && scrollRef.current) scrollRef.current.scrollLeft += dx;
  }, []);

  const widths = isCompact ? COL_WIDTHS.compact : COL_WIDTHS.normal;
  const dateColStyle = { left: 0, width: widths.dateCol, minWidth: widths.dateCol };
  const periodColStyle = { left: widths.dateCol, width: widths.periodCol, minWidth: widths.periodCol };

  return (
    // 外側 (wrap) は見出しの写しの sticky が効く範囲 (= 表の高さ)。文字の大きさも両方に効かせる
    <div ref={wrapRef} onDragOver={handleContainerDragOver} className={isCompact ? "text-xs" : "text-sm"}>
      {head && (
        <div
          ref={headRef}
          aria-hidden="true"
          onWheel={handleHeadWheel}
          // 枠 (下の print-container) の罫と同じ 1px を上と左右に引き、中身を枠の内側にそろえる。
          // 高さぶんの負の margin で場所を取らず、止まっていないときは本物の見出しにぴったり重なる
          className="builder-sheet-head no-print overflow-hidden border border-b-0 border-builder-border bg-builder-primary"
          style={{ boxSizing: 'border-box', height: head.height + 1, marginBottom: -(head.height + 1) }}
        >
          <table
            className="text-left"
            style={{ width: head.tableWidth, tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0 }}
          >
            <colgroup>
              {head.widths.map((w, i) => <col key={i} style={{ width: w }} />)}
            </colgroup>
            <thead className="bg-builder-primary text-white">
              <HeaderRow
                classes={classes}
                isCompact={isCompact}
                onContextMenu={onContextMenu}
                dateColStyle={dateColStyle}
                periodColStyle={periodColStyle}
                widths={head.widths}
                height={head.height}
              />
            </thead>
          </table>
        </div>
      )}
      <div className={`shadow border border-builder-border bg-builder-bg print-container ${className}`}>
        {/* 横スクロールは画面だけ (builder-sheet-scroll、tailwind.css)。縦はページの 1 本 */}
        <div ref={scrollRef} className="builder-sheet-scroll" onScroll={syncHead}>
      <table ref={tableRef} className="w-full border-collapse text-left relative" aria-label="時間割表">
        {/* 本物の見出し。縦はページのスクロールに付いて来ない (横スクロールの枠の中) ので、
            画面では上の写しが重なって固定バーの下に残る。紙面ではこれが各ページで繰り返す */}
        <thead className="bg-builder-primary text-white shadow-md">
          <HeaderRow
            classes={classes}
            isCompact={isCompact}
            onContextMenu={onContextMenu}
            dateColStyle={dateColStyle}
            periodColStyle={periodColStyle}
            rowRef={headRowRef}
          />
        </thead>
        {/* 日付ごとに <tbody> を分ける。印刷時に builderPrintStyle が
            tbody 単位で break-inside:avoid を掛け、1 日分がページ境界で
            途中分割されないようにするため (画面表示は単一 tbody と不変)。 */}
        {currentConfig.dates.map((d, dIdx) => (
          <tbody key={d.id} className="builder-day-group">
            {currentConfig.periods.map((p, pIdx) => (
              <tr key={p.id} className="bg-builder-surface border-b border-builder-border hover:bg-builder-bg">
                {pIdx === 0 && (
                  <LongPressTh scope="rowgroup" rowSpan={currentConfig.periods.length}
                    className={`font-bold align-top bg-builder-bg border-r border-builder-border sticky z-20 cursor-context-menu hover:bg-builder-surface-alt ${isCompact ? "p-1" : "p-3"}`}
                    style={dateColStyle}
                    onContextMenu={(e) => onContextMenu(e, null, null, null, 'date', d.label)}
                    onLongPressOpen={(e) => onContextMenu(e, null, null, null, 'date', d.label)}>
                    {d.label}
                    <DayStatusChecks dateId={d.id} dateLabel={d.label} isCompact={isCompact} />
                  </LongPressTh>
                )}
                <LongPressTh scope="row" className={`font-normal border-r border-builder-border bg-builder-surface-alt text-builder-ink sticky z-10 ${isCompact ? "p-1" : "p-3"}`}
                  style={periodColStyle}
                  onContextMenu={(e) => onContextMenu(e, null, null, null, 'period', p.label)}
                  onLongPressOpen={(e) => onContextMenu(e, null, null, null, 'period', p.label)}>
                  {p.label}
                </LongPressTh>
                {currentConfig.classes.map((c) => {
                  const cellKey = makeKey(d.id, p.id, c.id);
                  return (
                    <ScheduleCell
                      key={c.id}
                      dateId={d.id} periodId={p.id} classId={c.id}
                      isCompact={isCompact}
                      onContextMenu={onContextMenu}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onDragEnd={handleDragEnd}
                      isDragOver={dragOverKey === cellKey}
                      isDragSource={dragSource !== null && dragSource.key === cellKey}
                      highlightTeacher={highlightTeacher}
                      highlightSubject={highlightSubject}
                      isSelected={!!selectedKeys?.has(cellKey)}
                      onCellSelect={onCellSelect}
                      printOnly={printOnly}
                    />
                  );
                })}
              </tr>
            ))}
            {dIdx < currentConfig.dates.length - 1 && (
              <tr aria-hidden="true" className="builder-day-separator bg-builder-ink">
                <td className="sticky z-20 bg-builder-ink p-0" style={{ ...dateColStyle, height: '6px' }}></td>
                <td className="sticky z-10 bg-builder-ink p-0" style={{ ...periodColStyle, height: '6px' }}></td>
                <td colSpan={currentConfig.classes.length} className="bg-builder-ink p-0" style={{ height: '6px' }}></td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
        </div>
      </div>
    </div>
  );
}
