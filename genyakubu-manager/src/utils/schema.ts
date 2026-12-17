// ─── Schema / validation / migration helpers ──────────────────────
//
// The export bundle format:
//   {
//     schemaVersion: 6,
//     slots: Slot[],
//     holidays: Holiday[],
//     substitutions: Sub[],
//     partTimeStaff: PartTimeStaffObject[],
//     biweeklyBase: string,
//     biweeklyAnchors: BiweeklyAnchor[],
//     adjustments: ScheduleAdjustment[],
//     timetables: Timetable[],
//     displayCutoff: DisplayCutoff,
//     examPeriods: ExamPeriod[],
//   }

import type {
  BiweeklyAnchor,
  CardForget,
  TeacherAway,
  ClassSet,
  ClassSetUnit,
  CohortCutoff,
  CutoffGroup,
  DaySchedule,
  DisplayCutoff,
  ExamClassException,
  ExamPeriod,
  ExamPrepSchedule,
  ExportBundle,
  ExtraLesson,
  FuzokuPlan,
  HandoverNote,
  Holiday,
  OffsiteLesson,
  PartTimeStaffObject,
  ScheduleAdjustment,
  SeniorKoshuData,
  SessionOverride,
  Slot,
  SpecialEvent,
  StaffLeave,
  Subject,
  SubjectCategory,
  Substitute,
  TeacherAffiliationChange,
  TeacherProfile,
  WorkNotes,
  Timetable,
  ValidationResult,
  YobikoEvent,
  YoteihyoConfirmation,
  YoteihyoMappingEntry,
} from "../types";
import { SPECIAL_EVENT_TYPE_BY_KEY } from "../constants/specialEvents";
import { upgradeSpecialEventTypes } from "./specialEventTypes";

export const CURRENT_SCHEMA_VERSION = 33;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isIsoDate = (v: unknown): v is string =>
  isString(v) && ISO_DATE_RE.test(v);

// Type guards ------------------------------------------------------

export function isSlot(x: unknown): x is Slot {
  return (
    isObject(x) &&
    isNumber(x.id) &&
    isString(x.day) &&
    isString(x.time) &&
    isString(x.grade) &&
    isString(x.subj) &&
    isString(x.teacher) &&
    (x.timetableId === undefined || isNumber(x.timetableId)) &&
    (x.biweeklyAnchors === undefined ||
      (Array.isArray(x.biweeklyAnchors) &&
        (x.biweeklyAnchors as unknown[]).every((a) => isBiweeklyAnchor(a)))) &&
    (x.irregular === undefined || typeof x.irregular === "boolean") &&
    (x.separateWeekdayCount === undefined || typeof x.separateWeekdayCount === "boolean") &&
    (x.noOrientation === undefined || typeof x.noOrientation === "boolean") &&
    (x.sessionStartNumber === undefined || isNumber(x.sessionStartNumber)) &&
    (x.togetherSlotId === undefined || isNumber(x.togetherSlotId)) &&
    (x.onlyDates === undefined ||
      (Array.isArray(x.onlyDates) &&
        (x.onlyDates as unknown[]).every((d) => isIsoDate(d)))) &&
    (x.teacherChanges === undefined ||
      (Array.isArray(x.teacherChanges) &&
        (x.teacherChanges as unknown[]).every(
          (c) => isObject(c) && isIsoDate(c.from) && isString(c.teacher)
        )))
  );
}

export function isHoliday(x: unknown): x is Holiday {
  return (
    isObject(x) &&
    isString(x.date) &&
    (x.targetGrades === undefined || Array.isArray(x.targetGrades)) &&
    (x.subjKeywords === undefined || Array.isArray(x.subjKeywords)) &&
    (x.excludeSlotIds === undefined ||
      (Array.isArray(x.excludeSlotIds) &&
        (x.excludeSlotIds as unknown[]).every((i) => isNumber(i) || isString(i))))
  );
}

export function isSub(x: unknown): x is Substitute {
  return (
    isObject(x) &&
    isString(x.date) &&
    (isNumber(x.slotId) || isString(x.slotId)) &&
    typeof (x.originalTeacher ?? "") === "string" &&
    typeof (x.status ?? "") === "string"
  );
}

export function isSubjectCategory(x: unknown): x is SubjectCategory {
  return isObject(x) && isNumber(x.id) && isString(x.name);
}

export function isSubject(x: unknown): x is Subject {
  return (
    isObject(x) && isNumber(x.id) && isString(x.name) && isNumber(x.categoryId)
  );
}

export function isPartTimeStaffObject(x: unknown): x is PartTimeStaffObject {
  return isObject(x) && isString(x.name) && Array.isArray(x.subjectIds);
}

export function isBiweeklyAnchor(x: unknown): x is BiweeklyAnchor {
  return isObject(x) && isIsoDate(x.date) && x.weekType === "A";
}

export function isScheduleAdjustment(x: unknown): x is ScheduleAdjustment {
  if (
    !(
      isObject(x) &&
      isNumber(x.id) &&
      isString(x.date) &&
      isString(x.type) &&
      (x.type === "move" ||
        x.type === "combine" ||
        x.type === "reschedule" ||
        x.type === "cancel") &&
      isNumber(x.slotId)
    )
  ) {
    return false;
  }
  // reschedule は targetDate (ISO 形式) が必須
  if (x.type === "reschedule" && !isIsoDate(x.targetDate)) return false;
  // targetTeacher は省略可だが、入っていれば文字列であること
  if (x.targetTeacher !== undefined && !isString(x.targetTeacher)) return false;
  // targetRoom (振替先の教室) も同じく省略可・文字列
  if (x.targetRoom !== undefined && !isString(x.targetRoom)) return false;
  return true;
}

export function isTimetable(x: unknown): x is Timetable {
  return (
    isObject(x) &&
    isNumber(x.id) &&
    isString(x.name) &&
    isString(x.type) &&
    (x.type === "regular" || x.type === "koshu") &&
    (x.startDate === null || isString(x.startDate)) &&
    (x.endDate === null || isString(x.endDate)) &&
    Array.isArray(x.grades)
  );
}

export function isCutoffGroup(x: unknown): x is CutoffGroup {
  return (
    isObject(x) &&
    isString(x.label) &&
    Array.isArray(x.grades) &&
    (x.date === null || isString(x.date)) &&
    (x.startDate === undefined || x.startDate === null || isString(x.startDate)) &&
    // 開講日 1 限のオリエン扱い (未設定 = 中学部のみ有効の既定)
    (x.orientationFirstDay === undefined ||
      x.orientationFirstDay === null ||
      typeof x.orientationFirstDay === "boolean") &&
    // 効く時間割 (無い = 共通)
    (x.timetableId === undefined || x.timetableId === null || typeof x.timetableId === "number")
  );
}

export function isCohortCutoff(x: unknown): x is CohortCutoff {
  return (
    isObject(x) &&
    isString(x.id) &&
    isString(x.label) &&
    isString(x.grade) &&
    (x.date === null || isString(x.date))
  );
}

export function isDisplayCutoff(x: unknown): x is DisplayCutoff {
  return (
    isObject(x) &&
    Array.isArray(x.groups) &&
    x.groups.every((g: unknown) => isCutoffGroup(g)) &&
    (x.cohorts === undefined ||
      (Array.isArray(x.cohorts) &&
        x.cohorts.every((c: unknown) => isCohortCutoff(c))))
  );
}

export function isExamClassException(x: unknown): x is ExamClassException {
  if (!isObject(x)) return false;
  if (!isString(x.date)) return false;
  if (x.grades !== undefined) {
    if (!Array.isArray(x.grades)) return false;
    if (!(x.grades as unknown[]).every((g) => isString(g))) return false;
  }
  if (x.memo !== undefined && !isString(x.memo)) return false;
  return true;
}

export function isExamPeriod(x: unknown): x is ExamPeriod {
  if (
    !isObject(x) ||
    !isNumber(x.id) ||
    !isString(x.name) ||
    !isString(x.startDate) ||
    !isString(x.endDate) ||
    !Array.isArray(x.targetGrades)
  ) {
    return false;
  }
  if (x.classExceptions !== undefined) {
    if (!Array.isArray(x.classExceptions)) return false;
    if (!(x.classExceptions as unknown[]).every((e) => isExamClassException(e)))
      return false;
  }
  // 考査日 (表示専用)。並び・範囲・重複は読み込みの migrateExamPeriods が
  // 整えるので、ここでは日付の文字列の配列であることだけを見る
  if (x.examDates !== undefined) {
    if (!Array.isArray(x.examDates)) return false;
    if (!(x.examDates as unknown[]).every((d) => isIsoDate(d))) return false;
  }
  if (x.source !== undefined && !isString(x.source)) return false;
  return true;
}

// 授業セットは units 形式 (学年 × 曜日) と旧 slotIds 形式のどちらでもよい。
// どちらも無い / 両方空、は「対象が無いセット」なので不正とする。
export function isClassSetUnit(x: unknown): x is ClassSetUnit {
  return isObject(x) && isString(x.grade) && isString(x.day);
}

export function isClassSet(x: unknown): x is ClassSet {
  if (!isObject(x) || !isNumber(x.id) || !isString(x.label)) return false;
  const hasUnits = Array.isArray(x.units);
  const hasSlotIds = Array.isArray(x.slotIds);
  if (!hasUnits && !hasSlotIds) return false;
  if (hasUnits && !(x.units as unknown[]).every((u) => isClassSetUnit(u))) {
    return false;
  }
  if (hasSlotIds && !(x.slotIds as unknown[]).every((i) => isNumber(i))) {
    return false;
  }
  if (x.countByDay !== undefined && typeof x.countByDay !== "boolean") return false;
  return true;
}

export function isSessionOverride(x: unknown): x is SessionOverride {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.date)) return false;
  if (!isNumber(x.slotId)) return false;
  if (x.mode !== "set" && x.mode !== "skip") return false;
  if (x.mode === "set" && !isNumber(x.value)) return false;
  if (x.displayAs !== undefined && !isNumber(x.displayAs)) return false;
  return true;
}

export function isSpecialEvent(x: unknown): x is SpecialEvent {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.name)) return false;
  if (!isString(x.startDate)) return false;
  if (!isString(x.endDate)) return false;
  // v24 の種別だけ (v23 までの種別は migrateExportBundle が寄せてから来る)
  if (!isString(x.eventType) || !SPECIAL_EVENT_TYPE_BY_KEY.has(x.eventType)) {
    return false;
  }
  if (!Array.isArray(x.targetGrades)) return false;
  if (x.source !== undefined && !isString(x.source)) return false;
  if (x.shortName !== undefined && !isString(x.shortName)) return false;
  return true;
}

// 特別イベントの表示設定 ({ monthTypes: { 種別: boolean } })。種別の欠けは
// 読み込みで既定値に埋める (utils/specialEventDisplay) ので、形だけを見る
export function isSpecialEventDisplay(x: unknown): boolean {
  if (!isObject(x)) return false;
  if (x.monthTypes === undefined) return true;
  if (!isObject(x.monthTypes)) return false;
  return Object.values(x.monthTypes).every((v) => typeof v === "boolean");
}

export function isExtraLesson(x: unknown): x is ExtraLesson {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isIsoDate(x.date)) return false;
  if (!isString(x.time)) return false;
  if (!isString(x.grade)) return false;
  if (!isString(x.subj)) return false;
  if (!isString(x.teacher)) return false;
  for (const k of ["cls", "room", "label", "note"] as const) {
    if (x[k] !== undefined && !isString(x[k])) return false;
  }
  return true;
}

export function isDaySchedule(x: unknown): x is DaySchedule {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isIsoDate(x.date)) return false;
  if (!isString(x.label)) return false;
  // Firebase RTDB drops empty arrays on write — missing は空配列扱い
  // (migrateDaySchedules が読み込み時に補う)。
  for (const k of ["targetGrades", "cancelTimes"] as const) {
    if (x[k] !== undefined) {
      if (!Array.isArray(x[k])) return false;
      if (!(x[k] as unknown[]).every((v) => isString(v))) return false;
    }
  }
  if (x.timeMap !== undefined) {
    if (!Array.isArray(x.timeMap)) return false;
    for (const m of x.timeMap as unknown[]) {
      if (!isObject(m)) return false;
      if (!isString(m.from) || !isString(m.to)) return false;
    }
  }
  if (x.memo !== undefined && !isString(x.memo)) return false;
  return true;
}

export function isFuzokuPlan(x: unknown): x is FuzokuPlan {
  if (!isObject(x)) return false;
  // Firebase RTDB drops empty maps — notes / tests の欠落は空扱い
  // (migrateFuzokuPlan が読み込み時に補う)。
  if (x.notes !== undefined) {
    if (!isObject(x.notes)) return false;
    for (const [date, n] of Object.entries(x.notes)) {
      if (!ISO_DATE_RE.test(date) || !isObject(n)) return false;
      if (n.bus !== undefined && !isString(n.bus)) return false;
      if (n.memo !== undefined && !isString(n.memo)) return false;
    }
  }
  if (x.tests !== undefined) {
    if (!isObject(x.tests)) return false;
    for (const [date, byGrade] of Object.entries(x.tests)) {
      if (!ISO_DATE_RE.test(date) || !isObject(byGrade)) return false;
      for (const e of Object.values(byGrade)) {
        if (!isObject(e)) return false;
        if (e.none !== undefined && typeof e.none !== "boolean") return false;
        if (e.subjects !== undefined) {
          if (!Array.isArray(e.subjects)) return false;
          if (!(e.subjects as unknown[]).every((v) => isString(v))) return false;
        }
      }
    }
  }
  return true;
}

export function isOffsiteLesson(x: unknown): x is OffsiteLesson {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.teacher) || !isString(x.place) || !isString(x.time)) return false;
  if (!isIsoDate(x.startDate)) return false;
  // 終了日未定は endDate が無い (RTDB は null を消す)。空文字・null も未定として通す
  if (x.endDate != null && x.endDate !== "" && !isIsoDate(x.endDate)) return false;
  // Firebase RTDB drops empty arrays — days / skipDates の欠落は空扱い
  // (migrateOffsiteLessons が読み込み時に補う)。
  for (const k of ["days", "skipDates"] as const) {
    if (x[k] !== undefined) {
      if (!Array.isArray(x[k])) return false;
      if (!(x[k] as unknown[]).every((v) => isString(v))) return false;
    }
  }
  if (x.keepOnHolidays !== undefined && typeof x.keepOnHolidays !== "boolean") return false;
  if (x.memo !== undefined && !isString(x.memo)) return false;
  return true;
}

// 高校部・予備校の講習 (utils/seniorKoshu)。形だけを見る: 期・時限・担当の配列
// (RTDB が消した空の配列は欠けてよい)。中身の崩れ (無い期を指す担当など) は読み込みの
// migrateSeniorKoshu が落とすので、1 件のためにバックアップ全体を拒まない
export function isSeniorKoshuData(x: unknown): x is SeniorKoshuData {
  if (!isObject(x)) return false;
  for (const k of ["terms", "periods", "lessons"] as const) {
    if (x[k] !== undefined && !Array.isArray(x[k])) return false;
    if (Array.isArray(x[k]) && !(x[k] as unknown[]).every((v) => isObject(v) && isNumber(v.id))) return false;
  }
  return true;
}

// 予備校部の予定 (年間カレンダーの上半分、utils/yobikoEvents)。日の種別
// (休校日など) は名称が空でもよい。形だけを見る: 終了日の欠け (= 単日)・知らない
// 種別 (後の版で足した種別) は読み込みの migrateYobikoEvents が直すので、1 件の
// ためにバックアップ全体を拒まない
export function isYobikoEvent(x: unknown): x is YobikoEvent {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.name)) return false;
  if (!isIsoDate(x.startDate)) return false;
  if (x.endDate != null && x.endDate !== "" && !isIsoDate(x.endDate)) return false;
  if (!isString(x.kind)) return false;
  if (x.memo !== undefined && !isString(x.memo)) return false;
  if (x.source !== undefined && !isString(x.source)) return false;
  return true;
}

// バイトのカード忘れ (utils/cardForgets)。形だけを見る: 知らない種類 (後の版で
// 足したもの)・読めない時刻は読み込みの migrateCardForgets が直すので、1 件の
// ためにバックアップ全体を拒まない
export function isCardForget(x: unknown): x is CardForget {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.name) || x.name.trim() === "") return false;
  if (!isIsoDate(x.date)) return false;
  if (x.missing !== undefined && !isString(x.missing)) return false;
  for (const k of ["inTime", "outTime", "memo", "recordedAt"] as const) {
    if (x[k] !== undefined && !isString(x[k])) return false;
  }
  return true;
}

// 講師の不在期間 (utils/teacherAway)。形だけを見る: 開始 > 終了・終了日の欠けは
// 読み込みの migrateTeacherAways が直すので、1 件のためにバックアップ全体を拒まない
export function isTeacherAway(x: unknown): x is TeacherAway {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.teacher) || x.teacher.trim() === "") return false;
  if (!isIsoDate(x.startDate)) return false;
  if (x.endDate !== undefined && !isIsoDate(x.endDate)) return false;
  if (x.memo !== undefined && !isString(x.memo)) return false;
  return true;
}

// 作業メモ (utils/workNotes)。形だけを見る (3 つの区分のうち無いもの・知らない状態は
// 読み込みの migrateWorkNotes が直す)
export function isWorkNotes(x: unknown): x is WorkNotes {
  if (!isObject(x)) return false;
  for (const k of ["policies", "tasks", "logs"] as const) {
    const v = x[k];
    if (v === undefined) continue;
    if (!Array.isArray(v) || !(v as unknown[]).every((e) => isObject(e) && isNumber(e.id))) return false;
  }
  return true;
}

// テキスト進度表の注記 (utils/textProgressNotes)。日付 → 文字列の map。知らない
// キー・空の注記は読み込みの migrateTextProgressNotes が落とすので形だけを見る
export function isTextProgressNotes(x: unknown): x is Record<string, string> {
  return isObject(x) && Object.values(x).every((v) => isString(v));
}

// 講師メモ (utils/teacherProfiles)。名前があれば読む (中身は migrate が整える)
export function isTeacherProfile(x: unknown): x is TeacherProfile {
  return isObject(x) && isString(x.name) && x.name.trim() !== "";
}

export function isHandoverNote(x: unknown): x is HandoverNote {
  if (!isObject(x)) return false;
  if (!isNumber(x.id)) return false;
  if (!isString(x.date) || !ISO_DATE_RE.test(x.date)) return false;
  if (!isString(x.title) || x.title.trim() === "") return false;
  if (!isString(x.category)) return false;
  if (x.body !== undefined && !isString(x.body)) return false;
  if (x.advice !== undefined && !isString(x.advice)) return false;
  if (x.annual !== undefined && typeof x.annual !== "boolean") return false;
  if (x.pinned !== undefined && typeof x.pinned !== "boolean") return false;
  return true;
}

export function isTeacherAffiliationChange(x: unknown): x is TeacherAffiliationChange {
  if (!isObject(x)) return false;
  if (!isString(x.name) || x.name.trim() === "") return false;
  if (!isNumber(x.fromYear) || !Number.isInteger(x.fromYear)) return false;
  if (!isString(x.category) || x.category.trim() === "") return false;
  return true;
}

// 予定表チェックの講座の対応 { course, subjects } | { course, skip }。
// RTDB は空の配列を消すので subjects の欠落は許す (skip でもなければ読み込みで捨てる)
export function isYoteihyoMappingEntry(x: unknown): x is YoteihyoMappingEntry {
  if (!isObject(x)) return false;
  if (!isString(x.course) || x.course === "") return false;
  if (x.subjects !== undefined) {
    if (!Array.isArray(x.subjects) || !x.subjects.every((v) => isString(v))) return false;
  }
  if (x.skip !== undefined && typeof x.skip !== "boolean") return false;
  return true;
}

// 予定表チェックの確認済み { date, course, fp, at? }
export function isYoteihyoConfirmation(x: unknown): x is YoteihyoConfirmation {
  if (!isObject(x)) return false;
  if (!isIsoDate(x.date)) return false;
  if (!isString(x.course) || x.course === "") return false;
  if (!isString(x.fp)) return false;
  if (x.at !== undefined && !isIsoDate(x.at)) return false;
  return true;
}

// 有給・半休 { records, grants }。RTDB は空の配列を消すので欠落は空扱い
// (migrateStaffLeave が読み込み時に補う)。
export function isStaffLeave(x: unknown): x is StaffLeave {
  if (!isObject(x)) return false;
  if (x.records !== undefined) {
    if (!Array.isArray(x.records)) return false;
    for (const r of x.records as unknown[]) {
      if (!isObject(r)) return false;
      if (!isNumber(r.id)) return false;
      if (!isString(r.name) || !isIsoDate(r.date) || !isString(r.kind)) return false;
      if (r.memo !== undefined && !isString(r.memo)) return false;
    }
  }
  if (x.grants !== undefined) {
    if (!Array.isArray(x.grants)) return false;
    for (const g of x.grants as unknown[]) {
      if (!isObject(g)) return false;
      if (!isString(g.name) || !isNumber(g.year) || !isNumber(g.days)) return false;
    }
  }
  return true;
}

export function isExamPrepSchedule(x: unknown): x is ExamPrepSchedule {
  if (!isObject(x)) return false;
  if (!isNumber(x.examPeriodId)) return false;
  if (!Array.isArray(x.days)) return false;
  for (const d of x.days as unknown[]) {
    if (!isObject(d)) return false;
    if (!isString(d.date)) return false;
    if (!Array.isArray(d.periods)) return false;
    for (const p of d.periods as unknown[]) {
      if (!isObject(p)) return false;
      if (!isNumber(p.no)) return false;
      if (!isString(p.start)) return false;
      if (!isString(p.end)) return false;
    }
    // Firebase RTDB drops empty objects on write, so imported JSON may
    // legitimately lack `assignments`; treat missing as empty.
    if (d.assignments !== undefined) {
      if (!isObject(d.assignments)) return false;
      for (const v of Object.values(d.assignments)) {
        if (!Array.isArray(v)) return false;
        if (!v.every((n) => isNumber(n))) return false;
      }
    }
    // 途中入り・途中抜け (C1): { 名前: { from?, to? } }
    if (d.staffTimes !== undefined) {
      if (!isObject(d.staffTimes)) return false;
      for (const v of Object.values(d.staffTimes)) {
        if (!isObject(v)) return false;
        if (v.from !== undefined && !isString(v.from)) return false;
        if (v.to !== undefined && !isString(v.to)) return false;
      }
    }
  }
  return true;
}

// ─── Validation ────────────────────────────────────────────────────
// Returns { ok: true, data } if the payload passes structural checks,
// otherwise { ok: false, error, path? }.
export function validateExportBundle(
  raw: unknown
): ValidationResult<ExportBundle> {
  if (!isObject(raw)) return { ok: false, error: "ルートがオブジェクトではありません" };

  if (raw.slots != null) {
    if (!Array.isArray(raw.slots))
      return { ok: false, error: "slots が配列ではありません" };
    const bad = raw.slots.findIndex((s: unknown) => !isSlot(s));
    if (bad !== -1)
      return { ok: false, error: `slots[${bad}] の形式が不正です`, path: `slots[${bad}]` };
  }

  if (raw.holidays != null) {
    if (!Array.isArray(raw.holidays))
      return { ok: false, error: "holidays が配列ではありません" };
    const bad = raw.holidays.findIndex((h: unknown) => !isHoliday(h));
    if (bad !== -1)
      return {
        ok: false,
        error: `holidays[${bad}] の形式が不正です`,
        path: `holidays[${bad}]`,
      };
  }

  if (raw.substitutions != null) {
    if (!Array.isArray(raw.substitutions))
      return { ok: false, error: "substitutions が配列ではありません" };
    const bad = raw.substitutions.findIndex((s: unknown) => !isSub(s));
    if (bad !== -1)
      return {
        ok: false,
        error: `substitutions[${bad}] の形式が不正です`,
        path: `substitutions[${bad}]`,
      };
  }

  if (raw.partTimeStaff != null) {
    if (!Array.isArray(raw.partTimeStaff)) {
      return { ok: false, error: "partTimeStaff が配列ではありません" };
    }
    // 旧形式 (string) と新形式 (PartTimeStaffObject) の混在を許容
    const bad = raw.partTimeStaff.findIndex(
      (s: unknown) => !isString(s) && !isPartTimeStaffObject(s)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `partTimeStaff[${bad}] の形式が不正です`,
        path: `partTimeStaff[${bad}]`,
      };
  }

  if (raw.subjectCategories != null) {
    if (!Array.isArray(raw.subjectCategories))
      return { ok: false, error: "subjectCategories が配列ではありません" };
    const bad = raw.subjectCategories.findIndex(
      (c: unknown) => !isSubjectCategory(c)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `subjectCategories[${bad}] の形式が不正です`,
        path: `subjectCategories[${bad}]`,
      };
  }

  if (raw.subjects != null) {
    if (!Array.isArray(raw.subjects))
      return { ok: false, error: "subjects が配列ではありません" };
    const bad = raw.subjects.findIndex((s: unknown) => !isSubject(s));
    if (bad !== -1)
      return {
        ok: false,
        error: `subjects[${bad}] の形式が不正です`,
        path: `subjects[${bad}]`,
      };
  }

  if (raw.biweeklyBase != null && !isString(raw.biweeklyBase)) {
    return { ok: false, error: "biweeklyBase が文字列ではありません" };
  }

  if (raw.biweeklyAnchors != null) {
    if (!Array.isArray(raw.biweeklyAnchors))
      return { ok: false, error: "biweeklyAnchors が配列ではありません" };
    const bad = raw.biweeklyAnchors.findIndex(
      (a: unknown) => !isBiweeklyAnchor(a)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `biweeklyAnchors[${bad}] の形式が不正です`,
        path: `biweeklyAnchors[${bad}]`,
      };
  }

  if (raw.adjustments != null) {
    if (!Array.isArray(raw.adjustments))
      return { ok: false, error: "adjustments が配列ではありません" };
    const bad = raw.adjustments.findIndex(
      (a: unknown) => !isScheduleAdjustment(a)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `adjustments[${bad}] の形式が不正です`,
        path: `adjustments[${bad}]`,
      };
  }

  if (raw.timetables != null) {
    if (!Array.isArray(raw.timetables))
      return { ok: false, error: "timetables が配列ではありません" };
    const bad = raw.timetables.findIndex((t: unknown) => !isTimetable(t));
    if (bad !== -1)
      return {
        ok: false,
        error: `timetables[${bad}] の形式が不正です`,
        path: `timetables[${bad}]`,
      };
  }

  if (raw.displayCutoff != null) {
    if (!isDisplayCutoff(raw.displayCutoff))
      return { ok: false, error: "displayCutoff の形式が不正です" };
  }

  if (raw.examPeriods != null) {
    if (!Array.isArray(raw.examPeriods))
      return { ok: false, error: "examPeriods が配列ではありません" };
    const bad = raw.examPeriods.findIndex((ep: unknown) => !isExamPeriod(ep));
    if (bad !== -1)
      return {
        ok: false,
        error: `examPeriods[${bad}] の形式が不正です`,
        path: `examPeriods[${bad}]`,
      };
  }

  if (raw.classSets != null) {
    if (!Array.isArray(raw.classSets))
      return { ok: false, error: "classSets が配列ではありません" };
    const bad = raw.classSets.findIndex((cs: unknown) => !isClassSet(cs));
    if (bad !== -1)
      return {
        ok: false,
        error: `classSets[${bad}] の形式が不正です`,
        path: `classSets[${bad}]`,
      };
  }

  if (raw.sessionOverrides != null) {
    if (!Array.isArray(raw.sessionOverrides))
      return { ok: false, error: "sessionOverrides が配列ではありません" };
    const bad = raw.sessionOverrides.findIndex(
      (o: unknown) => !isSessionOverride(o)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `sessionOverrides[${bad}] の形式が不正です`,
        path: `sessionOverrides[${bad}]`,
      };
  }

  if (raw.specialEvents != null) {
    if (!Array.isArray(raw.specialEvents))
      return { ok: false, error: "specialEvents が配列ではありません" };
    const bad = raw.specialEvents.findIndex((e: unknown) => !isSpecialEvent(e));
    if (bad !== -1)
      return {
        ok: false,
        error: `specialEvents[${bad}] の形式が不正です`,
        path: `specialEvents[${bad}]`,
      };
  }

  if (raw.examPrepSchedules != null) {
    if (!Array.isArray(raw.examPrepSchedules))
      return { ok: false, error: "examPrepSchedules が配列ではありません" };
    const bad = raw.examPrepSchedules.findIndex(
      (s: unknown) => !isExamPrepSchedule(s)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `examPrepSchedules[${bad}] の形式が不正です`,
        path: `examPrepSchedules[${bad}]`,
      };
  }

  if (raw.extraLessons != null) {
    if (!Array.isArray(raw.extraLessons))
      return { ok: false, error: "extraLessons が配列ではありません" };
    const bad = raw.extraLessons.findIndex((l: unknown) => !isExtraLesson(l));
    if (bad !== -1)
      return {
        ok: false,
        error: `extraLessons[${bad}] の形式が不正です`,
        path: `extraLessons[${bad}]`,
      };
  }

  if (raw.daySchedules != null) {
    if (!Array.isArray(raw.daySchedules))
      return { ok: false, error: "daySchedules が配列ではありません" };
    const bad = raw.daySchedules.findIndex((d: unknown) => !isDaySchedule(d));
    if (bad !== -1)
      return {
        ok: false,
        error: `daySchedules[${bad}] の形式が不正です`,
        path: `daySchedules[${bad}]`,
      };
  }

  if (raw.fuzokuPlan != null) {
    if (!isFuzokuPlan(raw.fuzokuPlan))
      return { ok: false, error: "fuzokuPlan の形式が不正です" };
  }

  if (raw.offsiteLessons != null) {
    if (!Array.isArray(raw.offsiteLessons))
      return { ok: false, error: "offsiteLessons が配列ではありません" };
    const bad = raw.offsiteLessons.findIndex((r: unknown) => !isOffsiteLesson(r));
    if (bad !== -1)
      return {
        ok: false,
        error: `offsiteLessons[${bad}] の形式が不正です`,
        path: `offsiteLessons[${bad}]`,
      };
  }

  if (raw.seniorKoshu != null) {
    if (!isSeniorKoshuData(raw.seniorKoshu))
      return { ok: false, error: "seniorKoshu の形式が不正です" };
  }

  if (raw.yobikoEvents != null) {
    if (!Array.isArray(raw.yobikoEvents))
      return { ok: false, error: "yobikoEvents が配列ではありません" };
    const bad = raw.yobikoEvents.findIndex((r: unknown) => !isYobikoEvent(r));
    if (bad !== -1)
      return {
        ok: false,
        error: `yobikoEvents[${bad}] の形式が不正です`,
        path: `yobikoEvents[${bad}]`,
      };
  }

  if (raw.handoverNotes != null) {
    if (!Array.isArray(raw.handoverNotes))
      return { ok: false, error: "handoverNotes が配列ではありません" };
    const bad = raw.handoverNotes.findIndex((n: unknown) => !isHandoverNote(n));
    if (bad !== -1)
      return {
        ok: false,
        error: `handoverNotes[${bad}] の形式が不正です`,
        path: `handoverNotes[${bad}]`,
      };
  }

  if (raw.teacherAffiliations != null) {
    if (!Array.isArray(raw.teacherAffiliations))
      return { ok: false, error: "teacherAffiliations が配列ではありません" };
    const bad = raw.teacherAffiliations.findIndex(
      (c: unknown) => !isTeacherAffiliationChange(c)
    );
    if (bad !== -1)
      return {
        ok: false,
        error: `teacherAffiliations[${bad}] の形式が不正です`,
        path: `teacherAffiliations[${bad}]`,
      };
  }

  if (raw.staffLeave != null) {
    if (!isStaffLeave(raw.staffLeave))
      return { ok: false, error: "staffLeave の形式が不正です" };
  }

  if (raw.textProgressNotes != null && !isTextProgressNotes(raw.textProgressNotes)) {
    return { ok: false, error: "textProgressNotes の形式が不正です" };
  }

  if (raw.workNotes != null && !isWorkNotes(raw.workNotes)) {
    return { ok: false, error: "workNotes の形式が不正です" };
  }

  if (raw.specialEventDisplay != null && !isSpecialEventDisplay(raw.specialEventDisplay)) {
    return { ok: false, error: "specialEventDisplay の形式が不正です" };
  }

  for (const [key, check] of [
    ["yoteihyoMapping", isYoteihyoMappingEntry],
    ["yoteihyoConfirmed", isYoteihyoConfirmation],
    ["cardForgets", isCardForget],
    ["teacherAways", isTeacherAway],
    ["teacherProfiles", isTeacherProfile],
  ] as const) {
    const list = raw[key];
    if (list == null) continue;
    if (!Array.isArray(list)) return { ok: false, error: `${key} が配列ではありません` };
    const bad = list.findIndex((e: unknown) => !check(e));
    if (bad !== -1)
      return { ok: false, error: `${key}[${bad}] の形式が不正です`, path: `${key}[${bad}]` };
  }

  // ── Cross-entity referential integrity ────────────────────────────
  // 参照切れは拒否せず warnings で返す (インポート後に孤立データ掃除で
  // 整理する)。両側が揃っているときだけ検査する (部分インポート)。
  const warnings = collectReferentialWarnings(raw);

  return {
    ok: true,
    data: raw as unknown as ExportBundle,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

function toSlotIdKey(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string" && v.length > 0) return v;
  return null;
}

/**
 * 参照整合性は「拒否」ではなく「警告」として返す (2026-09-04)。
 * 通常時間割作成の「置き換え」反映や、cascade 削除が入る前の旧版で消した
 * コマを参照する代行・調整・回数補正・旧形式 (slotIds) の授業セットが
 * バックアップに残ることがあり、それを丸ごと拒否するとそのバックアップが
 * 二度と復元できない。インポート後に「孤立データ掃除」で整理できるので、
 * ここでは件数と場所を集めて返すだけにする。
 * 両側が bundle に無いときは検査しない (部分インポート)。
 */
function collectReferentialWarnings(raw: Record<string, unknown>): string[] {
  const warnings: string[] = [];

  if (Array.isArray(raw.slots)) {
    const slotIds = new Set<string>();
    for (const s of raw.slots as Array<Record<string, unknown>>) {
      const k = toSlotIdKey(s.id);
      if (k !== null) slotIds.add(k);
    }
    const missing = (v: unknown): boolean => {
      const k = toSlotIdKey(v);
      return k === null || !slotIds.has(k);
    };

    // いっしょに行うコマ (Slot.togetherSlotId) の相手
    {
      const list = raw.slots as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        const v = list[i]?.togetherSlotId;
        if (v === undefined || v === null) continue;
        if (missing(v)) {
          warnings.push(
            `slots[${i}].togetherSlotId (${String(v)}) が参照するコマが slots に存在しません`
          );
        }
      }
    }

    if (Array.isArray(raw.substitutions)) {
      const list = raw.substitutions as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        if (missing(list[i]?.slotId)) {
          warnings.push(
            `substitutions[${i}] が参照するコマ (slotId=${String(
              list[i]?.slotId
            )}) が slots に存在しません`
          );
        }
      }
    }

    if (Array.isArray(raw.classSets)) {
      const list = raw.classSets as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        // units 形式 (学年 × 曜日) はコマ id を参照しないので照合対象外。
        // 併存している場合も units が主なので slotIds は検証しない。
        const units = list[i].units;
        if (Array.isArray(units) && units.length > 0) continue;
        const ids = list[i].slotIds;
        if (!Array.isArray(ids)) continue;
        for (let j = 0; j < ids.length; j++) {
          if (missing(ids[j])) {
            warnings.push(
              `classSets[${i}].slotIds[${j}] (${String(ids[j])}) が slots に存在しません`
            );
          }
        }
      }
    }

    if (Array.isArray(raw.holidays)) {
      // 休講日の例外 (この日は授業あり) のコマ id
      const list = raw.holidays as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        const ids = list[i]?.excludeSlotIds;
        if (!Array.isArray(ids)) continue;
        for (let j = 0; j < ids.length; j++) {
          if (missing(ids[j])) {
            warnings.push(
              `holidays[${i}].excludeSlotIds[${j}] (${String(ids[j])}) が slots に存在しません`
            );
          }
        }
      }
    }

    if (Array.isArray(raw.adjustments)) {
      const list = raw.adjustments as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (missing(a.slotId)) {
          warnings.push(
            `adjustments[${i}].slotId (${String(a.slotId)}) が slots に存在しません`
          );
          continue;
        }
        if (a.type === "combine" && Array.isArray(a.combineSlotIds)) {
          for (let j = 0; j < a.combineSlotIds.length; j++) {
            if (missing(a.combineSlotIds[j])) {
              warnings.push(
                `adjustments[${i}].combineSlotIds[${j}] (${String(
                  a.combineSlotIds[j]
                )}) が slots に存在しません`
              );
            }
          }
        }
      }
    }

    if (Array.isArray(raw.sessionOverrides)) {
      const list = raw.sessionOverrides as Array<Record<string, unknown>>;
      for (let i = 0; i < list.length; i++) {
        if (missing(list[i].slotId)) {
          warnings.push(
            `sessionOverrides[${i}].slotId (${String(
              list[i].slotId
            )}) が slots に存在しません`
          );
        }
      }
    }
  }

  if (
    Array.isArray(raw.subjects) &&
    Array.isArray(raw.subjectCategories)
  ) {
    const catIds = new Set<number>();
    for (const c of raw.subjectCategories as Array<Record<string, unknown>>) {
      if (typeof c.id === "number") catIds.add(c.id);
    }
    const list = raw.subjects as Array<Record<string, unknown>>;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (typeof s.categoryId !== "number" || !catIds.has(s.categoryId as number)) {
        warnings.push(
          `subjects[${i}] の categoryId (${String(
            s?.categoryId
          )}) が subjectCategories に存在しません`
        );
      }
    }
  }

  return warnings;
}

// ─── Migration ─────────────────────────────────────────────────────
// Upgrades old export bundles to the current schema. Exists so that
// future schema changes have a single place to hook into.
export function migrateExportBundle(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  const bundle: Record<string, unknown> = { ...raw };
  const version = (bundle.schemaVersion as number | undefined) ?? 0;

  // v0 → v1: ensure holidays have a scope, add schemaVersion.
  if (version < 1) {
    if (Array.isArray(bundle.holidays)) {
      bundle.holidays = bundle.holidays.map((h: Record<string, unknown>) => ({
        ...h,
        scope:
          Array.isArray(h.scope) && h.scope.length ? h.scope : ["全部"],
      }));
    }
  }

  // v1 → v2: partTimeStaff を string[] からオブジェクト配列に変換し、
  //          subjectCategories / subjects を空配列で初期化。
  if (version < 2) {
    if (Array.isArray(bundle.partTimeStaff)) {
      bundle.partTimeStaff = bundle.partTimeStaff.map((s: unknown) =>
        typeof s === "string"
          ? { name: s, subjectIds: [] }
          : s && typeof s === "object" && "name" in s
            ? {
                name: String((s as Record<string, unknown>).name ?? ""),
                subjectIds: Array.isArray(
                  (s as Record<string, unknown>).subjectIds
                )
                  ? ((s as Record<string, unknown>).subjectIds as number[])
                  : [],
              }
            : s
      );
    }
    if (!Array.isArray(bundle.subjectCategories)) {
      bundle.subjectCategories = [];
    }
    if (!Array.isArray(bundle.subjects)) {
      bundle.subjects = [];
    }
  }

  // v2 → v3: biweeklyBase (単一文字列) → biweeklyAnchors (配列) に変換。
  if (version < 3) {
    if (
      isString(bundle.biweeklyBase) &&
      (bundle.biweeklyBase as string).length > 0
    ) {
      bundle.biweeklyAnchors = [
        { date: bundle.biweeklyBase as string, weekType: "A" },
      ];
    } else if (!Array.isArray(bundle.biweeklyAnchors)) {
      bundle.biweeklyAnchors = [];
    }
  }

  // v3 → v4: timetables / displayCutoff を追加。
  // v4 → v5: Slot に biweeklyAnchors (授業別隔週基準) を追加。
  //           フィールドは optional のため既存データの変換は不要。
  if (version < 4) {
    if (!Array.isArray(bundle.timetables)) {
      bundle.timetables = [
        {
          id: 1,
          name: "デフォルト",
          type: "regular",
          startDate: null,
          endDate: null,
          grades: [],
        },
      ];
    }
    if (!isObject(bundle.displayCutoff)) {
      bundle.displayCutoff = {
        groups: [
          { label: "中1・2", grades: ["中1", "中2", "附中1", "附中2"], startDate: null, date: null },
          { label: "中3", grades: ["中3", "附中3"], startDate: null, date: null },
          { label: "高1・2", grades: ["高1", "高2"], startDate: null, date: null },
          { label: "高3", grades: ["高3"], startDate: null, date: null },
        ],
      };
    }
  }

  // v5 → v6: examPeriods（テスト期間）を追加。
  if (version < 6) {
    if (!Array.isArray(bundle.examPeriods)) {
      bundle.examPeriods = [];
    }
  }

  // v6 → v7: CutoffGroup に startDate を追加。
  if (version < 7) {
    if (
      isObject(bundle.displayCutoff) &&
      Array.isArray((bundle.displayCutoff as Record<string, unknown>).groups)
    ) {
      const dc = bundle.displayCutoff as Record<string, unknown>;
      dc.groups = (dc.groups as Array<Record<string, unknown>>).map((g) => ({
        ...g,
        startDate: g.startDate ?? null,
      }));
    }
  }

  // v7 → v8: Holiday に id, targetGrades, subjKeywords を追加。
  //           同一日付に複数の休講日エントリを登録可能に。
  if (version < 8) {
    if (Array.isArray(bundle.holidays)) {
      bundle.holidays = (
        bundle.holidays as Array<Record<string, unknown>>
      ).map((h, i) => ({
        ...h,
        id: isNumber(h.id) ? h.id : i + 1,
        targetGrades: Array.isArray(h.targetGrades) ? h.targetGrades : [],
        subjKeywords: Array.isArray(h.subjKeywords) ? h.subjKeywords : [],
      }));
    }
  }

  // v8 → v9: classSets (授業セット) を追加。
  //           既存データは空配列で初期化。
  if (version < 9) {
    if (!Array.isArray(bundle.classSets)) {
      bundle.classSets = [];
    }
  }

  // v9 → v10: sessionOverrides (回数手動補正) を追加。
  //            既存データは空配列で初期化。
  if (version < 10) {
    if (!Array.isArray(bundle.sessionOverrides)) {
      bundle.sessionOverrides = [];
    }
  }

  // v10 → v11: examPrepSchedules (テスト直前特訓シフト) を追加。
  //             既存データは空配列で初期化。
  if (version < 11) {
    if (!Array.isArray(bundle.examPrepSchedules)) {
      bundle.examPrepSchedules = [];
    }
  }

  // v11 → v12: ScheduleAdjustment に "reschedule" 種別を追加。
  //             既存 adjustments は move/combine のみのため変換不要 (no-op
  //             だがバージョン番号で「reschedule を理解する schema」と
  //             明示する)。今後 reschedule 必須フィールドを追加した際の
  //             ための切れ目として版を上げる。
  // 既存データは触らない。

  // v12 → v13: specialEvents (特別イベント) を追加。
  //             既存データは空配列で初期化。
  if (version < 13) {
    if (!Array.isArray(bundle.specialEvents)) {
      bundle.specialEvents = [];
    }
  }

  // v13 → v14: DisplayCutoff に cohorts (学校・曜日コホート別 終講日) を追加。
  //             既存 displayCutoff に空配列を補う。
  if (version < 14) {
    if (
      isObject(bundle.displayCutoff) &&
      !Array.isArray(
        (bundle.displayCutoff as Record<string, unknown>).cohorts
      )
    ) {
      (bundle.displayCutoff as Record<string, unknown>).cohorts = [];
    }
  }

  // v14 → v15: extraLessons (追加授業: 特定日付の単発コマ) を追加。
  //             既存データは空配列で初期化。
  if (version < 15) {
    if (!Array.isArray(bundle.extraLessons)) {
      bundle.extraLessons = [];
    }
  }

  // v15 → v16: daySchedules (特別時程: 日単位の時刻読み替え + 部分休講) を
  //             追加。既存データは空配列で初期化。
  if (version < 16) {
    if (!Array.isArray(bundle.daySchedules)) {
      bundle.daySchedules = [];
    }
  }

  // v16 → v17: ClassSet に units (学年 × 曜日) 形式を追加。
  //             旧 slotIds 形式はそのまま読めるので変換しない (どの学年 ×
  //             曜日だったかは slots が無いと決まらないため、変換は画面の
  //             「曜日ベースに変換」で人が確認しながら行う)。
  // 既存データは触らない。

  // v17 → v18: ScheduleAdjustment に "cancel" 種別 (コマ休講) を追加。
  //             既存 adjustments は move/combine/reschedule のみなので変換
  //             不要 (v12 と同じく「cancel を理解する schema」の切れ目)。
  // 既存データは触らない。

  // v18 → v19: fuzokuPlan (附属の授業予定: 学校メモ + 確認テストの手動指定)
  //             を追加。**既定値で埋めない** — 旧いバックアップを読み込んだ
  //             ときに今のメモ・科目指定を空で上書きしないため (teacherKana と
  //             同じく「無ければ現状維持」。useDataIO の handleImport 参照)。

  // v19 → v20: handoverNotes (引継ぎメモ) を追加。管理者が書き出したとき
  //             だけ含まれる。既定値で埋めない (無ければ現状維持)。

  // v20 → v21: offsiteLessons (他校舎の授業: 講師が他の校舎・学校で授業を
  //             する曜日・時刻・期間) を追加。既定値で埋めない — 旧いバック
  //             アップを読み込んだときに今の予定を空で上書きしないため
  //             (fuzokuPlan と同じく「無ければ現状維持」)。

  // v21 → v22: teacherAffiliations (講師の所属: 年度ごとの区分の変更) と
  //             staffLeave (有給・半休。管理者が書き出したときだけ) を追加。
  //             既定値で埋めない (無ければ現状維持)。

  // v22 → v23: yoteihyoMapping (予定表チェックの講座の対応。以前は端末だけに
  //             保存していた) と yoteihyoConfirmed (確認済みの食い違い) を追加。
  //             既定値で埋めない (無ければ現状維持)。

  // v23 → v24: 特別イベントの種別を塾の実情に合わせて作り直した
  //             (trip/ceremony/festival → school、announcement → other、
  //             タグで仮置きした種別「公立中」「塾テスト」… → 種別へ移してタグを
  //             消す。utils/specialEventTypes)。specialEventDisplay (講師の
  //             月間予定に出す種別) を追加。既定値で埋めない (無ければ現状維持)。
  if (version < 24 && Array.isArray(bundle.specialEvents)) {
    bundle.specialEvents = upgradeSpecialEventTypes(bundle.specialEvents);
  }

  // v24 → v25: yobikoEvents (予備校部の予定: 年間カレンダーの上半分。休校日・
  //             出勤者休日・行事) を追加。既定値で埋めない (無ければ現状維持)。

  // v25 → v26: 特別イベントの種別に mock (模試) を、ExamPeriod に examDates
  //             (考査日、表示専用) と source (出典) を追加。どれも足すだけで
  //             既存データの変換は不要 (v12 / v18 と同じく「mock を理解する
  //             schema」の切れ目として版を上げる)。古い版の端末は mock を
  //             "other" に潰すので、リリース後は全端末で再読み込みしてもらう。

  // v26 → v27: cardForgets (バイトのカード忘れ: 出退勤のカードを通し忘れた日) を
  //             追加。既定値で埋めない (無ければ現状維持)。

  // v27 → v28: seniorKoshu (高校部・予備校の講習: 期・時限・担当) を追加。既定値で
  //             埋めない (無ければ現状維持)。

  // v28 → v29: Slot.teacherChanges (担当の切り替え: 開始日つきの担当変更)、
  //             CohortCutoff.timetableId (終講日の時間割)、特訓シフトの
  //             ExamPrepDay.staffTimes (途中入り・途中抜けの時刻) を追加。どれも
  //             足すだけで既存データの変換は不要 (v26 と同じく「理解する schema」の
  //             切れ目として版を上げる)。古い版の端末は切り替え・時刻を知らないので、
  //             リリース後は全端末で再読み込みしてもらう。

  // v29 → v30: teacherAways (講師の不在期間: 講師 × 開始日 × 終了日) を追加。
  //             既定値で埋めない (無ければ現状維持)。表示期間設定の学年グループの
  //             timetableId・Slot.noOrientation もこの版から (足すだけで変換は不要)。

  // v30 → v31: workNotes (作業メモ (Claude 用): 方針・進行中・作業ログ) と
  //             teacherProfiles (講師メモ: 先生ごとの事情・フラグ・担当したい / 避けたい
  //             クラス) を追加。既定値で埋めない (無ければ現状維持)。

  // v31 → v32: textProgressNotes (テキスト進度表 (中学) の日付ごとの注記) を追加。
  //             本科の確テの手動指定は fuzokuPlan.tests (学年 中1 / 中2) に入るので
  //             形は変わらない。既定値で埋めない (無ければ現状維持)。

  // v32 → v33: Slot.togetherSlotId (いっしょに行うコマ: 土曜のプレップの中学側と
  //             高校側の結び付け) を追加。足すだけで既存データの変換は不要 (v29 と
  //             同じく「理解する schema」の切れ目として版を上げる)。

  // 版によらず: クラウド (RTDB) が消した空の値を補う。RTDB は空配列・null を
  // 書くとキーごと消すので、クラウドから読んだ値をそのまま書き出したバックアップは
  // 時間割の grades: [] (全学年) や学年グループの date: null (終了日なし) を
  // 持たない。検査 (isTimetable / isCutoffGroup) はそれらを必須にしているので、
  // 補わないとアプリ自身が書き出したバックアップを読み込めない (2026-12-16)。
  fillCloudDroppedFields(bundle);

  bundle.schemaVersion = CURRENT_SCHEMA_VERSION;
  return bundle;
}

function fillCloudDroppedFields(bundle: Record<string, unknown>): void {
  if (Array.isArray(bundle.timetables)) {
    bundle.timetables = bundle.timetables.map((t: unknown) =>
      isObject(t)
        ? {
            ...t,
            startDate: t.startDate === undefined ? null : t.startDate,
            endDate: t.endDate === undefined ? null : t.endDate,
            grades: t.grades === undefined ? [] : t.grades,
          }
        : t
    );
  }
  const dc = bundle.displayCutoff;
  if (isObject(dc) && Array.isArray(dc.groups)) {
    bundle.displayCutoff = {
      ...dc,
      groups: dc.groups.map((g: unknown) =>
        isObject(g)
          ? {
              ...g,
              date: g.date === undefined ? null : g.date,
              grades: g.grades === undefined ? [] : g.grades,
            }
          : g
      ),
      ...(Array.isArray(dc.cohorts)
        ? {
            cohorts: dc.cohorts.map((c: unknown) =>
              isObject(c) && c.date === undefined ? { ...c, date: null } : c
            ),
          }
        : {}),
    };
  }
}

// ─── Default timetable / cutoff ───────────────────────────────────
export const DEFAULT_TIMETABLE: Timetable = {
  id: 1,
  name: "デフォルト",
  type: "regular",
  startDate: null,
  endDate: null,
  grades: [],
};

export const DEFAULT_DISPLAY_CUTOFF: DisplayCutoff = {
  groups: [
    { label: "中1・2", grades: ["中1", "中2", "附中1", "附中2"], startDate: null, date: null },
    { label: "中3", grades: ["中3", "附中3"], startDate: null, date: null },
    { label: "高1・2", grades: ["高1", "高2"], startDate: null, date: null },
    { label: "高3", grades: ["高3"], startDate: null, date: null },
  ],
  cohorts: [],
};

// ─── ID generation ─────────────────────────────────────────────────
// Produces the next numeric ID that is strictly greater than any
// existing ID in the provided list, including 0 as a sentinel when
// the list is empty.
export function nextNumericId<T extends Record<string, unknown>>(
  list: readonly T[],
  key: keyof T = "id" as keyof T
): number {
  let max = 0;
  for (const item of list) {
    const v = Number(item?.[key]);
    if (Number.isFinite(v) && v > max) max = v;
  }
  return max + 1;
}
