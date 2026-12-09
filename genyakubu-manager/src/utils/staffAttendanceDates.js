// ─── 出勤の表示を授業時間の集計に揃える ─────────────────────────────
// 講師の月間予定 (代行者側のカード)・講師管理の「今月の出勤状況」・授業管理の
// 「代行の集計」は、以前はそれぞれ独自に数えていた (曜日にコマがあって休講で
// なければ通常出勤、代行レコードはそのまま 1 件)。そのため、隔週の担当しない週・
// 合同で吸収された側・振替で他の日へ出たコマも出勤に数え、給与 (授業時間の
// 集計・バイト出勤表) と見た目で食い違っていた (2026-12-09)。
//
// **ここは computeTeachingMinutes の結果 (rows) を読むだけ**。実施判定・担当の
// 決め方を書き起こさない (数え方を 2 か所に書かない)。授業時間の集計は「正」と
// して変えない。

import { computeTeachingMinutes } from "./teachingMinutes";
import { subRecordKey } from "./staffHelpers";

export { subRecordKey };

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * 月の初日と末日。
 * @param {number} year
 * @param {number} month 1〜12
 * @returns {{startDate: string, endDate: string}}
 */
export function monthDateRange(year, month) {
  const last = new Date(year, month, 0).getDate();
  return {
    startDate: `${year}-${pad2(month)}-01`,
    endDate: `${year}-${pad2(month)}-${pad2(last)}`,
  };
}

/**
 * 月ぶんの授業時間の集計 (全講師)。通常授業・代行・振替だけを見る (追加授業・
 * 講習・特訓シフトは渡さない = 出勤の表示は従来どおり通常授業と代行の話)。
 * @param {object} args computeTeachingMinutes と同じ材料 + year / month
 * @returns {Map<string, object>} 講師名 → 行 (teachingMinutes の rows)
 */
export function computeMonthTeachingRows(args) {
  const { year, month, ...rest } = args || {};
  if (!year || !month) return new Map();
  const { startDate, endDate } = monthDateRange(year, month);
  return computeTeachingMinutes({
    ...rest,
    extraLessons: [],
    koshuLessons: [],
    examPrepSchedules: [],
    startDate,
    endDate,
  }).rows;
}

/**
 * 講師の通常出勤の日と代行した日 (授業時間の集計の own / sub と同じ)。
 * - regularDates: 自分のコマを教えた日 (隔週の担当週・担当の切り替え・合同の
 *   本体・振替先の日を反映。振替で他の日へ出た日・吸収された日は入らない)
 * - workDates: 確定した代行で教えた日 (依頼中 = 未確定は入れない。振替先の担当が
 *   元の担当と違う振替も代行に数える = 授業時間の集計と同じ)
 * @param {Map<string, object>} rows computeMonthTeachingRows の結果
 * @param {string} name
 * @returns {{regularDates: string[], workDates: string[]}}
 */
export function attendanceDatesFor(rows, name) {
  const row = rows?.get(name);
  if (!row) return { regularDates: [], workDates: [] };
  const regular = new Set();
  const work = new Set();
  for (const e of row.entries || []) {
    if (e.kind === "own") regular.add(e.date);
    else if (e.kind === "sub" && !e.unconfirmed) work.add(e.date);
  }
  return { regularDates: [...regular].sort(), workDates: [...work].sort() };
}

/**
 * 授業時間の集計で「代行として教えた」代行レコードの鍵 (日付|コマ|代行者)。
 * 合同で吸収された側・振替で他の日へ出たコマ・休講のコマの代行レコードは
 * 入らない。振替で入るコマ (代行レコードではない) も入れない。
 * @param {Map<string, object>} rows
 * @returns {Set<string>}
 */
export function taughtSubKeySet(rows) {
  const out = new Set();
  for (const row of rows?.values() || []) {
    for (const e of row.entries || []) {
      if (e.kind !== "sub" || e.rescheduledFrom || e.slotId == null) continue;
      out.add(subRecordKey(e.date, e.slotId, row.teacher));
    }
  }
  return out;
}

/**
 * その代行レコードが実際に授業として行われたか (taughtSubKeySet に入っているか)。
 * 鍵の集合が無ければ (呼び出し側が集計を渡さない) 全部 true = 従来どおり。
 * @param {object} sub
 * @param {Set<string> | null | undefined} taughtKeys
 * @returns {boolean}
 */
export function isSubTaught(sub, taughtKeys) {
  if (!taughtKeys) return true;
  return taughtKeys.has(subRecordKey(sub.date, sub.slotId, sub.substitute));
}
