import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  GRADE_BANDS,
  formatTimelineDate,
  noticeLineCount,
  timelinePrintFit,
} from "../../utils/teacherDayTimeline";

// 講師別の 1 日タイムライン (1 日 = 1 枚)。縦 = 講師 (教科の見出しでまとめる)、横 = 実時刻に
// 比例した時間軸。帯 = コマ (開始〜終了の幅)。配置は utils/teacherDayTimeline の
// buildTeacherDayTimeline が決め、ここは描くだけ (閲覧・印刷専用。編集はしない)。
//
// 位置は時間軸に対する割合 (%) で置く (画面幅・紙面に追従させ、JS で幅を測らない。
// 年間カレンダーの学校別タイムラインと同じ)。画面で狭いときだけ min-width で横スクロール。
//
// 色だけに頼らない: 帯の文字は学年・クラス、学年の区分は左の縁の形でも分け、亀井町は
// 「亀」、代行・仮確定・作成中・重なり・間 0 分は文字の印。全文は title と読み上げ名。
// 移動・重なりの内訳は表の下の「注意」にも文で並べる。
//
// splitBySubject = 紙面で教科ごとに改ページ (画面の見た目は変えない。2 つ目の教科から
// 見出しと時間軸を繰り返す欄 .tdl-rehead が紙面にだけ出る)。

const pct = (min, axis) => `${((min - axis.startMin) / axis.span) * 100}%`;
const widthPct = (from, to, axis) => `${(Math.max(to - from, 0) / axis.span) * 100}%`;

function AxisRow({ axis }) {
  const last = axis.ticks.length - 1;
  return (
    <div className="tdl-row tdl-row--axis" aria-hidden="true">
      <div className="tdl-name" style={{ background: "transparent", fontWeight: 600 }}>
        講師
      </div>
      <div className="tdl-track">
        {axis.ticks.map((t, i) => (
          <span
            key={t.min}
            className={`tdl-tick${t.min === axis.startMin ? " tdl-tick--first" : ""}${
              i === last && t.min === axis.endMin ? " tdl-tick--last" : ""
            }`}
            style={{ left: pct(t.min, axis) }}
          >
            {t.label}
          </span>
        ))}
      </div>
      <div />
    </div>
  );
}

function Legend() {
  return (
    <div className="tdl-legend" aria-label="凡例">
      {GRADE_BANDS.map((b) => (
        <span key={b.key} className="tdl-legend-item">
          <span className={`tdl-sw tdl-sw--${b.key}`} />
          {b.label}
        </span>
      ))}
      <span className="tdl-legend-item">
        <span className="tdl-sw tdl-sw--regular" />
        <span className="tdl-tag tdl-tag--regular">通</span>通常授業・<span className="tdl-tag tdl-tag--regular">追</span>追加授業 (本体)
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-sw tdl-sw--dim" />
        他教科のコマ
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag tdl-tag--kamei">亀</span>亀井町
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag">代</span>代行
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag">仮</span>仮確定
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag">作</span>作成中
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag tdl-tag--ng">重</span>時間の重なり
      </span>
      <span className="tdl-legend-item">
        <span className="tdl-tag tdl-tag--caution">接</span>間 0 分
      </span>
      <span className="tdl-legend-item">- - 移動 (本校⇄亀井町。色つきは間が短い / 戻り = 予備校部が亀井町から本校へ)</span>
      <span className="tdl-legend-item">常 / 非 / バ / 予 = 現役部 常勤 / 非常勤 / バイト / 予備校部</span>
    </div>
  );
}

function Bar({ bar, axis }) {
  const cls = [
    "tdl-bar",
    `tdl-bar--${bar.band}`,
    bar.regular ? "tdl-bar--regular" : "",
    bar.dim ? "tdl-bar--dim" : "",
    bar.lesson.draft ? "tdl-bar--draft" : "",
    bar.away ? "tdl-bar--away" : "",
    bar.touch ? "tdl-bar--touch" : "",
    bar.overlap ? "tdl-bar--overlap" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const flags = [
    bar.overlap ? "時間が重なっています" : "",
    bar.touch ? "前後の授業との間が 0 分です" : "",
    bar.away ? "不在期間の日です" : "",
    bar.dim ? "他教科のコマ" : "",
  ].filter(Boolean);
  const title = [bar.title, ...flags].join(" / ");
  return (
    <div
      className={cls}
      data-lesson-key={bar.key}
      data-band={bar.band}
      data-source={bar.lesson.source}
      title={title}
      style={{
        left: pct(bar.startMin, axis),
        width: widthPct(bar.startMin, bar.endMin, axis),
        top: `calc(${bar.lane} * var(--tdl-lane) + 1.5px)`,
      }}
    >
      {bar.overlap && <span className="tdl-tag tdl-tag--ng">重</span>}
      {bar.touch && !bar.overlap && <span className="tdl-tag tdl-tag--caution">接</span>}
      {bar.regular && (
        <span className="tdl-tag tdl-tag--regular">{bar.lesson.source === "extra" ? "追" : "通"}</span>
      )}
      {bar.kamei && <span className="tdl-tag tdl-tag--kamei">亀</span>}
      {bar.lesson.sub && <span className="tdl-tag">代</span>}
      {bar.lesson.tentative && <span className="tdl-tag">仮</span>}
      {bar.lesson.draft && <span className="tdl-tag">作</span>}
      {bar.dim && bar.subjectShort && <span className="tdl-tag">{bar.subjectShort}</span>}
      <span className="tdl-bar-text" aria-hidden="true">
        {bar.text}
        {bar.openEnd ? "〜" : ""}
      </span>
      <span className="tdl-sr">{title}</span>
    </div>
  );
}

function Link({ link, axis }) {
  return (
    <div
      className={`tdl-link tdl-link--${link.level}`}
      data-travel={link.level}
      style={{
        left: pct(link.fromMin, axis),
        width: widthPct(link.fromMin, link.toMin, axis),
        top: `calc(${link.lane} * var(--tdl-lane) + var(--tdl-lane) / 2)`,
      }}
    >
      <span className="tdl-link-label" title={link.title}>
        {link.level === "ng" ? "⚠" : ""}
        {link.label}
        <span className="tdl-sr">{link.title}</span>
      </span>
    </div>
  );
}

function Row({ row, axis }) {
  return (
    <div
      className={`tdl-row${row.hasLessons ? "" : " tdl-row--empty"}`}
      role="row"
      data-teacher={row.teacher}
    >
      <div className="tdl-name" role="rowheader" title={`${row.teacher} (${row.rankLabel})`}>
        <span className="tdl-name-text">{row.teacher}</span>
        <span className="tdl-rank" aria-label={row.rankLabel}>
          {row.rankShort}
        </span>
        {/* 不在期間の印は画面だけ (講師の事情を紙で広げない。既存の画面と同じ扱い) */}
        {row.away && (
          <span className="tdl-away tdl-screen-only no-print" title={row.away}>
            不在
          </span>
        )}
      </div>
      <div className="tdl-track" role="cell" style={{ height: `calc(${row.lanes} * var(--tdl-lane))` }}>
        {row.links.map((l) => (
          <Link key={l.key} link={l} axis={axis} />
        ))}
        {row.bars.map((b) => (
          <Bar key={b.key} bar={b} axis={axis} />
        ))}
      </div>
      <div className={row.untimed.length > 0 ? "tdl-extra" : undefined}>
        {row.untimed.map((u) => (
          <span
            key={u.key}
            className={`tdl-extra-item${u.dim ? " tdl-extra-item--dim" : ""}`}
            title={u.title}
          >
            {u.text}
          </span>
        ))}
      </div>
    </div>
  );
}

function Heading({ date, title, counts, suffix }) {
  return (
    <header className="tdl-head">
      <h3 className="tdl-title">
        {formatTimelineDate(date)} 講師別タイムライン{suffix ? ` — ${suffix}` : ""}
      </h3>
      <span className="tdl-sub">
        {[title, `講師 ${counts.teachers} 名・${counts.lessons} コマ`].filter(Boolean).join(" ／ ")}
      </span>
    </header>
  );
}

function Notices({ notices }) {
  if (notices.length === 0) return null;
  return (
    <div className="tdl-notices">
      <div className="tdl-notices-title">注意 ({notices.length} 件)</div>
      <ul>
        {notices.map((n, i) => (
          <li key={i} className={`tdl-notice--${n.level}`}>
            <span className="tdl-notice-mark">{n.level === "ng" ? "⚠" : "△"}</span>
            <span>
              <b>{n.teacher}</b>: {n.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const printVars = (fit) => ({ "--tdl-print-lane": `${fit.laneMm}mm`, "--tdl-print-font": `${fit.fontPt}pt` });

const round2 = (n) => Math.round(n * 100) / 100;

// 時間軸の行をページのスクロールに付いて来させる (画面だけ、stickyTop を渡したときだけ。
// 講習時間割作成の講師別 = 固定したツールバーの真下)。表は狭い画面で横にスクロールする
// (.tdl-scroll の overflow-x: auto)。その枠の中の sticky は枠に対して効くので、枠の外に
// 時間軸の写しを置いて sticky で貼り付け、横位置は枠の scrollLeft に合わせる。写しの幅は
// 本物の表 (.tdl-grid) から測る。測れないとき (jsdom・非表示) は写しを出さない。
// 本物の時間軸は紙面と、写しが出ていないときのために残す (写しは aria-hidden)
function useStickyAxis(enabled, hasGrid) {
  const scrollRef = useRef(null);
  const gridRef = useRef(null);
  const cloneRef = useRef(null);
  const [box, setBox] = useState(null);
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!enabled || !hasGrid || !grid) {
      setBox(null);
      return undefined;
    }
    const axisRow = grid.firstElementChild;
    const measure = () => {
      const width = grid.getBoundingClientRect().width;
      const height = axisRow ? axisRow.getBoundingClientRect().height : 0;
      if (width <= 0 || height <= 0) {
        setBox((prev) => (prev ? null : prev));
        return;
      }
      const next = { width: round2(width), height: round2(height) };
      setBox((prev) => (prev && prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    if (axisRow) ro.observe(axisRow);
    return () => ro.disconnect();
  }, [enabled, hasGrid]);
  useLayoutEffect(() => {
    if (box && cloneRef.current && scrollRef.current) cloneRef.current.scrollLeft = scrollRef.current.scrollLeft;
  }, [box]);
  const onScroll = useCallback((e) => {
    if (cloneRef.current) cloneRef.current.scrollLeft = e.currentTarget.scrollLeft;
  }, []);
  // 写しの上でのホイールの横移動 (トラックパッドの左右・Shift+ホイール) も表を動かす
  const onCloneWheel = useCallback((e) => {
    const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
    if (dx && scrollRef.current) scrollRef.current.scrollLeft += dx;
  }, []);
  return { scrollRef, gridRef, cloneRef, box, onScroll, onCloneWheel };
}

/**
 * @param {object} props
 * @param {ReturnType<import("../../utils/teacherDayTimeline").buildTeacherDayTimeline>} props.model
 * @param {string} [props.title] 見出しに添える名前 (「2026 冬期講習」)
 * @param {"a4"|"large"} [props.paper] 紙の大きさ (段の高さの見積もりに使う)
 * @param {boolean} [props.splitBySubject] 紙面で教科ごとに改ページ
 * @param {string} [props.stickyTop] 時間軸の行を画面の上に貼り付ける位置 (CSS の長さ)。
 *   空なら貼り付けない (紙面・まとめて印刷の欄)
 */
function TeacherDayTimelineImpl({
  model,
  title = "",
  paper = "a4",
  splitBySubject = false,
  className = "",
  stickyTop = "",
}) {
  const { axis, groups, notices, counts, date } = model;
  const sticky = useStickyAxis(!!stickyTop, groups.length > 0);
  const hasUntimed = groups.some((g) => g.rows.some((r) => r.untimed.length > 0));
  // 紙面の段の高さ: 1 枚にまとめるときは全部の段、教科ごとに改ページなら教科ごと
  const noticeLines = noticeLineCount(notices);
  const dayFit = timelinePrintFit({ lanes: counts.lanes, groupCount: groups.length, noticeLines, paper });
  const minWidth = Math.round(96 + axis.span * 1.05 + (hasUntimed ? 110 : 0));

  return (
    <section
      className={`tdl-day${hasUntimed ? " tdl-day--untimed" : ""}${splitBySubject ? " tdl-day--split" : ""} ${className}`.trim()}
      style={printVars(dayFit)}
      data-date={date}
      aria-label={`${formatTimelineDate(date)} 講師別タイムライン`}
    >
      <Heading date={date} title={title} counts={counts} suffix={splitBySubject && groups[0] ? groups[0].label : ""} />
      <Legend />
      {groups.length === 0 ? (
        <div className="tdl-empty">この日のコマはありません。</div>
      ) : (
        // tdl-scroll-wrap: 時間軸の写しの sticky が効く範囲 (= 表の高さ。下の注意書きに重ならない)
        <div className="tdl-scroll-wrap">
          {sticky.box && (
            <div
              ref={sticky.cloneRef}
              className="tdl-axis-sticky no-print"
              aria-hidden="true"
              onWheel={sticky.onCloneWheel}
              // 枠 (.tdl-scroll) の罫と同じ 1px を上と左右に引き、中身を枠の内側にそろえる。
              // 高さぶんの負の margin で場所を取らず、止まっていないときは本物の時間軸に重なる
              style={{ top: stickyTop, height: sticky.box.height + 1, marginBottom: -(sticky.box.height + 1) }}
            >
              <div className="tdl-grid" style={{ width: sticky.box.width }}>
                <AxisRow axis={axis} />
              </div>
            </div>
          )}
        <div className="tdl-scroll" ref={sticky.scrollRef} onScroll={sticky.onScroll}>
          <div className="tdl-grid" role="table" style={{ minWidth }} ref={sticky.gridRef}>
            <AxisRow axis={axis} />
            {groups.map((g, gi) => {
              const fit = splitBySubject
                ? timelinePrintFit({
                    lanes: g.lanes,
                    groupCount: 1,
                    noticeLines: gi === groups.length - 1 ? noticeLines : 0,
                    paper,
                  })
                : null;
              return (
                <div
                  key={g.key}
                  className="tdl-group"
                  role="rowgroup"
                  data-subject={g.key}
                  style={fit ? printVars(fit) : undefined}
                >
                  {gi > 0 && (
                    // 教科ごとに改ページのときだけ紙面に出る (見出しと時間軸の繰り返し)
                    <div className="tdl-rehead" aria-hidden="true">
                      <Heading date={date} title={title} counts={counts} suffix={g.label} />
                      <AxisRow axis={axis} />
                    </div>
                  )}
                  <div className="tdl-bg" aria-hidden="true">
                    {axis.ticks.map((t) => (
                      <span key={t.min} className="tdl-hline" style={{ left: pct(t.min, axis) }} />
                    ))}
                    {axis.halfTicks.map((m) => (
                      <span key={m} className="tdl-hline tdl-hline--half" style={{ left: pct(m, axis) }} />
                    ))}
                  </div>
                  <div className="tdl-group-head">
                    {g.label}
                    <small>{g.rows.length} 名</small>
                  </div>
                  {g.rows.map((r) => (
                    <Row key={r.key} row={r} axis={axis} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        </div>
      )}
      <Notices notices={notices} />
    </section>
  );
}

export const TeacherDayTimeline = memo(TeacherDayTimelineImpl);
