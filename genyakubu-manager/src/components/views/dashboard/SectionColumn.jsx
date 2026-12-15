import { useMemo } from "react";
import {
  ADJ_COLOR,
  getSubsForSlot,
  gradeColor as GC,
  timeToMin,
} from "../../../data";
import {
  biweeklyActiveTeacher,
  biweeklyDisplaySubject,
  formatBiweeklyNote,
  formatCount,
  getSlotWeekType,
  isBiweekly,
  splitTeacherField,
  weightedSlotCount,
} from "../../../utils/biweekly";
import { BiweeklyWeekBadge } from "../../BiweeklyWeekBadge";
import { TogetherAloneTag } from "../../TogetherAloneTag";
import {
  subState,
  subStateMeta,
  subTargetLabel,
} from "../../../utils/substituteState";
import { SessionBadge } from "../../SessionBadge";
import {
  effectiveTeacherLabel,
  slotTeacherAssignments,
  unconfirmedAssignmentRecord,
} from "../../../utils/effectiveTeachers";
import {
  buildAdjustmentIndex,
  describeRescheduleTarget,
} from "../../../utils/adjustmentDisplay";
import { colors } from "../../../styles/tokens";
import { describeTeacherConflict } from "../../../utils/teacherConflicts";

// 講師名をクリックできる形で出す (onSelectTeacher があるとき)。"香川·福江" の
// ような複数講師は 1 人ずつのボタンにする
function TeacherNames({ names, onSelectTeacher, style }) {
  const list = (names || []).filter(Boolean);
  if (list.length === 0) return null;
  if (!onSelectTeacher) return <span style={style}>{list.join("·")}</span>;
  return (
    <span style={style}>
      {list.map((t, i) => (
        <span key={`${t}-${i}`}>
          {i > 0 && "·"}
          <button
            type="button"
            onClick={() => onSelectTeacher(t)}
            title={`${t} の月間スケジュールを開く`}
            style={{
              border: "none",
              background: "none",
              padding: 0,
              font: "inherit",
              color: "inherit",
              cursor: "pointer",
              textDecoration: "underline dotted",
              textUnderlineOffset: 3,
            }}
          >
            {t}
          </button>
        </span>
      ))}
    </span>
  );
}

// 状態 (pending / nosub / requested / confirmed) → 表示メタ。
const SUB_STATE_META = {
  pending: subStateMeta({ substitute: "", status: "requested" }),
  nosub: subStateMeta({ substitute: "", status: "confirmed" }),
  requested: subStateMeta({ substitute: "x", status: "requested" }),
  confirmed: subStateMeta({ substitute: "x", status: "confirmed" }),
};

// Single department / time-grouped slot column rendered inside DashDayRow.
export function SectionColumn({
  label,
  color,
  sl,
  deptOff,
  subs,
  adjustments = [],
  allSlots = [],
  date,
  sessionCountMap,
  // slotId → 回数補正 (utils/sessionCount.buildSessionOverrideInfoMap)
  sessionOverrideMap = null,
  daySchedules = [],
  // slotId → 講師の同時刻の重なり (DashDayRow で日単位に組んだもの)
  teacherConflicts = null,
  // 隔週コマの A/B 週を date で解決するため (時間割モードの ExcelCell と同じ)
  biweeklyAnchors = [],
  holidays = [],
  examPeriods = [],
  onSelectTeacher,
}) {
  // この日の合同・移動・特別時程情報を索引化 (共通ヘルパを使用)
  const {
    combineAbsorbedBySlot,
    combineHostBySlot,
    moveBySlot,
    dayScheduleMoveBySlot,
    rescheduleOutBySlot,
  } = useMemo(
    () => buildAdjustmentIndex(adjustments, date, { slots: sl, daySchedules }),
    [adjustments, date, sl, daySchedules]
  );

  // 移動が適用された後の「実効時間」で slot をグループ化。
  // moveBySlot に載っている slot は targetTime で、他は template の s.time で集計。
  const { timeGroups, teachers } = useMemo(() => {
    const byTime = {};
    sl.forEach((s) => {
      const effTime = moveBySlot.get(s.id) || s.time;
      if (!byTime[effTime]) byTime[effTime] = [];
      byTime[effTime].push(s);
    });
    return {
      timeGroups: Object.entries(byTime).sort(
        ([a], [b]) => timeToMin(a.split("-")[0]) - timeToMin(b.split("-")[0])
      ),
      teachers: [...new Set(sl.map((s) => s.teacher))],
    };
  }, [sl, moveBySlot]);

  const slotById = useMemo(() => {
    const m = new Map();
    for (const s of allSlots) m.set(s.id, s);
    return m;
  }, [allSlots]);

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div
        style={{
          background: color.b,
          color: color.f,
          padding: "8px 12px",
          borderRadius: "8px 8px 0 0",
          fontWeight: 800,
          fontSize: 13,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>{label}</span>
        {!deptOff && sl.length > 0 && (
          <span style={{ fontSize: 10, fontWeight: 600, opacity: 0.8 }}>
            {formatCount(weightedSlotCount(sl))}コマ / {teachers.length}名
          </span>
        )}
      </div>
      <div
        style={{
          background: "#fff",
          borderRadius: "0 0 8px 8px",
          border: "1px solid #e0e0e0",
          borderTop: "none",
          padding: 10,
          minHeight: 80,
        }}
      >
        {deptOff ? (
          <div style={{ textAlign: "center", color: "#bbb", padding: 20, fontSize: 13 }}>
            休講日
          </div>
        ) : sl.length === 0 ? (
          <div style={{ textAlign: "center", color: "#bbb", padding: 20, fontSize: 13 }}>
            授業なし
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {timeGroups.map(([time, tSlots]) => {
              // この時間グループに「移動で流入した」コマがあれば時間ヘッダに補足。
              // 元時刻のリストを集約してツールチップに出す。
              const movedIn = tSlots.filter((s) => moveBySlot.get(s.id));
              const movedInOrigTimes = [
                ...new Set(movedIn.map((s) => s.time).filter(Boolean)),
              ];
              return (
              // dash-time-group: 印刷時にページ境界で割れないようにする (E1h)
              <div key={time} className="dash-time-group">
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    color: color.f,
                    marginBottom: 4,
                    paddingBottom: 3,
                    borderBottom: `2px solid ${color.accent}`,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span>{time}</span>
                  <span style={{ fontSize: 10, fontWeight: 400, color: "#888" }}>
                    {formatCount(weightedSlotCount(tSlots))}コマ
                  </span>
                  {movedIn.length > 0 && (
                    <span
                      title={`移動で流入: ${movedInOrigTimes.join(" / ")} から`}
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        color: "#fff",
                        background: ADJ_COLOR.move.color,
                        padding: "1px 6px",
                        borderRadius: 8,
                      }}
                    >
                      ← 移入 {movedIn.length}
                    </span>
                  )}
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill,minmax(170px,1fr))",
                    background: "#555",
                    gap: 2,
                    border: "2px solid #555",
                    borderRadius: 4,
                    overflow: "hidden",
                  }}
                >
                  {tSlots.map((s, i) => {
                    const gc = GC(s.grade);
                    // 代行 / 欠勤は元講師ごとに 1 件。プレップのように 1 コマを
                    // 複数人で担当するコマは複数件並ぶ (1 件だけ拾うと他の人の
                    // 欠勤が画面から消える)。
                    const slotSubs = date ? getSubsForSlot(subs, s.id, date) : [];
                    const sub = slotSubs[0] || null;
                    const st = sub ? SUB_STATE_META[subState(sub)] : null;
                    const sessionNum = sessionCountMap ? sessionCountMap.get(s.id) || 0 : 0;
                    const hostIdForAbsorbed = combineAbsorbedBySlot.get(s.id);
                    const absorbed = hostIdForAbsorbed != null;
                    const hostSlot = absorbed ? slotById.get(hostIdForAbsorbed) : null;
                    // 本体のその日の担当 (隔週の A/B と代行を反映。授業時間の集計と同じ
                    // 決め方 = utils/effectiveTeachers)。講師欄そのままを出さない
                    const hostAssignments = hostSlot
                      ? slotTeacherAssignments(hostSlot, date, subs, {
                          biweeklyAnchors,
                          holidays,
                          examPeriods,
                        })
                      : [];
                    const hostTeacherText = hostSlot
                      ? effectiveTeacherLabel(hostAssignments) || hostSlot.teacher
                      : "";
                    const hostPending = unconfirmedAssignmentRecord(hostAssignments);
                    const hostedIds = combineHostBySlot.get(s.id);
                    const isHost = !!hostedIds;
                    const moveTarget = moveBySlot.get(s.id);
                    // 他日へ振り替えたコマ = この日は実施しない。
                    const rescheduledOut = rescheduleOutBySlot.get(s.id) || null;
                    const conflicts = teacherConflicts?.get(s.id) || null;
                    // 隔週コマは「この日に実施する側」だけを出す (A 週 = 講師欄、
                    // B 週 = note「隔週(◯◯)」のパートナー)。アンカー未設定で
                    // 週が決まらないときは従来どおり併記 (安全側で隠さない)
                    const biweekly = isBiweekly(s.note);
                    const weekType =
                      biweekly && date
                        ? getSlotWeekType(date, s, biweeklyAnchors, holidays, examPeriods)
                        : null;
                    const displaySubj = weekType
                      ? biweeklyDisplaySubject(s, date, biweeklyAnchors, holidays, examPeriods)
                      : s.subj;
                    const activeTeacherField = weekType
                      ? biweeklyActiveTeacher(s, date, biweeklyAnchors, holidays, examPeriods)
                      : s.teacher;
                    const activeTeachers = splitTeacherField(activeTeacherField);
                    const newGradeRow =
                      i > 0 &&
                      s.grade !== tSlots[i - 1].grade &&
                      !s.grade.includes("附中") &&
                      !tSlots[i - 1].grade.includes("附中");
                    const badgeStyle = (bg) => ({
                      background: bg,
                      color: "#fff",
                      fontSize: 8,
                      fontWeight: 800,
                      padding: "1px 4px",
                      borderRadius: 3,
                    });
                    return (
                      <div
                        key={s.id}
                        style={{
                          background: absorbed
                            ? ADJ_COLOR.combine.bg
                            : rescheduledOut
                              ? ADJ_COLOR.reschedule.bg
                              : sub
                                ? st.bg
                                : "#fff",
                          padding: "8px 6px",
                          textAlign: "left",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          minHeight: 96,
                          position: "relative",
                          opacity: absorbed || rescheduledOut ? 0.65 : 1,
                          ...(newGradeRow ? { gridColumnStart: 1 } : null),
                        }}
                      >
                        {(sub || absorbed || isHost || moveTarget || rescheduledOut) && (
                          <div
                            style={{
                              position: "absolute",
                              top: 2,
                              right: 2,
                              display: "flex",
                              gap: 2,
                            }}
                          >
                            {absorbed && (
                              <span
                                style={badgeStyle(ADJ_COLOR.combine.color)}
                                title={
                                  hostSlot
                                    ? `合同で ${hostSlot.grade}${hostSlot.cls && hostSlot.cls !== "-" ? hostSlot.cls : ""} ${hostSlot.subj} (${hostTeacherText}) に統合`
                                    : "合同で吸収"
                                }
                              >
                                合
                              </span>
                            )}
                            {isHost && !absorbed && (
                              <span
                                style={badgeStyle(ADJ_COLOR.combine.color)}
                                title={`合同ホスト\n+ ${hostedIds
                                  .map((id) => {
                                    const a = slotById.get(id);
                                    return a ? `${a.grade}${a.cls && a.cls !== "-" ? a.cls : ""} ${a.subj}` : `#${id}`;
                                  })
                                  .join(" / ")}`}
                              >
                                合+
                              </span>
                            )}
                            {moveTarget && (
                              <span
                                style={badgeStyle(ADJ_COLOR.move.color)}
                                title={
                                  dayScheduleMoveBySlot.has(s.id)
                                    ? `特別時程${dayScheduleMoveBySlot.get(s.id)?.label ? ` (${dayScheduleMoveBySlot.get(s.id).label})` : ""}\n${s.time} → ${moveTarget}`
                                    : `時間変更\n${s.time} → ${moveTarget}`
                                }
                              >
                                移
                              </span>
                            )}
                            {rescheduledOut && (
                              <span
                                style={badgeStyle(ADJ_COLOR.reschedule.color)}
                                title={`別日へ振替\n→ ${rescheduledOut.targetDate}${
                                  rescheduledOut.targetTime
                                    ? ` ${rescheduledOut.targetTime}`
                                    : ""
                                }${
                                  rescheduledOut.targetTeacher
                                    ? ` (${rescheduledOut.targetTeacher})`
                                    : ""
                                }${rescheduledOut.memo ? `\n${rescheduledOut.memo}` : ""}`}
                              >
                                振
                              </span>
                            )}
                            {[...new Set(slotSubs.map((x) => subState(x)))].map((state) => {
                              const meta = SUB_STATE_META[state];
                              return (
                                <span
                                  key={state}
                                  style={badgeStyle(meta.color)}
                                  title={slotSubs
                                    .filter((x) => subState(x) === state)
                                    .map(
                                      (x) =>
                                        `${x.originalTeacher} → ${subTargetLabel(x)}${
                                          x.memo ? ` (${x.memo})` : ""
                                        }`
                                    )
                                    .join("\n")}
                                >
                                  {state === "pending" || state === "nosub" ? "欠" : "代"}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div style={{ lineHeight: 1.4 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-start",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            <SessionBadge
                              n={sessionNum}
                              info={sessionOverrideMap?.get(s.id)}
                              style={{
                                background: "#3a6ea5",
                                color: "#fff",
                                borderRadius: 4,
                                padding: "0 5px",
                                fontSize: 13,
                                fontWeight: 800,
                                lineHeight: "18px",
                                minWidth: 20,
                                textAlign: "center",
                                boxShadow: "0 1px 2px rgba(0,0,0,.12)",
                                flexShrink: 0,
                              }}
                            />
                            <span
                              style={{
                                background: gc.b,
                                color: gc.f,
                                borderRadius: 3,
                                padding: "1px 4px",
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {s.grade}
                              {s.cls && s.cls !== "-" ? s.cls : ""}
                            </span>
                            <span
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                color: rescheduledOut ? "#888" : "#444",
                                textDecoration: rescheduledOut
                                  ? "line-through"
                                  : "none",
                              }}
                            >
                              {displaySubj}
                            </span>
                            {biweekly && <BiweeklyWeekBadge weekType={weekType} />}
                            <TogetherAloneTag slot={s} style={{ fontSize: 10 }} />
                          </div>
                          {(s.room || s.note) && (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "baseline",
                                gap: 6,
                                marginTop: 2,
                                flexWrap: "wrap",
                              }}
                            >
                              {s.room && (
                                <span style={{ fontSize: 18, fontWeight: 700, color: "#555" }}>
                                  {s.room}
                                </span>
                              )}
                              {s.note && (
                                <span style={{ fontSize: 13, fontWeight: 600, color: "#a0331a" }}>
                                  ({formatBiweeklyNote(s.teacher, s.note)})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: sub || absorbed || rescheduledOut ? 14 : 22,
                            fontWeight: 800,
                            color: "#1a1a2e",
                            lineHeight: 1.1,
                            marginTop: 6,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {absorbed ? (
                            <span>
                              <span
                                style={{
                                  textDecoration: "line-through",
                                  color: "#999",
                                  fontSize: 12,
                                }}
                              >
                                {activeTeacherField || "?"}
                              </span>
                              <span style={{ margin: "0 2px", color: ADJ_COLOR.combine.color }}>→</span>
                              <span
                                style={{
                                  color: hostPending
                                    ? SUB_STATE_META[subState(hostPending)].color
                                    : ADJ_COLOR.combine.color,
                                }}
                                title={
                                  hostPending
                                    ? `本体の代行は${SUB_STATE_META[subState(hostPending)].label}`
                                    : undefined
                                }
                              >
                                {hostTeacherText || "?"}
                              </span>
                            </span>
                          ) : slotSubs.length > 0 ? (
                            <span>
                              {slotSubs.map((x, xi) => {
                                const meta = SUB_STATE_META[subState(x)];
                                return (
                                  <span key={xi} style={{ display: "block" }}>
                                    <span
                                      style={{
                                        textDecoration: "line-through",
                                        color: "#999",
                                        fontSize: 12,
                                      }}
                                    >
                                      {x.originalTeacher}
                                    </span>
                                    <span style={{ margin: "0 2px", color: meta.color }}>
                                      →
                                    </span>
                                    <span style={{ color: meta.color }}>
                                      {subTargetLabel(x)}
                                    </span>
                                  </span>
                                );
                              })}
                              {/* 休まない担任が残っていれば併記する */}
                              {(() => {
                                const away = new Set(
                                  slotSubs.map((x) => x.originalTeacher)
                                );
                                const staying = activeTeachers.filter(
                                  (t) => !away.has(t)
                                );
                                if (staying.length === 0) return null;
                                return (
                                  <span style={{ fontSize: 12 }}>
                                    {staying.join("·")}
                                  </span>
                                );
                              })()}
                            </span>
                          ) : rescheduledOut ? (
                            <span>
                              <span
                                style={{
                                  textDecoration: "line-through",
                                  color: "#999",
                                  fontSize: 12,
                                }}
                              >
                                {activeTeacherField || "?"}
                              </span>
                              <span
                                style={{
                                  marginLeft: 4,
                                  fontSize: 12,
                                  color: ADJ_COLOR.reschedule.deep,
                                }}
                              >
                                →{" "}
                                {describeRescheduleTarget(rescheduledOut, {
                                  originalTeacher: activeTeacherField,
                                  originalRoom: s.room,
                                })}{" "}
                                へ振替
                              </span>
                            </span>
                          ) : activeTeacherField ? (
                            <>
                              <TeacherNames
                                names={activeTeachers}
                                onSelectTeacher={onSelectTeacher}
                              />
                              {weekType && (
                                <span style={{ fontSize: 12, fontWeight: 600, marginLeft: 3 }}>
                                  (隔週)
                                </span>
                              )}
                            </>
                          ) : (
                            <span style={{ color: colors.danger, fontSize: 14, fontStyle: "italic" }}>
                              未割当
                            </span>
                          )}
                        </div>
                        {/* 講師の同時刻の重なり: 時間割モードと同じ 1 行を出す
                            (tooltip だけにしない) */}
                        {conflicts && conflicts.length > 0 && (
                          <div
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: "#c03030",
                              marginTop: 3,
                              lineHeight: 1.3,
                            }}
                          >
                            {conflicts.map((c, ci) => (
                              <div key={ci}>⚠ {describeTeacherConflict(c)}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
