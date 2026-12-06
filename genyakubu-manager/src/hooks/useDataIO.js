import { useCallback } from "react";
import { fmtDate, INIT_HOLIDAYS, INIT_PART_TIME_STAFF, INIT_SLOTS, INIT_SUBJECTS, INIT_SUBJECT_CATEGORIES } from "../data";
import { useToasts } from "./useToasts";
import { useConfirm } from "./useConfirm";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_TIMETABLE,
  DEFAULT_DISPLAY_CUTOFF,
  migrateExportBundle,
  validateExportBundle,
} from "../utils/schema";
import {
  migrateDaySchedules,
  migrateDisplayCutoff,
  migrateExamPeriods,
  migrateExamPrepSchedules,
  migrateFuzokuPlan,
  migrateHolidays,
  migratePartTimeStaff,
  migrateSpecialEvents,
  migrateSubs,
} from "../utils/migrate";
import { detectOrphans, describeOrphanDetection } from "../utils/orphanCleanup";
import { sanitizeKanaMap } from "../utils/teacherKana";
import { migrateHandoverNotes } from "../utils/handoverNotes";
import { migrateOffsiteLessons } from "../utils/offsiteLessons";
import { migrateYobikoEvents } from "../utils/yobikoEvents";
import { EMPTY_SENIOR_KOSHU, migrateSeniorKoshu } from "../utils/seniorKoshu";
import { migrateTeacherAffiliations } from "../utils/teacherAffiliations";
import { migrateStaffLeave } from "../utils/staffLeave";
import { migrateCourseMapping } from "../utils/yoteihyo/courseMapping";
import { migrateYoteihyoConfirmed } from "../utils/yoteihyo/confirmations";
import { migrateCardForgets } from "../utils/cardForgets";
import { migrateTeacherAways } from "../utils/teacherAway";
import { migrateWorkNotes } from "../utils/workNotes";
import { migrateTeacherProfiles } from "../utils/teacherProfiles";
import { migrateTextProgressNotes } from "../utils/textProgressNotes";
import {
  DEFAULT_SPECIAL_EVENT_DISPLAY,
  normalizeSpecialEventDisplay,
} from "../utils/specialEventDisplay";

// Export / Import / Reset のロジック。
export function useDataIO({
  slots,
  holidays,
  biweeklyBase,
  biweeklyAnchors,
  adjustments,
  subs,
  partTimeStaff,
  subjectCategories,
  subjects,
  timetables,
  displayCutoff,
  examPeriods,
  examPrepSchedules,
  classSets,
  sessionOverrides,
  teacherSubjects,
  teacherKana,
  specialEvents,
  specialEventDisplay,
  extraLessons,
  daySchedules,
  fuzokuPlan,
  textProgressNotes,
  offsiteLessons,
  seniorKoshu,
  yobikoEvents,
  handoverNotes,
  handoverEnabled,
  teacherAffiliations,
  staffLeave,
  yoteihyoCourseMapping,
  yoteihyoConfirmed,
  cardForgets,
  teacherAways,
  workNotes,
  teacherProfiles,
  saveSlots,
  saveHolidays,
  saveBiweeklyBase,
  saveBiweeklyAnchors,
  saveAdjustments,
  saveSubs,
  savePartTimeStaff,
  saveSubjectCategories,
  saveSubjects,
  saveTimetables,
  saveDisplayCutoff,
  saveExamPeriods,
  saveExamPrepSchedules,
  saveClassSets,
  saveSessionOverrides,
  saveTeacherSubjects,
  saveTeacherKana,
  saveSpecialEvents,
  saveSpecialEventDisplay,
  saveExtraLessons,
  saveDaySchedules,
  saveFuzokuPlan,
  saveTextProgressNotes,
  saveOffsiteLessons,
  saveSeniorKoshu,
  saveYobikoEvents,
  saveHandoverNotes,
  saveTeacherAffiliations,
  saveStaffLeave,
  saveYoteihyoCourseMapping,
  saveYoteihyoConfirmed,
  saveCardForgets,
  saveTeacherAways,
  saveWorkNotes,
  saveTeacherProfiles,
  lsKeys,
  setImporting,
  setShowDataMgr,
  setSelected,
  setView,
  defaultView,
}) {
  const toasts = useToasts();
  const confirm = useConfirm();

  const handleExport = useCallback(() => {
    try {
      const data = JSON.stringify(
        {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          slots,
          holidays,
          biweeklyBase,
          biweeklyAnchors,
          adjustments,
          substitutions: subs,
          partTimeStaff,
          subjectCategories,
          subjects,
          timetables,
          displayCutoff,
          examPeriods,
          examPrepSchedules,
          classSets,
          sessionOverrides,
          teacherSubjects,
          teacherKana,
          specialEvents,
          // 講師の月間予定に出す種別 (全員共通の表示設定)
          specialEventDisplay,
          extraLessons,
          daySchedules,
          fuzokuPlan,
          // テキスト進度表 (中学) の日付ごとの注記
          textProgressNotes,
          offsiteLessons,
          // 高校部・予備校の講習 (期・時限・担当)
          seniorKoshu,
          // 予備校部の予定 (年間カレンダーの上半分)
          yobikoEvents,
          // 引継ぎメモは読める人 (管理者) が書き出すときだけ含める。閲覧者の
          // 書き出しに空配列を入れると、それを読み込んだときに消えてしまう
          ...(handoverEnabled ? { handoverNotes } : {}),
          teacherAffiliations,
          // 有給・半休も管理者だけが読めるデータ (引継ぎメモと同じ扱い)
          ...(handoverEnabled ? { staffLeave } : {}),
          // 予定表チェックの講座の対応・確認済みの食い違い
          yoteihyoMapping: yoteihyoCourseMapping,
          yoteihyoConfirmed,
          // バイトのカード忘れ (出退勤のカードを通し忘れた日)
          cardForgets,
          // 講師の不在期間
          teacherAways,
          // 作業メモ (Claude 用) と講師メモ
          workNotes,
          teacherProfiles,
          // 表示する時間割は日付で決まるので、端末ごとの選択 (旧 activeTimetableId)
          // は持ち出さない。旧バックアップに入っていても読み込みでは無視する
        },
        null,
        2
      );
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `genyakubu-backup-${fmtDate(new Date())}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toasts.success("バックアップをダウンロードしました");
    } catch (err) {
      console.error(err);
      toasts.error("エクスポートに失敗しました");
    }
  }, [slots, holidays, biweeklyBase, biweeklyAnchors, adjustments, subs, partTimeStaff, subjectCategories, subjects, timetables, displayCutoff, examPeriods, examPrepSchedules, classSets, sessionOverrides, teacherSubjects, teacherKana, specialEvents, specialEventDisplay, extraLessons, daySchedules, fuzokuPlan, textProgressNotes, offsiteLessons, seniorKoshu, yobikoEvents, handoverNotes, handoverEnabled, teacherAffiliations, staffLeave, yoteihyoCourseMapping, yoteihyoConfirmed, cardForgets, teacherAways, workNotes, teacherProfiles, toasts]);

  const handleImport = useCallback(
    async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const MAX_IMPORT_SIZE = 10 * 1024 * 1024; // 10 MB
      if (file.size > MAX_IMPORT_SIZE) {
        toasts.error("ファイルサイズが大きすぎます（上限: 10MB）");
        e.target.value = "";
        return;
      }
      if (file.type && !file.type.includes("json") && !file.name.endsWith(".json")) {
        toasts.error("JSONファイルを選択してください");
        e.target.value = "";
        return;
      }

      const ok = await confirm({
        title: "データのインポート",
        message: `「${file.name}」を読み込みます。\n現在のデータは上書きされます。よろしいですか？`,
        okLabel: "読み込む",
        tone: "danger",
      });
      if (!ok) {
        e.target.value = "";
        return;
      }
      setImporting(true);
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const raw = JSON.parse(ev.target.result);
          const migrated = migrateExportBundle(raw);
          const result = validateExportBundle(migrated);
          if (!result.ok) {
            console.error("[import] validation failed:", result);
            toasts.error(`インポートに失敗: ${result.error}`);
            return;
          }
          const d = result.data;
          // 参照先の無いレコード (古いバックアップの孤立データ) は拒否せず
          // 取り込み、件数を案内する。掃除は下の detectOrphans → 同じ画面の
          // 「孤立データ掃除」で (2026-09-04: 以前は丸ごと拒否していて、
          // 反映で孤立が残ったバックアップが復元できなかった)
          if (result.warnings?.length) {
            console.warn("[import] referential warnings:", result.warnings);
          }
          if (Array.isArray(d.slots)) saveSlots(d.slots);
          if (Array.isArray(d.holidays)) saveHolidays(migrateHolidays(d.holidays));
          if (d.biweeklyBase) saveBiweeklyBase(d.biweeklyBase);
          if (Array.isArray(d.biweeklyAnchors)) saveBiweeklyAnchors(d.biweeklyAnchors);
          if (Array.isArray(d.adjustments)) saveAdjustments(d.adjustments);
          if (Array.isArray(d.substitutions)) saveSubs(migrateSubs(d.substitutions));
          if (Array.isArray(d.partTimeStaff))
            savePartTimeStaff(migratePartTimeStaff(d.partTimeStaff));
          if (Array.isArray(d.subjectCategories)) saveSubjectCategories(d.subjectCategories);
          if (Array.isArray(d.subjects)) saveSubjects(d.subjects);
          if (Array.isArray(d.timetables)) saveTimetables(d.timetables);
          // migrate を通す (cohorts 等の後付けフィールド補完)。他リソースは
          // import 時に migrate 済みなのに displayCutoff だけ素通しだった
          if (d.displayCutoff && d.displayCutoff.groups)
            saveDisplayCutoff(migrateDisplayCutoff(d.displayCutoff));
          if (Array.isArray(d.examPeriods)) saveExamPeriods(migrateExamPeriods(d.examPeriods));
          if (Array.isArray(d.examPrepSchedules) && saveExamPrepSchedules)
            saveExamPrepSchedules(migrateExamPrepSchedules(d.examPrepSchedules));
          if (Array.isArray(d.classSets)) saveClassSets(d.classSets);
          if (Array.isArray(d.sessionOverrides)) saveSessionOverrides(d.sessionOverrides);
          if (Array.isArray(d.specialEvents) && saveSpecialEvents) {
            saveSpecialEvents(migrateSpecialEvents(d.specialEvents));
          }
          // 表示設定も旧バックアップには無い (v24 より前) ので、欠けているときは
          // 現状維持 — 既定値で上書きしない
          if (d.specialEventDisplay && typeof d.specialEventDisplay === "object" && saveSpecialEventDisplay) {
            saveSpecialEventDisplay(normalizeSpecialEventDisplay(d.specialEventDisplay));
          }
          if (Array.isArray(d.extraLessons) && saveExtraLessons) {
            saveExtraLessons(d.extraLessons);
          }
          if (Array.isArray(d.daySchedules) && saveDaySchedules) {
            saveDaySchedules(migrateDaySchedules(d.daySchedules));
          }
          // 旧バックアップには fuzokuPlan が無い (附属の授業予定より前) ので、
          // 欠けているときは現状維持 — 空で上書きしない (teacherKana と同じ)
          if (d.fuzokuPlan && typeof d.fuzokuPlan === "object" && !Array.isArray(d.fuzokuPlan) && saveFuzokuPlan) {
            saveFuzokuPlan(migrateFuzokuPlan(d.fuzokuPlan));
          }
          // テキスト進度表の注記も旧バックアップには無い (v32 より前) ので、欠けている
          // ときは現状維持 — 空で上書きしない
          if (
            d.textProgressNotes &&
            typeof d.textProgressNotes === "object" &&
            !Array.isArray(d.textProgressNotes) &&
            saveTextProgressNotes
          ) {
            saveTextProgressNotes(migrateTextProgressNotes(d.textProgressNotes));
          }
          // 他校舎の授業も旧バックアップには無い (v21 より前) ので、欠けている
          // ときは現状維持 — 空で上書きしない
          if (Array.isArray(d.offsiteLessons) && saveOffsiteLessons) {
            saveOffsiteLessons(migrateOffsiteLessons(d.offsiteLessons));
          }
          // 高校部・予備校の講習も旧バックアップには無い (v28 より前) ので、欠けて
          // いるときは現状維持 — 空で上書きしない
          if (d.seniorKoshu && typeof d.seniorKoshu === "object" && !Array.isArray(d.seniorKoshu) && saveSeniorKoshu) {
            saveSeniorKoshu(migrateSeniorKoshu(d.seniorKoshu));
          }
          // 予備校部の予定も旧バックアップには無い (v25 より前) ので、欠けている
          // ときは現状維持 — 空で上書きしない
          if (Array.isArray(d.yobikoEvents) && saveYobikoEvents) {
            saveYobikoEvents(migrateYobikoEvents(d.yobikoEvents));
          }
          // 引継ぎメモも欠けているときは現状維持 (旧バックアップ・閲覧者の書き出し)
          if (Array.isArray(d.handoverNotes) && handoverEnabled && saveHandoverNotes) {
            saveHandoverNotes(migrateHandoverNotes(d.handoverNotes));
          }
          // 講師の所属・有給・半休も旧バックアップには無い (v22 より前) ので、
          // 欠けているときは現状維持 — 空で上書きしない
          if (Array.isArray(d.teacherAffiliations) && saveTeacherAffiliations) {
            saveTeacherAffiliations(migrateTeacherAffiliations(d.teacherAffiliations));
          }
          if (d.staffLeave && typeof d.staffLeave === "object" && handoverEnabled && saveStaffLeave) {
            saveStaffLeave(migrateStaffLeave(d.staffLeave));
          }
          // 予定表チェックの講座の対応・確認済みも旧バックアップには無い (v23 より前)
          // ので、欠けているときは現状維持 — 空で上書きしない
          if (Array.isArray(d.yoteihyoMapping) && saveYoteihyoCourseMapping) {
            saveYoteihyoCourseMapping(migrateCourseMapping(d.yoteihyoMapping));
          }
          if (Array.isArray(d.yoteihyoConfirmed) && saveYoteihyoConfirmed) {
            saveYoteihyoConfirmed(migrateYoteihyoConfirmed(d.yoteihyoConfirmed));
          }
          // カード忘れも旧バックアップには無い (v27 より前) ので、欠けているときは
          // 現状維持 — 空で上書きしない
          if (Array.isArray(d.cardForgets) && saveCardForgets) {
            saveCardForgets(migrateCardForgets(d.cardForgets));
          }
          // 講師の不在期間も旧バックアップには無い (v30 より前) ので、欠けているときは
          // 現状維持 — 空で上書きしない
          if (Array.isArray(d.teacherAways) && saveTeacherAways) {
            saveTeacherAways(migrateTeacherAways(d.teacherAways));
          }
          // 作業メモ・講師メモも旧バックアップには無い (v31 より前) ので、欠けている
          // ときは現状維持 — 空で上書きしない
          if (d.workNotes && typeof d.workNotes === "object" && !Array.isArray(d.workNotes) && saveWorkNotes) {
            saveWorkNotes(migrateWorkNotes(d.workNotes));
          }
          if (Array.isArray(d.teacherProfiles) && saveTeacherProfiles) {
            saveTeacherProfiles(migrateTeacherProfiles(d.teacherProfiles));
          }
          if (d.teacherSubjects && typeof d.teacherSubjects === "object" && !Array.isArray(d.teacherSubjects)) {
            saveTeacherSubjects(d.teacherSubjects);
          }
          // 旧バックアップには teacherKana が無い (よみ機能より前) ので、
          // 欠けているときは現状維持 — 空 map で上書きしない
          if (d.teacherKana && typeof d.teacherKana === "object" && !Array.isArray(d.teacherKana) && saveTeacherKana) {
            saveTeacherKana(sanitizeKanaMap(d.teacherKana));
          }
          toasts.success("データをインポートしました");

          // 古いバックアップには cascade 削除前の孤立データが含まれることが
          // ある。導入直後にユーザが気付けるよう件数を案内 (削除は強制しない)。
          // 検出件数 > 0 なら「孤立データ掃除」ボタンが同モーダル内にあるので
          // モーダルは閉じずに残す。0 件ならスムーズに閉じる。
          const orphanCounts = detectOrphans({
            slots: Array.isArray(d.slots) ? d.slots : [],
            subs: Array.isArray(d.substitutions) ? d.substitutions : [],
            adjustments: Array.isArray(d.adjustments) ? d.adjustments : [],
            sessionOverrides: Array.isArray(d.sessionOverrides)
              ? d.sessionOverrides
              : [],
            classSets: Array.isArray(d.classSets) ? d.classSets : [],
            holidays: Array.isArray(d.holidays) ? d.holidays : [],
          });
          if (orphanCounts.total > 0) {
            toasts.info(
              `参照先が消えた孤立データを ${orphanCounts.total} 件検出しました (${describeOrphanDetection(orphanCounts)})。同じ画面の「孤立データ掃除」で整理できます。`,
              { duration: 10000 }
            );
          } else if (result.warnings?.length) {
            // detectOrphans が見ないもの (subjects の categoryId 等)
            toasts.info(
              `参照先の無いデータが ${result.warnings.length} 件あります: ${result.warnings[0]}`,
              { duration: 10000 }
            );
          } else {
            setShowDataMgr(false);
          }
        } catch (err) {
          console.error(err);
          toasts.error("JSONファイルの読み込みに失敗しました");
        } finally {
          setImporting(false);
        }
      };
      reader.onerror = () => {
        setImporting(false);
        toasts.error("ファイル読み込み中にエラーが発生しました");
      };
      reader.readAsText(file);
      e.target.value = "";
    },
    [
      confirm,
      toasts,
      saveSlots,
      saveHolidays,
      saveBiweeklyBase,
      saveBiweeklyAnchors,
      saveAdjustments,
      saveSubs,
      savePartTimeStaff,
      saveSubjectCategories,
      saveSubjects,
      saveTimetables,
      saveDisplayCutoff,
      saveExamPeriods,
      saveExamPrepSchedules,
      saveClassSets,
      saveSessionOverrides,
      saveTeacherSubjects,
      saveTeacherKana,
      saveSpecialEvents,
      saveSpecialEventDisplay,
      saveExtraLessons,
      saveDaySchedules,
      saveFuzokuPlan,
      saveTextProgressNotes,
      saveOffsiteLessons,
      saveSeniorKoshu,
      saveYobikoEvents,
      saveHandoverNotes,
      saveTeacherAffiliations,
      saveStaffLeave,
      saveYoteihyoCourseMapping,
      saveYoteihyoConfirmed,
      saveCardForgets,
      saveTeacherAways,
      saveWorkNotes,
      saveTeacherProfiles,
      handoverEnabled,
      setImporting,
      setShowDataMgr,
    ]
  );

  const handleReset = useCallback(async () => {
    const ok = await confirm({
      title: "データの初期化",
      message:
        "データを初期状態に戻しますか？\n現在のデータは失われます。\n(引継ぎメモ・有給・半休・カード忘れの記録・作業メモ・講師メモは残ります)",
      okLabel: "初期化",
      tone: "danger",
    });
    if (!ok) return;
    // 引継ぎメモ・有給・半休は消さない。初期化は時間割まわりのやり直しのための
    // 操作で、何年も書き溜めた引継ぎや休暇の記録を巻き添えにしない
    // (消すなら画面から 1 件ずつ)。バイト出勤表の金額入りのパスワード (管理者が
    // 決めた設定) と、バイトのカード忘れ (給与の締めで経理が見る記録) も残す
    const keep = new Set([
      lsKeys.handoverNotes,
      lsKeys.staffLeave,
      lsKeys.partTimeAttendanceSettings,
      lsKeys.cardForgets,
      // 作業メモ (Claude 用) と講師メモも時間割のやり直しの巻き添えにしない
      lsKeys.workNotes,
      lsKeys.teacherProfiles,
    ]);
    Object.values(lsKeys)
      .filter((k) => !keep.has(k))
      .forEach((k) => localStorage.removeItem(k));
    saveSlots(INIT_SLOTS);
    saveHolidays(INIT_HOLIDAYS);
    saveBiweeklyBase("");
    saveBiweeklyAnchors([]);
    saveAdjustments([]);
    saveSubs([]);
    savePartTimeStaff(INIT_PART_TIME_STAFF);
    saveSubjectCategories(INIT_SUBJECT_CATEGORIES);
    saveSubjects(INIT_SUBJECTS);
    saveTimetables([DEFAULT_TIMETABLE]);
    saveDisplayCutoff(DEFAULT_DISPLAY_CUTOFF);
    saveExamPeriods([]);
    if (saveExamPrepSchedules) saveExamPrepSchedules([]);
    saveClassSets([]);
    saveSessionOverrides([]);
    if (saveSpecialEvents) saveSpecialEvents([]);
    if (saveSpecialEventDisplay) saveSpecialEventDisplay(DEFAULT_SPECIAL_EVENT_DISPLAY);
    if (saveExtraLessons) saveExtraLessons([]);
    if (saveDaySchedules) saveDaySchedules([]);
    if (saveFuzokuPlan) saveFuzokuPlan({ notes: {}, tests: {} });
    if (saveTextProgressNotes) saveTextProgressNotes({});
    if (saveOffsiteLessons) saveOffsiteLessons([]);
    if (saveSeniorKoshu) saveSeniorKoshu(EMPTY_SENIOR_KOSHU);
    if (saveYobikoEvents) saveYobikoEvents([]);
    // 講師の不在期間は時間割まわりの予定 (休講日・他校舎の授業と同じ) なので消す
    if (saveTeacherAways) saveTeacherAways([]);
    // localStorage キーの removeItem だけでは React state と Firebase 側が
    // 残り、リロード / 他端末同期で復活してしまうので save で明示的に空にする
    // (export / import には含まれるのに reset だけ漏れていた)
    saveTeacherSubjects({});
    if (saveTeacherKana) saveTeacherKana({});
    if (saveTeacherAffiliations) saveTeacherAffiliations([]);
    // 予定表チェックの講座の対応はコマの科目名を指すので、時間割と一緒にやり直す
    if (saveYoteihyoCourseMapping) saveYoteihyoCourseMapping([]);
    if (saveYoteihyoConfirmed) saveYoteihyoConfirmed([]);
    setSelected(null);
    setView(defaultView);
    setShowDataMgr(false);
    toasts.success("データを初期化しました");
  }, [
    confirm,
    toasts,
    lsKeys,
    saveSlots,
    saveHolidays,
    saveBiweeklyBase,
    saveBiweeklyAnchors,
    saveAdjustments,
    saveSubs,
    savePartTimeStaff,
    saveSubjectCategories,
    saveSubjects,
    saveTimetables,
    saveDisplayCutoff,
    saveExamPeriods,
    saveExamPrepSchedules,
    saveClassSets,
    saveSessionOverrides,
    saveTeacherSubjects,
    saveTeacherKana,
    saveSpecialEvents,
    saveSpecialEventDisplay,
    saveExtraLessons,
    saveDaySchedules,
    saveFuzokuPlan,
    saveTextProgressNotes,
    saveOffsiteLessons,
    saveSeniorKoshu,
    saveYobikoEvents,
    saveTeacherAways,
    saveTeacherAffiliations,
    saveYoteihyoCourseMapping,
    saveYoteihyoConfirmed,
    setSelected,
    setView,
    setShowDataMgr,
    defaultView,
  ]);

  return { handleExport, handleImport, handleReset, migrateHolidays, migratePartTimeStaff, migrateSubs };
}

// Re-export migrate functions for convenience
export {
  migrateDaySchedules,
  migrateDisplayCutoff,
  migrateExamPeriods,
  migrateExamPrepSchedules,
  migrateFuzokuPlan,
  migrateHolidays,
  migratePartTimeStaff,
  migrateSpecialEvents,
  migrateSubs,
};
