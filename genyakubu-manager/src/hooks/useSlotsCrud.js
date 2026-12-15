import { useMemo } from "react";
import { useToasts } from "./useToasts";
import { useConfirm } from "./useConfirm";
import { nextNumericId } from "../utils/schema";
import { sortJa } from "../utils/sortJa";
import { sortTeacherNames } from "../utils/teacherKana";
import { BEHAVIOR } from "../constants/layout";
import { COMMON_GRADES } from "../constants/schools";
import {
  applyCohortCarryOver,
  applyMappingCarryOver,
  isGradeOnlyChange,
  planCohortCarryOver,
  planMappingCarryOver,
  sessionNumberChanges,
} from "../utils/slotGradeChange";
import { fmtMDWeekday } from "../utils/dateHelpers";
import { formatSessionNumber } from "../utils/sessionCount";
import { unlinkTogetherTo } from "../utils/togetherSlots";

// Slot の CRUD ロジック + SlotForm 用のサジェスト生成をまとめたフック。
// App 本体から約 120 行削減する。
export function useSlotsCrud({
  slots,
  saveSlots,
  subs,
  saveSubs,
  subjects,
  partTimeStaff,
  teacherKana = {},
  adjustments = [],
  saveAdjustments,
  sessionOverrides = [],
  saveSessionOverrides,
  holidays = [],
  saveHolidays,
  // コマの学年を変えたときの引き継ぎ (utils/slotGradeChange)。displayCutoff は
  // 読み込み後に時間割を補ったもの (App の displayCutoff)、sessionBase は
  // 回数計算の材料 (useSessionCtx と同じ)。渡さなければ引き継がない
  displayCutoff = null,
  saveDisplayCutoff,
  courseMapping = [],
  saveCourseMapping,
  sessionBase = null,
  today = null,
}) {
  const toasts = useToasts();
  const confirm = useConfirm();

  const nextId = () => nextNumericId(slots);

  // SlotForm 用のサジェスト集合 (時間帯・学年・教室・科目・講師)。
  const suggestions = useMemo(() => {
    const times = new Set();
    const grades = new Set();
    const rooms = new Set();
    const subjs = new Set();
    const teachers = new Set();
    for (const s of slots) {
      if (s.time) times.add(s.time);
      if (s.grade) grades.add(s.grade);
      if (s.room) rooms.add(s.room);
      if (s.subj) subjs.add(s.subj);
      if (s.teacher) teachers.add(s.teacher);
    }
    // 共通学年 (中1-3・附中・高1高2・高1-3) はまだどのコマにも無くても候補に
    // 出す (初めてその学年のコマを作る / 学年を付け替えるときに選べるように)
    for (const g of COMMON_GRADES) grades.add(g);
    for (const subj of subjects) if (subj.name) subjs.add(subj.name);
    for (const ps of partTimeStaff) if (ps.name) teachers.add(ps.name);
    return {
      times: sortJa([...times]),
      grades: sortJa([...grades]),
      rooms: sortJa([...rooms]),
      subjs: sortJa([...subjs]),
      teachers: sortTeacherNames([...teachers], teacherKana),
    };
  }, [slots, subjects, partTimeStaff, teacherKana]);

  const save = async (editSlot, f, setEditSlot) => {
    // Double booking detection
    const editingId = editSlot === "new" ? null : editSlot?.id;
    // 講師欄が空のコマ (いっしょに行うコマの付いていく側など) は比べない
    const conflicts = slots.filter(
      (s) =>
        !!(f.teacher || "").trim() &&
        s.id !== editingId &&
        s.teacher === f.teacher &&
        s.day === f.day &&
        s.time === f.time
    );
    if (conflicts.length > 0) {
      const list = conflicts
        .map(
          (c) =>
            `・${c.grade}${c.cls && c.cls !== "-" ? c.cls : ""} ${c.subj}${c.room ? ` (${c.room})` : ""}`
        )
        .join("\n");
      const ok = await confirm({
        title: "ダブルブッキングの可能性",
        message: `「${f.teacher}」は ${f.day}曜 ${f.time} に既に ${conflicts.length} 件のコマがあります:\n\n${list}\n\nこのまま保存しますか？`,
        okLabel: "保存する",
        tone: "danger",
      });
      if (!ok) return;
    }

    // 同一曜日での過度な連続コマ警告
    const sameDayCount =
      slots.filter(
        (s) => s.id !== editingId && s.teacher === f.teacher && s.day === f.day
      ).length + 1; // +1 for this slot
    if ((f.teacher || "").trim() && sameDayCount >= BEHAVIOR.SLOT_OVERLOAD_THRESHOLD) {
      toasts.info(
        `注意: ${f.teacher} は ${f.day}曜に ${sameDayCount} コマ目になります`
      );
    }

    // 学年だけを変えた (高3 → 高1-3 など) ときは、学年をキーにしている設定を
    // 引き継ぐ (コース別終講日・予定表チェックの講座の対応)。第N回が変わるなら
    // 保存の前に知らせる (学年グループ・休講・テスト期間の当たり方が変わるため)
    let cohortPlan = null;
    let mappingPlan = null;
    if (editSlot !== "new" && editSlot) {
      const before = slots.find((s) => s.id === editSlot.id) || editSlot;
      const after = { ...f, id: before.id };
      if (isGradeOnlyChange(before, after)) {
        cohortPlan = saveDisplayCutoff
          ? planCohortCarryOver({ before, after, slots, cohorts: displayCutoff?.cohorts })
          : null;
        mappingPlan = saveCourseMapping
          ? planMappingCarryOver({ before, after, slots, mapping: courseMapping })
          : null;
        const changes =
          sessionBase && today
            ? sessionNumberChanges({
                before,
                after,
                slots,
                base: { ...sessionBase, displayCutoff },
                afterDisplayCutoff: cohortPlan ? applyCohortCarryOver(displayCutoff, cohortPlan) : displayCutoff,
                today,
              })
            : [];
        if (changes.length > 0) {
          const fmt = (n) => (n > 0 ? formatSessionNumber(n) : "なし");
          const list = changes
            .slice(0, 8)
            .map((c) => `・${fmtMDWeekday(c.date)}: ${fmt(c.before)} → ${fmt(c.after)}`)
            .join("\n");
          const ok = await confirm({
            title: "第N回が変わります",
            message:
              `学年を「${before.grade}」から「${after.grade}」に変えると、このコマの回数が次のように変わります` +
              `（学年グループの開始日・学年を指定した休講やテスト期間の当たり方が変わるため）:\n\n${list}` +
              (changes.length > 8 ? `\n ほか ${changes.length - 8} 日` : "") +
              "\n\n続き番号のままにするには、保存した後に回数補正（第N回調整）かコマの「数え始め」で直してください。このまま保存しますか？",
            okLabel: "このまま保存する",
          });
          if (!ok) return;
        }
      }
    }

    if (editSlot === "new") {
      saveSlots([...slots, { ...f, id: nextId() }]);
      toasts.success("コマを追加しました");
    } else {
      saveSlots(slots.map((s) => (s.id === editSlot.id ? { ...f, id: s.id } : s)));
      const carried = [];
      if (cohortPlan && cohortPlan.mode !== "none") {
        saveDisplayCutoff((prev) => applyCohortCarryOver(prev, cohortPlan));
        carried.push(`コース別終講日 ${fmtMDWeekday(cohortPlan.to.date)}`);
      }
      if (mappingPlan) {
        saveCourseMapping((prev) => applyMappingCarryOver(prev, mappingPlan));
        carried.push(`予定表チェックの講座の対応 ${mappingPlan.courses.length} 件`);
      }
      if (carried.length > 0) {
        toasts.success(`コマを更新しました。${carried.join("・")}を「${f.grade}」に引き継ぎました`);
      } else {
        toasts.success("コマを更新しました");
      }
      if (cohortPlan?.mode === "none") {
        toasts.info(
          `「${editSlot.grade}」のときのコース別終講日 (${fmtMDWeekday(cohortPlan.from.date)}) は、` +
            "新しい学年ではどのコースにも入らないため引き継いでいません。必要なら時間割管理 → コース別終講日で設定してください"
        );
      }
    }
    setEditSlot(null);
  };

  const del = async (id) => {
    // K2f: slotId は Firebase 手編集等で文字列になりうる。schema の FK 検証
    // (toSlotIdKey) と同じく String 化で型を正規化して照合する (厳格 ===
    // だと文字列 slotId の関連データが cascade されず残る)
    const sameId = (v) => String(v) === String(id);
    const linkedSubs = subs.filter((s) => sameId(s.slotId));
    // 調整は (a) host が消える = 完全削除、(b) 吸収側として参照される = 該当 id を抜くだけ、
    // の 2 種類があるため、ユーザー説明用に分けてカウントする。
    const removedAdjustments = (adjustments || []).filter((a) => sameId(a.slotId));
    const updatedAdjustments = (adjustments || []).filter(
      (a) =>
        !sameId(a.slotId) &&
        a.type === "combine" &&
        Array.isArray(a.combineSlotIds) &&
        a.combineSlotIds.some(sameId)
    );
    const linkedOverrides = (sessionOverrides || []).filter((o) =>
      sameId(o.slotId)
    );
    // 休講日の例外 (この日は授業あり) は休講日を残して id だけ抜く
    const linkedHolidays = (holidays || []).filter(
      (h) => Array.isArray(h.excludeSlotIds) && h.excludeSlotIds.some(sameId)
    );
    const extras = [];
    if (linkedSubs.length) extras.push(`代行記録 ${linkedSubs.length} 件削除`);
    if (removedAdjustments.length)
      extras.push(`時間割調整 ${removedAdjustments.length} 件削除`);
    if (updatedAdjustments.length)
      extras.push(`合同授業 ${updatedAdjustments.length} 件からこのコマを除外`);
    if (linkedOverrides.length)
      extras.push(`回数補正 ${linkedOverrides.length} 件削除`);
    if (linkedHolidays.length)
      extras.push(`休講日 ${linkedHolidays.length} 件の例外からこのコマを除外`);
    // いっしょに行うコマとしてこのコマに結び付いているコマ (結び付けを外す)
    const { slots: slotsAfterUnlink, unlinkedIds } = unlinkTogetherTo(
      slots.filter((s) => s.id !== id),
      [id]
    );
    if (unlinkedIds.length)
      extras.push(`いっしょに行うコマ ${unlinkedIds.length} 件の結び付けを外す`);
    const extra = extras.length
      ? `\n※この操作で次のデータも更新されます:\n - ${extras.join("\n - ")}`
      : "";
    const ok = await confirm({
      title: "コマの削除",
      message: `このコマを削除しますか？${extra}`,
      okLabel: "削除",
      tone: "danger",
    });
    if (!ok) return;
    saveSlots(slotsAfterUnlink);
    if (linkedSubs.length) {
      saveSubs(subs.filter((s) => !sameId(s.slotId)));
    }
    if ((removedAdjustments.length || updatedAdjustments.length) && saveAdjustments) {
      const next = [];
      for (const adj of adjustments) {
        if (sameId(adj.slotId)) continue;
        if (
          adj.type === "combine" &&
          Array.isArray(adj.combineSlotIds) &&
          adj.combineSlotIds.some(sameId)
        ) {
          const remaining = adj.combineSlotIds.filter((sid) => !sameId(sid));
          if (remaining.length === 0) continue;
          next.push({ ...adj, combineSlotIds: remaining });
        } else {
          next.push(adj);
        }
      }
      saveAdjustments(next);
    }
    if (linkedOverrides.length && saveSessionOverrides) {
      saveSessionOverrides(sessionOverrides.filter((o) => !sameId(o.slotId)));
    }
    if (linkedHolidays.length && saveHolidays) {
      saveHolidays((prev) =>
        prev.map((h) => {
          if (!Array.isArray(h.excludeSlotIds) || !h.excludeSlotIds.some(sameId)) return h;
          const rest = h.excludeSlotIds.filter((v) => !sameId(v));
          const next = { ...h };
          if (rest.length > 0) next.excludeSlotIds = rest;
          else delete next.excludeSlotIds;
          return next;
        })
      );
    }
    const removedParts = [];
    if (linkedSubs.length) removedParts.push(`代行 ${linkedSubs.length} 件`);
    if (removedAdjustments.length)
      removedParts.push(`調整 ${removedAdjustments.length} 件`);
    if (linkedOverrides.length)
      removedParts.push(`回数補正 ${linkedOverrides.length} 件`);
    const updatedParts = [];
    if (updatedAdjustments.length)
      updatedParts.push(`合同 ${updatedAdjustments.length} 件を更新`);
    if (linkedHolidays.length)
      updatedParts.push(`休講日の例外 ${linkedHolidays.length} 件を更新`);
    if (unlinkedIds.length)
      updatedParts.push(`いっしょに行うコマ ${unlinkedIds.length} 件の結び付けを外`);
    let msg = "コマを削除しました";
    if (removedParts.length || updatedParts.length) {
      const segments = [];
      if (removedParts.length) segments.push(`${removedParts.join(" / ")} を削除`);
      if (updatedParts.length) segments.push(updatedParts.join(" / "));
      msg = `コマを削除し、${segments.join(" / ")}しました`;
    }
    toasts.success(msg);
  };

  return { save, del, suggestions };
}
