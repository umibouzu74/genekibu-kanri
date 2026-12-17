// 講師別の 1 日タイムライン (components/teacherDay) の色と CSS。
// トーンは年間カレンダーの学校別タイムライン (views/yearCalendar/schoolScheduleStyle) に
// 合わせる: 濃紺の見出し・薄い灰色の罫・位置は % (幅を JS で測らない)・塗りは紙面にも出す。
//
// Tailwind に依存しない (講習時間割作成は preflight を読み込んでいないので、罫線は
// border-style まで書く)。本体の画面からも同じ見た目で呼べる。
//
// 講師名の列・時刻なしの列の幅は px / mm で決める (em にしない。時間軸の行と講師の行で
// 字の大きさが違うと列の幅がずれ、帯が時間軸の目盛りと合わなくなる)。
// 字の大きさは .tdl-day / .tdl-group の font-size を基準に em で決める。紙面では段の
// 高さ (--tdl-print-lane) と字 (--tdl-print-font) を行数から割り出した値に差し替える
// (utils/teacherDayTimeline.timelinePrintFit。1 日 1 枚に収めるため)。

export const BAND_COLORS = Object.freeze({
  m3: Object.freeze({ bg: "#ffdcae", edge: "#b8650f", fg: "#4a2a05" }),
  m12: Object.freeze({ bg: "#d6e7fb", edge: "#2e5a9e", fg: "#12305c" }),
  high: Object.freeze({ bg: "#e1d8f5", edge: "#6a43ad", fg: "#33205c" }),
  other: Object.freeze({ bg: "#e8eaee", edge: "#5f6b7a", fg: "#2a2f36" }),
});

// 本体の通常授業・追加授業の帯 (講習の学年の色より薄い灰色)
const REGULAR = Object.freeze({ bg: "#f1f2f4", edge: "#a9b0b9", fg: "#4a5260" });

const INK = "#1a1a2e";
const HEAD = "#3b4a5a";
const RULE = "#d6d9de";
const RULE_DARK = "#9aa3ae";
const NG = "#c03030";
const CAUTION = "#b8650f";

const bandCss = Object.entries(BAND_COLORS)
  .map(
    ([k, c]) =>
      `.tdl-bar--${k} { background: ${c.bg}; border-color: ${c.edge}; color: ${c.fg}; }\n` +
      `.tdl-sw--${k} { background: ${c.bg}; border-color: ${c.edge}; }`
  )
  .join("\n");

export const TEACHER_DAY_CSS = `
.tdl-board { color: ${INK}; font-family: inherit; }
.tdl-controls {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 8px;
  font-size: 13px;
}
.tdl-controls-group { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.tdl-btn {
  display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; font-size: 13px;
  font-family: inherit; line-height: 1.4; color: ${INK}; background: #fff;
  border: 1px solid ${RULE_DARK}; border-radius: 6px; cursor: pointer;
}
.tdl-btn:hover { background: #f2f3f6; }
.tdl-btn:disabled { opacity: .45; cursor: default; }
.tdl-btn[aria-pressed="true"] { background: ${HEAD}; border-color: ${HEAD}; color: #fff; font-weight: 700; }
.tdl-btn--primary { background: ${HEAD}; border-color: ${HEAD}; color: #fff; font-weight: 700; }
.tdl-btn--primary:hover { background: #2c3946; }
.tdl-btn:focus-visible, .tdl-input:focus-visible { outline: 2px solid ${INK}; outline-offset: 1px; }
.tdl-input {
  padding: 3px 6px; font-size: 13px; font-family: inherit; color: ${INK}; background: #fff;
  border: 1px solid ${RULE_DARK}; border-radius: 6px;
}
.tdl-check { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.tdl-hint { font-size: 12px; color: #4a5562; margin: 0 0 8px; line-height: 1.6; }
.tdl-hint--warn { color: ${CAUTION}; font-weight: 700; }
.tdl-panel {
  border: 1px solid ${RULE}; border-radius: 8px; background: #f7f8fa; padding: 10px 12px; margin: 0 0 10px;
  display: grid; gap: 8px; font-size: 13px;
}
.tdl-panel-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }

/* ── 1 日ぶんの紙面 ── */
.tdl-day {
  --tdl-lane: 26px; --tdl-name-w: 92px; --tdl-extra-w: 0px;
  font-size: 12px; background: #fff; color: ${INK};
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.tdl-day--untimed { --tdl-extra-w: 110px; }
.tdl-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; margin: 0 0 4px; }
.tdl-title { margin: 0; font-size: 1.35em; font-weight: 800; }
.tdl-sub { font-size: .95em; color: #4a5562; }
.tdl-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; margin: 0 0 4px; font-size: .85em; color: #2a2f36; }
.tdl-legend-item { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.tdl-sw { display: inline-block; width: 1.6em; height: .95em; border: 1px solid; border-left-width: 4px; border-radius: 2px; }
.tdl-sw--dim { background: #fff; border: 1px dotted ${RULE_DARK}; }
.tdl-scroll { overflow-x: auto; border: 1px solid ${RULE_DARK}; border-radius: 6px; background: #fff; }
.tdl-grid { position: relative; }
/* 時間軸の写し (画面だけ。TeacherDayTimeline の useStickyAxis)。枠と同じ罫で上と左右を囲む */
.tdl-axis-sticky {
  position: sticky; z-index: 3; box-sizing: border-box; overflow: hidden;
  border: 1px solid ${RULE_DARK}; border-bottom: 0; border-radius: 6px 6px 0 0; background: #f7f8fa;
}
.tdl-row {
  position: relative; display: grid;
  grid-template-columns: var(--tdl-name-w) minmax(0, 1fr) var(--tdl-extra-w);
  border-top: 1px solid ${RULE};
}
.tdl-row--axis { border-top: 0; height: 1.9em; background: #f7f8fa; }
.tdl-tick {
  position: absolute; top: 0; height: 100%; display: flex; align-items: center;
  transform: translateX(-50%); font-size: .88em; font-weight: 700; color: #2a2f36;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.tdl-tick--first { transform: none; }
.tdl-tick--last { transform: translateX(-100%); }
.tdl-group { position: relative; break-inside: auto; }
.tdl-group-head {
  position: relative; z-index: 1; display: flex; align-items: baseline; gap: 8px;
  padding: .12em .6em; font-weight: 800; font-size: 1.02em;
  background: ${HEAD}; color: #fff; border-top: 1px solid ${HEAD};
}
.tdl-group-head small { font-weight: 600; font-size: .85em; opacity: .9; }
.tdl-bg {
  position: absolute; top: 0; bottom: 0; left: var(--tdl-name-w); right: var(--tdl-extra-w);
  pointer-events: none;
}
.tdl-hline { position: absolute; top: 0; bottom: 0; border-left: 1px solid #c3c8d0; }
.tdl-hline--half { border-left: 1px dotted #dfe2e7; }
.tdl-name {
  position: relative; z-index: 1; display: flex; align-items: center; gap: 3px; min-width: 0;
  padding: 0 .4em; font-weight: 800; background: #fff; border-right: 1px solid ${RULE_DARK};
  white-space: nowrap; overflow: hidden;
}
.tdl-name-text { overflow: hidden; text-overflow: ellipsis; }
.tdl-rank {
  flex: none; font-size: .78em; font-weight: 700; line-height: 1.25; padding: 0 .25em;
  border: 1px solid ${RULE_DARK}; border-radius: 3px; color: #4a5562; background: #fff;
}
.tdl-away {
  flex: none; font-size: .78em; font-weight: 800; line-height: 1.25; padding: 0 .25em;
  border: 1px solid ${CAUTION}; border-radius: 3px; color: ${CAUTION}; background: #fff7ea;
}
.tdl-row--empty .tdl-name { font-weight: 600; color: #4a5562; }
.tdl-track { position: relative; min-width: 0; }
.tdl-bar {
  position: absolute; box-sizing: border-box; display: flex; align-items: center; gap: .2em;
  height: calc(var(--tdl-lane) - 3px); padding: 0 .25em; overflow: hidden; white-space: nowrap;
  border: 1px solid; border-left-width: 4px; border-radius: 3px;
  font-weight: 700; line-height: 1; z-index: 1;
}
${bandCss}
/* 学年の区分は色に加えて左の縁の形でも分ける (白黒の紙面) */
.tdl-bar--m12, .tdl-sw--m12 { border-left-style: double; }
.tdl-bar--high { border-right-width: 4px; }
.tdl-sw--high { border-right-width: 4px; }
.tdl-bar--other, .tdl-sw--other { border-left-width: 1px; }
.tdl-bar-text { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
/* 本体の通常授業・追加授業: 講習のコマと見分けるため薄い灰色 (学年の色を付けない)。
   白黒の紙面でも「通」「追」の札で分かる (2026-12-17) */
.tdl-bar--regular {
  background: ${REGULAR.bg}; border-color: ${REGULAR.edge}; color: ${REGULAR.fg};
  border-left-width: 1px; border-left-style: solid; border-right-width: 1px; font-weight: 400;
}
.tdl-sw--regular { background: ${REGULAR.bg}; border-color: ${REGULAR.edge}; border-left-width: 1px; }
.tdl-tag--regular { background: #fff; color: ${REGULAR.fg}; border-color: ${REGULAR.edge}; font-weight: 700; }
/* 他教科のコマ (この行の教科ではない): 塗らずに点線の枠 */
.tdl-bar--dim {
  background: #fff; color: #5f6b7a; border: 1px dotted ${RULE_DARK}; font-weight: 600; z-index: 0;
}
.tdl-bar--draft { border-top-style: dashed; border-bottom-style: dashed; }
.tdl-bar--away {
  background-image: repeating-linear-gradient(135deg, rgba(0,0,0,.14) 0 2px, transparent 2px 6px);
}
.tdl-bar--touch { outline: 2px solid ${CAUTION}; outline-offset: -2px; }
.tdl-bar--overlap { outline: 2px solid ${NG}; outline-offset: -2px; }
.tdl-tag {
  flex: none; font-size: .8em; font-weight: 800; line-height: 1.2; padding: 0 .2em; border-radius: 2px;
  border: 1px solid currentColor; background: #fff;
}
.tdl-tag--kamei { background: ${INK}; color: #fff; border-color: ${INK}; }
.tdl-tag--ng { background: ${NG}; color: #fff; border-color: ${NG}; }
.tdl-tag--caution { background: #fff; color: ${CAUTION}; border-color: ${CAUTION}; }
/* 移動 (場所の違う授業の間) */
.tdl-link {
  position: absolute; height: 0; border-top: 1.5px dashed #6b7480; z-index: 2; pointer-events: none;
}
.tdl-link-label {
  position: absolute; left: 50%; top: 0; transform: translate(-50%, -50%);
  font-size: .78em; font-weight: 700; line-height: 1.25; padding: 0 .3em; white-space: nowrap;
  background: #fff; color: #4a5562; border: 1px solid #6b7480; border-radius: 3px; pointer-events: auto;
}
/* 間の短い移動の文字は、次のコマの始まりに右端をそろえる (次のコマの文字を隠さない。
   前のコマの終わりの側は空いていることが多い) */
.tdl-link--caution .tdl-link-label, .tdl-link--ng .tdl-link-label {
  left: auto; right: 1px; transform: translateY(-50%);
}
.tdl-link--caution { border-top-color: ${CAUTION}; }
.tdl-link--caution .tdl-link-label { color: ${CAUTION}; border-color: ${CAUTION}; background: #fff7ea; }
.tdl-link--ng { border-top: 2.5px solid ${NG}; }
.tdl-link--ng .tdl-link-label { color: #fff; background: ${NG}; border-color: ${NG}; font-weight: 800; }
.tdl-extra {
  position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 2px;
  padding: 0 .3em; background: #fff; border-left: 1px solid ${RULE}; font-size: .85em; overflow: hidden;
}
.tdl-extra-item { border: 1px solid ${RULE_DARK}; border-radius: 3px; padding: 0 .25em; white-space: nowrap; }
.tdl-extra-item--dim { border-style: dotted; color: #5f6b7a; }
.tdl-empty { padding: 14px 8px; font-size: 13px; color: #4a5562; }
.tdl-notices { margin: 6px 0 0; font-size: .9em; line-height: 1.45; }
.tdl-notices-title { font-weight: 800; margin: 0 0 1px; }
.tdl-notices ul { margin: 0; padding: 0; list-style: none; }
.tdl-notices li { display: flex; gap: .4em; align-items: baseline; }
.tdl-notice-mark { flex: none; font-weight: 800; }
.tdl-notice--ng .tdl-notice-mark { color: ${NG}; }
.tdl-notice--caution .tdl-notice-mark { color: ${CAUTION}; }
.tdl-rehead { display: none; }
.tdl-batch { display: none; }
.tdl-sr {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap;
}

@media print {
  /* 1 日 = 1 枚に収めるため、紙面いっぱいを使う: アプリの見出し (画面名)・本文の余白・
     講習時間割作成の枠 (余白・罫・最低の高さ) を外す。この <style> は表を開いている間だけ
     文書にあるので、他の画面の印刷には効かない。見出しは紙面の中に日付つきで出している */
  .app-shell { background: #fff !important; }
  .app-topbar { display: none !important; }
  .app-main { padding: 0 !important; }
  .builder-teacher-day-surface {
    padding: 0 !important; border: 0 !important; box-shadow: none !important; min-height: 0 !important;
  }
  .tdl-controls, .tdl-hint, .tdl-panel, .tdl-screen-only { display: none !important; }
  .tdl-day, .tdl-group {
    --tdl-lane: var(--tdl-print-lane, 5mm);
    font-size: var(--tdl-print-font, 8pt);
  }
  .tdl-day { --tdl-name-w: 22mm; }
  .tdl-day--untimed { --tdl-extra-w: 26mm; }
  .tdl-scroll { overflow: visible; border-radius: 0; }
  .tdl-axis-sticky { display: none !important; }
  .tdl-grid { min-width: 0 !important; }
  .tdl-row { break-inside: avoid; page-break-inside: avoid; }
  /* 見出し・凡例・時間軸・教科の見出し・注意書きは mm で決める (段の高さの見積もり
     utils/teacherDayTimeline.timelinePrintFit の PRINT と合わせる。片方だけ変えない) */
  .tdl-head { margin: 0 0 1mm; }
  .tdl-title { font-size: 12pt; line-height: 5.5mm; }
  .tdl-sub { font-size: 8pt; }
  .tdl-legend { font-size: 6.8pt; line-height: 3.4mm; margin: 0 0 1mm; max-height: 6.8mm; overflow: hidden; }
  .tdl-row--axis { height: 5mm; font-size: 7.5pt; }
  .tdl-group-head { box-sizing: border-box; height: 4.2mm; line-height: 4.2mm; padding: 0 2mm; font-size: 8pt; }
  .tdl-rehead .tdl-head { padding-top: 0; }
  .tdl-notices { font-size: 7pt; line-height: 3.5mm; margin: 1.5mm 0 0; break-inside: avoid; page-break-inside: avoid; }
  .tdl-bar { height: calc(var(--tdl-lane) - .5mm); border-left-width: 3px; }
  .tdl-bar--high { border-right-width: 3px; }
  .tdl-bar--regular { border-left-width: 1px; border-right-width: 1px; }
  /* 教科ごとに改ページ: 2 つ目の教科から新しいページ。見出しと時間軸を繰り返す */
  .tdl-day--split .tdl-group + .tdl-group { break-before: page; page-break-before: always; }
  .tdl-day--split .tdl-rehead { display: block; }
  /* 期間でまとめて印刷: 印刷専用の欄に日ごとの紙面を並べ、その間は画面の 1 日を出さない */
  .tdl-batch { display: block; }
  .tdl-board--batching .tdl-main { display: none !important; }
  .tdl-batch .tdl-day + .tdl-day { break-before: page; page-break-before: always; }
}
`;

/** 紙の向き (横)。紙の大きさは書かない (年間カレンダーと同じ: 用紙は印刷ダイアログで選ぶ) */
export const TEACHER_DAY_PAGE_RULE = `
@media print {
  @page { size: landscape; margin: 8mm; }
}
`;
