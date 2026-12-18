// 出勤可能まとめの紙面 (🖨 印刷) の CSS (2026-12-01、2026-12-18 に B4 縦へ作り直し)。
//
// CLAUDE.md「印刷システムの二系統」の window.print() 側。設定のモーダル (no-print) の中から
// 刷るので、紙面は body 直下の印刷専用の欄 (.avs-print-root、portal) に描き、印刷の間だけ
// body に .avs-printing を付けて、それ以外 (アプリ全体) を紙面から外す。
// Tailwind に依存しない (講習側は preflight が無く、罫線は border-style まで書く)。
//
//   - 紙は B4 縦 (紙の寸法を書いておくと、印刷ダイアログで B4 を選ぶだけで済む)。この <style> は
//     アプリの後ろ (body の末尾) にあるので、時間割の @page A3 portrait より後に効く。
//     <style> は印刷の間だけ文書にある (紙面の欄ごと描くので、ほかの印刷には効かない)
//   - 行 = 日付 × 時限、列 = 講師 (utils/availabilitySummaryLayout)。週 (月〜土) ごとに表を分け、
//     週の頭に濃い帯。日ごとに <tbody> を分けて break-inside: avoid (日の途中で改ページしない)。
//     列の見出し (日付・時間・講師名・空き○) は改ページしても次の紙の頭に出す
//   - マスは白黒コピーでも分かるように色だけに頼らない: 入っている = 太字 + 黒の太枠 (inset)、
//     ○ = 緑の「○」、△ = 橙の「△」、× = 文字なしの薄いグレー、未記入 = 小さい「？」、
//     △・×・未記入なのに入っている = 赤の太枠 + 赤い文字 + 左上に「△」「×」「未」。
//     斜線などのグラデーションは PDF・印刷が重くなるので使わない
export const AVAILABILITY_SUMMARY_PRINTING_CLASS = 'avs-printing';

/** 枠のタグの色 (枠の並び順。冬期講習・直前ポイント・弱点補強 …) */
export const AVAILABILITY_SUMMARY_FRAME_TONES = ['#475569', '#b45309', '#047857', '#7c3aed', '#be185d', '#0369a1'];

const toneRules = AVAILABILITY_SUMMARY_FRAME_TONES
  .map((c, i) => `  .avs-print-root .avs-tag.avs-tone-${i} { background: ${c}; }`)
  .join('\n');

export const AVAILABILITY_SUMMARY_PRINT_STYLE = `
.avs-print-root { display: none; }
@media print {
  @page {
    size: 257mm 364mm;
    margin: 9mm 8mm 10mm;
    @bottom-center { content: counter(page) " / " counter(pages); font-size: 8pt; color: #666; }
  }
  body.${AVAILABILITY_SUMMARY_PRINTING_CLASS} > *:not(.avs-print-root) { display: none !important; }
  body.${AVAILABILITY_SUMMARY_PRINTING_CLASS} .avs-print-root { display: block !important; }
  .avs-print-root {
    /* 罫線 (border-collapse) の外側の半分が紙の端で切れないよう 1px 内側に */
    padding: 0 1px;
    color: #1a1a2e;
    font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, "Noto Sans CJK JP", sans-serif;
    font-size: 9pt;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .avs-print-root * { box-sizing: border-box; }
  .avs-print-root .avs-title { font-size: 13pt; font-weight: bold; margin: 0 0 1mm; }
  .avs-print-root .avs-meta { font-size: 8.5pt; color: #555; margin: 0 0 1.5mm; }
  .avs-print-root .avs-legend { font-size: 8pt; display: flex; flex-wrap: wrap; gap: 1.2mm 4mm; margin: 0 0 3mm; align-items: center; }
  .avs-print-root .avs-lg { display: inline-flex; align-items: center; gap: 1.2mm; }
  .avs-print-root .avs-sw { display: inline-block; min-width: 9mm; height: 5mm; line-height: 5mm; text-align: center; border: 0.3mm solid #bbb; font-size: 8.5pt; position: relative; }

  /* 講師の列を教科のまとまりで分けた紙 (2 つ目から改ページ) */
  .avs-print-root .avs-sheet + .avs-sheet { break-before: page; page-break-before: always; }
  .avs-print-root .avs-sheet-title { font-size: 10pt; font-weight: bold; margin: 0 0 2mm; }

  .avs-print-root .avs-week { margin: 0 0 4mm; }
  .avs-print-root .avs-wl {
    background: #2d3142; color: #fff; font-weight: bold; font-size: 9.5pt;
    padding: 1mm 2.5mm; border-radius: 1mm 1mm 0 0;
    break-after: avoid; page-break-after: avoid;
    display: flex; justify-content: space-between; gap: 4mm;
  }
  .avs-print-root .avs-wl-sub { font-weight: normal; font-size: 8pt; }
  .avs-print-root table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .avs-print-root thead { display: table-header-group; }
  .avs-print-root tbody.avs-day { break-inside: avoid; page-break-inside: avoid; }
  .avs-print-root col.avs-c-date { width: 17mm; }
  .avs-print-root col.avs-c-time { width: 18mm; }
  .avs-print-root col.avs-c-free { width: 12mm; }
  .avs-print-root th, .avs-print-root td { border: 0.25mm solid #c8c8c8; text-align: center; vertical-align: middle; padding: 0; }
  .avs-print-root thead th { background: #eef0f4; font-size: 8.5pt; height: 6mm; border-bottom: 0.5mm solid #2d3142; font-weight: bold; }
  .avs-print-root thead th.avs-tn { font-size: 9.5pt; line-height: 1.1; overflow-wrap: anywhere; }
  .avs-print-root thead th.avs-tn small { display: block; font-size: 6.5pt; font-weight: normal; color: #666; }
  .avs-print-root thead th.avs-fr { font-size: 7.5pt; }
  .avs-print-root tbody td { height: 6.4mm; }

  /* 日の区切り: 日の最初の行の上に太線、昼と夜の間は点線 */
  .avs-print-root tr.avs-dstart > td { border-top: 0.7mm solid #2d3142; }
  .avs-print-root tr.avs-band-start > td:not(.avs-date) { border-top: 0.4mm dashed #777; }
  .avs-print-root td.avs-date { background: #fafafa; border-right: 0.4mm solid #888; line-height: 1.15; padding: 0.5mm 0; }
  .avs-print-root td.avs-date .avs-dd { font-size: 12pt; font-weight: bold; }
  .avs-print-root td.avs-date .avs-wd { font-size: 8.5pt; }
  .avs-print-root td.avs-date.avs-sat .avs-dd, .avs-print-root td.avs-date.avs-sat .avs-wd { color: #1d4ed8; }
  .avs-print-root td.avs-date.avs-sun .avs-dd, .avs-print-root td.avs-date.avs-sun .avs-wd { color: #c03030; }
  .avs-print-root .avs-tag { display: inline-block; margin-top: 0.8mm; font-size: 6.5pt; padding: 0.2mm 1mm; border-radius: 0.8mm; color: #fff; line-height: 1.3; }
${toneRules}
  .avs-print-root td.avs-time { font-size: 7.5pt; color: #444; text-align: left; padding-left: 1.2mm; white-space: nowrap; border-right: 0.4mm solid #888; }
  .avs-print-root td.avs-time b { color: #1a1a2e; font-size: 8.5pt; margin-right: 0.8mm; }

  /* マス */
  .avs-print-root .avs-ok { color: #2a7a4a; background: #f1faf1; font-size: 9pt; }
  .avs-print-root .avs-mb { color: #c2410c; background: #fff7e0; font-size: 9pt; font-weight: bold; }
  .avs-print-root .avs-ng { background: #e6e6e6; }
  .avs-print-root .avs-bl { color: #999; font-size: 7.5pt; }
  .avs-print-root .avs-as { font-weight: bold; font-size: 9.5pt; box-shadow: inset 0 0 0 0.45mm #1a1a2e; position: relative; letter-spacing: -0.2px; line-height: 1.15; overflow-wrap: anywhere; padding: 0.4mm 0.3mm; }
  .avs-print-root .avs-as .avs-sb { font-size: 8pt; margin-left: 0.6mm; font-weight: bold; }
  .avs-print-root .avs-as.avs-alert { box-shadow: inset 0 0 0 0.6mm #c03030; color: #c03030; }
  .avs-print-root .avs-am { font-size: 6.5pt; position: absolute; left: 0.6mm; top: 0.1mm; color: #c03030; line-height: 1; }
  .avs-print-root .avs-sw.avs-as { min-width: 13mm; }
  .avs-print-root td.avs-free { font-size: 9pt; font-weight: bold; color: #2a7a4a; border-left: 0.4mm solid #888; }
  .avs-print-root td.avs-free.avs-zero { color: #c03030; }

  /* 週の計 */
  .avs-print-root tr.avs-wsum td { background: #f3f4f6; height: 7.5mm; font-size: 8.5pt; font-weight: bold; border-top: 0.7mm solid #2d3142; }
  .avs-print-root tr.avs-wsum td span { font-size: 6.5pt; font-weight: normal; color: #555; }
  .avs-print-root tr.avs-wsum td .avs-u { font-size: 6.5pt; font-weight: normal; color: inherit; }
  .avs-print-root tr.avs-wsum td.avs-zero { color: #c03030; }

  /* 期間全体の集計と備考 */
  .avs-print-root .avs-summary { margin: 0 0 4mm; }
  .avs-print-root table.avs-st th, .avs-print-root table.avs-st td { height: 7mm; font-size: 9pt; }
  .avs-print-root table.avs-st tr { break-inside: avoid; page-break-inside: avoid; }
  .avs-print-root table.avs-st tbody th { background: #fafafa; line-height: 1.1; }
  .avs-print-root table.avs-st tbody th small { display: block; font-size: 6.5pt; font-weight: normal; color: #666; }
  .avs-print-root table.avs-st td.avs-memo { text-align: left; padding: 1mm 2mm; font-size: 8pt; line-height: 1.35; white-space: pre-wrap; }
  .avs-print-root .avs-note { font-size: 7.5pt; color: #555; margin: 1mm 0 0; }
}
`.trim();
