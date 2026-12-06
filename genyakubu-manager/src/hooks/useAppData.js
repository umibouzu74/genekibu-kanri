import { useCallback, useEffect, useRef } from "react";
import {
  INIT_HOLIDAYS,
  INIT_PART_TIME_STAFF,
  INIT_SLOTS,
  INIT_SUBJECTS,
  INIT_SUBJECT_CATEGORIES,
} from "../data";
import { useSyncedStorage, useSyncedStorageRaw } from "./useSyncedStorage";
import { useLocalStorage } from "./useLocalStorage";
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
} from "./useDataIO";
import { DEFAULT_TIMETABLE, DEFAULT_DISPLAY_CUTOFF } from "../utils/schema";
import { DEFAULT_EVENT_VISIBILITY } from "../components/EventVisibilityToggles";
import { sanitizeKanaMap } from "../utils/teacherKana";
import { LS } from "../constants/storageKeys";
import { isConfigured } from "../firebase/config";
import { migrateHandoverNotes } from "../utils/handoverNotes";
import { migrateOffsiteLessons } from "../utils/offsiteLessons";
import { migrateYobikoEvents } from "../utils/yobikoEvents";
import { EMPTY_SENIOR_KOSHU, migrateSeniorKoshu } from "../utils/seniorKoshu";
import { migrateTeacherAffiliations } from "../utils/teacherAffiliations";
import { EMPTY_STAFF_LEAVE, migrateStaffLeave } from "../utils/staffLeave";
import { migrateCourseMapping } from "../utils/yoteihyo/courseMapping";
import { migrateYoteihyoConfirmed } from "../utils/yoteihyo/confirmations";
import { DEFAULT_ATTENDANCE_SETTINGS, sanitizeAttendanceSettings } from "../utils/partTimeAttendanceSettings";
import { migrateCardForgets } from "../utils/cardForgets";
import { migrateTeacherAways } from "../utils/teacherAway";
import { EMPTY_WORK_NOTES, migrateWorkNotes } from "../utils/workNotes";
import { migrateTeacherProfiles } from "../utils/teacherProfiles";
import { migrateTextProgressNotes } from "../utils/textProgressNotes";
import {
  DEFAULT_SPECIAL_EVENT_DISPLAY,
  normalizeSpecialEventDisplay,
} from "../utils/specialEventDisplay";

// fuzokuPlan の既定値。useSyncedStorage の初期値は参照が変わらない方がよい
// (毎描画で新しいオブジェクトを渡さない)
const EMPTY_FUZOKU_PLAN = Object.freeze({ notes: {}, tests: {} });
const EMPTY_MAP = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);

/**
 * 管理者だけが読めるデータ (引継ぎメモ) を扱えるか。Firebase 未設定
 * (端末だけで使う) ときは読む人がその端末の持ち主だけなので常に可
 */
export const canUseAdminData = (isAdmin) => Boolean(isAdmin) || !isConfigured;

// ─── 本体の永続 state をまとめて持つフック ────────────────────────
// App.jsx にあった 20 本 (現在は 28 本) の useSyncedStorage (+ 端末限定の eventVisibility) と
// 保存エラーの通知をここへ移した (2026-09-04)。宣言の中身・キー・migrate は
// 移動前と同じ。App は返り値を分割代入して使う。
//
// 新しい永続 state を足すときはここに宣言を足し、return にも並べる。
// 同期するキーは database.rules.json にも足すこと (列挙制)。
export function useAppData({ toasts, isAdmin }) {
  // Flags to avoid spamming the same toast on every subsequent save.
  const syncAuthNotifiedRef = useRef(false);
  // 権限以外のクラウド書込失敗 / 端末保存失敗も同じく 1 回だけ知らせる
  // (ネットワーク断で連続失敗すると toast が積み上がる)。成功が戻る経路は
  // 無いので 30 秒で再通知できるようにしておく
  const syncFailNotifiedAtRef = useRef(0);

  const onStorageError = useCallback(
    (err, phase) => {
      if (phase === "quota") {
        toasts.error(
          "保存領域の上限に達しました。データ管理からエクスポートして古いデータを整理してください。"
        );
      } else if (phase === "load") {
        toasts.error(
          `保存データの読み込みに失敗しました: ${err?.message || err}`
        );
      } else if (phase === "sync-auth") {
        if (!syncAuthNotifiedRef.current) {
          syncAuthNotifiedRef.current = true;
          toasts.error(
            "クラウドへの書込が拒否されました。管理者ログインが必要です（端末にはローカル保存されています）。"
          );
        }
      } else if (phase === "sync" || phase === "save") {
        // 以前はフッタの同期ドットが赤くなるだけで、気付けなかった
        const now = Date.now();
        if (now - syncFailNotifiedAtRef.current < 30000) return;
        syncFailNotifiedAtRef.current = now;
        toasts.error(
          phase === "sync"
            ? "クラウドへの保存に失敗しました（端末には保存済み。接続が戻れば自動で再送されます）"
            : `端末への保存に失敗しました: ${err?.message || err}`
        );
      }
    },
    [toasts]
  );

  useEffect(() => {
    if (isAdmin) syncAuthNotifiedRef.current = false;
  }, [isAdmin]);

  // ─── Persisted state (synced with Firebase when configured) ───────
  const [slots, saveSlots] = useSyncedStorage(LS.slots, INIT_SLOTS, {
    onError: onStorageError,
  });
  const [holidays, saveHolidays] = useSyncedStorage(LS.holidays, INIT_HOLIDAYS, {
    migrate: migrateHolidays,
    onError: onStorageError,
  });
  const [subs, saveSubs] = useSyncedStorage(LS.subs, [], {
    migrate: migrateSubs,
    onError: onStorageError,
  });
  const [partTimeStaff, savePartTimeStaff] = useSyncedStorage(
    LS.partTime,
    INIT_PART_TIME_STAFF,
    { migrate: migratePartTimeStaff, onError: onStorageError }
  );
  const [subjectCategories, saveSubjectCategories] = useSyncedStorage(
    LS.subjectCategories,
    INIT_SUBJECT_CATEGORIES,
    { onError: onStorageError }
  );
  const [subjects, saveSubjects] = useSyncedStorage(LS.subjects, INIT_SUBJECTS, {
    onError: onStorageError,
  });
  const [biweeklyBase, saveBiweeklyBase] = useSyncedStorageRaw(LS.biweeklyBase, "", {
    onError: onStorageError,
  });
  const [biweeklyAnchors, saveBiweeklyAnchors] = useSyncedStorage(
    LS.biweeklyAnchors,
    [],
    { onError: onStorageError }
  );
  const [adjustments, saveAdjustments] = useSyncedStorage(
    LS.adjustments,
    [],
    { onError: onStorageError }
  );
  const [timetables, saveTimetables] = useSyncedStorage(
    LS.timetables,
    [DEFAULT_TIMETABLE],
    { onError: onStorageError }
  );
  const [displayCutoff, saveDisplayCutoff] = useSyncedStorage(
    LS.displayCutoff,
    DEFAULT_DISPLAY_CUTOFF,
    { migrate: migrateDisplayCutoff, onError: onStorageError }
  );
  const [examPeriods, saveExamPeriods] = useSyncedStorage(
    LS.examPeriods,
    [],
    { migrate: migrateExamPeriods, onError: onStorageError }
  );
  const [examPrepSchedules, saveExamPrepSchedules] = useSyncedStorage(
    LS.examPrepSchedules,
    [],
    { migrate: migrateExamPrepSchedules, onError: onStorageError }
  );
  const [classSets, saveClassSets] = useSyncedStorage(
    LS.classSets,
    [],
    { onError: onStorageError }
  );
  const [sessionOverrides, saveSessionOverrides] = useSyncedStorage(
    LS.sessionOverrides,
    [],
    { onError: onStorageError }
  );
  const [teacherSubjects, saveTeacherSubjects] = useSyncedStorage(
    LS.teacherSubjects,
    {},
    { onError: onStorageError }
  );
  const [teacherKana, saveTeacherKana] = useSyncedStorage(
    LS.teacherKana,
    {},
    { migrate: sanitizeKanaMap, onError: onStorageError }
  );
  const [specialEvents, saveSpecialEvents] = useSyncedStorage(
    LS.specialEvents,
    [],
    { migrate: migrateSpecialEvents, onError: onStorageError }
  );
  // 特別イベントの表示設定 (講師の月間予定に出す種別)。全員共通なので同期する。
  // RTDB は空の {} を消すので、読み込みで全種別の真偽値を必ず埋める
  const [specialEventDisplay, saveSpecialEventDisplay] = useSyncedStorage(
    LS.specialEventDisplay,
    DEFAULT_SPECIAL_EVENT_DISPLAY,
    { migrate: normalizeSpecialEventDisplay, onError: onStorageError }
  );
  const [extraLessons, saveExtraLessons] = useSyncedStorage(
    LS.extraLessons,
    [],
    { onError: onStorageError }
  );
  const [daySchedules, saveDaySchedules] = useSyncedStorage(
    LS.daySchedules,
    [],
    { migrate: migrateDaySchedules, onError: onStorageError }
  );
  // 附属の授業予定 (学校メモ + 確認テストの手動指定)。日付キーの map なので
  // 既定値はオブジェクト (decodeFromServer が形を決めるのに使う)
  const [fuzokuPlan, saveFuzokuPlan] = useSyncedStorage(
    LS.fuzokuPlan,
    EMPTY_FUZOKU_PLAN,
    { migrate: migrateFuzokuPlan, onError: onStorageError }
  );
  // テキスト進度表 (中学) の日付ごとの注記。日付キーの map
  const [textProgressNotes, saveTextProgressNotes] = useSyncedStorage(
    LS.textProgressNotes,
    EMPTY_MAP,
    { migrate: migrateTextProgressNotes, onError: onStorageError }
  );
  // 他校舎の授業 (講師が他の校舎・学校で授業をする曜日・時刻・期間)。
  // RTDB が落とす days / skipDates を migrate で補う
  const [offsiteLessons, saveOffsiteLessons] = useSyncedStorage(
    LS.offsiteLessons,
    EMPTY_LIST,
    { migrate: migrateOffsiteLessons, onError: onStorageError }
  );
  // 高校部・予備校の講習 (期・時限・担当)。講師の月間に出すので閲覧者も読める appData/。
  // RTDB が消す空の配列を migrate で補う
  const [seniorKoshu, saveSeniorKoshu] = useSyncedStorage(
    LS.seniorKoshu,
    EMPTY_SENIOR_KOSHU,
    { migrate: migrateSeniorKoshu, onError: onStorageError }
  );
  // 予備校部の予定 (年間カレンダーの上半分)。閲覧者も読める appData/
  const [yobikoEvents, saveYobikoEvents] = useSyncedStorage(
    LS.yobikoEvents,
    EMPTY_LIST,
    { migrate: migrateYobikoEvents, onError: onStorageError }
  );
  // 講師の所属 (年度ごとの区分の変更)。組織の区分なので閲覧者も読める appData/
  const [teacherAffiliations, saveTeacherAffiliations] = useSyncedStorage(
    LS.teacherAffiliations,
    EMPTY_LIST,
    { migrate: migrateTeacherAffiliations, onError: onStorageError }
  );
  // 予定表チェックの講座の対応・確認済み (対応不要) の食い違い。PC と iPad で
  // 同じ予定表を見るので同期する (以前の講座の対応は端末だけ。画面が引き継ぐ)
  const [yoteihyoCourseMapping, saveYoteihyoCourseMapping] = useSyncedStorage(
    LS.yoteihyoCourseMapping,
    EMPTY_LIST,
    { migrate: migrateCourseMapping, onError: onStorageError }
  );
  const [yoteihyoConfirmed, saveYoteihyoConfirmed] = useSyncedStorage(
    LS.yoteihyoConfirmed,
    EMPTY_LIST,
    { migrate: migrateYoteihyoConfirmed, onError: onStorageError }
  );
  // バイト出勤表の共有設定 (金額入りの Excel のパスワード。管理者が決めて全端末共通)。
  // 閲覧用の端末 (経理) も金額入りを書き出すので appData/ に置く (強さは問わない)
  const [attendanceSettings, saveAttendanceSettings] = useSyncedStorage(
    LS.partTimeAttendanceSettings,
    DEFAULT_ATTENDANCE_SETTINGS,
    { migrate: sanitizeAttendanceSettings, onError: onStorageError }
  );
  // バイトのカード忘れ (出退勤のカードを通し忘れた日)。書くのは管理者 (責任者)、
  // 経理 (閲覧者) がバイト出勤表・講師の月間で見るので appData/ に置く
  const [cardForgets, saveCardForgets] = useSyncedStorage(LS.cardForgets, EMPTY_LIST, {
    migrate: migrateCardForgets,
    onError: onStorageError,
  });
  // 講師の不在期間 (講師 × 期間)。代行を探す人・講習を組む人が見るので閲覧者も
  // 読める appData/。授業は動かさない目印 (utils/teacherAway)
  const [teacherAways, saveTeacherAways] = useSyncedStorage(LS.teacherAways, EMPTY_LIST, {
    migrate: migrateTeacherAways,
    onError: onStorageError,
  });
  // 作業メモ (Claude 用: 方針・進行中・作業ログ)。Claude が毎回読むので閲覧者も
  // 読める appData/ (書き込みは管理者だけ = 画面の側で canEdit)。RTDB が消す空の
  // 配列は migrate で補う (utils/workNotes)
  const [workNotes, saveWorkNotes] = useSyncedStorage(LS.workNotes, EMPTY_WORK_NOTES, {
    migrate: migrateWorkNotes,
    onError: onStorageError,
  });
  // 講師メモ (先生ごとの事情・フラグ・担当したい / 避けたいクラス)。講習時間割作成・
  // 出勤可能調査が読み、講師の月間 (管理者向け) にも出す。閲覧者も読める appData/
  const [teacherProfiles, saveTeacherProfiles] = useSyncedStorage(LS.teacherProfiles, EMPTY_LIST, {
    migrate: migrateTeacherProfiles,
    onError: onStorageError,
  });
  // 引継ぎメモ (責任者 → 後任)。閲覧者 (匿名ログイン) は appData/ を全部
  // 読めるので、管理者だけが読める adminData/ に置き、管理者のときだけ購読する。
  // 有給・半休も同じ (人事の記録)。handoverEnabled = 管理者だけのデータを扱えるか
  const handoverEnabled = canUseAdminData(isAdmin);
  const [handoverNotes, saveHandoverNotes] = useSyncedStorage(
    LS.handoverNotes,
    EMPTY_LIST,
    {
      migrate: migrateHandoverNotes,
      onError: onStorageError,
      root: "adminData",
      enabled: handoverEnabled,
    }
  );
  const [staffLeave, saveStaffLeave] = useSyncedStorage(LS.staffLeave, EMPTY_STAFF_LEAVE, {
    migrate: migrateStaffLeave,
    onError: onStorageError,
    root: "adminData",
    enabled: handoverEnabled,
  });
  // 表示トグルは「人 (端末) 単位の見え方」が望ましいので、Firebase 同期せず
  // localStorage 限定にする (高校部担当 / 担当外で初期表示が違うのを許容)。
  const [eventVisibility, saveEventVisibility] = useLocalStorage(
    LS.eventVisibility,
    DEFAULT_EVENT_VISIBILITY,
    { onError: onStorageError }
  );

  return {
    onStorageError,
    slots,
    saveSlots,
    holidays,
    saveHolidays,
    subs,
    saveSubs,
    partTimeStaff,
    savePartTimeStaff,
    subjectCategories,
    saveSubjectCategories,
    subjects,
    saveSubjects,
    biweeklyBase,
    saveBiweeklyBase,
    biweeklyAnchors,
    saveBiweeklyAnchors,
    adjustments,
    saveAdjustments,
    timetables,
    saveTimetables,
    displayCutoff,
    saveDisplayCutoff,
    examPeriods,
    saveExamPeriods,
    examPrepSchedules,
    saveExamPrepSchedules,
    classSets,
    saveClassSets,
    sessionOverrides,
    saveSessionOverrides,
    teacherSubjects,
    saveTeacherSubjects,
    teacherKana,
    saveTeacherKana,
    specialEvents,
    saveSpecialEvents,
    specialEventDisplay,
    saveSpecialEventDisplay,
    extraLessons,
    saveExtraLessons,
    daySchedules,
    saveDaySchedules,
    fuzokuPlan,
    saveFuzokuPlan,
    textProgressNotes,
    saveTextProgressNotes,
    offsiteLessons,
    saveOffsiteLessons,
    seniorKoshu,
    saveSeniorKoshu,
    yobikoEvents,
    saveYobikoEvents,
    handoverNotes,
    saveHandoverNotes,
    handoverEnabled,
    teacherAffiliations,
    saveTeacherAffiliations,
    staffLeave,
    saveStaffLeave,
    yoteihyoCourseMapping,
    saveYoteihyoCourseMapping,
    yoteihyoConfirmed,
    saveYoteihyoConfirmed,
    attendanceSettings,
    saveAttendanceSettings,
    cardForgets,
    saveCardForgets,
    teacherAways,
    saveTeacherAways,
    workNotes,
    saveWorkNotes,
    teacherProfiles,
    saveTeacherProfiles,
    eventVisibility,
    saveEventVisibility,
  };
}
