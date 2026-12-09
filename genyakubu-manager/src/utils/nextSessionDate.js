import { fmtDate } from "../data";
import { buildSessionCountMap, buildSessionOverrideInfoMap } from "./sessionCount";
import { getCutoffGroupLabelsWithSlots, isEntireDayBeyondCutoff } from "./timetable";

// 指定曜日について、today 以降で「回数 > 0 のスロットがある」最初の実施日を
// 最大 maxWeeks 週まで探し、その日のセッション番号マップを返す。
// 該当日が見つからなければ空 Map を返す (呼び出し側はバッジ非表示に倒す)。
//
// 純粋関数。today は Date オブジェクト (時分秒は 0 前提)。
// targetDow は 0..6 (Sun..Sat; Date#getDay と同じインデックス)。
// displayCutoff は sessionCtx.displayCutoff から参照する (単一情報源)。
export function findNextSessionMap(daySlots, targetDow, today, sessionCtx, maxWeeks = 4) {
  return findNextSession(daySlots, targetDow, today, sessionCtx, maxWeeks).counts;
}

/**
 * findNextSessionMap と同じ日を探し、その日付・回数・回数補正 (バッジを紫 + 「補」に
 * する。utils/sessionCount.buildSessionOverrideInfoMap) を返す。見つからなければ
 * date は null、counts / overrides は空。
 * @returns {{date: string | null, counts: Map<number, number>, overrides: Map<number, object>}}
 */
export function findNextSession(daySlots, targetDow, today, sessionCtx, maxWeeks = 4) {
  const none = { date: null, counts: new Map(), overrides: new Map() };
  if (!daySlots || daySlots.length === 0) return none;
  if (!sessionCtx || !sessionCtx.displayCutoff) return none;

  const displayCutoff = sessionCtx.displayCutoff;
  // コマが 1 つも無い学年グループは全日判定から外す (画面のバナーと同じ基準)。
  const activeGroupLabels = getCutoffGroupLabelsWithSlots(
    sessionCtx.allSlots || daySlots,
    displayCutoff
  );
  const base = new Date(today);
  const diff = (targetDow - base.getDay() + 7) % 7;
  base.setDate(base.getDate() + diff);

  for (let attempt = 0; attempt < maxWeeks; attempt++) {
    const ds = fmtDate(base);
    if (!isEntireDayBeyondCutoff(ds, displayCutoff, { activeGroupLabels })) {
      const map = buildSessionCountMap(daySlots, ds, sessionCtx);
      for (const v of map.values()) {
        if (v > 0) {
          return {
            date: ds,
            counts: map,
            overrides: buildSessionOverrideInfoMap(daySlots, ds, sessionCtx),
          };
        }
      }
    }
    base.setDate(base.getDate() + 7);
  }
  return none;
}
