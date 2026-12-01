// 出勤可能まとめの紙面 (🖨 印刷) の CSS (2026-12-01)。
//
// CLAUDE.md「印刷システムの二系統」の window.print() 側。設定のモーダル (no-print) の中から
// 刷るので、紙面は body 直下の印刷専用の欄 (.avs-print-root、portal) に描き、印刷の間だけ
// body に .avs-printing を付けて、それ以外 (アプリ全体) を紙面から外す。
// Tailwind に依存しない (講習側は preflight が無く、罫線は border-style まで書く)。
//
//   - 紙は横 (size に紙の大きさは書かない。用紙は印刷ダイアログで選ぶ)。この <style> は
//     アプリの後ろ (body の末尾) にあるので、時間割の @page A3 portrait より後に効く
//   - 週ごと (月〜土) のまとまりで 1 枚 (utils/availabilitySummary.paginateSummaryDays)。
//     ページの頭に見出しと凡例、表の見出し (日付・時限) は表がページをまたげば繰り返す
//   - マスの色は画面の ○ / △ / × と同じ。× や未記入なのに入っているマスは赤の太枠 + 太字
export const AVAILABILITY_SUMMARY_PRINTING_CLASS = 'avs-printing';

export const AVAILABILITY_SUMMARY_PRINT_STYLE = `
.avs-print-root { display: none; }
@media print {
  @page { size: landscape; margin: 8mm; }
  body.${AVAILABILITY_SUMMARY_PRINTING_CLASS} > *:not(.avs-print-root) { display: none !important; }
  body.${AVAILABILITY_SUMMARY_PRINTING_CLASS} .avs-print-root { display: block !important; }
  .avs-print-root {
    /* 罫線 (border-collapse) の外側の半分が紙の端で切れないよう 1px 内側に */
    padding: 0 1px;
    color: #1a1a2e;
    font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .avs-sheet + .avs-sheet { break-before: page; page-break-before: always; }
  .avs-head { margin: 0 0 2mm; }
  .avs-title { font-size: 14px; font-weight: bold; margin: 0; }
  .avs-meta, .avs-legend, .avs-note { font-size: 10px; color: #444; margin: 0.5mm 0 0; }
  .avs-legend span { margin-right: 3mm; }
  .avs-sample { display: inline-block; min-width: 3.5mm; padding: 0 1mm; text-align: center; border: 1px solid #999; }
  .avs-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9px; }
  .avs-table thead { display: table-header-group; }
  .avs-table tr { break-inside: avoid; page-break-inside: avoid; }
  .avs-table th, .avs-table td {
    border: 1px solid #999;
    padding: 0.6mm 0.3mm;
    text-align: center;
    vertical-align: middle;
    overflow-wrap: anywhere;
    word-break: break-word;
    line-height: 1.25;
  }
  .avs-table th { background: #f2f2f2; font-weight: bold; }
  .avs-table th.avs-day { border-left: 2px solid #555; font-size: 10px; }
  .avs-table th.avs-period { font-weight: normal; font-size: 8px; }
  .avs-table .avs-day-start { border-left: 2px solid #555; }
  .avs-table .avs-name { text-align: left; font-weight: bold; font-size: 10px; padding-left: 1mm; }
  .avs-table .avs-name small { display: block; font-weight: normal; font-size: 8px; color: #666; }
  .avs-table .avs-group td { background: #f0f1f3; text-align: left; font-weight: bold; color: #555; font-size: 9px; padding-left: 1mm; }
  .avs-table .avs-count th, .avs-table .avs-count td { background: #f2f2f2; font-weight: bold; }
  .avs-count .avs-ok-n { color: #2a7a4a; }
  .avs-count .avs-maybe-n { display: block; color: #c2410c; font-size: 8px; }
  .avs-mark-ok { background: #e8f5e8; color: #2a7a4a; }
  .avs-mark-maybe { background: #fffbe6; color: #c2410c; }
  .avs-mark-ng { background: #fff5f5; color: #c03030; }
  .avs-mark-blank { background: #ffffff; color: #1a1a2e; }
  .avs-sym { font-weight: bold; font-size: 11px; }
  .avs-cls { font-weight: bold; color: #1a1a2e; }
  .avs-table td.avs-alert { outline: 2px solid #c03030; outline-offset: -2px; }
  .avs-table td.avs-alert .avs-cls { color: #c03030; }
  .avs-stats-table { width: auto; min-width: 120mm; font-size: 10px; }
  .avs-stats-table td { padding: 0.6mm 2mm; }
  .avs-stats-table td.avs-num { text-align: right; }
  .avs-section-title { font-size: 12px; font-weight: bold; margin: 3mm 0 1mm; }
  .avs-memos { margin: 0; font-size: 10px; break-inside: avoid; }
  .avs-memos dt { font-weight: bold; margin-top: 1mm; }
  .avs-memos dd { margin: 0 0 0 4mm; white-space: pre-wrap; }
}
`.trim();
