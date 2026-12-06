// 照合の道具 (textProgressCompareTestUtils) が正しく読めることを確かめる:
//   1. この画面の Excel 出力を読み直すと、組み立てた表と 1 マスも違わない
//   2. 見本の「9-12」と同じ並び (中3・内申・中3 のプレップがある 1 枚の縦長の表) から
//      中2・中1・プレップの列だけを読む
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildTextProgress } from "./textProgress";
import { buildTextProgressWorkbook } from "./textProgressExport";
import { TERM_EVENTS, TERM_SLOTS, TERM_TIMETABLES, makeTermCtx } from "./textProgressFixture";
import {
  compareProgressCells,
  describeDiffs,
  parseLessonText,
  progressCells,
  readProgressSheet,
} from "./textProgressCompareTestUtils";

const MOVE = [101, 102, 103, 104, 105].map((slotId, i) => ({
  id: i + 1,
  type: "reschedule",
  date: "2027-03-01",
  slotId,
  targetDate: "2027-02-26",
}));

describe("テキスト進度表の照合の道具", () => {
  it("Excel 出力を読み直すと組み立てた表と同じ", async () => {
    const tp = buildTextProgress({
      term: TERM_TIMETABLES[1],
      slots: TERM_SLOTS,
      ctx: makeTermCtx({ adjustments: MOVE }),
      specialEvents: TERM_EVENTS,
      fuzokuPlan: { tests: { "2027-01-13": { 附中1: { subjects: ["英", "数"] }, 附中2: { subjects: ["英", "数"] } } } },
      notes: { "2027-01-30": "※１限目テキスト回数の関係で時間割変更。" },
      courseDays: new Map([["2027-01-04", 4]]),
    });
    const wb = buildTextProgressWorkbook(tp);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    const sheet = readProgressSheet(back.getWorksheet("1-3"), { termStart: "2027-01-08" });
    expect(sheet.dates.size).toBe(31 + 28 + 31);
    expect([...sheet.keys]).toEqual(tp.columns.map((c) => c.key));
    const res = compareProgressCells(sheet, progressCells(tp));
    expect(res.compared).toBeGreaterThan(2500);
    expect(res.diffs).toEqual([]);
  });

  it("見本の「9-12」の並び: 中3・内申・中3 のプレップを飛ばして中2・中1・プレップを読む", () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(" 9-12 ");
    const head = [
      ["学　年", "", "", "中　３", "", "", "", "プレップ", "中　２", "", "", "", "", "中　１", "", "", "", "プレップ"],
      ["コース", "", "", "本 科：火木", "", "附中", "内申", "", "本 科", "", "", "", "附中", "本 科", "", "", "附中", ""],
      ["クラス", "", "", "Ｓ", "確テ", "確テ", "確テ", "", "Ｓ", "Ａ･Ｂ", "Ｃ", "確テ", "確テ", "Ｓ", "Ａ･Ｂ", "確テ", "確テ", ""],
    ];
    head.forEach((row, i) => row.forEach((v, c) => v && (ws.getCell(i + 1, c + 1).value = v)));
    // 見本と同じく学年・コースの見出しは結合 (結合の中のマスも同じ見出しとして読む)
    for (const r of ["A1:C1", "D1:G1", "H1:H3", "I1:M1", "N1:Q1", "R1:R3", "D2:E2", "I2:L2", "N2:P2"]) {
      ws.mergeCells(r);
    }
    ws.getCell("A4").value = "９\n\n月";
    ws.mergeCells("A4:A9");
    ws.getCell("B4").value = 1;
    ws.mergeCells("B4:B6");
    ws.getCell("C4").value = "火";
    ws.getCell("B7").value = 2;
    ws.mergeCells("B7:B9");
    ws.getCell("I4").value = "理①";
    ws.mergeCells("I4:K4");
    ws.getCell("D4").value = "英①"; // 中3 は読まない
    ws.getCell("L5").value = "英①";
    ws.getCell("N8").value = "社①";
    ws.getCell("R8").value = "①";
    ws.getCell("H8").value = "①"; // 中3 のプレップは読まない
    const sheet = readProgressSheet(ws, { termStart: "2026-08-25" });
    expect([...sheet.keys]).toEqual([
      "中2:S", "中2:AB", "中2:C", "中2:test", "中2:fz", "中1:S", "中1:AB", "中1:test", "中1:fz", "prep",
    ]);
    expect([...sheet.dates]).toEqual(["2026-09-01", "2026-09-02"]);
    expect(sheet.cells.get("2026-09-01|中2:AB|0")).toBe("理①"); // 結合は覆うマス全部
    expect(sheet.cells.get("2026-09-01|中2:test|1")).toBe("英①");
    expect(sheet.cells.get("2026-09-02|中1:S|1")).toBe("社①");
    expect(sheet.cells.get("2026-09-02|prep|1")).toBe("①");
    expect([...sheet.cells.keys()].some((k) => k.includes("中3"))).toBe(false);
  });

  it("違いの種類: 回数 / 教科 / 見本にだけ / アプリにだけ", () => {
    const mk = (entries) => ({
      cells: new Map(entries),
      dates: new Set(["2026-11-13"]),
      keys: new Set(["中1:S"]),
      spans: new Map([["2026-11-13", 3]]),
    });
    const sheet = mk([["2026-11-13|中1:S|0", "理⑩"], ["2026-11-13|中1:S|1", "数⑤"], ["2026-11-13|中1:S|2", "国⑩"]]);
    const ours = mk([["2026-11-13|中1:S|0", "理⑪"], ["2026-11-13|中1:S|1", "英⑤"], ["2026-11-13|中1:S|2", ""]]);
    const { diffs } = compareProgressCells(sheet, ours);
    expect(diffs.map((d) => [d.kind, d.delta])).toEqual([
      ["number", 1],
      ["subject", undefined],
      ["missing", undefined],
    ]);
    expect(describeDiffs(diffs)).toMatch(/中1:S number \+1: 1 マス/);
    expect(parseLessonText("国㉑")).toEqual({ subject: "国", n: 21 });
    expect(parseLessonText("テスト直前特訓")).toBeNull();
  });
});
