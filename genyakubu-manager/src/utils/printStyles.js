// 印刷ポップアップ (App.jsx の handlePrint) で使う CSS / HTML ビルダ。
// 純粋関数として切り出してあり、handlePrint 本体からは DOM 操作だけが
// 残るようにする。値は popup window の <style> / <body> 内に直接埋め込まれる
// ため、文字列で返す。
//
// ファイル内のセクション順:
//   1. 共通レイアウト (page rule / printStyles 全体)
//   2. 月次カレンダー (label / header / visibility / CSS)
//   3. タイムテーブル (header / 全曜日まとめ / CSS)
//   4. 一括印刷 (グルーピング / body 連結)
//   5. 画像出力 (月次の紙面を PNG にするときの CSS / ファイル名)

import { EVENT_KIND } from "../constants/eventKinds";
import { escapeHtml } from "./escape";
import { sortTeacherNames } from "./teacherKana";

// ─── 1. 共通レイアウト ─────────────────────────────────────────────

// 印刷ヘッダのメタ行に出す印刷日 (YYYY年MM月DD日 印刷)。月次・時間割の
// 双方で同形式にしたいので、フォーマットを 1 箇所にまとめる。
// label は画像出力のときだけ「作成」にする (紙ではないので)。
function formatPrintedAt(now, label = "印刷") {
  return `${now.getFullYear()}年${String(now.getMonth() + 1).padStart(2, "0")}月${String(now.getDate()).padStart(2, "0")}日 ${label}`;
}

// 紙面ヘッダの対象日 (E1h: 日付フォーマット統一)。"YYYY-MM-DD" を
// 「YYYY年MM月DD日（曜）」に整形する。月次タイトル・印刷日と同じ和式に
// 揃える。ISO 形式でない入力はそのまま返す (安全側)。
export function formatPrintDate(dateStr, day = "") {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!m) return dateStr || "";
  return `${m[1]}年${m[2]}月${m[3]}日${day ? `（${day}）` : ""}`;
}

// 印刷時の用紙サイズ・余白ルール。
// 月次カレンダーとバイト出勤表 (日付が横に 30 列並ぶ) は横向き、それ以外
// (タイムテーブル・通常ビュー) は縦向き。
export function buildPageRule({ hasMonthView, hasAttendanceSheet = false }) {
  return hasMonthView || hasAttendanceSheet
    ? "@page{size:A4 landscape;margin:8mm}"
    : "@page{size:A4 portrait;margin:12mm 8mm}";
}

// バイト出勤表 (授業時間の集計のタブ、.pt-attendance-sheet) の紙面。画面は
// 横スクロール・先頭列の固定・押しやすい大きさのセルなので、紙では
// スクロールを外して 1 枚の幅に詰める (インラインの style より強くするため !important)
export function attendancePrintCss() {
  return `
      .pt-attendance-scroll{overflow:visible !important}
      .pt-attendance-sheet table{width:100% !important;min-width:0 !important}
      .pt-attendance-sheet th,.pt-attendance-sheet td{position:static !important;min-width:0 !important;padding:2px !important;font-size:10px !important}
      .pt-attendance-sheet th div{font-size:8px !important}
      .pt-attendance-sheet th button{text-decoration:none !important}
      .pt-attendance-sheet td button{min-width:0 !important;min-height:0 !important;padding:0 !important;font-size:11px !important}
      .pt-attendance-sheet tr{break-inside:avoid}
  `;
}

// printStyles 全体を組み立てる。handlePrint から呼ばれ、popup window の
// <style> 内に直接挿入される。
export function buildPrintStyles({ hasTimetableGrid, hasMonthView, hasAttendanceSheet = false }) {
  const pageRule = buildPageRule({ hasMonthView, hasAttendanceSheet });
  const tt = hasTimetableGrid ? timetablePrintCss() : "";
  const month = hasMonthView ? monthPrintCss() : "";
  const attendance = hasAttendanceSheet ? attendancePrintCss() : "";
  return `
    body{font-family:"Hiragino Kaku Gothic Pro","Yu Gothic",sans-serif;padding:16px;font-size:11px}
    .excel-print-page-title{font-size:13px;font-weight:700;margin:0 0 6px;padding:0 0 4px;border-bottom:1px solid #aaa}
    @media print{
      ${pageRule}
      body{padding:0;font-size:10px}
      *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important}
      .no-print{display:none !important}
      ${tt}
      ${attendance}
    }
    ${month}
  `;
}

// ─── 2. 月次カレンダー ─────────────────────────────────────────────

// 月次カレンダー印刷タイトル。docTitle (印刷ジョブ名) と
// 紙面ヘッダ h2 で共通利用する。
export function buildMonthLabel({ teacher, year, month }) {
  const prefix = teacher ? `${teacher}\u3000` : "";
  return `${prefix}${year}年${String(month).padStart(2, "0")}月 月次予定`;
}

// 月次カレンダー印刷ヘッダに出す「現在のフィルタ状態」サマリ。
// デフォルト (テスト期間/特別イベント とも非表示・タグ除外なし) の場合は
// 空文字を返し、印刷時に行ごと省く。
export function describeMonthVisibility(visibility) {
  const shown = [];
  if (visibility?.[EVENT_KIND.EXAM]) shown.push("テスト期間");
  if (visibility?.[EVENT_KIND.SPECIAL]) shown.push("特別イベント");
  // 旧キー examTagFilters は EventVisibilityToggles 側で
  // フォールバック対応されているのでここでも踏襲する。
  const tagFilters = visibility?.tagFilters || visibility?.examTagFilters || {};
  const offTags = Object.keys(tagFilters).filter((k) => tagFilters[k] === false);
  const parts = [];
  if (shown.length > 0) parts.push(`表示: ${shown.join("・")}`);
  if (offTags.length > 0) parts.push(`除外タグ: ${offTags.join(", ")}`);
  return parts.join(" / ");
}

// 月次カレンダー印刷ヘッダ HTML (タイトル + メタ + 凡例) を組み立てる。
// .month-print-root の直前に挿入される。`now` を引数で受けるのは決定的に
// テストするため。stampLabel はメタ行の日付の後ろの語 (画像出力は「作成」)。
export function buildMonthHeaderHtml({
  teacher,
  year,
  month,
  visibility,
  now = new Date(),
  stampLabel = "印刷",
}) {
  const monthLabel = buildMonthLabel({ teacher, year, month });
  const printedAt = formatPrintedAt(now, stampLabel);
  const filterDesc = describeMonthVisibility(visibility);
  const meta = filterDesc
    ? `<div class="month-print-meta"><span>${escapeHtml(printedAt)}</span><span>${escapeHtml(filterDesc)}</span></div>`
    : `<div class="month-print-meta"><span>${escapeHtml(printedAt)}</span></div>`;
  // カードのバッジと同じ文字。休 (コマ休講) と 合+ (合同で他クラスを受ける側)、
  // 仮 (講習時間割作成で仮確定にした講習) も紙面に出るので凡例に載せる
  const legend = `<div class="month-print-legend"><span><b>代</b>代行</span><span><b>合</b>合同</span><span><b>合+</b>合同で他クラスも担当</span><span><b>振</b>振替</span><span><b>移</b>時間変更</span><span><b>休</b>コマ休講</span><span><b>特訓</b>テスト直前特訓</span><span><b>追</b>追加授業</span><span><b>講</b>講習</span><span><b>仮</b>仮確定の講習 (変わることがあります)</span><span><b>外</b>講習期間の外部授業</span><span><b>他</b>他校舎の授業</span></div>`;
  return `<div class="month-print-header"><h2 class="month-print-page-title">${escapeHtml(monthLabel)}</h2>${meta}${legend}</div>`;
}

// 月次の紙面ヘッダ (タイトル・メタ・凡例) の CSS。印刷・画像出力で共通。
function monthHeaderCss() {
  return `
    .month-print-header{margin:0 0 6px}
    .month-print-page-title{font-size:13pt;font-weight:700;margin:0 0 3px;padding:0 0 3px;border-bottom:1px solid #444}
    .month-print-meta{font-size:9pt;color:#555;display:flex;gap:12px;flex-wrap:wrap;margin:0 0 3px}
    .month-print-legend{font-size:8pt;color:#555;display:flex;gap:10px;flex-wrap:wrap}
    .month-print-legend>span{white-space:nowrap}
    .month-print-legend b{background:#444;color:#fff;font-weight:700;padding:0 4px;border-radius:2px;margin-right:3px}
  `;
}

// 月次の紙面の見た目 (罫線を明示・コマカードは折り返し可・操作 UI 風表現を
// 解除)。印刷では @media print の中に入れ、画像出力 (buildMonthImageStyles)
// では素のまま当てる。**紙面と画像の見た目を揃えるため、片方だけに規則を
// 足さないこと。**
function monthPaperCss() {
  return `
      .month-print-root{margin-top:0 !important}
      .month-print-band{
        margin:0 0 4px !important;
        break-inside:avoid;
        page-break-inside:avoid;
      }
      .month-print-grid{
        gap:0 !important;
        background:#fff !important;
        border:1px solid #888 !important;
        border-radius:0 !important;
      }
      .month-print-grid > *{
        border:1px solid #bbb !important;
        box-sizing:border-box;
      }
      .month-print-cell{
        break-inside:avoid;
        page-break-inside:avoid;
      }
      .month-print-card{
        white-space:normal !important;
        overflow:visible !important;
        line-height:1.3 !important;
        cursor:default !important;
        opacity:1 !important;
      }
      .day-number-link button{text-decoration:none !important}
      .month-print-footnote{break-before:avoid;page-break-before:avoid}
  `;
}

// 月次カレンダー印刷専用 CSS。各日セルがページ境界で割れないよう抑制する
// (break-inside は monthPaperCss)。一括印刷時の .batch-print-page (講師ごとの
// 1 枚) は最後を除き改ページする。
function monthPrintCss() {
  return `
    ${monthHeaderCss()}
    @media print{
      ${monthPaperCss()}
      .batch-print-page{
        page-break-after:always;
        break-after:page;
      }
      .batch-print-page:last-child{
        page-break-after:auto;
        break-after:auto;
      }
    }
  `;
}

// ─── 3. タイムテーブル ─────────────────────────────────────────────

// タイムテーブル印刷ヘッダ HTML (セクション名 + 日付 + メタ) を組み立てる。
// MS/HS の各ページ先頭に挿入される。h2 + メタ行を .excel-print-header の
// 1 要素に包むのは、差し込み先のカラムが flex column (gap 12) で、ばらの
// 2 要素だと gap が 2 回入って間延びするため。section は "中学" / "高校" を期待し、
// 未指定なら「時間割」のみを出す。selected が指定されている場合は副題に
// 講師名を併記する。`now` を引数で受けるのは決定的にテストするため。
//
// day ("月".."土") は全曜日まとめ印刷で使う。日付が判っている場合 (dateText
// が「YYYY年MM月DD日（月）」の形で曜日を含む) は冗長なので出さず、日付を
// 持たないビュー (コースマスター管理・授業管理の時間割タブ) でどの曜日の
// 紙面かを示すためだけに使う。
export function buildTimetableHeaderHtml({
  section,
  dateText,
  selected,
  day,
  now = new Date(),
}) {
  const titleParts = [];
  if (section) titleParts.push(`${section}の時間割`);
  else titleParts.push("時間割");
  if (dateText) titleParts.push(dateText);
  else if (day) titleParts.push(`${day}曜日`);
  const title = titleParts.join(" — ");
  const printedAt = formatPrintedAt(now);
  const metaParts = [`<span>${escapeHtml(printedAt)}</span>`];
  if (selected) metaParts.push(`<span>担当: ${escapeHtml(selected)}</span>`);
  return `<div class="excel-print-header"><h2 class="excel-print-page-title">${escapeHtml(title)}</h2><div class="excel-print-meta">${metaParts.join("")}</div></div>`;
}

// 中学 (.excel-print-col-ms) / 高校 (.excel-print-col-hs) の各カラムの
// 「中」の先頭にセクションヘッダを差し込む。単日印刷 (usePrintJobs の
// handlePrint) と全曜日まとめ印刷 (ExcelGridView) の双方が使う。
//
// カラムの「直前」ではなく「中」に入れるのは、カラムに break-inside: avoid
// が付いているため。前に置くとカラムだけが次ページへ送られたときに見出しが
// 前ページの末尾に取り残される (2026-09-15: ダッシュボードの印刷で
// 「中学の時間割 — 日付」だけが 1 ページ目に残り、表が 2 ページ目に出た)。
// 中に入れれば見出しと表は必ず同じページに載る。
//
// 置換は各クラス最初の 1 つだけ (単日 = 1 ページぶん、全曜日 = 曜日ブロック
// 単位で呼ぶため)。置換文字列ではなく関数を渡すのは、講師名などに "$&" が
// 含まれても壊れないようにするため。
export function injectTimetableHeaders(
  bodyHtml,
  { dateText = "", selected = "", day = "", now = new Date() } = {}
) {
  const header = (section) =>
    buildTimetableHeaderHtml({ section, dateText, selected, day, now });
  let out = bodyHtml;
  out = out.replace(
    /<div[^>]*class="[^"]*\bexcel-print-col-ms\b[^"]*"[^>]*>/,
    (m) => `${m}${header("中学")}`
  );
  out = out.replace(
    /<div[^>]*class="[^"]*\bexcel-print-col-hs\b[^"]*"[^>]*>/,
    (m) => `${m}${header("高校")}`
  );
  return out;
}

// 全曜日まとめ印刷の <body> HTML。曜日ブロックを <section.excel-print-day>
// で包み、CSS の break-before で曜日ごとに改ページする (ブロック内は従来
// どおり中学 → 改ページ → 高校)。blocks は { html } の配列。
export function buildAllDaysBodyHtml({ blocks }) {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  return blocks
    .map(({ html = "" }) => `<section class="excel-print-day">${html}</section>`)
    .join("");
}

// 全曜日まとめ印刷のジョブ名 (popup の document.title)。
export function buildAllDaysDocTitle({ days }) {
  const list = (days || []).join("・");
  return list ? `時間割 全曜日 (${list})` : "時間割 全曜日";
}

// タイムテーブル (中学/高校 2 段) 印刷専用 CSS。中高間で改ページ。
// excel-print-meta はセクション別ヘッダのサブ行 (印刷日 / 講師名) を整える。
// excel-print-header はカラム (flex column) の先頭に入る見出しの束で、
// 表との間隔はカラムの gap に任せる (下マージンは持たせない)。
// .excel-print-day は全曜日まとめ印刷の曜日ブロック (単日印刷では現れない)。
function timetablePrintCss() {
  return `
    .excel-print-header{margin:0}
    .excel-print-meta{font-size:9pt;color:#555;display:flex;gap:12px;flex-wrap:wrap;margin:0}
    .excel-print-meta>span{white-space:nowrap}
    .excel-grid-sections{display:block !important;grid-template-columns:none !important}
    .excel-print-col-ms{break-after:page;page-break-after:always}
    .excel-print-col-ms,.excel-print-col-hs{break-inside:avoid;page-break-inside:avoid}
    .excel-print-day{break-before:page;page-break-before:always}
    .excel-print-day:first-child{break-before:auto;page-break-before:auto}
  `;
}

// ─── 4. 一括印刷 ───────────────────────────────────────────────────

// 一括印刷ダイアログ用に、バイト (partTimeStaff) を教科ごとにグループ化する。
// 各 staff の subjectIds から教科名を引き、所属する教科すべてに重複登録する。
// subjectIds 未指定の staff は「未分類」グループに入れる。グループ間は
// subjects の登場順、グループ内の staff はよみ順 (`teacherKana` =
// 名前 → よみのマップ。CLAUDE.md「講師の並び順は『よみ』だけが頼り」。
// よみ未設定の人は末尾) で並べる。該当者ゼロのグループは結果から省く。
//
// 教科グループは Map で id→{name,staff} を保持し、未分類は専用シンボル
// キーで持つことで「未分類」という名前の subject が存在しても衝突しない。
const UNASSIGNED_KEY = Symbol("UNASSIGNED");
export function groupStaffBySubject({ partTimeStaff = [], subjects = [], teacherKana = {} }) {
  const subjectIdToName = new Map(subjects.map((s) => [s.id, s.name]));
  const groups = new Map();
  for (const s of subjects) {
    groups.set(s.id, { subjectName: s.name, staff: [] });
  }
  groups.set(UNASSIGNED_KEY, { subjectName: "未分類", staff: [] });
  for (const p of partTimeStaff) {
    if (!p?.name) continue;
    const ids = Array.isArray(p.subjectIds) ? p.subjectIds : [];
    if (ids.length === 0) {
      groups.get(UNASSIGNED_KEY).staff.push(p.name);
      continue;
    }
    let assigned = false;
    for (const id of ids) {
      if (!subjectIdToName.has(id)) continue;
      const g = groups.get(id);
      if (g) {
        g.staff.push(p.name);
        assigned = true;
      }
    }
    // subjectIds は持っているが対応する教科が無い場合も「未分類」に逃がす
    if (!assigned) groups.get(UNASSIGNED_KEY).staff.push(p.name);
  }
  return Array.from(groups.values())
    .map((g) => ({
      ...g,
      staff: sortTeacherNames(g.staff, teacherKana),
    }))
    .filter((g) => g.staff.length > 0);
}

// 一括印刷ダイアログの「対象月」候補。基準月 (現在表示中の月) の前 before
// か月〜後 after か月を年跨ぎ込みで列挙する。既定の前 1・後 4 は、夏期講習の
// 7-8 月連続印刷や冬期の 12-1 月 (年跨ぎ) をカバーする窓。
// key は "YYYY-MM" (選択状態の Set キー)、label は表示用。
export function buildBatchMonthOptions({ year, month, before = 1, after = 4 }) {
  if (!Number.isFinite(year) || !Number.isFinite(month)) return [];
  const options = [];
  for (let off = -before; off <= after; off++) {
    const d = new Date(year, month - 1 + off, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    options.push({
      year: y,
      month: m,
      key: `${y}-${String(m).padStart(2, "0")}`,
      label: `${y}年${m}月`,
    });
  }
  return options;
}

// 一括印刷ジョブ名 (popup の document.title)。months は {year, month} の
// 配列で、複数月選択時は「・」で連結する。
export function buildBatchDocTitle({ nameCount, months }) {
  const monthsLabel = (months || [])
    .map((m) => `${m.year}年${String(m.month).padStart(2, "0")}月`)
    .join("・");
  return `月次予定 一括印刷 (${nameCount}名・${monthsLabel})`;
}

// 一括印刷の <body> HTML。各 slide を <section.batch-print-page> で
// 包み、CSS の page-break-after で講師 1 人 (×月) ずつ別ページに分ける。
// slide は { headerHtml, monthRootHtml } の形。
export function buildBatchPrintBodyHtml({ slides }) {
  if (!Array.isArray(slides) || slides.length === 0) return "";
  return slides
    .map(
      ({ headerHtml = "", monthRootHtml = "" }) =>
        `<section class="batch-print-page">${headerHtml}${monthRootHtml}</section>`
    )
    .join("");
}

// ─── 5. 画像出力 (まとめて印刷ダイアログの 🖼 画像にする) ─────────────

// 画像 1 枚の幅 (CSS px)。A4 横の紙面幅 (297mm - 8mm×2 ≒ 1062px) に余白を
// 足した値。端末の画面幅に関係なく、毎回この幅で描く (iPad の縦向きでも
// 紙面と同じ並びの画像になる)。実際の画素数は utils/htmlImage の倍率 (既定 2)
// を掛けたもの。
export const MONTH_IMAGE_WIDTH = 1120;

// 画像出力用の CSS。紙面 (印刷) と同じ規則 (monthHeaderCss / monthPaperCss) を
// @media print に入れずに当てる。画面専用の CSS (appShell.css の .month-past
// で過ぎた日を薄くする等) は画像の文書に読み込まれないので写らない。
// .month-image-sheet は画像 1 枚の外枠 (utils/htmlImage.renderHtmlToPng)。
export function buildMonthImageStyles({ width = MONTH_IMAGE_WIDTH } = {}) {
  return `
    .month-image-sheet{width:${width}px;padding:16px;box-sizing:border-box;background:#fff;color:#222;font-family:"Hiragino Kaku Gothic Pro","Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif;font-size:11px}
    .month-image-sheet .no-print{display:none !important}
    ${monthHeaderCss()}
    ${monthPaperCss()}
  `;
}

// 保存・共有するときのファイル名 (例: 奥村_2026年10月_月次予定.png)。
// 講師名にファイル名で使えない文字 (制御文字を含む) が混ざっていたら _ に置き換える。
export function buildMonthImageFileName({ teacher, year, month }) {
  const safe = Array.from(String(teacher || ""))
    .map((ch) => (/[\\/:*?"<>|]/.test(ch) || ch.charCodeAt(0) < 0x20 ? "_" : ch))
    .join("")
    .trim();
  return `${safe || "講師"}_${year}年${String(month).padStart(2, "0")}月_月次予定.png`;
}
