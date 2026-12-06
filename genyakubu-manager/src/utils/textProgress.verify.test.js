// テキスト進度表の計算を、手入力の見本 (26_テキスト進度表.xlsx の「9-12」= 2学期) と
// 照らし合わせる (実データが要るので、ふだんの npm test では飛ばす)。
//
//   TEXT_PROGRESS_BACKUP=<データ管理 → エクスポートの JSON> \
//   TEXT_PROGRESS_SAMPLE=<26_テキスト進度表.xlsx> \
//   [TEXT_PROGRESS_SHEET="9-12"] [TEXT_PROGRESS_TERM="2学期"] [TEXT_PROGRESS_REPORT=<書き出す .md>] \
//   npx vitest run src/utils/textProgress.verify.test.js
//
// 学校の予定表・実際の時間割はリポジトリに入れないので、どちらのファイルも
// 手元のパスを渡す。結果は違いを列 × 種類にまとめて出す (違いがあっても失敗にしない。
// 原因を人が読んで判断するための報告)。
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import ExcelJS from "exceljs";
import { buildTextProgress } from "./textProgress";
import { makeEventHelpers } from "../components/views/dashboardHelpers";
import { migrateExportBundle, validateExportBundle } from "./schema";
import {
  migrateDaySchedules,
  migrateDisplayCutoff,
  migrateExamPeriods,
  migrateFuzokuPlan,
  migrateHolidays,
  migrateSpecialEvents,
} from "./migrate";
import { migrateTextProgressNotes } from "./textProgressNotes";
import { resolveCohortTimetables } from "./cohorts";
import { resolveCutoffGroupTimetables } from "./timetable";
import { compareProgressCells, describeDiffs, progressCells, readProgressSheet } from "./textProgressCompareTestUtils";

const BACKUP = process.env.TEXT_PROGRESS_BACKUP;
const SAMPLE = process.env.TEXT_PROGRESS_SAMPLE;
const SHEET = (process.env.TEXT_PROGRESS_SHEET || "9-12").trim();
const TERM = process.env.TEXT_PROGRESS_TERM || "2学期";
const REPORT = process.env.TEXT_PROGRESS_REPORT;

// App と同じ順で整える (useDataIO の読み込み → App の displayCutoff → useSessionCtx)
function loadBackup(path) {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const res = validateExportBundle(migrateExportBundle(raw));
  if (!res.ok) throw new Error(`バックアップを読めません: ${res.error}`);
  const d = res.data;
  const slots = d.slots || [];
  const timetables = d.timetables || [];
  const holidays = migrateHolidays(d.holidays || []);
  const examPeriods = migrateExamPeriods(d.examPeriods || []);
  const specialEvents = migrateSpecialEvents(d.specialEvents || []);
  const displayCutoff = resolveCutoffGroupTimetables(
    resolveCohortTimetables(migrateDisplayCutoff(d.displayCutoff || { groups: [] }), timetables, slots),
    timetables,
    slots
  );
  const helpers = makeEventHelpers(holidays, examPeriods, specialEvents);
  const ctx = {
    classSets: d.classSets || [],
    allSlots: slots,
    displayCutoff,
    timetables,
    isOffForGrade: helpers.isOffForGrade,
    biweeklyAnchors: d.biweeklyAnchors || [],
    holidays,
    examPeriods,
    sessionOverrides: d.sessionOverrides || [],
    daySchedules: migrateDaySchedules(d.daySchedules || []),
    adjustments: d.adjustments || [],
    orientationOnFirstDay: true,
  };
  return {
    slots,
    timetables,
    ctx,
    specialEvents,
    fuzokuPlan: migrateFuzokuPlan(d.fuzokuPlan),
    notes: migrateTextProgressNotes(d.textProgressNotes),
  };
}

describe.skipIf(!BACKUP || !SAMPLE)("テキスト進度表: 手入力の見本との照合", () => {
  it(`「${SHEET}」と同じ学期を組み立てて、マスごとに比べる`, async () => {
    const data = loadBackup(BACKUP);
    const term = data.timetables
      .filter((t) => t.startDate && t.endDate && String(t.name || "").normalize("NFKC").includes(TERM))
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    expect(term, `名前に「${TERM}」を含む時間割がありません`).toBeTruthy();
    const tp = buildTextProgress({
      term,
      slots: data.slots,
      ctx: data.ctx,
      specialEvents: data.specialEvents,
      fuzokuPlan: data.fuzokuPlan,
      notes: data.notes,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(SAMPLE);
    const ws = wb.worksheets.find((w) => w.name.trim() === SHEET);
    expect(ws, `シート「${SHEET}」がありません`).toBeTruthy();
    const sheet = readProgressSheet(ws, { termStart: term.startDate });
    const ours = progressCells(tp);
    const inTerm = (d) => d >= term.startDate && d <= term.endDate;
    const res = compareProgressCells(sheet, ours, { dates: inTerm });
    const header = [
      `# テキスト進度表の照合: ${term.name} (${term.startDate}〜${term.endDate}) × 見本「${SHEET}」`,
      `比べた日 ${res.dates.length} 日 / 列 ${res.keys.join("・")} / マス ${res.compared}`,
      `列の並び (アプリ): ${tp.columns.map((c) => c.key).join("・")}`,
      ...(tp.warnings.length ? ["", "## アプリの注意", ...tp.warnings.map((w) => `- ${w}`)] : []),
      "",
      "## 違い (列 × 種類)",
    ].join("\n");
    const detail = res.diffs
      .map((d) => `| ${d.date} | ${d.key} | ${d.row + 1} | ${d.sheet} | ${d.ours} | ${d.kind}${d.delta != null ? ` ${d.delta}` : ""} |`)
      .join("\n");
    const report = `${header}\n${describeDiffs(res.diffs)}\n\n## すべての違い\n| 日付 | 列 | 行 | 見本 | アプリ | 種類 |\n|---|---|---|---|---|---|\n${detail}\n`;
    if (REPORT) writeFileSync(REPORT, report);
    console.log(report.split("\n## すべての違い")[0]);
    expect(res.dates.length).toBeGreaterThan(0);
    expect(res.keys.length).toBeGreaterThan(0);
  });
});
