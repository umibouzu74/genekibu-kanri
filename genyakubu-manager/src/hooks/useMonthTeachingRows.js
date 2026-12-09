import { useMemo } from "react";
import { makeEventHelpers } from "../components/views/dashboardHelpers";
import { computeMonthTeachingRows, taughtSubKeySet } from "../utils/staffAttendanceDates";

/**
 * 月ぶんの授業時間の集計 (utils/staffAttendanceDates.computeMonthTeachingRows) を
 * 1 度だけ作る。講師ごとの出勤日・代行した日・実際に教えた代行レコードの鍵を
 * 引くのに使う (講師の月間予定・講師管理の出勤状況・代行の集計)。
 * 材料は授業時間の集計と同じ。isOffForGrade を渡さなければ holidays /
 * examPeriods から作る。
 * @returns {{rows: Map<string, object>, taughtSubKeys: Set<string>}}
 */
export function useMonthTeachingRows({
  year,
  month,
  slots,
  subs,
  adjustments,
  daySchedules,
  timetables,
  displayCutoff,
  holidays,
  examPeriods,
  biweeklyAnchors,
  isOffForGrade,
  enabled = true,
}) {
  const offFn = useMemo(
    () => isOffForGrade || makeEventHelpers(holidays || [], examPeriods || []).isOffForGrade,
    [isOffForGrade, holidays, examPeriods]
  );
  const rows = useMemo(
    () =>
      enabled
        ? computeMonthTeachingRows({
            year,
            month,
            slots: slots || [],
            subs: subs || [],
            adjustments: adjustments || [],
            daySchedules: daySchedules || [],
            timetables: timetables || [],
            displayCutoff,
            isOffForGrade: offFn,
            biweeklyAnchors: biweeklyAnchors || [],
            holidays: holidays || [],
            examPeriods: examPeriods || [],
          })
        : new Map(),
    [enabled, year, month, slots, subs, adjustments, daySchedules, timetables, displayCutoff, offFn, biweeklyAnchors, holidays, examPeriods]
  );
  const taughtSubKeys = useMemo(() => taughtSubKeySet(rows), [rows]);
  return { rows, taughtSubKeys };
}
