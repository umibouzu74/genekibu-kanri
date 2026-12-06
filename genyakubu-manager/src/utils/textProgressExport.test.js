import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { buildTextProgress } from "./textProgress";
import { buildTextProgressWorkbook, estimatePrintScale, pagesOf } from "./textProgressExport";
import { TERM_EVENTS, TERM_SLOTS, TERM_TIMETABLES, makeTermCtx } from "./textProgressFixture";

function build() {
  const ctx = makeTermCtx();
  return buildTextProgress({
    term: TERM_TIMETABLES[1],
    slots: TERM_SLOTS,
    ctx,
    specialEvents: TERM_EVENTS,
    fuzokuPlan: { tests: { "2027-01-13": { 附中1: { subjects: ["英", "数"] } } } },
    notes: { "2027-01-30": "※１限目テキスト回数の関係で時間割変更。" },
    courseDays: new Map([["2027-01-04", 4]]),
  });
}

const fillOf = (cell) => cell.fill?.fgColor?.argb || null;

describe("テキスト進度表の Excel", () => {
  const tp = build();

  it("見本と同じ並び: 1 月｜2 月 を左右に、3 月はその下 (手動の改ページ)", async () => {
    const wb = buildTextProgressWorkbook(tp, { title: "中１・２　テキスト進度表（３学期）" });
    const ws = wb.getWorksheet("1-3");
    expect(ws).toBeTruthy();
    // 見出し 3 行
    expect(ws.getCell("A1").value).toBe("学　年");
    expect(ws.getCell("A2").value).toBe("コ　ー　ス");
    expect(ws.getCell("A3").value).toBe("ク　ラ　ス");
    expect(ws.getCell("D1").value).toBe("中　２");
    expect(ws.getCell("D2").value).toBe("本科");
    expect(ws.getCell("H2").value).toBe("附中");
    expect(ws.getCell("I1").value).toBe("中　１");
    expect(ws.getCell("M1").value).toBe("プレップ");
    expect(["D3", "E3", "F3", "G3", "I3", "J3", "K3"].map((a) => ws.getCell(a).value)).toEqual([
      "Ｓ", "ＡＢ", "Ｃ", "確テ", "Ｓ", "ＡＢ", "確テ",
    ]);
    // 2 月は O 列から (間に 1 列)
    expect(ws.getCell("O1").value).toBe("学　年");
    expect(ws.getCell("R1").value).toBe("中　２");
    // 月の縦書き
    expect(String(ws.getCell("A4").value)).toMatch(/^１\u3000+月$/);
    expect(ws.getCell("A4").alignment.textRotation).toBe("vertical");
    // 1/1 (金) は休講 (灰色)、1/8 (金) は 4 + 7 * 3 行目から
    expect(ws.getCell("B4").value).toBe(1);
    expect(fillOf(ws.getCell("D4"))).toBe("FFBFBFBF");
    expect(ws.getCell("B25").value).toBe(8);
    expect(ws.getCell("D25").value).toBe("理①");
    expect(ws.getCell("D26").value).toBe("国①");
    expect(ws.getCell("G26").value).toBe("英①"); // 確テは 2 行目
    // 冬期講習 (1/4) は文字だけ
    expect(ws.getCell("D13").value).toBe("冬期講習　４日目");
    // 3 月は 1 月の下 (1 月 = 3 + 31 * 3 行)
    expect(ws.getCell("A97").value).toBe("学　年");
    expect(String(ws.getCell("A100").value)).toMatch(/^３\u3000+月$/);
    // 1 月・2 月のページの後で改ページ
    expect(ws.rowBreaks.map((b) => b.id)).toEqual([96]);

    // 書き出して読み直せる (壊れたファイルにならない)
    const buf = await wb.xlsx.writeBuffer();
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(buf);
    const ws2 = back.getWorksheet("1-3");
    expect(ws2.getCell("D25").value).toBe("理①");
    expect(ws2.pageSetup.paperSize).toBe(12);
    expect(ws2.pageSetup.orientation).toBe("portrait");
    expect(ws2.pageSetup.printArea).toBe("A1:AA192");
    // 行も絶対参照で書く (exceljs の既定の "$A1:$AA192" は選んでいるセルからの位置になる)
    const xml = await (await JSZip.loadAsync(buf)).file("xl/workbook.xml").async("string");
    expect(xml).toContain("&apos;1-3&apos;!$A$1:$AA$192");
    expect(ws2.headerFooter.oddHeader).toBe("&C中１・２　テキスト進度表（３学期）");
  });

  it("合同は結合、注記は赤字、凡例は印刷範囲の外", () => {
    const wb = buildTextProgressWorkbook(tp);
    const ws = wb.getWorksheet("1-3");
    // 1/8 理① (S/AB/C) は D25:F25 の結合
    expect(ws.getCell("E25").isMerged).toBe(true);
    expect(ws.getCell("E25").master.address).toBe("D25");
    // 注記 (1/30 土) は赤字
    let note = null;
    ws.eachRow((row) =>
      row.eachCell((c) => {
        if (c.value === "※１限目テキスト回数の関係で時間割変更。") note = c;
      })
    );
    expect(note).toBeTruthy();
    expect(note.font.color.argb).toBe("FFFF0000");
    // 凡例は AB より右 (印刷範囲 A:AA の外)
    let legendCol = null;
    ws.eachRow((row) =>
      row.eachCell((c) => {
        if (c.value === "月" && c.col > 27) legendCol = c.col;
      })
    );
    expect(legendCol).toBeGreaterThan(27);
  });

  it("月は 2 つずつ 1 枚、倍率は 1 枚に収まる見積もり", () => {
    expect(pagesOf([1, 2, 3]).length).toBe(2);
    const s = estimatePrintScale(27, 96);
    expect(s).toBeGreaterThan(50);
    expect(s).toBeLessThanOrEqual(100);
  });
});
