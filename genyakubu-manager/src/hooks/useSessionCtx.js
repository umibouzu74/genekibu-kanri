import { useEffect, useMemo } from "react";
import { makeEventHelpers } from "../components/views/dashboardHelpers";
import { buildClassSetIndex, buildClassSetOwnerIndex } from "../utils/classSets";
import { buildSlotCohortIndex } from "../utils/cohorts";
import { buildSlotById } from "../utils/sessionCount";
import { buildCancelIndex } from "../utils/slotCancel";

// 第N回の計算に要る材料。どれか 1 つでも渡し忘れると、その画面だけ回数が
// ずれる (休講・テスト期間・特別時程の部分休講・コマ休講を数えてしまう、隔週の
// A/B が週送りの補正を受けない)。2026-12-09 に代行確定一覧の adjustments と、
// 欠勤組み換えの手組みの ctx (holidays / examPeriods / daySchedules) で起きた
export const SESSION_CTX_REQUIRED_INPUTS = Object.freeze([
  "holidays",
  "examPeriods",
  "daySchedules",
  "adjustments",
]);

/**
 * useSessionCtx に渡されていない材料の名前 (undefined のもの)。空配列は
 * 「渡したが空」なので数えない。
 * @param {object} args useSessionCtx の引数
 * @returns {string[]}
 */
export function missingSessionCtxInputs(args) {
  return SESSION_CTX_REQUIRED_INPUTS.filter((k) => args?.[k] === undefined);
}

// 開発中 (vite dev) だけ、渡し忘れを console.warn で知らせる。テスト
// (MODE=test) では出さない (材料を省いて描く部品のテストが多い)
const WARN_MISSING_INPUTS =
  !!import.meta.env?.DEV && import.meta.env?.MODE !== "test";

// buildSessionCountMap に渡す ctx を組み立てる共通フック。
// Dashboard と WeekView/MonthView で同じ形を使いたいので重複を避けるために集約。
// `allSlots` が省略されたら `slots` で代替する (クラスセット解決用の母集合)。
//
// ホリデー系ヘルパ (holidaysFor, examPeriodsFor, isOffForGrade) もまとめて
// 返すので、呼び出し側で makeEventHelpers を重ねて呼ばなくて済む。
export function useSessionCtx({
  classSets,
  slots,
  allSlots,
  displayCutoff,
  timetables,
  holidays,
  examPeriods,
  specialEvents,
  biweeklyAnchors,
  sessionOverrides,
  daySchedules,
  // コマ休講 (adjustments の cancel) をカウント対象外にする。合同・移動・
  // 振替は回数計算では見ない (cancel だけ)
  adjustments,
}) {
  const missingKey = WARN_MISSING_INPUTS
    ? missingSessionCtxInputs({ holidays, examPeriods, daySchedules, adjustments }).join(",")
    : "";
  useEffect(() => {
    if (missingKey) {
      console.warn(
        `[useSessionCtx] 第N回の材料が渡されていません: ${missingKey}。` +
          "この画面だけ回数がほかの画面とずれます"
      );
    }
  }, [missingKey]);
  // holidays/examPeriods/specialEvents は makeEventHelpers 内で filter/some を呼ぶので
  // undefined 防御として空配列フォールバック。
  const helpers = useMemo(
    () => makeEventHelpers(holidays || [], examPeriods || [], specialEvents || []),
    [holidays, examPeriods, specialEvents]
  );

  // 「どのコマを 1 本のカウンタで数えるか」の索引。ここで 1 度だけ作る。
  // buildSessionCountMap は月次カレンダー (日ごと) や最終授業日の逆算
  // (最大 29 日ぶん遡る) のようにループの中から呼ばれるので、呼び出しごとに
  // 索引を作り直すと全コマの走査がその回数だけ走る。
  const slotPool = useMemo(() => allSlots || slots || [], [allSlots, slots]);
  const cohortIndex = useMemo(() => buildSlotCohortIndex(slotPool), [slotPool]);
  const classSetIndex = useMemo(
    () => buildClassSetIndex(classSets || [], slotPool),
    [classSets, slotPool]
  );
  const classSetOwnerIndex = useMemo(
    () => buildClassSetOwnerIndex(classSets || [], slotPool),
    [classSets, slotPool]
  );
  const slotById = useMemo(() => buildSlotById(slotPool), [slotPool]);
  const cancelIndex = useMemo(() => buildCancelIndex(adjustments || []), [adjustments]);
  const sessionCtx = useMemo(
    () => ({
      classSets: classSets || [],
      allSlots: slotPool,
      // sessionCount 側の索引キャッシュ (未指定なら向こうで作られる)。
      _cohortIndex: cohortIndex,
      _slotById: slotById,
      _classSetIndex: classSetIndex,
      _classSetOwnerIndex: classSetOwnerIndex,
      _cancelIndex: cancelIndex,
      displayCutoff,
      // 期またぎ (前期/後期) の二重カウント防止と、期ごとの回数リセットに使う。
      timetables: timetables || [],
      isOffForGrade: helpers.isOffForGrade,
      biweeklyAnchors: biweeklyAnchors || [],
      // 隔週ローテーションを「実施されなかった週ぶんスキップする」補正に使う。
      // 休講 (holidays) と stopsClasses≠false のテスト期間 (examPeriods) が
      // 対象。振替は対象外。
      holidays: holidays || [],
      examPeriods: examPeriods || [],
      sessionOverrides: sessionOverrides || [],
      // 特別時程の部分休講 (1 限カット等) をカウント対象外にする。
      daySchedules: daySchedules || [],
      // コマ休講 (utils/slotCancel)。sessionCount は cancel 種別しか見ない
      adjustments: adjustments || [],
      // 開講日 1 限目のオリエン扱い (第1回を 2 限目に繰下げる) を有効にする。
      // 実際に適用するかは学年グループの設定 (表示期間設定の
      // orientationFirstDay。未設定なら中学部のみ) が決める。
      orientationOnFirstDay: true,
    }),
    [classSets, slotPool, cohortIndex, classSetIndex, classSetOwnerIndex, slotById, cancelIndex, displayCutoff, timetables, helpers, biweeklyAnchors, holidays, examPeriods, sessionOverrides, daySchedules, adjustments]
  );
  return { sessionCtx, ...helpers };
}
