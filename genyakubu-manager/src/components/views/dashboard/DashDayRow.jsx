import { useMemo } from "react";
import { DAY_COLOR as DC, DEPT_COLOR, sortSlots as sortS } from "../../../data";
import { DASH_SECTIONS } from "../../../constants/schedule";
import { buildSessionCountMap, buildSessionOverrideInfoMap } from "../../../utils/sessionCount";
import { specialEventTypeMeta } from "../../../constants/specialEvents";
import {
  examClassExceptionsOnDate,
  isFullDayHoliday,
  isGranularHoliday,
} from "../../../utils/scheduleHelpers";
import { ExtraLessonBanner } from "../../ExtraLessonBanner";
import { OffsiteLessonBanner } from "../../OffsiteLessonBanner";
import { RescheduleInBanner } from "../../RescheduleInBanner";
import { RescheduleOutBanner } from "../../RescheduleOutBanner";
import { SlotCancelBanner } from "../../SlotCancelBanner";
import { collectCancelledSlots } from "../../../utils/slotCancel";
import { slotsOnDate } from "../../../utils/biweekly";
import { applyTogetherOnDate } from "../../../utils/togetherSlots";
import { SectionColumn } from "./SectionColumn";
import { fmtDateWeekday, getSubsForSlot } from "../../../data";
import {
  collectTeacherAssignments,
  findTeacherConflicts,
} from "../../../utils/teacherConflicts";
import {
  buildAdjustmentIndex,
  collectIncomingReschedules,
  collectOutgoingReschedules,
  isDayEmptiedByReschedule,
} from "../../../utils/adjustmentDisplay";

export function DashDayRow({
  date,
  dow,
  holidays: hols,
  slots: slotsProp,
  subs,
  adjustments = [],
  examPeriodsForDate = [],
  specialEventsForDate = [],
  extraLessonsForDate = [],
  daySchedulesForDate = [],
  // その日に他校舎へ授業に出ている講師 (offsiteLessonsOnDate 済み)。
  // バナーで出し、講師の重なり判定にも入れる
  offsiteLessonsForDate = [],
  onOpenOffsite,
  teacherKana,
  sessionCtx,
  isToday = false,
  // 管理者だけ渡す。日付帯の右端から「この日の欠勤組み換え」を開ける
  onJumpToAbsenceFlow,
  // 講師名クリックでその人の月間へ (講師別ビュー)
  onSelectTeacher,
  // 追加授業バナーの行クリックで編集へ (省略時はクリック不可の素の行)
  onEditExtraLesson,
}) {
  // その日の担当 (担当の切り替えを当てたコマ)。この行の表示・講師の重なりは全部これで。
  // いっしょに行うコマ (utils/togetherSlots) は、高校のプレップだけ実施の日に
  // 中学のプレップのその日の担当を高校側のカードに出す (両方実施の日は今のまま)
  const slots = useMemo(
    () =>
      applyTogetherOnDate(slotsOnDate(slotsProp, date), date, {
        allSlots: sessionCtx?.allSlots,
        ctx: sessionCtx,
      }),
    [slotsProp, date, sessionCtx]
  );
  const sessionCountMap = useMemo(() => {
    if (!sessionCtx || !sessionCtx.displayCutoff) return null;
    return buildSessionCountMap(slots, date, sessionCtx);
  }, [slots, date, sessionCtx]);
  // 回数補正のあるコマ (バッジを紫 + 「補」にし、補正なしの回数を説明に出す)
  const sessionOverrideMap = useMemo(() => {
    if (!sessionCtx || !sessionCtx.displayCutoff) return null;
    return buildSessionOverrideInfoMap(slots, date, sessionCtx);
  }, [slots, date, sessionCtx]);
  // 他日からこの日へ振り替えられてくるコマ。元コマは別の曜日なので
  // slots のループには出てこない。休講日でも表示する (振替先が休みの日、が
  // まさに「日まるごと振替」の典型)。
  const incomingReschedules = useMemo(
    () =>
      collectIncomingReschedules(adjustments, date, sessionCtx?.allSlots || slots),
    [adjustments, date, sessionCtx, slots]
  );

  // この日から他日へ出ていくコマ。全部出ていったらその日は実質休みなので、
  // コマ側の「振」バッジだけでなく日単位のバナーでも伝える。
  const outgoingReschedules = useMemo(() => {
    const { rescheduleOutBySlot } = buildAdjustmentIndex(adjustments, date);
    return collectOutgoingReschedules(slots, rescheduleOutBySlot);
  }, [adjustments, date, slots]);
  // コマ休講 (adjustments の cancel)。休講のコマは slots から外れているので
  // (呼び出し側が isSlotCancelledOnDate で絞る)、全コマから引いてバナーに出す
  const cancelledSlots = useMemo(
    () => collectCancelledSlots(sessionCtx?.allSlots || slots, date, adjustments),
    [adjustments, date, sessionCtx, slots]
  );
  const emptiedByReschedule = isDayEmptiedByReschedule(
    slots,
    outgoingReschedules,
    incomingReschedules.length + extraLessonsForDate.length
  );

  // 講師の同時刻の重なり (代行を入れた後)。時間割モードと同じ判定
  // (utils/teacherConflicts) を、セクション横断 (中学部 ↔ 高校部) で日単位に
  // 1 回だけ組む。slots は休講・表示期間で絞った後の一覧
  const teacherConflictMap = useMemo(() => {
    if (!date || !slots || slots.length === 0) return new Map();
    const adjIndex = buildAdjustmentIndex(adjustments, date, {
      slots,
      daySchedules: daySchedulesForDate,
    });
    const subsBySlot = new Map();
    for (const s of slots) {
      const list = getSubsForSlot(subs || [], s.id, date);
      if (list.length > 0) subsBySlot.set(s.id, list);
    }
    const exclude = new Set([
      ...adjIndex.rescheduleOutBySlot.keys(),
      ...adjIndex.combineAbsorbedBySlot.keys(),
    ]);
    return findTeacherConflicts(
      collectTeacherAssignments(slots, date, {
        subsBySlot,
        timeBySlot: adjIndex.moveBySlot,
        excludeSlotIds: exclude,
        biweeklyAnchors: sessionCtx?.biweeklyAnchors,
        holidays: sessionCtx?.holidays,
        examPeriods: sessionCtx?.examPeriods,
        // 既にこの日の分に絞ってあるので休講日の判定は済んでいる
        offsiteLessons: offsiteLessonsForDate,
      })
    );
  }, [date, slots, subs, adjustments, daySchedulesForDate, sessionCtx, offsiteLessonsForDate]);

  const fullOff = hols.some(isFullDayHoliday);
  const offDepts = [
    ...new Set(
      hols
        .filter((h) => !isGranularHoliday(h))
        .flatMap((h) => h.scope || ["全部"])
    ),
  ].filter((d) => d !== "全部");
  const granularHols = hols.filter(isGranularHoliday);
  const hasPartial = !fullOff && (offDepts.length > 0 || granularHols.length > 0);
  const holLabel = hols[0]?.label;
  const hasExamPeriod = examPeriodsForDate.length > 0;
  const examLabel = examPeriodsForDate.map((ep) => ep.name).join(", ");
  // テスト期間中だが例外的に授業を行う日 (特訓は始まっているが休講にしない)。
  const classExceptions = examClassExceptionsOnDate(examPeriodsForDate, date);

  return (
    <div>
      <div
        style={{
          background: fullOff ? "#f0f0f0" : DC[dow] || "#666",
          color: fullOff ? "#999" : "#fff",
          padding: "10px 16px",
          borderRadius: 10,
          fontWeight: 800,
          fontSize: 15,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 6,
          marginBottom: 10,
        }}
      >
        <span>
          {date}（{dow}）
          {isToday && (
            <span
              style={{
                marginLeft: 8,
                fontSize: 10,
                background: "rgba(255,255,255,0.9)",
                color: "#333",
                padding: "1px 7px",
                borderRadius: 10,
                fontWeight: 800,
                verticalAlign: "middle",
              }}
            >
              今日
            </span>
          )}
        </span>
        {fullOff && (
          <span
            style={{ fontSize: 11, background: "#ddd", padding: "2px 8px", borderRadius: 4 }}
          >
            🚫 {holLabel}
          </span>
        )}
        {hasPartial && (
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {offDepts.map((d) => (
              <span
                key={d}
                style={{
                  fontSize: 10,
                  background: "rgba(255,255,255,0.25)",
                  padding: "2px 6px",
                  borderRadius: 4,
                }}
              >
                {d}休
              </span>
            ))}
            {granularHols.map((h) => {
              const parts = [
                ...(h.targetGrades || []),
                ...(h.subjKeywords || []),
              ];
              // 例外 (この日は授業あり) だけで部門まるごとではない休講日は部門名で言う
              if (parts.length === 0) parts.push(...(h.scope || ["全部"]));
              const exceptions = (h.excludeSlotIds || []).length;
              return (
                <span
                  key={h.id}
                  style={{
                    fontSize: 10,
                    background: "rgba(255,255,255,0.25)",
                    padding: "2px 6px",
                    borderRadius: 4,
                  }}
                >
                  {parts.join("・")}休{h.label ? `(${h.label})` : ""}
                  {exceptions > 0 && ` ※${exceptions}コマは授業あり`}
                </span>
              );
            })}
          </div>
        )}
        {!fullOff && hasExamPeriod && (
          <span
            style={{
              fontSize: 10,
              background: "#f0a030",
              color: "#fff",
              padding: "2px 8px",
              borderRadius: 4,
              fontWeight: 700,
            }}
          >
            {examLabel}
          </span>
        )}
        {!fullOff && classExceptions.length > 0 && (
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {classExceptions.map(({ ep, exception, grades }) => (
              <span
                key={`${ep.id}-${exception.date}`}
                title={`${ep.name}: この日は${
                  grades.length > 0 ? grades.join("・") : "全学年"
                }の通常授業を行います${exception.memo ? `\n${exception.memo}` : ""}`}
                style={{
                  fontSize: 10,
                  background: "#e8f3e8",
                  color: "#2f6b2f",
                  padding: "2px 8px",
                  borderRadius: 4,
                  fontWeight: 700,
                  border: "1px solid #9fc79f",
                }}
              >
                📖 {grades.length > 0 ? grades.join("・") : "全学年"} 授業あり
              </span>
            ))}
          </div>
        )}
        {!fullOff && daySchedulesForDate.length > 0 && (
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {daySchedulesForDate.map((d) => (
              <span
                key={d.id}
                title={`特別時程: ${(d.targetGrades || []).join("・")}${d.memo ? "\n" + d.memo : ""}`}
                style={{
                  fontSize: 10,
                  background: "#5a4a9e",
                  color: "#fff",
                  padding: "2px 8px",
                  borderRadius: 4,
                  fontWeight: 700,
                }}
              >
                ⏰ {d.label || "特別時程"}
              </span>
            ))}
          </div>
        )}
        {specialEventsForDate.length > 0 && (
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {specialEventsForDate.map((ev) => {
              const meta = specialEventTypeMeta(ev.eventType);
              return (
                <span
                  key={ev.id}
                  title={`${meta.label}: ${ev.name}${ev.memo ? "\n" + ev.memo : ""}`}
                  style={{
                    fontSize: 10,
                    background: meta.bg,
                    color: meta.fg,
                    padding: "2px 8px",
                    borderRadius: 4,
                    fontWeight: 700,
                    border: `1px solid ${meta.accent}`,
                  }}
                >
                  {meta.icon} {ev.name}
                </span>
              );
            })}
          </div>
        )}
        {onJumpToAbsenceFlow && (
          <button
            type="button"
            className="no-print"
            onClick={() => onJumpToAbsenceFlow(date)}
            title={`${fmtDateWeekday(date)} の欠勤組み換えを開く`}
            aria-label={`${fmtDateWeekday(date)} の欠勤組み換えを開く`}
            style={{
              marginLeft: "auto",
              fontSize: 11,
              fontWeight: 700,
              padding: "3px 10px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.6)",
              background: "rgba(255,255,255,0.18)",
              color: "inherit",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            🚑 欠勤組み換え
          </button>
        )}
      </div>
      {/* 追加授業 (特定日付の単発コマ)。「その日にやる」と明示登録された
          コマなので、休講日でも巻き添えにせず表示する。 */}
      <ExtraLessonBanner
        lessons={extraLessonsForDate}
        onEditExtraLesson={onEditExtraLesson}
      />
      {/* 他校舎の授業 (塾の授業ではない、講師の予定)。その日に誰が居ないか */}
      <OffsiteLessonBanner
        lessons={offsiteLessonsForDate}
        teacherKana={teacherKana}
        onOpen={onOpenOffsite}
      />
      {!fullOff && <SlotCancelBanner items={cancelledSlots} />}
      <RescheduleInBanner items={incomingReschedules} teacherCtx={sessionCtx} />
      {!fullOff && emptiedByReschedule && (
        <RescheduleOutBanner items={outgoingReschedules} />
      )}
      {fullOff ? (
        <div
          style={{
            textAlign: "center",
            color: "#bbb",
            padding: 30,
            fontSize: 14,
            background: "#fff",
            borderRadius: 8,
            border: "1px solid #e0e0e0",
          }}
        >
          休講日{holLabel ? `（${holLabel}）` : ""}
        </div>
      ) : (
        <div
          className="dash-sections"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: 10,
          }}
        >
          {DASH_SECTIONS.map((sec) => {
            const deptOff = offDepts.includes(sec.dept);
            const secSlots = deptOff ? [] : sortS(slots.filter(sec.filterFn));
            const color =
              DEPT_COLOR[sec.dept] || { b: "#e8e8e8", f: "#444", accent: "#888" };
            return (
              <SectionColumn
                key={sec.key}
                label={sec.label}
                color={color}
                sl={secSlots}
                deptOff={deptOff}
                subs={subs}
                adjustments={adjustments}
                allSlots={sessionCtx?.allSlots || slots}
                date={date}
                sessionCountMap={sessionCountMap}
                sessionOverrideMap={sessionOverrideMap}
                daySchedules={daySchedulesForDate}
                teacherConflicts={teacherConflictMap}
                biweeklyAnchors={sessionCtx?.biweeklyAnchors}
                holidays={sessionCtx?.holidays}
                examPeriods={sessionCtx?.examPeriods}
                onSelectTeacher={onSelectTeacher}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
