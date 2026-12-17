import { staffShiftPeriods } from "../../utils/examPrepHelpers";
import { describeTeacherChange, listTeacherChanges } from "../../utils/teacherChangePlan";
import { flagSummary } from "../../utils/teacherProfiles";
import { useCallback, useMemo } from "react";
import {
  ADJ_COLOR,
  DAY_BG as DB,
  DAY_COLOR as DC,
  DAYS,
  gradeColor as GC,
  WEEKDAYS,
} from "../../data";
import {
  EXTRA_LESSON_COLOR,
  KOSHU_EXTERNAL_COLOR,
  KOSHU_LESSON_COLOR,
  OFFSITE_LESSON_COLOR,
  TEACHER_AWAY_COLOR,
} from "../../constants/colors";
import { fmtMD, timeStartToMin } from "../../utils/dateHelpers";
import { indexExtraLessonsByDate } from "../../utils/extraLessons";
import {
  describeOffsite,
  formatOffsitePeriod,
  formatOffsiteTime,
  indexOffsiteLessonsByDate,
  offsiteStartText,
  offsiteStatus,
} from "../../utils/offsiteLessons";
import { leaveKindMeta } from "../../utils/staffLeave";
import { describeCardForget } from "../../utils/cardForgets";
import { awayForTeacherOn, awaysInRange, describeAway } from "../../utils/teacherAway";
import { isFullDayHoliday, isGranularHoliday } from "../../utils/scheduleHelpers";
import { resolveSlotDaySchedule } from "../../utils/daySchedules";
import { isCancelAdjustment } from "../../utils/slotCancel";
import { indexKoshuLessonsByDate } from "../../utils/builderLessons";
import {
  indexSeniorKoshuByDate,
  seniorKoshuCourse,
  seniorKoshuKind,
  seniorKoshuStartText,
} from "../../utils/seniorKoshu";
import {
  isTimetableActiveForDate,
  isSlotBeyondCutoff,
  getCutoffGroupLabelsWithSlots,
  getDayCutoffKind,
} from "../../utils/timetable";
import { cutoffShortText } from "../../constants/cutoffMessages";
import {
  biweeklyDisplaySubject,
  isBiweekly,
  isSlotForTeacher,
  isTeacherActiveOnDate,
  teacherVariesByDate,
  splitTeacherField,
  slotOnDate,
  slotsOnDate,
} from "../../utils/biweekly";
import { buildSessionCountMap, buildSessionOverrideInfoMap } from "../../utils/sessionCount";
import { SessionBadge } from "../SessionBadge";
import {
  buildIncomingItems,
  describeRescheduleTarget,
  incomingCombinedLabel,
  rescheduleTargetTeachers,
} from "../../utils/adjustmentDisplay";
import { subStateMeta, subTargetLabel } from "../../utils/substituteState";
import {
  summarizeTeacherDayOff,
  teacherAwayReason,
} from "../../utils/teacherDayOff";
import { useSessionCtx } from "../../hooks/useSessionCtx";
import { TogetherAloneTag } from "../TogetherAloneTag";
import {
  applyTogetherForTeacher,
  togetherAloneTitle,
  withTogetherFollowers,
} from "../../utils/togetherSlots";
import { useToday } from "../../hooks/useToday";
import { DayNumberLegend, DayNumberLink } from "../DayNumberLink";
import { specialEventTypeMeta } from "../../constants/specialEvents";
import { EVENT_KIND } from "../../constants/eventKinds";
import {
  DEFAULT_EVENT_VISIBILITY,
  EventVisibilityToggles,
  isEventKindVisible,
  isExamPeriodVisible,
  isSpecialEventVisibleInTeacherView,
} from "../EventVisibilityToggles";
import {
  bandSpecialEventsInRange,
  COURSE_NOTICE_COLOR,
  courseNoticeLabel,
  isBandSpecialEvent,
  isCourseNoticeEvent,
} from "../../utils/specialEventDisplay";
import { effectiveTeacherLabel, slotTeacherAssignments } from "../../utils/effectiveTeachers";
import { isSubTaught } from "../../utils/staffAttendanceDates";
import { useMonthTeachingRows } from "../../hooks/useMonthTeachingRows";

// 印刷系統: App.jsx の handlePrint (popup 経由でヘッダ/凡例を注入する方式)。
// トップバー右の 🖨 ボタンから起動。ヘッダ HTML 生成は
// src/utils/printStyles.js の buildMonthHeaderHtml / buildMonthLabel。
// 月内 DOM ルートに `.month-print-root` クラスを付けておくと、handlePrint が
// その直前にヘッダを差し込んでくる。
// PrintButton (window.print() 直接) は使わない。


// 「この講師にとっては休みの日」のセル色と見出し色。理由ごとに既存の色を
// 使い回す (代行は依頼中=赤 / 確定=緑 と状態で色が変わるので、日単位では
// 中立の青にする)。
const DAY_OFF_TONE = {
  absent: { bg: "#fdeeee", fg: "#c03030" },
  sub: { bg: "#eaf1f8", fg: "#2a5a8a" },
  combine: { bg: ADJ_COLOR.combine.bannerBg, fg: ADJ_COLOR.combine.deep },
  reschedule: {
    bg: ADJ_COLOR.reschedule.bannerBg,
    fg: ADJ_COLOR.reschedule.deep,
  },
  cancel: { bg: "#f0f0f0", fg: "#6a6a6a" },
  mixed: { bg: "#eef0f2", fg: "#5a6570" },
};

// 講師の月間の日付の横に出す有給・半休 (画面だけ。紙面・画像には載せない —
// 月間はバイトへ画像で送るので、人事の記録が広がらないように)
function LeaveDayChip({ record, onOpen }) {
  const k = leaveKindMeta(record.kind);
  const title = `${k.label}${record.memo ? ` (${record.memo})` : ""}${onOpen ? "\nクリックで直せます" : ""}`;
  const style = {
    fontSize: 9,
    fontWeight: 800,
    padding: "0 4px",
    borderRadius: 3,
    background: k.tone.bg,
    color: k.tone.fg,
    border: `1px solid ${k.tone.border}`,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
  };
  return onOpen ? (
    <button
      type="button"
      className="no-print"
      onClick={onOpen}
      title={title}
      aria-label={`休暇: ${k.label}`}
      style={{ ...style, cursor: "pointer" }}
    >
      🌴{k.label}
    </button>
  ) : (
    <span className="no-print" title={title} style={style}>
      🌴{k.label}
    </span>
  );
}

// 講師の月間の日付の横に出すカード忘れ (出退勤のカードを通し忘れた記録)。画面だけ
// (紙面・画像には載せない — 月間はバイトへ画像で送り、グループにまとめて送ることも
// あるので、本人の勤怠の記録を広げない)。経理が見る紙面はバイト出勤表
function CardForgetDayChip({ record, onOpen }) {
  const title = `カード忘れ: ${describeCardForget(record)}${onOpen ? "\nクリックで直せます" : ""}`;
  const style = {
    fontSize: 9,
    fontWeight: 800,
    padding: "0 4px",
    borderRadius: 3,
    background: "#fff7ed",
    color: "#b45309",
    border: "1px solid #fdba74",
    lineHeight: 1.4,
    whiteSpace: "nowrap",
  };
  return onOpen ? (
    <button
      type="button"
      className="no-print"
      onClick={onOpen}
      title={title}
      aria-label={`カード忘れ: ${describeCardForget(record)}`}
      style={{ ...style, cursor: "pointer" }}
    >
      💳カード忘れ
    </button>
  ) : (
    <span className="no-print" title={title} style={style}>
      💳カード忘れ
    </span>
  );
}

// 講師の月間の日付の横に出す「不在」(講師の不在期間、utils/teacherAway)。画面だけ
// (紙面・画像には載せない — 月間はバイトへ画像で送るので、講師の事情を広げない)
function AwayDayChip({ record, onOpen }) {
  const text = describeAway(record);
  const style = {
    fontSize: 9,
    fontWeight: 800,
    padding: "0 4px",
    borderRadius: 3,
    background: TEACHER_AWAY_COLOR.bg,
    color: TEACHER_AWAY_COLOR.deep,
    border: `1px solid ${TEACHER_AWAY_COLOR.bannerBorder}`,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
  };
  return onOpen ? (
    <button
      type="button"
      className="no-print"
      onClick={onOpen}
      title={`${text}\nクリックで不在期間の画面を開きます`}
      aria-label={text}
      style={{ ...style, cursor: "pointer" }}
    >
      🧳不在
    </button>
  ) : (
    <span className="no-print" title={text} style={style}>
      🧳不在
    </span>
  );
}

export function MonthView({
  teacher,
  slots,
  holidays,
  subs,
  adjustments = [],
  year,
  month,
  onEdit,
  isAdmin,
  timetables,
  displayCutoff,
  examPeriods = [],
  examPrepSchedules = [],
  specialEvents = [],
  // 講師の月間予定に出す種別 (全員共通の設定、utils/specialEventDisplay)
  specialEventDisplay,
  extraLessons = [],
  koshuLessons = [],
  // 高校部・予備校の講習 (本体に登録したもの、utils/seniorKoshu.expandSeniorKoshu)。
  // onOpenSeniorKoshu() でその画面を開く (カードのクリック)
  seniorKoshuLessons = [],
  onOpenSeniorKoshu,
  daySchedules = [],
  onEditExtraLesson,
  // 他校舎の授業 (utils/offsiteLessons)。onOpenOffsite({id} | {teacher}) で
  // その 1 件 / この講師の新規登録として他校舎の授業の画面を開く
  offsiteLessons = [],
  onOpenOffsite,
  // 有給・半休 (utils/staffLeave)。管理者だけが読めるデータなので、読める人の
  // ときだけ App が渡す。画面だけに出し、紙面・画像には載せない (no-print)
  staffLeave = null,
  onOpenLeave,
  // その日の有給・半休を入れる / 直す (講師が現役部 常勤で、書ける人のときだけ)。
  // 日付の横に 🌴 を出し、🌴有給 の印からも開く
  onEditLeave,
  // カード忘れ (utils/cardForgets、出退勤のカードを通し忘れた日)。印は誰にでも出す
  // (経理が見る)。onEditCardForget(date) は記録・直すダイアログを開く (管理者で、
  // 講師がバイトのときだけ。今日までの、この講師のカードがある日の日付の横に 💳 を
  // 出す。予定の無い日はサイドバーの「カード忘れの記録」から)
  cardForgets = [],
  onEditCardForget,
  // 講師の不在期間 (utils/teacherAway)。日付の横の「🧳不在」と月の上の一覧に出す
  // (画面だけ)。onOpenTeacherAway({id}) で不在期間の画面のその 1 件を開く
  teacherAways = [],
  onOpenTeacherAway,
  // 講師メモ (utils/teacherProfiles)。管理者の画面だけ App が渡す。紙面・画像には載せない
  // (no-print。月間はバイトへ画像で送るので、先生の事情を広げない)。onOpenProfile で
  // 講師管理の「📝 講師メモ」へ
  teacherProfile = null,
  onOpenProfile,
  classSets,
  biweeklyAnchors,
  sessionOverrides,
  visibility = DEFAULT_EVENT_VISIBILITY,
  onChangeVisibility,
  availableTags = [],
  // 日付の数字から「その日」へ跳ぶ導線 (どちらも任意)。
  //   onSelectDate(ds)        = その日のダッシュボードを開く
  //   onJumpToAbsenceFlow(ds) = その日の欠勤組み換えを開く (管理者だけ)
  onSelectDate,
  onJumpToAbsenceFlow,
}) {
  const showExam = isEventKindVisible(visibility, EVENT_KIND.EXAM);
  const jumpToAbsenceFlow =
    isAdmin && onJumpToAbsenceFlow ? onJumpToAbsenceFlow : null;
  const showSpecial = isEventKindVisible(visibility, EVENT_KIND.SPECIAL);
  // 日付 → この講師の特訓シフト一覧。cells.map の各セルで O(1) 参照するための索引。
  // assignments は名前キーなので、アルバイト・通常講師を問わず該当者全員を拾う。
  const examPrepByDate = useMemo(() => {
    const m = new Map();
    for (const ep of examPeriods || []) {
      if (!ep.startDate || !ep.endDate) continue;
      if (ep.startDate.slice(0, 7) > `${year}-${String(month).padStart(2, "0")}`)
        continue;
      if (ep.endDate.slice(0, 7) < `${year}-${String(month).padStart(2, "0")}`)
        continue;
      const sch = (examPrepSchedules || []).find(
        (s) => s.examPeriodId === ep.id
      );
      if (!sch) continue;
      for (const day of sch.days || []) {
        if (day.date < ep.startDate || day.date > ep.endDate) continue;
        // 途中入り・途中抜け (staffTimes) で切り詰めた時刻 (examPrepHelpers)
        const shifts = staffShiftPeriods(day, teacher);
        if (shifts.length > 0) m.set(day.date, shifts);
      }
    }
    return m;
  }, [examPeriods, examPrepSchedules, teacher, year, month]);
  // 日付 → この講師の追加授業。cells.map の各セルで O(1) 参照するための索引
  // (examPrepByDate と同型。セルごとの全走査を避ける)。
  const extraByDate = useMemo(
    () => indexExtraLessonsByDate(extraLessons, teacher),
    [extraLessons, teacher]
  );
  // 日付 → この講師の講習コマ (講習時間割作成からの読み取り専用反映)。
  const koshuByDate = useMemo(
    () => indexKoshuLessonsByDate(koshuLessons, teacher),
    [koshuLessons, teacher]
  );
  // 日付 → この講師の高校・予備校の講習
  const seniorByDate = useMemo(
    () => indexSeniorKoshuByDate(seniorKoshuLessons, teacher),
    [seniorKoshuLessons, teacher]
  );
  // 日付 → この講師の他校舎の授業 (休みの日・塾の全体休講日は除いた、実際に
  // 行く日だけ)。月の範囲だけ引く
  const offsiteByDate = useMemo(() => {
    const mm = String(month).padStart(2, "0");
    const last = String(new Date(year, month, 0).getDate()).padStart(2, "0");
    return indexOffsiteLessonsByDate(offsiteLessons, {
      teacher,
      holidays,
      from: `${year}-${mm}-01`,
      to: `${year}-${mm}-${last}`,
    });
  }, [offsiteLessons, teacher, holidays, year, month]);
  // 日付 → この講師の有給・半休
  const leaveByDate = useMemo(() => {
    const m = new Map();
    for (const r of staffLeave?.records || []) {
      if (r.name === teacher) m.set(r.date, r);
    }
    return m;
  }, [staffLeave, teacher]);
  // 日付 → この講師のカード忘れ
  const cardForgetByDate = useMemo(() => {
    const m = new Map();
    for (const r of cardForgets || []) {
      if (r.name === teacher) m.set(r.date, r);
    }
    return m;
  }, [cardForgets, teacher]);
  // この月に掛かるこの講師の不在期間
  const monthAways = useMemo(() => {
    const mm = String(month).padStart(2, "0");
    const last = String(new Date(year, month, 0).getDate()).padStart(2, "0");
    return awaysInRange(teacherAways, `${year}-${mm}-01`, `${year}-${mm}-${last}`, teacher);
  }, [teacherAways, teacher, year, month]);
  // この講師の他校舎の授業 (終了していないもの)。カレンダー上の一覧行に出す
  const todayStr = useToday();
  const teacherOffsite = useMemo(
    () =>
      offsiteLessons.filter(
        (r) => r.teacher === teacher && offsiteStatus(r, todayStr) !== "ended"
      ),
    [offsiteLessons, teacher, todayStr]
  );
  // 対象: 元々この teacher のコマ + この teacher が代行に入った他人のコマ
  const teacherSubs = useMemo(
    () =>
      (subs || []).filter((s) => s.originalTeacher === teacher || s.substitute === teacher),
    [subs, teacher]
  );
  // いっしょに行うコマ (utils/togetherSlots) の付いていく側 (高校のプレップ) も
  // 載せておき、日ごとに applyTogetherForTeacher で担当を借りた日だけ残す
  const ts = useMemo(
    () =>
      withTogetherFollowers(
        slots.filter((s) => isSlotForTeacher(s, teacher)),
        slots
      ),
    [teacher, slots]
  );

  // 代行レコードを (date, slotId, 元講師) で索引化。日 × コマのループ内で
  // Array.find を回さないように。
  // **元講師まで鍵に入れる。** プレップのように 1 コマを 3 人で担当する
  // コマは同じ (date, slotId) に複数件立つので、(date, slotId) だけだと
  // 他人の欠勤を自分の欄に出したり、自分の欠勤を落としたりする。
  const subByDateSlotTeacher = useMemo(() => {
    const m = new Map();
    for (const s of subs || []) {
      m.set(`${s.date}|${s.slotId}|${s.originalTeacher}`, s);
    }
    return m;
  }, [subs]);
  // この講師のコマに対する、この講師自身の代行 / 欠勤レコード。
  const subForTeacher = useCallback(
    (ds, slotId) => subByDateSlotTeacher.get(`${ds}|${slotId}|${teacher}`) || null,
    [subByDateSlotTeacher, teacher]
  );

  // slotId → slot の逆引き。cells.map ループ内で合同ホスト・吸収先・
  // 代行元・振替元のスロットを引くのに以前は毎回 slots.find していたため、
  // 月 30 セル × 各セル数件 × O(slots) になっていた。
  const slotById = useMemo(() => {
    const m = new Map();
    for (const s of slots) m.set(s.id, s);
    return m;
  }, [slots]);

  // 合同の索引
  //   hostByAbsorbedKey:   (date|absorbedSlotId) -> hostSlotId  (吸収された側)
  //   absorbedByHostKey:   (date|hostSlotId) -> absorbedSlotIds[]  (ホスト側に何を吸収したか)
  // 吸収された側は「代行と同じく自分のコマが別人に渡った」状態、
  // ホスト側は「自分のコマに別クラスが追加された」状態。
  // 移動の索引
  //   moveByKey:           (date|slotId) -> targetTime
  // 振替の索引
  //   rescheduleOutByKey:  (date|slotId) -> adj  (元日付で他日へ送り出されている)
  //   rescheduleInByDate:  targetDate -> adj[]   (その日に振替で入るコマ)
  // コマ休講の索引
  //   cancelByKey:         (date|slotId) -> adj  (その日そのコマだけ休講)
  const {
    hostByAbsorbedKey,
    absorbedByHostKey,
    moveByKey,
    rescheduleOutByKey,
    rescheduleInByDate,
    cancelByKey,
  } = useMemo(() => {
    const absMap = new Map();
    const hostMap = new Map();
    const moveMap = new Map();
    const rOutMap = new Map();
    const rInMap = new Map();
    const cancelMap = new Map();
    for (const adj of adjustments) {
      if (isCancelAdjustment(adj)) {
        cancelMap.set(`${adj.date}|${adj.slotId}`, adj);
      } else if (adj.type === "combine") {
        const absorbedIds = adj.combineSlotIds || [];
        if (absorbedIds.length > 0) {
          hostMap.set(`${adj.date}|${adj.slotId}`, [...absorbedIds]);
        }
        for (const id of absorbedIds) {
          absMap.set(`${adj.date}|${id}`, adj.slotId);
        }
      } else if (adj.type === "move" && adj.targetTime) {
        moveMap.set(`${adj.date}|${adj.slotId}`, adj.targetTime);
      } else if (adj.type === "reschedule" && adj.targetDate) {
        rOutMap.set(`${adj.date}|${adj.slotId}`, adj);
        if (!rInMap.has(adj.targetDate)) rInMap.set(adj.targetDate, []);
        rInMap.get(adj.targetDate).push(adj);
      }
    }
    return {
      hostByAbsorbedKey: absMap,
      absorbedByHostKey: hostMap,
      moveByKey: moveMap,
      rescheduleOutByKey: rOutMap,
      rescheduleInByDate: rInMap,
      cancelByKey: cancelMap,
    };
  }, [adjustments]);
  const dayMap = useMemo(() => {
    const m = {};
    DAYS.forEach((d) => {
      m[d] = ts.filter((s) => s.day === d);
    });
    return m;
  }, [ts]);
  // 全日判定 (開講前 / 未確定) 用。講師で絞る前の全コマから、実際にコマを
  // 持っている学年グループだけを対象にする (運用していない学年グループの
  // 終了日が空だと、他が全部終わってもバナーが出ないため)。
  const activeGroupLabels = useMemo(
    () => getCutoffGroupLabelsWithSlots(slots, displayCutoff),
    [slots, displayCutoff]
  );
  const holMap = useMemo(() => {
    const m = {};
    holidays.forEach((h) => {
      if (!m[h.date]) m[h.date] = [];
      m[h.date].push(h);
    });
    return m;
  }, [holidays]);

  // 各日付セルで使う sessionCtx (第N回バッジ用)。Dashboard/WeekView と同仕様。
  // isOffForGrade は同じ hook から取得して makeEventHelpers の重複を避ける。
  const { sessionCtx, isOffForGrade } = useSessionCtx({
    classSets,
    slots,
    displayCutoff,
    timetables,
    holidays,
    examPeriods,
    specialEvents,
    biweeklyAnchors,
    sessionOverrides,
    daySchedules,
    adjustments,
  });

  // この月の授業時間の集計 (全講師)。代行者側のカード (他人のコマの代行) は、
  // 授業時間の集計が「代行として教えた」と数えるものだけを出す (合同で吸収
  // された側・振替で他の日へ出たコマ・休講のコマの代行は出さない)。予定表と
  // バイト出勤表が食い違わないように (2026-12-09)
  const { taughtSubKeys } = useMonthTeachingRows({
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
  });

  // Returns exam period names active on a given date (for label display)
  // 表示用にタグフィルタ済みのリストを 1 度だけ作り、各セルでは日付 in 範囲
  // だけを判定する。授業停止判定 (isInExamPeriodForGrade) とは別軸。
  const visibleExamPeriods = useMemo(
    () => examPeriods.filter((ep) => isExamPeriodVisible(ep, visibility)),
    [examPeriods, visibility]
  );
  const examPeriodsForDate = useCallback(
    (ds) =>
      visibleExamPeriods.filter(
        (ep) => ds >= ep.startDate && ds <= ep.endDate
      ),
    [visibleExamPeriods]
  );

  // 表示用に種別 (講師の月間予定に出す種別)・タグで絞った特別イベントを
  // 1 度だけ作る。期間が長いもの (SPECIAL_EVENT_BAND_MIN_DAYS 日以上) は
  // 日のセルに出さず、月の上部の帯にまとめる (毎日のセルが埋まるので)。
  const visibleSpecialEvents = useMemo(
    () =>
      specialEvents.filter((ev) =>
        isSpecialEventVisibleInTeacherView(ev, visibility, specialEventDisplay)
      ),
    [specialEvents, visibility, specialEventDisplay]
  );
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  // この月に始まる担当の切り替えのうち、この講師が新旧どちらかのもの
  const monthTeacherChanges = useMemo(() => {
    if (!teacher) return [];
    return listTeacherChanges(slots).filter((item) => {
      if (!item.change.from.startsWith(monthKey)) return false;
      const names = [
        ...splitTeacherField(item.change.teacher),
        ...splitTeacherField(item.prevTeacher),
        item.change.partner,
        item.prevPartner,
      ];
      return names.includes(teacher);
    });
  }, [slots, teacher, monthKey]);
  const bandSpecialEvents = useMemo(
    () =>
      showSpecial
        ? bandSpecialEventsInRange(visibleSpecialEvents, `${monthKey}-01`, `${monthKey}-31`)
        : [],
    [showSpecial, visibleSpecialEvents, monthKey]
  );
  const specialEventsForDate = useCallback(
    (ds) =>
      visibleSpecialEvents.filter(
        (ev) => ds >= ev.startDate && ds <= ev.endDate && !isBandSpecialEvent(ev)
      ),
    [visibleSpecialEvents]
  );

  // この講師が (slot, ds) のコマを「月次ビューに載せるか」を判定する。
  // 休講・カットオフ・時間割外の場合は非表示。
  // 確定代行で本人が外されたコマ / 合同で吸収されたコマは、描画時に `away`
  // フラグでグレー表示+代/合バッジを出すため、ここでは除外しない
  // (以前は除外していたが バッジが消えて代行/合同されたことが判らない問題があった)。
  const isTeacherAttending = useCallback(
    (slot, ds) => {
      if (isOffForGrade(ds, slot.grade, slot.subj, slot.id)) return false;
      // 特別時程の部分休講 (1限カット等) は休講同様このビューから外す。
      // コマ休講 (adjustments の cancel) は外さず、カードに取消線 + 「休」で
      // 出す (この日だけ無いことに気付けるように。teacherDayOff の
      // AWAY_CANCEL)
      if (resolveSlotDaySchedule(slot, ds, daySchedules)?.cancelled) return false;
      if (
        timetables &&
        timetables.length > 0 &&
        !isTimetableActiveForDate(
          timetables.find((t) => t.id === (slot.timetableId ?? 1)),
          ds,
          slot.grade
        )
      ) {
        return false;
      }
      if (isSlotBeyondCutoff(ds, slot, displayCutoff)) return false;
      // 隔週スロットは「その週に実施する側の講師」のビューにだけ載せる。
      if (
        teacherVariesByDate(slot) &&
        !isTeacherActiveOnDate(slot, teacher, ds, biweeklyAnchors, holidays, examPeriods)
      ) {
        return false;
      }
      return true;
    },
    [isOffForGrade, timetables, displayCutoff, teacher, biweeklyAnchors, holidays, examPeriods, daySchedules]
  );

  const first = new Date(year, month - 1, 1);
  const dim = new Date(year, month, 0).getDate();
  const sd = first.getDay();
  const cells = [];
  for (let i = 0; i < sd; i++) cells.push(null);
  for (let d = 1; d <= dim; d++) cells.push(d);
  while (cells.length % 7) cells.push(null);

  // 「今日」はタブを開いたまま日付を跨いでも更新される (useToday)
  const [todayY, todayM, todayD] = todayStr.split("-").map(Number);

  // 日曜は授業が無いのが普通なので、その月の日曜に何も載らないときは列を
  // 細くして平日の列に幅を回す (紙面も同じ)。1 度セルを組み立ててから
  // 日曜に中身があったかで列幅を決める。
  let sundayBusy = false;
  const cellEls = cells.map((d, i) => {
    if (!d)
      return (
        <div key={`empty-${i}`} style={{ background: "#fafafa", minHeight: 90 }} />
      );
    const ds = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dow = new Date(year, month - 1, d).getDay();
    const dn = WEEKDAYS[dow];
    const hols = holMap[ds] || [];
    const isFullOff = hols.some(isFullDayHoliday);
    const offDepts = [
      ...new Set(
        hols
          .filter((h) => !isGranularHoliday(h))
          .flatMap((h) => (h.scope || ["全部"]).filter((s) => s !== "全部"))
      ),
    ];
    const granularHols = hols.filter(isGranularHoliday);
    const epActive = showExam ? examPeriodsForDate(ds) : [];
    const hasExam = epActive.length > 0;
    const evActive = showSpecial ? specialEventsForDate(ds) : [];
    const hasEvent = evActive.length > 0;
    // 講習の期間 (種別「講習」の特別イベント) は授業のカードと見間違えないよう、本体の箱に
    // せず日付の行の右上に小さい字で出し、セルの上の辺に線を引く (2026-12-17)。本体に
    // 箱で残すのは行事 (公立プレテストなど) だけ
    const courseNotices = evActive.filter(isCourseNoticeEvent);
    const bodyEvents = evActive.filter((ev) => !isCourseNoticeEvent(ev));
    const hasRightNotice = (!isFullOff && hasExam) || courseNotices.length > 0;
    const isT = todayY === year && todayM === month && todayD === d;
    const cutoffKind = getDayCutoffKind(ds, displayCutoff, { activeGroupLabels });
    const dayCutoff = cutoffKind != null;
    // いっしょに行うコマは、付いていく側だけ実施の日にその担当の予定として
    // 出す (「高のみ」)。担当側だけの日は「中のみ」(utils/togetherSlots)
    const sl = isFullOff || dayCutoff
      ? []
      : applyTogetherForTeacher(
          slotsOnDate((dayMap[dn] || []).filter((s) => isTeacherAttending(s, ds)), ds),
          ds,
          teacher,
          { allSlots: slots, ctx: sessionCtx }
        );
    // 振替で当日に来る予定のコマ (この teacher が担当する分)。
    // adj.targetTeacher 指定時はその講師、未指定時は振替元の日の担当
    // (複数担当・隔週の A/B を解決した後。rescheduleTargetTeachers)。
    // 休講日でも消さない (追加授業と同じく「その日にやる」と明示登録
    // したコマ。日まるごと振替の受け先は休講日になるのが典型なので、
    // ここで巻き添えにすると紙面にも画面にも出なくなる)。
    const incomingForDay = dayCutoff
      ? []
      : // 振替先で合同にした側は受け入れる側のカードにまとまる (担当は
        // 受け入れる側の講師だけ)
        buildIncomingItems(rescheduleInByDate.get(ds) || [], slotById).filter(
          ({ adj, slot }) =>
            rescheduleTargetTeachers(adj, slot, {
              biweeklyAnchors,
              holidays,
              examPeriods,
            }).includes(teacher)
        );
    // 追加授業 (この日付に単発で入るコマ、この teacher が担当する分)。
    // 休講日でも表示する (通常授業と違い「その日にやる」と明示的に
    // 登録した単発コマなので、休講の巻き添えで消さない)。
    const extraForDay = dayCutoff ? [] : extraByDate.get(ds) || [];
    // 講習コマ (講習時間割作成からの読み取り専用反映)。講習期間は
    // 通常時間割の表示範囲 (displayCutoff) の外になるのが常なので、
    // 追加授業と違いカットオフでも消さない。休講の巻き添えでも
    // 消さないのは追加授業と同じ (日付を明示して組んだコマのため)。
    const koshuForDay = koshuByDate.get(ds) || [];
    // 高校・予備校の講習 (本体に登録)。講習と同じく表示期間・休講では消さない
    const seniorForDay = seniorByDate.get(ds) || [];
    // 他校舎の授業。塾の休講・表示期間とは関係なく先方で行うので、
    // カットオフの日にも出す (塾の全体休講日は既定で他校舎も休みなので、
    // 休講日に出るのは「休講日も行く」と登録した予定だけ)
    const offsiteForDay = offsiteByDate.get(ds) || [];
    // この teacher が他人のコマを代行する行で使う slot も session count
    // の対象に含めるため、ここで抽出して結合した計算用リストを作る。
    // この teacher が「他人のコマ」を代行する分。カード表示と
    // session count の両方で使う。
    // 授業時間の集計と同じ条件 (その日に実際に行われる本体のコマだけ) で絞る
    // (taughtSubKeys)。吸収された側の代行は出さない。日単位の「休み」の判定
    // (summarizeTeacherDayOff に渡す件数) もこの数を使う
    const externalSubsForDay = isFullOff
      ? []
      : teacherSubs.filter(
          (sub) =>
            sub.date === ds &&
            sub.substitute === teacher &&
            !sl.some((s) => s.id === sub.slotId) &&
            isSubTaught(sub, taughtSubKeys)
        );
    const externalSubSlots = dayCutoff
      ? []
      : externalSubsForDay
          .map((sub) => slotById.get(sub.slotId))
          .filter(Boolean);
    const sessionCountMap =
      displayCutoff && (sl.length > 0 || externalSubSlots.length > 0)
        ? buildSessionCountMap([...sl, ...externalSubSlots], ds, sessionCtx)
        : null;
    // 回数補正のあるコマ (バッジを紫 + 「補」。紙面・画像にも出る)
    const sessionOverrideMap = sessionCountMap
      ? buildSessionOverrideInfoMap([...sl, ...externalSubSlots], ds, sessionCtx)
      : null;
    // コマごとに「この講師の手を離れたか」と理由 (代行 / 合同 / 振替)。
    // カードの取消線と日単位の判定で同じ答えを使う。
    const awayReasonBySlot = new Map(
      sl.map((s) => [
        s.id,
        teacherAwayReason({
          teacher,
          sub: subForTeacher(ds, s.id),
          absorbed: hostByAbsorbedKey.has(`${ds}|${s.id}`),
          rescheduledOut: rescheduleOutByKey.get(`${ds}|${s.id}`),
          cancelled: cancelByKey.get(`${ds}|${s.id}`) || null,
        }),
      ])
    );
    // その日のコマが全部手を離れた = この講師にとっては休みの日。
    // カードの薄字だけだと月の一覧で「その日が空いた」ことに気付けない
    // ので、休講日と同じ強さで日単位の状態として見せる。
    // 特訓シフトも塾に来る仕事なので「残る仕事」に数える (数えないと
    // 特訓だけ残った日に「代行で休み」と出ていた)。他校舎の授業は塾の
    // 仕事ではないので数えない (塾のコマが全部代行なら、その日の塾は
    // 休み — 他校舎のカードは並べて出る)
    const dayOff =
      isFullOff || dayCutoff
        ? { off: false, reason: null, label: "" }
        : summarizeTeacherDayOff(
            sl.map((s) => awayReasonBySlot.get(s.id)),
            incomingForDay.length +
              extraForDay.length +
              koshuForDay.length +
              seniorForDay.length +
              externalSubSlots.length +
              (examPrepByDate.get(ds)?.length ? 1 : 0)
          );
    const offTone = dayOff.off ? DAY_OFF_TONE[dayOff.reason] : null;
    // その日のカードは種類 (通常コマ / 他人のコマの代行 / 振替で入る
    // コマ / 追加授業 / 講習 / 特訓) をまたいで**開始時刻の早い順**に
    // 1 本に並べる。種類ごとに固めると 17:00 の代行が 19:40 の自分の
    // コマより後に出て、その日の動きが時系列で読めない。
    const dayCards = [];
    const pushCards = (times, els) => {
      els.forEach((el, i) => {
        if (!el) return;
        const time = times[i];
        dayCards.push({
          // 時刻を持たないカード (時限表記だけの講習コマ) は末尾へ。
          t: time ? timeStartToMin(time) : Number.MAX_SAFE_INTEGER,
          seq: dayCards.length,
          el,
        });
      });
    };
    // 通常コマ。移動・特別時程で時刻が読み替わるコマは読み替え後の
    // 時刻で並べる (カードに出ている時刻と並び順を一致させる)。
    pushCards(
      sl.map(
        (s) =>
          moveByKey.get(`${ds}|${s.id}`) ||
          resolveSlotDaySchedule(s, ds, daySchedules)?.time ||
          s.time
      ),
      sl.map((s) => {
        const gc = GC(s.grade);
        const sessionNum = sessionCountMap ? sessionCountMap.get(s.id) || 0 : 0;
        const sub = subForTeacher(ds, s.id);
        const st = sub ? subStateMeta(sub) : null;
        const hostSlotId = hostByAbsorbedKey.get(`${ds}|${s.id}`);
        const absorbed = hostSlotId != null;
        const hostSlotRaw = absorbed ? slotById.get(hostSlotId) : null;
        const hostSlot = hostSlotRaw ? slotOnDate(hostSlotRaw, ds) : null;
        // 本体のその日の担当 (隔週の A/B と代行を反映。授業時間の集計と同じ
        // 決め方 = utils/effectiveTeachers)。講師欄そのままを出さない
        const hostTeacherText = hostSlot
          ? effectiveTeacherLabel(
              slotTeacherAssignments(hostSlot, ds, subs, {
                biweeklyAnchors,
                holidays,
                examPeriods,
              })
            ) || hostSlot.teacher
          : "";
        const hostedIds = absorbedByHostKey.get(`${ds}|${s.id}`);
        const isHost = !absorbed && !!hostedIds;
        // 特別時程の時刻読み替え (個別 move 優先)。cancelled は
        // isTeacherAttending で除外済みなのでここには来ない。
        const dayScheduleMove = moveByKey.has(`${ds}|${s.id}`)
          ? null
          : resolveSlotDaySchedule(s, ds, daySchedules);
        const moveTarget =
          moveByKey.get(`${ds}|${s.id}`) || dayScheduleMove?.time;
        const rescheduledOut = rescheduleOutByKey.get(`${ds}|${s.id}`);
        const cancelledAdj = cancelByKey.get(`${ds}|${s.id}`) || null;
        // 「自分が不在」: 代行で別人が入る or 合同で吸収された or
        // 振替で他日へ or コマ休講。判定は日単位の休み判定と共有する。
        const awayReason = awayReasonBySlot.get(s.id);
        const away = !!awayReason;
        // 誰に / どこへ渡ったかをカードに出す (tooltip だけだと
        // 一覧を見ているときに気付けない)。
        const awayNote =
          awayReason === "cancel"
            ? `休講${cancelledAdj?.memo ? ` (${cancelledAdj.memo})` : ""}`
            : awayReason === "absent"
            ? subTargetLabel(sub)
            : awayReason === "sub"
              ? `→ ${sub.substitute}`
              : awayReason === "combine"
              ? `→ ${hostTeacherText || "?"} に合同`
              : awayReason === "reschedule"
                ? `→${describeRescheduleTarget(rescheduledOut, {
                    short: true,
                    originalTeacher: s.teacher,
                    originalRoom: s.room,
                  })}`
                : null;
        const awayNoteColor =
          awayReason === "cancel"
            ? DAY_OFF_TONE.cancel.fg
            : awayReason === "absent" || awayReason === "sub"
            ? st?.color || "#2a5a8a"
            : awayReason === "combine"
              ? ADJ_COLOR.combine.deep
              : ADJ_COLOR.reschedule.deep;
        // カード全体の色: cancel > absorbed > rescheduledOut > sub > 曜日色
        const cardBg = cancelledAdj
          ? DAY_OFF_TONE.cancel.bg
          : absorbed
          ? ADJ_COLOR.combine.bg
          : rescheduledOut
            ? ADJ_COLOR.reschedule.bg
            : sub
              ? st.bg
              : DB[s.day];
        const cardBorder = cancelledAdj
          ? DAY_OFF_TONE.cancel.fg
          : absorbed
          ? ADJ_COLOR.combine.color
          : rescheduledOut
            ? ADJ_COLOR.reschedule.color
            : sub
              ? st.color
              : DC[s.day];
        const displayTime = moveTarget
          ? moveTarget.split("-")[0]
          : s.time.split("-")[0];
        const badges = [];
        if (cancelledAdj) badges.push({ label: "休", color: DAY_OFF_TONE.cancel.fg });
        if (absorbed) badges.push({ label: "合", color: ADJ_COLOR.combine.color });
        if (isHost) badges.push({ label: "合+", color: ADJ_COLOR.combine.color });
        if (sub) badges.push({ label: "代", color: st.color });
        if (moveTarget) badges.push({ label: "移", color: ADJ_COLOR.move.color });
        if (rescheduledOut) {
          badges.push({ label: "振", color: ADJ_COLOR.reschedule.color });
        }
        const titleParts = [
          `${s.time} ${s.grade} ${s.subj} ${s.room || ""}`,
        ];
        if (cancelledAdj) {
          titleParts.push(
            `[コマ休講] この日はこのコマだけ休講${cancelledAdj.memo ? `\n${cancelledAdj.memo}` : ""}`
          );
        }
        if (moveTarget) {
          titleParts.push(
            dayScheduleMove?.time
              ? `[特別時程${dayScheduleMove.schedule?.label ? `: ${dayScheduleMove.schedule.label}` : ""}] ${s.time} → ${moveTarget}`
              : `[移動] ${s.time} → ${moveTarget}`
          );
        }
        if (rescheduledOut) {
          const tgt = [rescheduledOut.targetDate];
          if (rescheduledOut.targetTime) tgt.push(rescheduledOut.targetTime);
          if (rescheduledOut.targetTeacher) {
            tgt.push(`(${rescheduledOut.targetTeacher})`);
          }
          titleParts.push(`[振替] → ${tgt.join(" ")}`);
        }
        if (absorbed && hostSlot) {
          titleParts.push(
            `[合同] ${hostSlot.grade}${hostSlot.cls && hostSlot.cls !== "-" ? hostSlot.cls : ""} ${hostSlot.subj} に統合 (${hostTeacherText})`
          );
        }
        if (isHost && hostedIds) {
          const labels = hostedIds
            .map((id) => {
              const a = slotById.get(id);
              return a
                ? `${a.grade}${a.cls && a.cls !== "-" ? a.cls : ""} ${a.subj}`
                : `#${id}`;
            })
            .join(" / ");
          titleParts.push(`[合同ホスト] + ${labels}`);
        }
        if (sub) {
          titleParts.push(
            `[代行] ${sub.originalTeacher} → ${subTargetLabel(sub)} (${st.label})${sub.memo ? "\n" + sub.memo : ""}`
          );
        }
        if (s.togetherAlone) titleParts.push(`[いっしょに行うコマ] ${togetherAloneTitle(s)}`);
        if (isAdmin) titleParts.push("クリックで編集");
        const cardEditable = isAdmin && !!onEdit;
        return (
          <div
            key={`slot-${s.id}`}
            className="month-print-card"
            role={cardEditable ? "button" : undefined}
            tabIndex={cardEditable ? 0 : undefined}
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: cardBg,
              borderLeft: `2px solid ${cardBorder}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              // 手を離れたコマは行き先 ("→8/28" / "→ 福江") を
              // 続けて出すので折り返す
              whiteSpace: away ? "normal" : "nowrap",
              cursor: cardEditable ? "pointer" : "default",
              opacity: away ? 0.55 : 1,
            }}
            onClick={() => cardEditable && onEdit(s)}
            onKeyDown={
              cardEditable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onEdit(s);
                    }
                  }
                : undefined
            }
            title={titleParts.join("\n")}
          >
            {badges.map((b, i) => (
              <span
                key={`b-${i}`}
                style={{
                  background: b.color,
                  color: "#fff",
                  fontSize: 8,
                  fontWeight: 800,
                  padding: "0 3px",
                  borderRadius: 2,
                  marginRight: 2,
                }}
              >
                {b.label}
              </span>
            ))}
            <SessionBadge
              n={sessionNum}
              info={sessionOverrideMap?.get(s.id)}
              style={{
                background: "#3a6ea5",
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            />
            <span
              style={{
                background: gc.b,
                color: gc.f,
                fontSize: 8,
                fontWeight: 700,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              {s.grade}
              {s.cls && s.cls !== "-" ? s.cls : ""}
            </span>
            <span
              style={{
                textDecoration: away ? "line-through" : "none",
                color: away ? "#7a7a7a" : "inherit",
              }}
            >
              <b>{displayTime}</b>{" "}
              {isBiweekly(s.note)
                ? `${biweeklyDisplaySubject(s, ds, biweeklyAnchors, holidays, examPeriods)}（隔週）`
                : s.subj}
            </span>
            <TogetherAloneTag slot={s} />
            {awayNote && (
              <span
                style={{
                  marginLeft: 3,
                  fontWeight: 800,
                  color: awayNoteColor,
                }}
              >
                {awayNote}
              </span>
            )}
          </div>
        );
      })
    );
    pushCards(
      externalSubsForDay.map((sub) => slotById.get(sub.slotId)?.time),
      externalSubsForDay.map((sub) => {
        const slot = slotById.get(sub.slotId);
        if (!slot) return null;
        const st = subStateMeta(sub);
        const gc = GC(slot.grade);
        const sessionNum = sessionCountMap
          ? sessionCountMap.get(slot.id) || 0
          : 0;
        return (
          <div
            key={`ext-${sub.id}`}
            className="month-print-card"
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: st.bg,
              borderLeft: `2px solid ${st.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              // 「(◯◯ の代行)」を続けて出すので折り返す
              whiteSpace: "normal",
            }}
            title={`${slot.time} ${slot.grade} ${slot.subj} ${slot.room || ""}\n[代行] ${sub.originalTeacher}の代わりに担当 (${st.label})${sub.memo ? "\n" + sub.memo : ""}`}
          >
            <span
              style={{
                background: st.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              代
            </span>
            <SessionBadge
              n={sessionNum}
              info={sessionOverrideMap?.get(slot.id)}
              style={{
                background: "#3a6ea5",
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            />
            <span
              style={{
                background: gc.b,
                color: gc.f,
                fontSize: 8,
                fontWeight: 700,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              {slot.grade}
              {slot.cls && slot.cls !== "-" ? slot.cls : ""}
            </span>
            <b>{slot.time.split("-")[0]}</b> {slot.subj}
            <span
              style={{
                marginLeft: 3,
                fontWeight: 700,
                color: st.color,
              }}
            >
              ({sub.originalTeacher} の代行)
            </span>
          </div>
        );
      })
    );
    pushCards(
      incomingForDay.map(({ adj, slot }) => adj.targetTime || slot.time),
      incomingForDay.map((item) => {
        const { adj, slot } = item;
        const gc = GC(slot.grade);
        const tgtTime = adj.targetTime || slot.time;
        const combinedText = incomingCombinedLabel(item);
        return (
          <div
            key={`rsch-in-${adj.id}`}
            className="month-print-card"
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: ADJ_COLOR.reschedule.bg,
              borderLeft: `2px solid ${ADJ_COLOR.reschedule.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={`[振替で当日担当] ${slot.grade}${
              slot.cls && slot.cls !== "-" ? slot.cls : ""
            } ${slot.subj} (${tgtTime})${
              adj.targetRoom ? ` @${adj.targetRoom}` : ""
            }${
              combinedText ? ` ${combinedText} 合同` : ""
            }\n元: ${adj.date} ${slot.time}${adj.memo ? "\n" + adj.memo : ""}`}
          >
            <span
              style={{
                background: ADJ_COLOR.reschedule.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              振
            </span>
            <span
              style={{
                background: gc.b,
                color: gc.f,
                fontSize: 8,
                fontWeight: 700,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              {slot.grade}
              {slot.cls && slot.cls !== "-" ? slot.cls : ""}
            </span>
            <b>{tgtTime.split("-")[0]}</b> {slot.subj}
            {combinedText && <span style={{ fontWeight: 700 }}> 合同</span>}
          </div>
        );
      })
    );
    pushCards(
      extraForDay.map((lesson) => lesson.time),
      extraForDay.map((lesson) => {
        const gc = GC(lesson.grade);
        const clickable = !!onEditExtraLesson;
        return (
          <div
            key={`extra-${lesson.id}`}
            className="month-print-card"
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={
              clickable ? () => onEditExtraLesson(lesson.id) : undefined
            }
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onEditExtraLesson(lesson.id);
                    }
                  }
                : undefined
            }
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: EXTRA_LESSON_COLOR.bg,
              borderLeft: `2px solid ${EXTRA_LESSON_COLOR.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              cursor: clickable ? "pointer" : "default",
            }}
            title={`[追加授業${lesson.label ? `: ${lesson.label}` : ""}] ${lesson.grade}${
              lesson.cls && lesson.cls !== "-" ? lesson.cls : ""
            } ${lesson.subj} (${lesson.time})${
              lesson.room ? `\n教室: ${lesson.room}` : ""
            }${lesson.note ? "\n" + lesson.note : ""}${
              clickable ? "\n\nクリックで編集画面を開きます" : ""
            }`}
          >
            <span
              style={{
                background: EXTRA_LESSON_COLOR.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              追
            </span>
            <span
              style={{
                background: gc.b,
                color: gc.f,
                fontSize: 8,
                fontWeight: 700,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              {lesson.grade}
              {lesson.cls && lesson.cls !== "-" ? lesson.cls : ""}
            </span>
            <b>{lesson.time.split("-")[0]}</b> {lesson.subj}
          </div>
        );
      })
    );
    pushCards(
      koshuForDay.map((lesson) => lesson.time),
      koshuForDay.map((lesson) => {
        const external = lesson.kind === "external";
        const col = external ? KOSHU_EXTERNAL_COLOR : KOSHU_LESSON_COLOR;
        const gc = GC(lesson.grade);
        const startText = lesson.time
          ? lesson.time.split("-")[0]
          : lesson.periodLabel;
        // 回数連番 (①②… = そのクラスでその科目が何回目か)。
        // 講習時間割作成の画面・配布用 Excel と同じ番号。
        const subjText = `${lesson.subj}${lesson.countText || ""}`;
        // 仮確定の時間割 (講習時間割作成の「🟡 仮確定」)。まだ変わるかもしれない
        const tentativeNote = lesson.tentative ? "\n(仮確定: まだ変わることがあります)" : "";
        const title = external
          ? `[講習期間の外部授業${lesson.frameName ? `: ${lesson.frameName}` : ""}] ${lesson.subj}${
              lesson.time ? ` (${lesson.time})` : ""
            }\n講習時間割作成の「講師不在・NG」で登録されたコマ${tentativeNote}`
          : `[講習${
              lesson.frameName || lesson.projectName ? `: ${lesson.frameName || lesson.projectName}` : ""
            }] ${lesson.tabName} ${lesson.cls} ${subjText} (${
              lesson.periodLabel
            }${lesson.time ? ` ${lesson.time}` : ""})${
              lesson.room ? ` 教室 ${lesson.room}` : ""
            }${tentativeNote}\n編集は「講習時間割作成」で行います`;
        return (
          <div
            key={`koshu-${lesson.key}`}
            className="month-print-card"
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: col.bg,
              borderLeft: `2px ${lesson.tentative ? "dashed" : "solid"} ${col.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={title}
          >
            <span
              style={{
                background: col.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              {external ? "外" : "講"}
            </span>
            {/* 仮確定: 色だけに頼らず文字で出す (紙面・画像にも載る) */}
            {lesson.tentative && (
              <span
                style={{
                  border: `1px solid ${col.color}`,
                  color: col.color,
                  fontSize: 8,
                  fontWeight: 800,
                  padding: "0 2px",
                  borderRadius: 2,
                  marginRight: 2,
                }}
              >
                仮
              </span>
            )}
            {!external && (
              <span
                style={{
                  background: gc.b,
                  color: gc.f,
                  fontSize: 8,
                  fontWeight: 700,
                  padding: "0 3px",
                  borderRadius: 2,
                  marginRight: 2,
                }}
              >
                {lesson.cls || lesson.grade}
              </span>
            )}
            {startText && <b>{startText}</b>} {subjText}
            {/* 教室 (講習時間割作成のクラスの教室)。振替先の教室と同じ「@」の書き方 */}
            {!external && lesson.room && <span style={{ fontSize: 10, color: "#555" }}> @{lesson.room}</span>}
          </div>
        );
      })
    );
    // 高校・予備校の講習 (本体の「高校・予備校の講習」に登録した担当)。講習と同じ
    // 「講」で、学年 + 講座名。クリックでその画面を開く
    pushCards(
      seniorForDay.map((it) => it.time),
      seniorForDay.map((it) => {
        const col = KOSHU_LESSON_COLOR;
        const gc = GC(it.grade);
        const clickable = !!onOpenSeniorKoshu;
        const kind = seniorKoshuKind(it);
        return (
          <div
            key={`senior-${it.key}`}
            className="month-print-card"
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? onOpenSeniorKoshu : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenSeniorKoshu();
                    }
                  }
                : undefined
            }
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: col.bg,
              borderLeft: `2px solid ${col.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              cursor: clickable ? "pointer" : "default",
            }}
            title={`[高校・予備校の講習${kind ? `: ${kind}` : ""}] ${seniorKoshuCourse(it)}${
              it.time ? ` (${formatOffsiteTime(it.time)})` : ""
            }${it.memo ? `\n${it.memo}` : ""}${clickable ? "\n\nクリックで高校・予備校の講習を開きます" : ""}`}
          >
            <span
              style={{
                background: col.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              講
            </span>
            {it.grade && (
              <span
                style={{
                  background: gc.b,
                  color: gc.f,
                  fontSize: 8,
                  fontWeight: 700,
                  padding: "0 3px",
                  borderRadius: 2,
                  marginRight: 2,
                }}
              >
                {it.grade}
              </span>
            )}
            {it.time && <b>{seniorKoshuStartText(it)}</b>} {it.course}
          </div>
        );
      })
    );
    // 他校舎の授業 (塾の授業ではない、講師の予定)。クリックで他校舎の
    // 授業の画面のその 1 件を開く
    pushCards(
      offsiteForDay.map((rec) => rec.time),
      offsiteForDay.map((rec) => {
        const clickable = !!onOpenOffsite;
        const open = () => onOpenOffsite({ id: rec.id });
        return (
          <div
            key={`offsite-${rec.id}`}
            className="month-print-card"
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? open : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      open();
                    }
                  }
                : undefined
            }
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              padding: "2px 3px",
              margin: "1px 0",
              borderRadius: 3,
              background: OFFSITE_LESSON_COLOR.bg,
              borderLeft: `2px solid ${OFFSITE_LESSON_COLOR.color}`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              cursor: clickable ? "pointer" : "default",
            }}
            title={`[他校舎の授業] ${rec.place} ${formatOffsiteTime(rec.time)}\n期間: ${formatOffsitePeriod(rec)}${
              rec.memo ? `\n${rec.memo}` : ""
            }${clickable ? "\n\nクリックで他校舎の授業を開きます" : ""}`}
          >
            <span
              style={{
                background: OFFSITE_LESSON_COLOR.color,
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                padding: "0 3px",
                borderRadius: 2,
                marginRight: 2,
              }}
            >
              他
            </span>
            <b>{offsiteStartText(rec.time)}</b> {rec.place}
          </div>
        );
      })
    );
    pushCards(
      [examPrepByDate.get(ds)?.[0]?.start],
      [
        (() => {
          const shifts = examPrepByDate.get(ds);
          if (!shifts || shifts.length === 0) return null;
          const first = shifts[0];
          const last = shifts[shifts.length - 1];
          return (
            <div
              key={`examprep-${ds}`}
              className="month-print-card"
              style={{
                fontSize: 11,
                lineHeight: 1.4,
                padding: "2px 3px",
                margin: "1px 0",
                borderRadius: 3,
                background: "#fdf5e8",
                borderLeft: "2px solid #e0a030",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={`特訓シフト ${first.start}〜${last.end}\n${shifts
                .map((s) => `${s.no}校時 ${s.start}-${s.end}`)
                .join("\n")}`}
            >
              <span
                style={{
                  background: "#e0a030",
                  color: "#fff",
                  fontSize: 8,
                  fontWeight: 800,
                  padding: "0 3px",
                  borderRadius: 2,
                  marginRight: 2,
                }}
              >
                特訓
              </span>
              <b>{first.start}</b>〜{last.end}{" "}
              <span style={{ fontSize: 10, color: "#8a5a1a" }}>
                ({shifts.length}校時)
              </span>
            </div>
          );
        })(),
      ]
    );
    dayCards.sort((a, b) => a.t - b.t || a.seq - b.seq);
    // 日曜にこの講師の予定 (カード・イベント・テスト期間・部分休講・
    // 日単位の休み) が 1 つでもあれば日曜列を細くしない (下の gridColumns)。
    // 全日休講・未確定の注記だけの日曜は細い列に収まるので数えない。
    if (
      dow === 0 &&
      (dayCards.length > 0 ||
        hasEvent ||
        hasExam ||
        granularHols.length > 0 ||
        offDepts.length > 0 ||
        dayOff.off)
    ) {
      sundayBusy = true;
    }
    return (
      <div
        key={ds}
        // 過ぎた日は画面では薄く (appShell.css の .month-past。ホバーと
        // フォーカスで戻る)。規則は @media screen 限定で、popup 印刷は
        // appShell.css を読まないので紙面は薄くならない。
        className={`month-print-cell${ds < todayStr ? " month-past" : ""}`}
        style={{
          background: dayCutoff
            ? "#f5f5f0"
            : isFullOff
              ? "#f8f0f0"
              : offTone
                ? offTone.bg
                : hasExam && !isT
                ? "#fdf5e8"
                : isT
                  ? "#fffbe6"
                  : dow === 0
                    ? "#fdf5f5"
                    : dow === 6
                      ? "#f5f5fd"
                      : "#fff",
          minHeight: 90,
          padding: 4,
          border: isT ? "2px solid #e6a800" : "none",
          position: "relative",
        }}
      >
        {/* 講習の期間の日: 背景は塗らず (背景の色は考査期間だけの意味のまま) 上の辺に線。
            セルの枠は紙面の CSS (.month-print-grid > *) が上書きするので子の要素で引く */}
        {courseNotices.length > 0 && (
          <div
            aria-hidden="true"
            className="month-course-line"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: 0,
              borderTop: `3px solid ${COURSE_NOTICE_COLOR.line}`,
              pointerEvents: "none",
            }}
          />
        )}
        <div
          style={{
            fontSize: 12,
            fontWeight: isT ? 800 : 600,
            color: dow === 0 ? "#c44" : dow === 6 ? "#44c" : "#333",
            display: "flex",
            justifyContent: "space-between",
            // 右上のお知らせ (考査・講習) が何行あっても日付は上にそろえる
            alignItems: "flex-start",
            // 細くした日曜列でも休講名などが列からはみ出さないように
            flexWrap: "wrap",
          }}
        >
          <DayNumberLink
            d={d}
            ds={ds}
            onSelectDate={onSelectDate}
            onJumpToAbsenceFlow={jumpToAbsenceFlow}
            onAddLeave={onEditLeave && !leaveByDate.has(ds) ? onEditLeave : undefined}
            onAddCardForget={
              onEditCardForget && ds <= todayStr && dayCards.length > 0 && !cardForgetByDate.has(ds)
                ? onEditCardForget
                : undefined
            }
          />
          {leaveByDate.has(ds) && (
            <LeaveDayChip
              record={leaveByDate.get(ds)}
              onOpen={onEditLeave ? () => onEditLeave(ds) : onOpenLeave}
            />
          )}
          {cardForgetByDate.has(ds) && (
            <CardForgetDayChip
              record={cardForgetByDate.get(ds)}
              onOpen={onEditCardForget ? () => onEditCardForget(ds) : undefined}
            />
          )}
          {monthAways.length > 0 && awayForTeacherOn(monthAways, teacher, ds) && (
            <AwayDayChip
              record={awayForTeacherOn(monthAways, teacher, ds)}
              onOpen={
                onOpenTeacherAway
                  ? () => onOpenTeacherAway({ id: awayForTeacherOn(monthAways, teacher, ds).id })
                  : undefined
              }
            />
          )}
          {dayOff.off && (
            <span
              title={`この日の ${sl.length} コマはすべて他の担当に移っています`}
              style={{ fontSize: 9, color: offTone.fg, fontWeight: 800 }}
            >
              {dayOff.label}
            </span>
          )}
          {isFullOff && (
            <span style={{ fontSize: 9, color: "#c44", fontWeight: 400 }}>
              {hols[0].label}
            </span>
          )}
          {!isFullOff && offDepts.length > 0 && (
            <span style={{ fontSize: 8, color: "#c88", fontWeight: 400 }}>
              {offDepts.map((d) => d.replace("部", "")).join(",") + "休"}
            </span>
          )}
          {!isFullOff && granularHols.length > 0 && (
            <span style={{ fontSize: 7, color: "#4a7a9a", fontWeight: 400, display: "block" }}>
              {granularHols.map((h) => {
                const parts = [...(h.targetGrades || []), ...(h.subjKeywords || [])];
                // 例外 (この日は授業あり) だけの休講日は部門名で言う
                return (parts.length > 0 ? parts : h.scope || ["全部"]).join("・");
              }).join(", ") + "休"}
            </span>
          )}
          {/* 右上の小さい字 = 期間のお知らせ (考査期間・講習の期間)。講習は考査の下に並べる */}
          {hasRightNotice && (
            <span
              className="month-notice"
              style={{
                fontSize: 7,
                fontWeight: 700,
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
                textAlign: "right",
                lineHeight: 1.2,
              }}
            >
              {!isFullOff &&
                hasExam &&
                epActive.map((ep, i) => (
                  <span
                    key={ep.id ?? i}
                    style={{
                      color: "#b07020",
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {ep.name}
                    {(ep.tags || []).length > 0 && (
                      <span style={{ opacity: 0.7 }}>
                        [{ep.tags.join("·")}]
                      </span>
                    )}
                  </span>
                ))}
              {courseNotices.map((ev) => (
                <span
                  key={`course-${ev.id}`}
                  className="month-course-notice"
                  // 時間などはメモにあるので全文はホバー (title) に残す
                  title={`${specialEventTypeMeta(ev.eventType).label}: ${ev.name}${ev.memo ? "\n" + ev.memo : ""}`}
                  style={{
                    color: COURSE_NOTICE_COLOR.text,
                    whiteSpace: "normal",
                    overflowWrap: "anywhere",
                  }}
                >
                  {courseNoticeLabel(ev)}
                </span>
              ))}
            </span>
          )}
        </div>
        {bodyEvents.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 1,
              margin: "2px 0",
            }}
          >
            {bodyEvents.map((ev) => {
              const meta = specialEventTypeMeta(ev.eventType);
              return (
                <span
                  key={ev.id}
                  title={`${meta.label}: ${ev.name}${ev.memo ? "\n" + ev.memo : ""}`}
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    padding: "1px 4px",
                    borderRadius: 3,
                    background: meta.bg,
                    color: meta.fg,
                    borderLeft: `2px solid ${meta.accent}`,
                    whiteSpace: "normal",
                    overflowWrap: "anywhere",
                    lineHeight: 1.3,
                  }}
                >
                  {meta.icon} {ev.name}
                  {(ev.tags || []).length > 0 && (
                    <span style={{ opacity: 0.7 }}>
                      [{ev.tags.join("·")}]
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}
        {dayCutoff ? (
          // 講習コマがある日は「通常時間割は未確定」の注記より講習の
          // 予定そのもの (下の講カード) を紙面に出す。
          koshuForDay.length > 0 || seniorForDay.length > 0 ? null : (
            <div
              style={{ fontSize: 10, color: "#a09060", textAlign: "center", marginTop: 8 }}
            >
              {cutoffShortText(cutoffKind)}
            </div>
          )
        ) : isFullOff ? (
          <div
            style={{ fontSize: 10, color: "#caa", textAlign: "center", marginTop: 8 }}
          >
            休
          </div>
        ) : null}
        {/* その日のカード。種類をまたいで開始時刻順 (dayCards) */}
        {dayCards.map((c) => c.el)}
      </div>
    );
  });
  // 列の最小幅は 0 (minmax(0,1fr))。1fr のままだと折り返さないカードの
  // 長さで列が押し広げられ、スマホ幅では表が 700px 近くまで横にはみ出していた。
  // 幅に収めたうえで、狭い画面ではカードを折り返す (appShell.css)
  const gridColumns = sundayBusy
    ? "repeat(7,minmax(0,1fr))"
    : "minmax(40px,0.4fr) repeat(6,minmax(0,1fr))";

  return (
    <div className="month-print-root" style={{ marginTop: 12 }}>
      {(teacherOffsite.length > 0 || (isAdmin && onOpenOffsite)) && (
        <div
          className="no-print"
          role="group"
          aria-label={`${teacher} の他校舎の授業`}
          style={{
            marginBottom: 8,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            fontSize: 12,
          }}
        >
          <span style={{ fontWeight: 800, color: OFFSITE_LESSON_COLOR.deep }}>🏫 他校舎:</span>
          {teacherOffsite.length === 0 && (
            <span style={{ color: "#999" }}>登録なし</span>
          )}
          {teacherOffsite.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={onOpenOffsite ? () => onOpenOffsite({ id: r.id }) : undefined}
              disabled={!onOpenOffsite}
              title={`期間: ${formatOffsitePeriod(r)}${r.memo ? `\n${r.memo}` : ""}`}
              style={{
                border: `1px solid ${OFFSITE_LESSON_COLOR.bannerBorder}`,
                background: OFFSITE_LESSON_COLOR.bannerBg,
                color: OFFSITE_LESSON_COLOR.deep,
                borderRadius: 12,
                padding: "2px 10px",
                fontSize: 12,
                cursor: onOpenOffsite ? "pointer" : "default",
              }}
            >
              {describeOffsite(r)}{" "}
              <span style={{ fontSize: 10, opacity: 0.8 }}>
                ({r.startDate > todayStr ? `${fmtMD(r.startDate)} から` : formatOffsitePeriod(r)})
              </span>
            </button>
          ))}
          {isAdmin && onOpenOffsite && (
            <button
              type="button"
              onClick={() => onOpenOffsite({ teacher })}
              style={{
                border: "1px dashed #aab",
                background: "#fff",
                color: "#555",
                borderRadius: 12,
                padding: "2px 10px",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              ＋ 他校舎の授業を登録
            </button>
          )}
        </div>
      )}
      {teacherProfile && (
        <div
          className="no-print"
          role="note"
          aria-label={`${teacher} の講師メモ`}
          style={{
            marginBottom: 8,
            fontSize: 12,
            padding: "6px 10px",
            border: "1px solid #d8dce8",
            borderRadius: 8,
            background: "#f7f8fc",
            display: "flex",
            gap: 8,
            alignItems: "flex-start",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontWeight: 800 }}>📝 講師メモ</span>
          {flagSummary(teacherProfile) && (
            <span style={{ color: "#555" }}>{flagSummary(teacherProfile)}</span>
          )}
          {teacherProfile.memo && (
            <span style={{ whiteSpace: "pre-wrap", flex: "1 1 240px" }}>{teacherProfile.memo}</span>
          )}
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              style={{ border: "1px solid #ccd", background: "#fff", borderRadius: 6, padding: "1px 8px", fontSize: 12, cursor: "pointer" }}
            >
              直す
            </button>
          )}
        </div>
      )}
      {monthAways.length > 0 && (
        <div
          className="no-print"
          role="group"
          aria-label={`${teacher} の不在期間`}
          style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 12 }}
        >
          <span style={{ fontWeight: 800, color: TEACHER_AWAY_COLOR.deep }}>🧳 不在:</span>
          {monthAways.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={onOpenTeacherAway ? () => onOpenTeacherAway({ id: r.id }) : undefined}
              disabled={!onOpenTeacherAway}
              style={{
                border: `1px solid ${TEACHER_AWAY_COLOR.bannerBorder}`,
                background: TEACHER_AWAY_COLOR.bannerBg,
                color: TEACHER_AWAY_COLOR.deep,
                borderRadius: 12,
                padding: "2px 10px",
                fontSize: 12,
                cursor: onOpenTeacherAway ? "pointer" : "default",
              }}
            >
              {describeAway(r, { withTeacher: false })}
            </button>
          ))}
        </div>
      )}
      {(onChangeVisibility || onSelectDate || jumpToAbsenceFlow) && (
        <div
          className="no-print"
          style={{
            marginBottom: 8,
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          {onChangeVisibility && (
            <EventVisibilityToggles
              visibility={visibility}
              onChange={onChangeVisibility}
              availableTags={availableTags}
            />
          )}
          {/* 日付の数字 / 🚑 が何かの凡例 (導線を渡したときだけ) */}
          <DayNumberLegend
            onSelectDate={onSelectDate}
            onJumpToAbsenceFlow={jumpToAbsenceFlow}
            onAddLeave={onEditLeave}
            onAddCardForget={onEditCardForget}
            style={{ marginLeft: "auto" }}
          />
        </div>
      )}
      {/* 担当の切り替え (A5): この月に始まる、この講師に関わる担当の変更。
          新旧どちらの講師の月間にも出す。紙面・画像にも載せる */}
      {monthTeacherChanges.length > 0 && (
        <div
          className="month-print-band"
          style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}
        >
          <span style={{ fontSize: 11, fontWeight: 800, color: "#555" }}>担当の変更:</span>
          {monthTeacherChanges.map((item) => (
            <span
              key={`${item.slot.id}-${item.change.from}`}
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: "1px 8px",
                borderRadius: 4,
                background: "#eef3fb",
                color: "#2a4a8e",
                borderLeft: "3px solid #2a4a8e",
              }}
            >
              {describeTeacherChange(item)}{" "}
              <span style={{ fontWeight: 400 }}>
                {item.slot.day} {item.slot.grade}
                {item.slot.cls && item.slot.cls !== "-" ? item.slot.cls : ""} {item.slot.subj}
              </span>
            </span>
          ))}
        </div>
      )}
      {/* 長い期間の特別イベントは日のセルではなくここに 1 回だけ出す。
          紙面・画像にも載せる (印刷 / 画像は .month-print-root を撮る) */}
      {bandSpecialEvents.length > 0 && (
        <div
          className="month-print-band"
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
            marginBottom: 8,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 800, color: "#555" }}>この月:</span>
          {bandSpecialEvents.map((ev) => {
            const meta = specialEventTypeMeta(ev.eventType);
            return (
              <span
                key={ev.id}
                title={`${meta.label}: ${ev.name}${ev.memo ? "\n" + ev.memo : ""}`}
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "1px 8px",
                  borderRadius: 4,
                  background: meta.bg,
                  color: meta.fg,
                  borderLeft: `3px solid ${meta.accent}`,
                }}
              >
                {meta.icon} {ev.name}
                {(ev.tags || []).length > 0 && (
                  <span style={{ opacity: 0.7 }}>[{ev.tags.join("·")}]</span>
                )}
                <span style={{ fontWeight: 400, marginLeft: 6 }}>
                  {fmtMD(ev.startDate)}〜{fmtMD(ev.endDate)}
                </span>
              </span>
            );
          })}
        </div>
      )}
      <div
        className="month-print-grid"
        style={{
          display: "grid",
          gridTemplateColumns: gridColumns,
          gap: 1,
          background: "#ccc",
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {WEEKDAYS.map((w) => (
          <div
            key={w}
            style={{
              background: w === "日" ? "#f5e0e0" : w === "土" ? "#e0e0f5" : "#eee",
              textAlign: "center",
              padding: "6px 0",
              fontWeight: 800,
              fontSize: 12,
              color: w === "日" ? "#c44" : w === "土" ? "#44c" : "#333",
            }}
          >
            {w}
          </div>
        ))}
        {cellEls}
      </div>
      {/* 紙面・画像の凡例 (2026-12-17)。講習の期間をバイトが自分の授業と見間違えないように */}
      <div
        className="month-print-footnote"
        style={{ fontSize: 10, color: "#555", marginTop: 4, lineHeight: 1.4 }}
      >
        {"時刻つきのカード＝あなたの授業\u3000右上の小さい字＝期間のお知らせ（講習・考査など）"}
      </div>
    </div>
  );
}
