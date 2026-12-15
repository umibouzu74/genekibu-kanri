// テキスト進度表の照合用 (テスト専用。アプリからは import しない)。
// 手入力のテキスト進度表 (Excel) のシートと buildTextProgress の結果を、
// 「日付 × 列 (中2:S など) × 行 (1 日の 1〜3 行目)」のマスごとに比べる。
//
// シートの読み方は見出しの文字で決める (列の位置を決め打ちしない):
//   - 「学 年」(間は全角の空白) のセルが表の左上。その行から 3 行が見出し (学年 / コース / クラス)、
//     左から 3 列が 月・日・曜日
//   - 学年の見出しが「中２」「中１」の列だけを読む (中3・内申は対象外)。コースが
//     「附中」なら附中の列、「本科」ならクラス名 (Ｓ・Ａ･Ｂ・Ｃ・確テ)
//   - 「プレップ」は中1・中2 の列のすぐ右にあるものだけ (中3 のプレップは読まない)
//   - 日の行は「日」の列の結合 (B4:B6 = 3 行) で決める
// 見本の「9-12」(1 枚の縦長の表) と、この画面の Excel 出力 (1 月｜2 月 を左右に)
// のどちらも読める。
import { circledNumber } from "./textProgress";

const norm = (v) => {
  if (v == null) return "";
  if (typeof v === "object" && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
  if (typeof v === "object" && v.result != null) return String(v.result);
  return String(v);
};
// 比べるための形 (空白・改行を除く。丸数字は NFKC で数字になるので NFKC はしない)
export const squash = (v) => norm(v).replace(/[\s\u3000]/g, "");
const headText = (v) => norm(v).normalize("NFKC").replace(/[\s･・]/g, "");

const CIRCLED = new Map(Array.from({ length: 50 }, (_, i) => [circledNumber(i + 1), i + 1]));
const LESSON_RE = /^([英数国理社])(.)$/;
/** 「英⑦」→ {subject: "英", n: 7}。それ以外は null */
export function parseLessonText(text) {
  const m = squash(text).match(LESSON_RE);
  if (!m || !CIRCLED.has(m[2])) return null;
  return { subject: m[1], n: CIRCLED.get(m[2]) };
}

function mergeBottoms(ws) {
  const out = new Map(); // "B4" → 下の行
  for (const range of ws.model?.merges || []) {
    const [a, b] = String(range).split(":");
    if (!a || !b) continue;
    const top = ws.getCell(a);
    const bottom = ws.getCell(b);
    out.set(`${top.row}|${top.col}`, bottom.row);
  }
  return out;
}

function columnKeys(ws, r, c) {
  const out = [];
  let prevGrade = null;
  for (let cc = c + 3; cc <= ws.columnCount; cc++) {
    const grade = headText(ws.getCell(r, cc).value);
    const course = headText(ws.getCell(r + 1, cc).value);
    const label = headText(ws.getCell(r + 2, cc).value);
    if (!grade && !course && !label) break;
    if (grade === "学年") break;
    let key = null;
    const gm = grade.match(/^中([123])$/);
    if (gm) {
      const g = `中${gm[1]}`;
      if (g !== "中3") {
        if (course.includes("附中")) key = `${g}:fz`;
        else if (course.includes("本科")) key = label === "確テ" ? `${g}:test` : label ? `${g}:${label}` : null;
      }
      prevGrade = g;
    } else if (grade.includes("プレップ")) {
      if (prevGrade === "中1" || prevGrade === "中2") key = "prep";
      prevGrade = null;
    } else {
      prevGrade = null;
    }
    if (key) out.push({ col: cc, key });
  }
  return out;
}

/**
 * シートを読む。
 * @param {import("exceljs").Worksheet} ws
 * @param {{termStart: string}} opts 学期の開始日 (年を決める)
 * @returns {{cells: Map<string, string>, dates: Set<string>, keys: Set<string>, spans: Map<string, number>}}
 *   cells のキーは `${日付}|${列}|${行}`
 */
export function readProgressSheet(ws, { termStart }) {
  const startYear = Number(termStart.slice(0, 4));
  const startMonth = Number(termStart.slice(5, 7));
  const yearOf = (month) => (month < startMonth && startMonth - month > 6 ? startYear + 1 : startYear);
  const bottoms = mergeBottoms(ws);
  const cells = new Map();
  const dates = new Set();
  const keys = new Set();
  const spans = new Map();
  for (let r = 1; r <= ws.rowCount; r++) {
    for (let c = 1; c <= ws.columnCount; c++) {
      const cell = ws.getCell(r, c);
      if (headText(cell.value) !== "学年" || (cell.isMerged && cell.master.address !== cell.address)) continue;
      const cols = columnKeys(ws, r, c);
      cols.forEach((x) => keys.add(x.key));
      let rr = r + 3;
      while (rr <= ws.rowCount) {
        if (headText(ws.getCell(rr, c).value) === "学年") break;
        const dayCell = ws.getCell(rr, c + 1);
        const day = typeof dayCell.value === "number" ? dayCell.value : Number(headText(dayCell.value));
        if (!Number.isInteger(day) || day < 1 || day > 31 || (dayCell.isMerged && dayCell.master.address !== dayCell.address)) {
          rr += 1;
          continue;
        }
        const mm = headText(ws.getCell(rr, c).value).match(/^(\d+)月$/);
        if (!mm) {
          rr += 1;
          continue;
        }
        const month = Number(mm[1]);
        const date = `${yearOf(month)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const bottom = bottoms.get(`${rr}|${c + 1}`) || rr;
        const span = bottom - rr + 1;
        dates.add(date);
        spans.set(date, span);
        for (const { col, key } of cols) {
          for (let k = 0; k < span; k++) {
            const cell = ws.getCell(rr + k, col);
            const text = squash(cell.value);
            if (!text) continue;
            // 1 行だけの結合の授業でない文字は最初の列にだけ (progressCells と同じ決まり)
            const master = cell.isMerged ? cell.master : null;
            if (
              master &&
              master.address !== cell.address &&
              (bottoms.get(`${master.row}|${master.col}`) || master.row) === master.row &&
              !parseLessonText(text)
            ) {
              continue;
            }
            cells.set(`${date}|${key}|${k}`, text);
          }
        }
        rr = bottom + 1;
      }
    }
  }
  return { cells, dates, keys, spans };
}

/**
 * buildTextProgress の結果を同じ形のマスに (行事の下の注記は数えない)。
 * 1 行だけの授業でない文字 (振替の案内・注記) は最初の列にだけ置く。見本は
 * 結合せずに 1 つのマスへ書いて右へはみ出させ、アプリは空いた列を結合するため
 * (readProgressSheet も同じ決まりで読む)
 */
export function progressCells(tp) {
  const cells = new Map();
  const dates = new Set();
  const spans = new Map();
  for (const m of tp.months || []) {
    for (const d of m.days) {
      dates.add(d.date);
      spans.set(d.date, d.rows);
      for (const it of d.items) {
        const text = squash(it.text);
        if (!text) continue;
        const c1 = it.r0 === it.r1 && !parseLessonText(text) ? it.c0 : it.c1;
        for (let r = it.r0; r <= it.r1; r++) {
          for (let c = it.c0; c <= c1; c++) cells.set(`${d.date}|${tp.columns[c].key}|${r}`, text);
        }
      }
    }
  }
  return { cells, dates, keys: new Set((tp.columns || []).map((c) => c.key)), spans };
}

/**
 * 2 つのマスの集まりを比べる (どちらにもある日付・列だけ)。
 * @returns {{date: string, key: string, row: number, sheet: string, ours: string, kind: string, delta?: number}[]}
 *   kind: number (同じ教科で回数が違う) / subject (教科が違う) / missing (見本にだけある) /
 *         extra (こちらにだけある) / text (それ以外の文字の違い)
 */
export function compareProgressCells(sheet, ours, { dates: onlyDates, keys: onlyKeys } = {}) {
  const dates = [...sheet.dates].filter((d) => ours.dates.has(d) && (!onlyDates || onlyDates(d))).sort();
  const keys = [...sheet.keys].filter((k) => ours.keys.has(k) && (!onlyKeys || onlyKeys(k)));
  const diffs = [];
  let compared = 0;
  for (const date of dates) {
    const rows = Math.max(sheet.spans.get(date) || 0, ours.spans.get(date) || 0);
    for (const key of keys) {
      for (let row = 0; row < rows; row++) {
        const id = `${date}|${key}|${row}`;
        const a = sheet.cells.get(id) || "";
        const b = ours.cells.get(id) || "";
        compared += 1;
        if (a === b) continue;
        const pa = parseLessonText(a);
        const pb = parseLessonText(b);
        let kind = "text";
        let delta;
        if (pa && pb && pa.subject === pb.subject) {
          kind = "number";
          delta = pb.n - pa.n;
        } else if (pa && pb) kind = "subject";
        else if (a && !b) kind = "missing";
        else if (!a && b) kind = "extra";
        diffs.push({ date, key, row, sheet: a, ours: b, kind, ...(delta != null ? { delta } : {}) });
      }
    }
  }
  return { diffs, compared, dates, keys };
}

/** 違いを列 × 種類でまとめた文章 (照合の報告用) */
export function describeDiffs(diffs, { maxExamples = 6 } = {}) {
  const groups = new Map();
  for (const d of diffs) {
    const k = `${d.key} ${d.kind}${d.kind === "number" ? ` ${d.delta > 0 ? "+" : ""}${d.delta}` : ""}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d);
  }
  const lines = [`違い ${diffs.length} マス`];
  for (const [k, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    const ex = list
      .slice(0, maxExamples)
      .map((d) => `${d.date.slice(5)} ${d.row + 1}行目 見本「${d.sheet}」/ アプリ「${d.ours}」`)
      .join("、");
    lines.push(`- ${k}: ${list.length} マス (${ex}${list.length > maxExamples ? " …" : ""})`);
  }
  return lines.join("\n");
}
