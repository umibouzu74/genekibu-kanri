// ─── テキスト進度表 (中学) の Excel 出力 ─────────────────────────────
// 手で作っていた「26_テキスト進度表.xlsx」の「1-3」シートと同じ様式で書き出す:
//   - 月のまとまり = [月 (縦書き・全行結合)][日][曜日][中2 本科 S・AB・C・確テ][附中]
//     [中1 本科 S・AB・確テ][附中][プレップ]。見出しは 3 行 (学年 / コース / クラス)
//   - 1 月｜2 月 を左右に (間に 1 列)、3 月はその下 (手動の改ページ)
//   - 1 日 3 行 (授業が 4 つ以上の日だけ増やす)。合同・文字はセルを結合
//   - 日曜・塾全体の休講日は灰色 (BFBFBF)。文字の大きさは授業 9pt、行事・特訓 12pt、
//     注記・振替の案内は赤字 9pt
//   - 曜日別の時間割 (凡例) は右側の印刷範囲の外 (見本どおり)
//   - B4 縦。手動の改ページを効かせるので fitToPage は使わず倍率を見積もる
//     (Excel は fitToPage を有効にすると手動改ページを無視する。通常時間割作成の
//     「全曜日」シートと同じ考え方)
// 中身は buildTextProgress の結果をそのまま写す (計算をここで書き起こさない)。
// このモジュールはボタンを押したときに dynamic import する (exceljs を本体に持ち込まない)。
import ExcelJS from "exceljs";

const FONT = "ＭＳ Ｐゴシック";
const GRAY = "FFBFBFBF";
const LEGEND_FILL = "FFFFCC99";
const RED = "FFFF0000";
const COL_WIDTH = 4.5;
const ROW_HEIGHT = 11.25; // pt
const BLOCK_GAP = 1; // 月と月の間の列
const LEGEND_GAP = 3; // 表と凡例の間の列
const LEFT_COLS = 3; // 月・日・曜日
// B4 縦 (257 × 364 mm) と余白 (インチ。見本と同じ)
const PAPER = { widthMm: 257, heightMm: 364 };
const MARGINS = { left: 0.41, right: 0.34, top: 0.48, bottom: 0.19, header: 0.2, footer: 0.19 };
// ＭＳ Ｐゴシック 11pt の列幅 1 文字 ≒ 6px、余白 5px (96dpi)
const colWidthMm = (w) => ((w * 6 + 5) / 96) * 25.4;
const rowHeightMm = (pt) => (pt / 72) * 25.4;

const thin = { style: "thin" };
const medium = { style: "medium" };
const double = { style: "double" };

const fullWidth = (s) => String(s).replace(/[0-9A-Za-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

function sheetNameOf(tp) {
  const ms = tp.months || [];
  if (ms.length === 0) return "進度表";
  return ms.length === 1 ? `${ms[0].month}` : `${ms[0].month}-${ms[ms.length - 1].month}`;
}

/** 月を 2 つずつ (1 枚に 1 月｜2 月) */
export function pagesOf(months) {
  const out = [];
  for (let i = 0; i < months.length; i += 2) out.push(months.slice(i, i + 2));
  return out;
}

// 列の左の罫線: 学年 (本科) とプレップの始まり = 二重線、附中の始まり = 太線
function leftBorderOf(groups, c) {
  const g = groups.find((x) => x.c0 === c);
  if (!g) return thin;
  return g.kind === "fuzoku" ? medium : double;
}

function setCell(ws, r, c, value, style = {}) {
  const cell = ws.getCell(r, c);
  if (value != null) cell.value = value;
  cell.font = { name: FONT, size: style.size || 11, ...(style.color ? { color: { argb: style.color } } : {}), ...(style.bold ? { bold: true } : {}) };
  cell.alignment = {
    horizontal: style.horizontal || "center",
    vertical: "middle",
    ...(style.wrap ? { wrapText: true } : {}),
    ...(style.shrink ? { shrinkToFit: true } : {}),
    ...(style.rotate ? { textRotation: "vertical" } : {}),
  };
  if (style.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: style.fill } };
  if (style.border) cell.border = style.border;
  return cell;
}

function merge(ws, r0, c0, r1, c1) {
  if (r0 === r1 && c0 === c1) return;
  ws.mergeCells(r0, c0, r1, c1);
}

// 結合したまとまりの各マスに罫線を引く (結合しても外周は各マスの罫線で描かれる)
function boxBorders(ws, r0, c0, r1, c1, { left, right, top, bottom }) {
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = ws.getCell(r, c);
      const b = { ...(cell.border || {}) };
      if (c === c0 && left) b.left = left;
      if (c === c1 && right) b.right = right;
      if (r === r0 && top) b.top = top;
      if (r === r1 && bottom) b.bottom = bottom;
      cell.border = b;
    }
  }
}

function itemStyle(item) {
  switch (item.kind) {
    case "note":
      return { size: 9, color: RED, horizontal: "left", wrap: true };
    case "big":
      return { size: 12, wrap: true };
    case "label":
      return { size: 12, shrink: true };
    default:
      return { size: 9 };
  }
}

function itemValue(item) {
  if (item.kind === "big" && item.notes?.length > 0) {
    return {
      richText: [
        { text: item.text, font: { name: FONT, size: 12 } },
        ...item.notes.map((n) => ({ text: `\n${n}`, font: { name: FONT, size: 9, color: { argb: RED } } })),
      ],
    };
  }
  return item.text || null;
}

function writeMonth(ws, tp, month, top, left) {
  const { groups, columns } = tp;
  const dataC0 = left + LEFT_COLS;
  const lastC = dataC0 + columns.length - 1;
  const prep = groups.find((g) => g.kind === "prep");

  // ── 見出し ──
  const headLabels = ["学　年", "コ　ー　ス", "ク　ラ　ス"];
  headLabels.forEach((t, i) => {
    setCell(ws, top + i, left, t);
    merge(ws, top + i, left, top + i, left + 2);
    boxBorders(ws, top + i, left, top + i, left + 2, { left: thin, right: double, top: thin, bottom: thin });
  });
  // 学年
  const gradeRuns = [];
  for (const g of groups) {
    if (g.kind === "prep") continue;
    const last = gradeRuns[gradeRuns.length - 1];
    if (last && last.grade === g.grade) last.c1 = g.c1;
    else gradeRuns.push({ grade: g.grade, c0: g.c0, c1: g.c1 });
  }
  for (const run of gradeRuns) {
    setCell(ws, top, dataC0 + run.c0, fullWidth(run.grade).replace(/^中/, "中　"));
    merge(ws, top, dataC0 + run.c0, top, dataC0 + run.c1);
    boxBorders(ws, top, dataC0 + run.c0, top, dataC0 + run.c1, { left: double, top: thin, bottom: thin });
  }
  if (prep) {
    setCell(ws, top, dataC0 + prep.c0, "プレップ", { size: 8, shrink: true });
    merge(ws, top, dataC0 + prep.c0, top + 2, dataC0 + prep.c0);
    boxBorders(ws, top, dataC0 + prep.c0, top + 2, dataC0 + prep.c0, { left: double, right: thin, top: thin, bottom: thin });
  }
  // コース・クラス
  for (const g of groups) {
    if (g.kind === "prep") continue;
    setCell(ws, top + 1, dataC0 + g.c0, g.kind === "fuzoku" ? "附中" : "本科");
    merge(ws, top + 1, dataC0 + g.c0, top + 1, dataC0 + g.c1);
    boxBorders(ws, top + 1, dataC0 + g.c0, top + 1, dataC0 + g.c1, { left: leftBorderOf(groups, g.c0), top: thin, bottom: thin });
    for (let c = g.c0; c <= g.c1; c++) {
      setCell(ws, top + 2, dataC0 + c, columns[c].label || null, {
        border: { left: leftBorderOf(groups, c), top: thin, bottom: thin },
      });
    }
  }

  // ── 日 ──
  let r = top + 3;
  const firstDayRow = r;
  const totalRows = month.days.reduce((n, d) => n + d.rows, 0);
  const spaces = "　".repeat(Math.max(2, Math.round(totalRows / 3.9)));
  setCell(ws, firstDayRow, left, `${fullWidth(month.month)}${spaces}月`, { rotate: true });
  merge(ws, firstDayRow, left, firstDayRow + totalRows - 1, left);
  boxBorders(ws, firstDayRow, left, firstDayRow + totalRows - 1, left, { left: thin, right: thin, top: thin, bottom: thin });

  for (const day of month.days) {
    const r1 = r + day.rows - 1;
    const fill = day.gray ? GRAY : undefined;
    setCell(ws, r, left + 1, day.day, { fill });
    merge(ws, r, left + 1, r1, left + 1);
    boxBorders(ws, r, left + 1, r1, left + 1, { left: thin, right: thin, top: thin, bottom: thin });
    setCell(ws, r, left + 2, day.weekday, { fill });
    merge(ws, r, left + 2, r1, left + 2);
    boxBorders(ws, r, left + 2, r1, left + 2, { left: thin, right: double, top: thin, bottom: thin });
    // 空のマス (罫線・灰色)
    for (let rr = r; rr <= r1; rr++) {
      for (let c = 0; c < columns.length; c++) {
        const cell = setCell(ws, rr, dataC0 + c, null, { size: 9, fill });
        cell.border = {
          left: leftBorderOf(groups, c),
          ...(rr === r ? { top: thin } : {}),
          ...(rr === r1 ? { bottom: thin } : {}),
          ...(c === columns.length - 1 ? { right: thin } : {}),
        };
      }
    }
    // 中身 (重なりは先に置いた方を残す。画面と同じ)
    const taken = new Set();
    for (const it of day.items) {
      const cells = [];
      for (let rr = it.r0; rr <= it.r1; rr++) for (let c = it.c0; c <= it.c1; c++) cells.push(`${rr}|${c}`);
      if (cells.some((k) => taken.has(k))) continue;
      cells.forEach((k) => taken.add(k));
      const value = itemValue(it);
      if (value == null && it.kind === "test") continue; // 確テの「なし」は空欄
      setCell(ws, r + it.r0, dataC0 + it.c0, value, { ...itemStyle(it), fill });
      merge(ws, r + it.r0, dataC0 + it.c0, r + it.r1, dataC0 + it.c1);
    }
    r = r1 + 1;
  }
  // 右端の太い枠
  boxBorders(ws, top, left, r - 1, lastC, { right: thin, bottom: thin });

  // 入らなかった文字 (月の下)
  let fr = r;
  for (const f of month.footnotes || []) {
    const md = `${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8, 10))}`;
    setCell(ws, fr, left, `※ ${md} ${f.text}`, { size: 9, color: RED, horizontal: "left" });
    merge(ws, fr, left, fr, lastC);
    fr += 1;
  }
  return { bottom: fr - 1, right: lastC };
}

function writeLegend(ws, tp, top, left) {
  const legend = tp.legend || [];
  if (legend.length === 0) return;
  const width = Math.max(1, ...tp.groups.filter((g) => g.kind === "main").map((g) => g.classes.length));
  let r = top;
  for (const e of legend) {
    setCell(ws, r, left + 1, e.grade, { horizontal: "left" });
    r += 1;
    const mid = r + Math.floor((e.rows.length - 1) / 2);
    setCell(ws, mid, left, e.weekday);
    e.rows.forEach((cells, i) => {
      const rr = r + i;
      for (let c = 0; c < width; c++) {
        const cell = cells.find((x) => x.c0 === c);
        if (cells.some((x) => x.c0 < c && x.c1 >= c)) continue;
        if (!cell) continue;
        setCell(ws, rr, left + 1 + c, cell.text, {
          size: 9,
          fill: cell.text.length > 1 ? LEGEND_FILL : undefined,
        });
        merge(ws, rr, left + 1 + cell.c0, rr, left + 1 + cell.c1);
        boxBorders(ws, rr, left + 1 + cell.c0, rr, left + 1 + cell.c1, {
          left: cell.c0 === 0 ? double : thin,
          right: thin,
          top: thin,
          bottom: thin,
        });
      }
    });
    r += e.rows.length + 1;
  }
}

// 1 枚に収まる倍率 (手動の改ページを効かせるので fitToPage にしない)
export function estimatePrintScale(widthCols, heightRows) {
  const availW = PAPER.widthMm - (MARGINS.left + MARGINS.right) * 25.4;
  const availH = PAPER.heightMm - (MARGINS.top + MARGINS.bottom) * 25.4 - 6; // ヘッダの分
  const w = widthCols * colWidthMm(COL_WIDTH);
  const h = heightRows * rowHeightMm(ROW_HEIGHT);
  const s = Math.floor(Math.min(availW / w, availH / h) * 100);
  return Math.max(10, Math.min(100, s));
}

/**
 * @param {ReturnType<typeof import("./textProgress").buildTextProgress>} tp
 * @param {{title?: string}} [opts]
 */
export function buildTextProgressWorkbook(tp, { title = "テキスト進度表" } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "genyakubu-manager";
  const ws = wb.addWorksheet(sheetNameOf(tp), {
    views: [{ zoomScale: 85 }],
  });
  const blockWidth = LEFT_COLS + (tp.columns?.length || 0);
  const pages = pagesOf(tp.months || []);
  const pageWidth = blockWidth * 2 + BLOCK_GAP;
  let top = 1;
  let maxHeight = 0;
  const breaks = [];
  for (const page of pages) {
    let bottom = top;
    page.forEach((month, i) => {
      const left = 1 + i * (blockWidth + BLOCK_GAP);
      const res = writeMonth(ws, tp, month, top, left);
      bottom = Math.max(bottom, res.bottom);
    });
    writeLegend(ws, tp, top + 6, 1 + pageWidth + LEGEND_GAP);
    maxHeight = Math.max(maxHeight, bottom - top + 1);
    breaks.push(bottom);
    top = bottom + 1;
  }
  const lastRow = Math.max(1, top - 1);
  for (let c = 1; c <= pageWidth + LEGEND_GAP + 1 + 6; c++) ws.getColumn(c).width = COL_WIDTH;
  for (let r = 1; r <= lastRow; r++) ws.getRow(r).height = ROW_HEIGHT;
  for (const b of breaks.slice(0, -1)) ws.getRow(b).addPageBreak();
  const lastCol = ws.getColumn(pageWidth).letter;
  ws.pageSetup = {
    paperSize: 12, // B4
    orientation: "portrait",
    scale: estimatePrintScale(pageWidth, maxHeight || 1),
    fitToPage: false,
    margins: MARGINS,
    // exceljs は列の前にだけ "$" を足すので、行の "$" はここで付ける ($A$1:$AA$192。
    // "$A1" のような相対の行は Excel では選んでいるセルからの位置になってしまう)
    printArea: `A$1:${lastCol}$${lastRow}`,
  };
  ws.headerFooter = { oddHeader: `&C${title}` };
  return wb;
}

/** ブラウザでダウンロードする (ファイル名「テキスト進度表_中学_３学期.xlsx」) */
export async function downloadTextProgressExcel(tp, { title } = {}) {
  const wb = buildTextProgressWorkbook(tp, { title });
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const termLabel = String(tp.term?.name || "").replace(/[\\/:*?"<>|]/g, "").trim();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `テキスト進度表_中学${termLabel ? `_${termLabel}` : ""}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
