// ─── その日に実際に教える人 (代行を反映した担当) ──────────────────
// 合同の相手 (本体 = ホスト) の講師名を出すとき、コマに登録された講師欄
// (`slot.teacher`) をそのまま出すと、代行も隔週の A/B も見ない (12/11 中3A 数学
// 川井 → 福江 を本体にした合同で、吸収側のカードに「河野 → 川井」と出た)。
//
// 決め方は授業時間の集計 (utils/teachingMinutes.computeTeachingMinutes) と
// 講師の重なり (teacherConflicts.collectTeacherAssignments) と同じ:
//   1. 隔週の A/B・担当の切り替えを解いた担当 (absenceHelpers.activeTeachersOnDate)
//   2. その日の代行レコード (staffHelpers.getSubsForSlot) のうち、代行者が元講師と
//      違うものは元講師を外す (代行者 = 元講師のレコードは担当のまま)
//   3. 代行者がいれば足す (代行者が空の欠勤は誰も足さない)
// **合同の相手の講師名・合同の出勤者を出すところはここを通す** (画面ごとに
// `hostSlot.teacher` を出さない)。給与の数え方 (teachingMinutes) は変えていない
// (結果が 1 件も変わらないことを優先し、そちらはそのまま)。

import { activeTeachersOnDate } from "./absenceHelpers";
import { getSubsForSlot } from "./staffHelpers";
import { hasSubstitute, subState, subTargetLabel } from "./substituteState";

const clean = (s) => String(s || "").trim();

/**
 * そのコマのその日の担当の内訳。担当 1 人ずつ (講師欄の並び) に、代行があれば
 * そのレコードを添える。元講師がその日の担当にいない代行レコード (隔週の週違い
 * など) は、授業時間の集計と同じく代行者を足す (`extra: true`)。
 * @param {object} slot
 * @param {string} date "YYYY-MM-DD"
 * @param {object[]} subs 代行レコード (全部でも、そのコマ・その日の分だけでもよい)
 * @param {{biweeklyAnchors?: object[], holidays?: object[], examPeriods?: object[]}} [ctx]
 * @returns {Array<{original: string, teacher: string | null, record: object | null, extra?: boolean}>}
 *   teacher = その日に教える人 (代行者が空の欠勤は null)
 */
export function slotTeacherAssignments(slot, date, subs, ctx = {}) {
  if (!slot) return [];
  const active = date ? activeTeachersOnDate(slot, date, ctx) : [];
  const recs = date ? getSubsForSlot(subs || [], slot.id, date) : [];
  const byOriginal = new Map();
  for (const r of recs) {
    const o = clean(r.originalTeacher);
    if (o && !byOriginal.has(o)) byOriginal.set(o, r);
  }
  const out = [];
  for (const t of active) {
    const r = byOriginal.get(t);
    if (!r || clean(r.substitute) === t) {
      out.push({ original: t, teacher: t, record: null });
    } else {
      out.push({ original: t, teacher: hasSubstitute(r) ? clean(r.substitute) : null, record: r });
    }
  }
  for (const r of recs) {
    const o = clean(r.originalTeacher);
    if (o && active.includes(o)) continue;
    if (!hasSubstitute(r)) continue;
    out.push({ original: o, teacher: clean(r.substitute), record: r, extra: true });
  }
  return out;
}

/**
 * その日にそのコマを実際に教える人 (重複なし、講師欄の並び)。
 * @param {object} slot
 * @param {string} date
 * @param {object[]} subs
 * @param {object} [ctx]
 * @returns {string[]}
 */
export function effectiveTeachersOnDate(slot, date, subs, ctx = {}) {
  const names = [];
  for (const a of slotTeacherAssignments(slot, date, subs, ctx)) {
    if (a.teacher && !names.includes(a.teacher)) names.push(a.teacher);
  }
  return names;
}

/**
 * 担当の表示文字列。代行なら「川井→福江」、代行者が決まっていなければ
 * 「川井→代行未定」(subTargetLabel)、複数担当は「·」でつなぐ。
 * 代行の状態 (未確定など) は `assignmentsHaveUnconfirmed` で別に見る。
 * @param {ReturnType<typeof slotTeacherAssignments>} assignments
 * @returns {string}
 */
export function formatAssignments(assignments) {
  return (assignments || [])
    .map((a) => {
      if (!a.record) return a.original;
      const target = subTargetLabel(a.record);
      return a.original ? `${a.original}→${target}` : target;
    })
    .filter(Boolean)
    .join("·");
}

/**
 * その日に教える人の表示 (合同の相手のカード・title 用)。代行者がいれば代行者の
 * 名前、代行者が決まっていない欠勤は「代行未定」(subTargetLabel)。代行なしで確定
 * (残りの担当者で回す) は、ほかに教える人がいれば出さない。
 * 例: 川井 → 福江 の代行 = 「福江」、複数担当の 1 人が代行未定 = 「香川·代行未定」
 * @param {ReturnType<typeof slotTeacherAssignments>} assignments
 * @returns {string}
 */
export function effectiveTeacherLabel(assignments) {
  const parts = [];
  const list = assignments || [];
  const anyTeaching = list.some((a) => a.teacher);
  for (const a of list) {
    let label = a.teacher;
    if (!label && a.record) {
      if (subState(a.record) === "nosub" && anyTeaching) continue;
      label = subTargetLabel(a.record);
    }
    if (label && !parts.includes(label)) parts.push(label);
  }
  return parts.join("·");
}

/**
 * 内訳の中のまだ確定していない代行の状態 (代行未定 > 依頼中)。色とバッジに使う
 * (subStateMeta に渡すレコード)。無ければ null。
 * @param {ReturnType<typeof slotTeacherAssignments>} assignments
 * @returns {object | null}
 */
export function unconfirmedAssignmentRecord(assignments) {
  const list = (assignments || []).filter((a) => a.record);
  return (
    list.find((a) => subState(a.record) === "pending")?.record ||
    list.find((a) => subState(a.record) === "requested")?.record ||
    null
  );
}
