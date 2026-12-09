// ─── 欠勤組み換えの下書きを第N回の計算に足す ──────────────────────
// 欠勤組み換え (AbsenceWorkflowView) の第N回は、ほかの画面 (ダッシュボード・
// 講師の月間・時間割表) と同じ ctx (hooks/useSessionCtx) で数え、下書きの
// コマ休講・回数補正 (と合同・移動・振替) を反映する点だけが違う。
//
// 以前は ctx を画面の中で手で組み立てていて、holidays / examPeriods /
// daySchedules が抜けていた (2026-12-09)。その結果、隔週の A/B が「休講・
// テスト期間で行われなかった週は送らない」補正を受けず (12/11 の中3S が ⑲)、
// 特別時程の部分休講も授業として数えていた (12/12 の 12:50・14:00 が第22回)。
// **ctx を手で組まないこと。** 共通の ctx に、ここで作る adjustments /
// sessionOverrides を `sessionCount.withSessionInputs` で差し替える。

/**
 * 下書きを保存済みの adjustments / sessionOverrides に足した、回数計算の入力を返す。
 * - 下書きで置き換わる同じ日・同じコマ・同じ種別の保存済み調整は外す
 * - 解除マーク (removedAdjustmentIds) の付いた保存済み調整も外す
 * - 下書きの回数補正は保存済みより後ろに並べる (同じ (コマ, 日) は下書きが勝つ。
 *   sessionCount の索引は後から入れた方を使う)
 * 下書きのレコードの id は負の数 (保存済みと重ならない)。
 * @param {object} args
 * @param {Record<string, object>} args.draftRows useAbsenceDraft の draft
 * @param {string} args.date "YYYY-MM-DD"
 * @param {object[]} [args.adjustments] 保存済み
 * @param {object[]} [args.sessionOverrides] 保存済み
 * @param {Set<number>} [args.removedAdjustmentIds]
 * @returns {{adjustments: object[], sessionOverrides: object[]}}
 */
export function mergeDraftSessionInputs({
  draftRows,
  date,
  adjustments,
  sessionOverrides,
  removedAdjustmentIds,
}) {
  const draftAdjustments = [];
  const draftOverrides = [];
  const overriding = {
    combine: new Set(),
    move: new Set(),
    reschedule: new Set(),
    cancel: new Set(),
  };
  let idBase = -1000;
  for (const [sidStr, row] of Object.entries(draftRows || {})) {
    if (!row) continue;
    const slotId = Number(sidStr);
    if (row.combine?.absorbedSlotIds?.length) {
      draftAdjustments.push({
        id: idBase--,
        date,
        type: "combine",
        slotId,
        combineSlotIds: [...row.combine.absorbedSlotIds],
        memo: "(draft)",
      });
      overriding.combine.add(slotId);
    }
    if (row.move?.targetTime) {
      draftAdjustments.push({
        id: idBase--,
        date,
        type: "move",
        slotId,
        targetTime: row.move.targetTime,
        memo: "(draft)",
      });
      overriding.move.add(slotId);
    }
    if (row.reschedule?.targetDate) {
      const entry = {
        id: idBase--,
        date,
        type: "reschedule",
        slotId,
        targetDate: row.reschedule.targetDate,
        memo: "(draft)",
      };
      if (row.reschedule.targetTime) entry.targetTime = row.reschedule.targetTime;
      if (row.reschedule.targetTeacher) entry.targetTeacher = row.reschedule.targetTeacher;
      draftAdjustments.push(entry);
      overriding.reschedule.add(slotId);
    }
    if (row.cancel) {
      // コマ休講の下書き: その日は実施なし (第N回を進めない) を先取りで反映
      draftAdjustments.push({ id: idBase--, date, type: "cancel", slotId, memo: "(draft)" });
      overriding.cancel.add(slotId);
    }
    if (row.override) {
      if (row.override.mode === "set" && Number.isFinite(Number(row.override.value))) {
        draftOverrides.push({
          id: idBase--,
          date,
          slotId,
          mode: "set",
          value: Number(row.override.value),
          memo: "(draft)",
        });
      } else if (row.override.mode === "skip") {
        const entry = { id: idBase--, date, slotId, mode: "skip", memo: "(draft)" };
        const d = Number(row.override.displayAs);
        if (Number.isFinite(d) && d > 0) entry.displayAs = d;
        draftOverrides.push(entry);
      }
    }
  }

  const removed = removedAdjustmentIds || new Set();
  const kept = (adjustments || []).filter((a) => {
    if (removed.has(a.id)) return false;
    if (a.date === date && overriding[a.type]?.has(a.slotId)) return false;
    return true;
  });

  return {
    adjustments: [...kept, ...draftAdjustments],
    sessionOverrides: [...(sessionOverrides || []), ...draftOverrides],
  };
}
