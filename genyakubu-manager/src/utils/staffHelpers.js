import { WEEKDAYS } from "../constants/schools";
import { hasTeacherChanges, isSlotForTeacher, isTeacherActiveOnDate } from "./biweekly";
import { isSlotOffOnDate } from "./scheduleHelpers";
import { isSlotBeyondCutoff, isTimetableActiveForDate } from "./timetable";
import { isSlotCancelledOnDate } from "./slotCancel";

/**
 * 代行レコードを授業時間の集計 (utils/staffAttendanceDates.taughtSubKeySet) と
 * 照らす鍵 (日付|コマ|代行者)。staffAttendanceDates は teachingMinutes を読むので、
 * 本体の束に集計のモジュールを持ち込まないよう鍵だけここに置く。
 * @param {string} date
 * @param {number|string} slotId
 * @param {string} substitute
 * @returns {string}
 */
export function subRecordKey(date, slotId, substitute) {
  return `${date}|${slotId}|${String(substitute || "").trim()}`;
}

// 単一の代行レコードを引く。**1 コマに複数件あることがある** (プレップの
// ように 1 コマを複数人で担当するコマは元講師ごとに 1 件) ので、画面に
// 出すときは getSubsForSlot を使うこと。ここは「そのコマに何かあるか」
// を見たいときの先頭 1 件。
export function getSubForSlot(subs, slotId, date) {
  if (!subs) return null;
  return subs.find((s) => s.slotId === slotId && s.date === date) || null;
}

// そのコマ・その日の代行 / 欠勤レコードを全部返す (元講師ごとに 1 件)。
export function getSubsForSlot(subs, slotId, date) {
  if (!subs) return [];
  return subs.filter((s) => s.slotId === slotId && s.date === date);
}

// 月次の「代行した / された」件数。**確定した代行だけ**を数える。
// 代行者が空のレコード (欠勤・代行未定 / 代行なしで確定) は代行ではないので
// 数えない — status だけで見ると「代行なしで確定」が代行された件数に混ざる。
//
// opts.taughtSubKeys (utils/staffAttendanceDates.taughtSubKeySet) を渡すと、授業
// 時間の集計で「代行として教えた」レコードだけを数える (合同で吸収された側・振替で
// 他の日へ出たコマ・休講のコマの代行は数えない。バイト出勤表と食い違わないように)。
export function monthlyTally(subs, year, month, opts = {}) {
  const covered = {};
  const coveredFor = {};
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const taught = opts.taughtSubKeys || null;
  subs.forEach((s) => {
    if (!s.date?.startsWith(ym)) return;
    if (s.status !== "confirmed") return;
    if (!s.substitute) return;
    if (taught && !taught.has(subRecordKey(s.date, s.slotId, s.substitute))) return;
    covered[s.substitute] = (covered[s.substitute] || 0) + 1;
    if (s.originalTeacher)
      coveredFor[s.originalTeacher] = (coveredFor[s.originalTeacher] || 0) + 1;
  });
  return { covered, coveredFor };
}

/**
 * Return sorted unique dates a staff member worked as a substitute in a given month.
 * Only confirmed substitutions are counted.
 * 代行レコードをそのまま数える (吸収された側のコマの代行も入る)。画面は
 * `utils/staffAttendanceDates.attendanceDatesFor` (授業時間の集計) を使う。
 * @param {import("../types").Substitute[]} subs
 * @param {string} staffName
 * @param {number} year
 * @param {number} month
 * @returns {string[]}
 */
export function staffMonthlyWorkDates(subs, staffName, year, month) {
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const dates = new Set();
  for (const s of subs) {
    if (s.status !== "confirmed") continue;
    if (!s.date?.startsWith(ym)) continue;
    if (s.substitute === staffName) dates.add(s.date);
  }
  return [...dates].sort();
}

/**
 * Return sorted unique dates a staff member was substituted for in a given month.
 * 代行が**確定して代行者が付いた**日だけ。代行者が空のレコード
 * (欠勤・代行未定 / 代行なしで確定) は staffMonthlyPendingAbsenceDates の方。
 * @param {import("../types").Substitute[]} subs
 * @param {string} staffName
 * @param {number} year
 * @param {number} month
 * @returns {string[]}
 */
export function staffMonthlyAbsenceDates(subs, staffName, year, month) {
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const dates = new Set();
  for (const s of subs) {
    if (s.status !== "confirmed") continue;
    if (!s.substitute) continue;
    if (!s.date?.startsWith(ym)) continue;
    if (s.originalTeacher === staffName) dates.add(s.date);
  }
  return [...dates].sort();
}

/**
 * Return sorted unique dates a staff member was registered absent in a given
 * month **with no substitute assigned** (代行者が空の代行レコード)。
 * 代行を探し中 (代行未定) と、探さずに残りの担当者で回す (代行なし) の両方。
 *
 * 「代行された日」(staffMonthlyAbsenceDates) は代行者が付いた日だけなので、
 * ここに出さないと休んだ事実がどの行にも出てこない。
 * @param {import("../types").Substitute[]} subs
 * @param {string} staffName
 * @param {number} year
 * @param {number} month
 * @returns {string[]}
 */
export function staffMonthlyPendingAbsenceDates(subs, staffName, year, month) {
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const dates = new Set();
  for (const s of subs) {
    if (s.substitute) continue;
    if (!s.date?.startsWith(ym)) continue;
    if (s.originalTeacher === staffName) dates.add(s.date);
  }
  return [...dates].sort();
}

/**
 * Return sorted unique dates a staff member would normally work in a given month
 * based on their slot schedule, excluding holidays / exam periods.
 *
 * **画面 (講師管理の出勤状況・代行の集計) では使わない** (2026-12-09)。曜日 ×
 * 休講で数えるので、隔週の担当しない週・合同で吸収された日・振替で他の日へ出た
 * 日も出勤日になり、バイト出勤表と食い違う。画面は授業時間の集計から出す
 * `utils/staffAttendanceDates.attendanceDatesFor` を使う。
 *
 * 曜日と休講だけでは足りない: 時間割の有効期間 (前期/後期) と表示期間設定
 * (開講前 / 終講後) を外すと、7 月で終わった通常授業が 8 月の出勤日として
 * 数えられる。opts でこの 2 つを渡すこと (未指定なら従来どおり曜日 + 休講
 * だけで数える)。
 * @param {import("../types").Slot[]} slots
 * @param {string} staffName
 * @param {import("../types").Holiday[]} holidays
 * @param {number} year
 * @param {number} month
 * @param {import("../types").ExamPeriod[]} [examPeriods]
 * @param {{timetables?: import("../types").Timetable[],
 *          displayCutoff?: import("../types").DisplayCutoff | null,
 *          daySchedules?: import("../types").DaySchedule[],
 *          adjustments?: import("../types").ScheduleAdjustment[]}} [opts]
 *   adjustments はコマ休講 (cancel) を出勤日から外すために見る
 * @returns {string[]}
 */
export function staffMonthlyRegularDates(
  slots,
  staffName,
  holidays,
  year,
  month,
  examPeriods = [],
  opts = {}
) {
  const teacherSlots = slots.filter((s) => isSlotForTeacher(s, staffName));
  if (teacherSlots.length === 0) return [];

  const { timetables, displayCutoff, daySchedules, adjustments } = opts;
  const cancelCtx = { daySchedules, adjustments };
  const hasTimetables = Array.isArray(timetables) && timetables.length > 0;

  const slotsByDay = new Map();
  for (const s of teacherSlots) {
    if (!slotsByDay.has(s.day)) slotsByDay.set(s.day, []);
    slotsByDay.get(s.day).push(s);
  }

  // その日にそのコマが実際に成立するか (休講・時間割の有効期間・表示期間・
  // 特別時程の部分休講・コマ休講)。1 つでも成立すれば出勤日。
  const isHeld = (slot, dateStr) => {
    if (isSlotOffOnDate(slot, dateStr, holidays, examPeriods)) return false;
    // 担当の切り替え (A5): その日に担当していなければ出勤日にしない
    if (
      hasTeacherChanges(slot) &&
      !isTeacherActiveOnDate(slot, staffName, dateStr, [], [], [])
    ) {
      return false;
    }
    if (hasTimetables) {
      const tt = timetables.find((t) => t.id === (slot.timetableId ?? 1));
      if (!isTimetableActiveForDate(tt, dateStr, slot.grade)) return false;
    }
    // 表示期間 + 不定期のコマの実施日 (displayCutoff が無くても実施日は見る)
    if (isSlotBeyondCutoff(dateStr, slot, displayCutoff)) return false;
    if (isSlotCancelledOnDate(slot, dateStr, cancelCtx)) return false;
    return true;
  };

  const dates = [];
  const daysInMonth = new Date(year, month, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    const dow = WEEKDAYS[dt.getDay()];
    const daySlots = slotsByDay.get(dow);
    if (!daySlots || daySlots.length === 0) continue;
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (!daySlots.some((s) => isHeld(s, dateStr))) continue;
    dates.push(dateStr);
  }
  return dates;
}
