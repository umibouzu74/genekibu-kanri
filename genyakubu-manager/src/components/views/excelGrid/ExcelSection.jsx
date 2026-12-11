import { useCallback, useMemo } from "react";
import {
  absentTeachersForSlot,
  activeTeachersOnDate,
  combineSubjectDisplay,
  describeCombineSlot,
} from "../../../utils/absenceHelpers";
import {
  effectiveTeacherLabel,
  slotTeacherAssignments,
} from "../../../utils/effectiveTeachers";
import { needsSubstitute } from "../../../utils/substituteState";
import { ADJ_COLOR, gradeColor as GC, timeToMin } from "../../../data";
import {
  formatCount,
  getSlotTeachers,
  weightedSlotCount,
} from "../../../utils/biweekly";
import {
  buildAdjustmentIndex,
  buildIncomingItems,
  rescheduleTeacherLabel,
} from "../../../utils/adjustmentDisplay";
import {
  buildColumnDefs,
  buildTimeRows,
  findCombinedSlots,
  findSlotForCell,
  getCombinedSpan,
  splitTime,
} from "../../../utils/excelGrid";
import { CombineSubjectText } from "./CombineSubjectText";
import { ExcelCell } from "./ExcelCell";

// 仮代行の無いセルへ渡す空配列 (毎レンダ new [] を作ると ExcelCell の memo が外れる)
const NO_PENDING = Object.freeze([]);
const NO_NAMES = Object.freeze([]);

// ─── Excel Section (one table per department) ───────────────────────
export function ExcelSection({
  label,
  headerColor,
  slots,
  day,
  sectionFilterFn,
  isAdmin,
  biweeklyAnchors,
  holidays,
  examPeriods,
  onEdit,
  saveSlots,
  allSlots,
  dragState,
  setDragState,
  unavailableTeachers,
  isSubMode,
  subDate,
  holidayOffSlots,
  pendingSubMap,
  existingSubMap,
  onCellClick,
  combineMode,
  onSubDrop,
  sessionCountMap,
  // slotId → 回数補正 (utils/sessionCount.buildSessionOverrideInfoMap)
  sessionOverrideMap = null,
  groupTeacherMap,
  dashboardMode = false,
  adjustments = [],
  closureLabels = [],
  daySchedules = [],
  // slotId → 講師の同時刻の重なり (ExcelGridView で日単位に組んだもの)
  teacherConflicts = null,
  onSelectTeacher,
}) {
  // 当日の保存済み合同/移動 + 特別時程の時刻読み替えを索引化
  const adjIndex = useMemo(
    () => buildAdjustmentIndex(adjustments, subDate, { slots, daySchedules }),
    [adjustments, subDate, slots, daySchedules]
  );
  const slotById = useMemo(() => {
    const m = new Map();
    for (const s of allSlots || []) m.set(s.id, s);
    return m;
  }, [allSlots]);

  // hostedSlots を host slotId ごとにキャッシュして ExcelCell の memo を活かす。
  // getCellSubProps は毎レンダで呼ばれるため、毎回 new Array を生成すると
  // memo の shallow 比較が外れて不必要な再レンダが起きる。
  const hostedSlotsByHost = useMemo(() => {
    const m = new Map();
    for (const [hostId, absorbedIds] of adjIndex.combineHostBySlot) {
      const list = absorbedIds.map((id) => slotById.get(id)).filter(Boolean);
      m.set(hostId, list);
    }
    return m;
  }, [adjIndex.combineHostBySlot, slotById]);

  // 本体のセルに並べる合同の相手 (「+ 中3S (英/)数」)。科目はその日にやる教科
  // (combineSubjectDisplay = combineSubjectsOnDate と同じ決め方)。講師名は出さない
  // (合同で教えるのは本体の講師。吸収された側のセルに元の講師が取消線で出ている)。
  // host ごとに作り置いて ExcelCell の memo を効かせる。
  const hostedCombinesByHost = useMemo(() => {
    const ctx = { date: subDate, biweeklyAnchors, holidays, examPeriods };
    const m = new Map();
    for (const [hostId, list] of hostedSlotsByHost) {
      m.set(
        hostId,
        list.map((s) => ({
          id: s.id,
          name: `${s.grade}${s.cls && s.cls !== "-" ? s.cls : ""}`,
          display: combineSubjectDisplay(s, ctx),
          text: describeCombineSlot(s, ctx),
        }))
      );
    }
    return m;
  }, [hostedSlotsByHost, subDate, biweeklyAnchors, holidays, examPeriods]);

  // 当日に他日から振替で来るコマのうち、本セクションのフィルタに該当するもの。
  // 元コマ自体は別日付に属するため通常の slots ループには現れない。バナーで
  // 補足表示する。セクションの振り分けは**元のコマの教室**で見る (振替先の
  // 教室 targetRoom ではない)。振替先の教室の部 (本校 / 亀井町) にその日の
  // コマが無いとセクションごと描かれず、振替が画面から黙って消えるため。
  // 振替先の教室はバナーの「@亀21」で読める
  const incomingReschedules = useMemo(() => {
    // 振替先で合同にしたものは受け入れる側 1 件にまとまる (buildIncomingItems)
    return buildIncomingItems(adjIndex.rescheduleIn, slotById).filter(
      ({ slot }) => !sectionFilterFn || sectionFilterFn(slot)
    );
  }, [adjIndex.rescheduleIn, slotById, sectionFilterFn]);

  // 当日の移動 (move) を slot.time に反映した "effective slots"。
  // buildColumnDefs / buildTimeRows / findSlotForCell は全てこの effectiveSlots
  // を元に計算するため、移動後の時間セルに自然に配置される。
  // originalTimeBySlot は移動された slot の元時刻 (ツールチップ用)。
  // 同一セルに吸収済みコマと移動後コマが衝突した場合、findSlotForCell は
  // 配列の先頭一致を返すため、移動 > 通常 > 吸収済みの順でランク並べ替えし、
  // 移動後コマが優先表示されるようにする。
  const { effectiveSlots, originalTimeBySlot } = useMemo(() => {
    const moveMap = adjIndex.moveBySlot;
    const absorbedSet = new Set(adjIndex.combineAbsorbedBySlot.keys());
    const origMap = new Map();
    const eff = slots.map((s) => {
      const target = moveMap.get(s.id);
      if (!target) return s;
      origMap.set(s.id, s.time);
      return { ...s, time: target };
    });
    const rankOf = (s) =>
      moveMap.has(s.id) ? 0 : absorbedSet.has(s.id) ? 2 : 1;
    const sorted = eff
      .map((s, i) => ({ s, i, r: rankOf(s) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.s);
    return { effectiveSlots: sorted, originalTimeBySlot: origMap };
  }, [slots, adjIndex.moveBySlot, adjIndex.combineAbsorbedBySlot]);

  const { gradeGroups } = useMemo(
    () => buildColumnDefs(effectiveSlots, day, sectionFilterFn),
    [effectiveSlots, day, sectionFilterFn]
  );
  const timeRows = useMemo(
    () => buildTimeRows(effectiveSlots, day, sectionFilterFn),
    [effectiveSlots, day, sectionFilterFn]
  );

  const totalColumns = useMemo(
    () => gradeGroups.reduce((n, g) => n + g.columns.length, 0),
    [gradeGroups]
  );

  // Flat column list for rendering
  const allColumns = useMemo(
    () =>
      gradeGroups.flatMap((g) =>
        g.columns.map((c) => ({ ...c, grade: g.grade }))
      ),
    [gradeGroups]
  );

  const sectionSlots = useMemo(
    () => effectiveSlots.filter((s) => s.day === day && sectionFilterFn(s)),
    [effectiveSlots, day, sectionFilterFn]
  );

  // セクション内のコマが全て休講対象かどうか。true なら表の代わりに
  // 「本日休講」メッセージを表示する (DashDayRow と UX を揃える)。
  const allSectionOff = useMemo(
    () =>
      sectionSlots.length > 0 &&
      sectionSlots.every((s) => holidayOffSlots.has(s.id)),
    [sectionSlots, holidayOffSlots]
  );

  // セクション全休時に「本日休講」の下に併記する outgoing 振替一覧。
  // 個別セルの「振」バッジが表示されなくなる代わりに、
  // どのコマが別日へ振替えられたかを 1 箇所で確認できるようにする。
  const sectionRescheduleOuts = useMemo(() => {
    if (!allSectionOff) return [];
    const out = [];
    for (const s of sectionSlots) {
      const adj = adjIndex.rescheduleOutBySlot.get(s.id);
      if (adj) out.push({ slot: s, adj });
    }
    out.sort(
      (a, b) =>
        timeToMin(a.slot.time || "00:00") - timeToMin(b.slot.time || "00:00")
    );
    return out;
  }, [allSectionOff, sectionSlots, adjIndex.rescheduleOutBySlot]);

  const handleDragStart = useCallback(
    (e, slot) => {
      e.dataTransfer.setData("text/plain", String(slot.id));
      e.dataTransfer.effectAllowed = "move";
      setDragState({ draggingId: slot.id, overCell: null });
    },
    [setDragState]
  );

  const handleDragOver = useCallback(
    (e, cellKey) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDragState((prev) => ({ ...prev, overCell: cellKey }));
    },
    [setDragState]
  );

  const handleDragLeave = useCallback(() => {
    setDragState((prev) => ({ ...prev, overCell: null }));
  }, [setDragState]);

  const handleDragEnd = useCallback(() => {
    setDragState({ draggingId: null, overCell: null });
  }, [setDragState]);

  const handleDrop = useCallback(
    (e, targetTime, targetGrade, targetCls, targetRoom) => {
      e.preventDefault();
      setDragState({ draggingId: null, overCell: null });
      const sourceSlotId = parseInt(e.dataTransfer.getData("text/plain"), 10);
      if (isNaN(sourceSlotId)) return;

      const sourceSlot = allSlots.find((s) => s.id === sourceSlotId);
      if (!sourceSlot) return;

      // In substitution mode: swap teachers (create mutual substitutions)
      if (isSubMode && onSubDrop) {
        const targetSlot = sectionSlots.find(
          (s) =>
            s.time === targetTime &&
            s.grade === targetGrade &&
            s.cls === targetCls &&
            s.room === targetRoom
        );
        if (targetSlot && targetSlot.id !== sourceSlotId) {
          onSubDrop(sourceSlot, targetSlot);
        }
        return;
      }

      // Template mode: move slot position
      if (
        sourceSlot.time === targetTime &&
        sourceSlot.grade === targetGrade &&
        sourceSlot.cls === targetCls &&
        sourceSlot.room === targetRoom
      ) {
        return;
      }

      const from = `${sourceSlot.grade}${sourceSlot.cls} ${sourceSlot.room} ${sourceSlot.time}`;
      const to = `${targetGrade}${targetCls} ${targetRoom} ${targetTime}`;
      if (!window.confirm(`このコマを移動しますか？\n${from} → ${to}`)) return;

      saveSlots(
        allSlots.map((s) =>
          s.id === sourceSlotId
            ? {
                ...s,
                time: targetTime,
                grade: targetGrade,
                cls: targetCls,
                room: targetRoom,
              }
            : s
        )
      );
    },
    [allSlots, saveSlots, setDragState, isSubMode, onSubDrop, sectionSlots]
  );

  if (gradeGroups.length === 0 || timeRows.length === 0) return null;

  const slotCount = weightedSlotCount(sectionSlots);

  // 合同の本体 (吸収された側のセルの「→ 福江 に合同」) の名前と担当。
  // 担当はその日に本体を教える人 (隔週の A/B・担当の切り替え・代行を反映。
  // utils/effectiveTeachers = 日別ダッシュボード・講師の月間と同じ決め方)。
  // 講師欄 (hostSlot.teacher) をそのまま出さない。代行モードの仮代行も、本体の
  // セルと同じく同じ元講師の保存済みレコードより優先して当てる。
  const describeAbsorbedHost = (hostSlot) => {
    const saved = existingSubMap?.get(hostSlot.id) || [];
    const pendings = pendingSubMap?.get(hostSlot.id) || [];
    let hostSubs = saved;
    if (pendings.length > 0) {
      const pendingTeachers = new Set(pendings.map((p) => p.originalTeacher));
      hostSubs = [
        ...saved.filter((x) => !pendingTeachers.has(x.originalTeacher)),
        // 仮代行は日付を持たないので表示日を補う
        ...pendings.map((p) => ({ ...p, date: subDate })),
      ];
    }
    const ctx = { biweeklyAnchors, holidays, examPeriods };
    const teacher =
      effectiveTeacherLabel(slotTeacherAssignments(hostSlot, subDate, hostSubs, ctx)) ||
      hostSlot.teacher ||
      "";
    return {
      teacher,
      desc: describeCombineSlot(hostSlot, { ...ctx, date: subDate }),
    };
  };

  // Helper to compute cell props
  const getCellSubProps = (slot) => {
    if (!slot) return {};
    const isOff = holidayOffSlots.has(slot.id);
    const unavailableNames =
      unavailableTeachers.size > 0
        ? getSlotTeachers(slot).filter((t) => unavailableTeachers.has(t))
        : NO_NAMES;
    const isUnavail = unavailableNames.length > 0;
    const isCombineTarget =
      combineMode && slot.id !== combineMode.sourceSlotId;
    const absorbedHostId = adjIndex.combineAbsorbedBySlot.get(slot.id);
    const absorbed = absorbedHostId != null;
    const absorbedHostSlot = absorbed ? slotById.get(absorbedHostId) || null : null;
    // 吸収された側に出す本体の名前と担当は文字列で渡す (ExcelCell の memo を
    // 効かせるため、オブジェクトを毎回作らない)
    const absorbedHost = absorbedHostSlot ? describeAbsorbedHost(absorbedHostSlot) : null;
    const hostedCombines = hostedCombinesByHost.get(slot.id) || null;
    const isCombineHost = !!hostedCombines;
    const moveTarget = adjIndex.moveBySlot.get(slot.id) || null;
    const moveOriginalTime = originalTimeBySlot.get(slot.id) || null;
    const dayScheduleForMove = adjIndex.dayScheduleMoveBySlot.get(slot.id) || null;
    const rescheduleOut = adjIndex.rescheduleOutBySlot.get(slot.id) || null;
    return {
      isUnavailable: isUnavail && !isOff,
      unavailableNames,
      isHolidayOff: isOff,
      // 仮代行は (コマ, 元講師) ごとなので多担任コマは複数件
      pendingSubs: pendingSubMap?.get(slot.id) || NO_PENDING,
      existingSubs: existingSubMap.get(slot.id) || [],
      isSubMode,
      subDate,
      isCombineTarget: !!isCombineTarget,
      absorbed,
      absorbedHostTeacher: absorbedHost?.teacher ?? null,
      absorbedHostDesc: absorbedHost?.desc ?? null,
      isCombineHost,
      hostedCombines,
      moveTarget,
      moveOriginalTime,
      moveDayScheduleLabel: dayScheduleForMove
        ? dayScheduleForMove.label || "特別時程"
        : null,
      rescheduleOut,
      teacherConflicts: teacherConflicts?.get(slot.id) || null,
      onCellClick: onCellClick
        ? (s, rect, el) => {
            // In combine mode, any cell can be clicked
            if (combineMode) {
              onCellClick(s, rect, "", el);
              return;
            }
            // Find the teacher for this cell: prefer absent teacher, fall back to first.
            // 隔週は A/B を解いた「その日の担当」(B 週なら note のパートナー)
            const ctx = { biweeklyAnchors, holidays, examPeriods };
            const teachers = activeTeachersOnDate(s, subDate, ctx);
            // 多担任コマで欠勤が 2 人以上いるときは、まだ代行 (仮 / 保存済み)
            // の付いていない人を先に出す (1 人目を割り当てた後のクリックで
            // 2 人目に進めるように)。欠勤者の判定はポップオーバーの担当切替
            // (ExcelGridView.popoverAbsentTeachers) と共有
            const absents = absentTeachersForSlot(s, subDate, ctx, unavailableTeachers);
            const covered = new Set([
              ...(pendingSubMap?.get(s.id) || []).map((p) => p.originalTeacher),
              // 「代行なしで確定」も片付いている (needsSubstitute = pending だけ)
              ...(existingSubMap?.get(s.id) || [])
                .filter((x) => !needsSubstitute(x))
                .map((x) => x.originalTeacher),
            ]);
            const teacher =
              absents.find((t) => !covered.has(t)) || absents[0] || teachers[0] || "";
            if (teacher) onCellClick(s, rect, teacher, el);
          }
        : undefined,
    };
  };

  return (
    <div>
      <div
        style={{
          background: headerColor,
          color: "#fff",
          padding: "6px 14px",
          borderRadius: "8px 8px 0 0",
          fontWeight: 800,
          fontSize: 13,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>{label}</span>
        <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.8 }}>
          {formatCount(slotCount)}コマ
        </span>
      </div>
      {/* 振替で当日に来るコマの案内バナー */}
      {incomingReschedules.length > 0 && (
        <div
          style={{
            background: ADJ_COLOR.reschedule.bannerBg,
            border: `1px solid ${ADJ_COLOR.reschedule.bannerBorder}`,
            borderTop: "none",
            padding: "6px 12px",
            fontSize: 11,
            color: ADJ_COLOR.reschedule.deep,
          }}
        >
          <strong style={{ marginRight: 6 }}>
            ↻ 振替で入るコマ ({incomingReschedules.length})
          </strong>
          {incomingReschedules.map((item, idx) => {
            const { adj, slot } = item;
            const timeText = adj.targetTime || slot.time;
            const teacherCtx = { biweeklyAnchors, holidays, examPeriods };
            const teacherText = rescheduleTeacherLabel(adj, slot, teacherCtx);
            const cls = slot.cls && slot.cls !== "-" ? slot.cls : "";
            // 科目は振替元の日にやる教科 (隔週の複合教科はその日の方を太字)。
            // 振替先で合同にした相手も、相手の振替元の日の教科で出す
            // (講師は出さない。教えるのは受け入れる側の講師 = teacherText)
            const subjectAt = (s, date) =>
              combineSubjectDisplay(s, { ...teacherCtx, date });
            const partners = item.combined || [];
            return (
              <span
                key={adj.id}
                title={`元: ${adj.date} ${slot.time}${
                  adj.memo ? ` / ${adj.memo}` : ""
                }`}
                style={{ marginRight: 8 }}
              >
                {idx > 0 && <span style={{ color: "#888" }}>・</span>}
                <span style={{ fontWeight: 700 }}>{timeText}</span>{" "}
                {slot.grade}
                {cls} <CombineSubjectText display={subjectAt(slot, adj.date)} />
                {partners.length > 0 && (
                  <span style={{ fontWeight: 700 }}>
                    {partners.map((p) => (
                      <span key={p.adj.id}>
                        {" "}+ {p.slot.grade}
                        {p.slot.cls && p.slot.cls !== "-" ? p.slot.cls : ""}{" "}
                        <CombineSubjectText display={subjectAt(p.slot, p.adj.date)} />
                      </span>
                    ))}{" "}
                    合同
                  </span>
                )}{" "}
                ({teacherText})
                {adj.targetRoom && (
                  <span style={{ fontWeight: 700, marginLeft: 2 }}>@{adj.targetRoom}</span>
                )}
                <span style={{ color: "#888", marginLeft: 2 }}>
                  ←{adj.date}
                </span>
              </span>
            );
          })}
        </div>
      )}

      {allSectionOff ? (
        <div
          style={{
            border: "1px solid #ccc",
            borderTop: "none",
            borderRadius: "0 0 8px 8px",
            background: "#faf5e8",
            padding: "20px 16px",
            textAlign: "center",
            color: "#8a6010",
            fontSize: 14,
            fontWeight: 700,
          }}
        >
          <div>
            本日休講
            {closureLabels.length > 0 && (
              <span style={{ fontWeight: 600 }}>
                （{closureLabels.join("・")}）
              </span>
            )}
          </div>
          {sectionRescheduleOuts.length > 0 && (
            <div
              style={{
                marginTop: 12,
                padding: "8px 12px",
                background: ADJ_COLOR.reschedule.bannerBg,
                border: `1px solid ${ADJ_COLOR.reschedule.bannerBorder}`,
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 600,
                color: ADJ_COLOR.reschedule.deep,
                textAlign: "left",
                lineHeight: 1.6,
              }}
            >
              <strong style={{ marginRight: 6 }}>
                ↻ 別日へ振替 ({sectionRescheduleOuts.length})
              </strong>
              {sectionRescheduleOuts.map(({ slot, adj }, idx) => {
                const cls = slot.cls && slot.cls !== "-" ? slot.cls : "";
                const tgtParts = [adj.targetDate];
                if (adj.targetTime) tgtParts.push(adj.targetTime);
                if (adj.targetTeacher && adj.targetTeacher !== slot.teacher) {
                  tgtParts.push(`(${adj.targetTeacher})`);
                }
                return (
                  <span
                    key={adj.id}
                    title={adj.memo || ""}
                    style={{ marginRight: 8 }}
                  >
                    {idx > 0 && <span style={{ color: "#888" }}>・</span>}
                    <span style={{ fontWeight: 700 }}>{slot.time}</span>{" "}
                    {slot.grade}
                    {cls} {slot.subj}
                    {slot.teacher ? ` (${slot.teacher})` : ""}
                    <span style={{ color: "#888", marginLeft: 2 }}>
                      → {tgtParts.join(" ")}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      ) : (
      <div
        style={{
          overflowX: "auto",
          border: "1px solid #ccc",
          borderTop: "none",
          borderRadius: "0 0 8px 8px",
        }}
      >
        <table
          style={{
            borderCollapse: "collapse",
            fontSize: 13,
            width: "100%",
            minWidth: totalColumns * 110 + 80,
          }}
        >
          <thead>
            {/* Grade header row */}
            <tr>
              <th scope="col"
                rowSpan={3}
                style={{
                  background: "#f5f5f5",
                  border: "1px solid #ccc",
                  padding: "4px 8px",
                  fontWeight: 700,
                  fontSize: 11,
                  position: "sticky",
                  left: 0,
                  zIndex: 2,
                  minWidth: 70,
                  textAlign: "center",
                  verticalAlign: "middle",
                }}
              >
                時間
              </th>
              {gradeGroups.map((g) => {
                const gc = GC(g.grade);
                return (
                  <th scope="colgroup"
                    key={g.grade}
                    colSpan={g.columns.length}
                    style={{
                      background: gc.b,
                      color: gc.f,
                      border: "1px solid #ccc",
                      padding: "6px 8px",
                      fontSize: 14,
                      fontWeight: 800,
                      textAlign: "center",
                    }}
                  >
                    {g.grade}
                  </th>
                );
              })}
            </tr>
            {/* Class header row */}
            <tr>
              {allColumns.map((col) => (
                <th scope="col"
                  key={col.key}
                  style={{
                    background: "#f0f0f0",
                    border: "1px solid #ccc",
                    padding: "3px 6px",
                    fontSize: 12,
                    fontWeight: 700,
                    textAlign: "center",
                  }}
                >
                  {col.cls === "-" ? "−" : col.cls}
                </th>
              ))}
            </tr>
            {/* Room header row */}
            <tr>
              {allColumns.map((col) => (
                <th scope="col"
                  key={col.key + "_room"}
                  style={{
                    background: "#fafafa",
                    border: "1px solid #ccc",
                    padding: "2px 6px",
                    fontSize: 11,
                    fontWeight: 600,
                    textAlign: "center",
                    color: "#666",
                  }}
                >
                  {col.room}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {timeRows.map((time) => {
              const tp = splitTime(time);
              // Track which columns are consumed by combined slots
              const consumed = new Set();

              // Find combined slots for this time row, grouped by grade
              const combinedByGrade = new Map();
              for (const g of gradeGroups) {
                const combined = findCombinedSlots(
                  sectionSlots,
                  day,
                  time,
                  g.grade
                );
                if (combined.length > 0) {
                  combinedByGrade.set(g.grade, combined);
                }
              }

              // Pre-calculate which columns are consumed by combined slots
              const combinedCells = []; // { colIdx, span, slot }
              for (const [grade, combinedSlots] of combinedByGrade) {
                const gradeColumns =
                  gradeGroups.find((g) => g.grade === grade)?.columns || [];
                for (const cs of combinedSlots) {
                  const spanInfo = getCombinedSpan(cs, gradeColumns);
                  if (spanInfo) {
                    // Find the absolute column index
                    let absStart = 0;
                    for (const g of gradeGroups) {
                      if (g.grade === grade) break;
                      absStart += g.columns.length;
                    }
                    const absIdx = absStart + spanInfo.startIdx;
                    combinedCells.push({
                      colIdx: absIdx,
                      span: spanInfo.span,
                      slot: cs,
                    });
                    for (let i = absIdx; i < absIdx + spanInfo.span; i++) {
                      consumed.add(i);
                    }
                  }
                }
              }

              return (
                <tr key={time}>
                  <td
                    style={{
                      background: "#f8f8f8",
                      border: "1px solid #ccc",
                      padding: "4px 6px",
                      fontWeight: 700,
                      fontSize: 11,
                      textAlign: "center",
                      position: "sticky",
                      left: 0,
                      zIndex: 1,
                      whiteSpace: "nowrap",
                      lineHeight: 1.5,
                    }}
                  >
                    {tp.start}
                    <br />
                    <span style={{ fontSize: 9, color: "#999" }}>〜</span>
                    <br />
                    {tp.end}
                  </td>
                  {allColumns.map((col, colIdx) => {
                    // Skip columns consumed by a combined cell
                    if (consumed.has(colIdx)) {
                      // Check if this is the start of a combined cell
                      const combined = combinedCells.find(
                        (c) => c.colIdx === colIdx
                      );
                      if (combined) {
                        const cellKey = `${time}_${col.grade}_${combined.slot.cls}_${combined.slot.room}`;
                        const subProps = getCellSubProps(combined.slot);
                        return (
                          <ExcelCell
                            key={cellKey}
                            slot={combined.slot}
                            colSpan={combined.span}
                            isAdmin={isAdmin}
                            isDragOver={dragState.overCell === cellKey}
                            isDragSource={
                              dragState.draggingId === combined.slot.id
                            }
                            onDragStart={(e) =>
                              handleDragStart(e, combined.slot)
                            }
                            onDragOver={(e) => handleDragOver(e, cellKey)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) =>
                              handleDrop(
                                e,
                                time,
                                col.grade,
                                combined.slot.cls,
                                combined.slot.room
                              )
                            }
                            onDragEnd={handleDragEnd}
                            onEdit={onEdit}
                            biweeklyAnchors={biweeklyAnchors}
                            holidays={holidays}
                            examPeriods={examPeriods}
                            sessionNumber={
                              sessionCountMap
                                ? sessionCountMap.get(combined.slot.id) || 0
                                : 0
                            }
                            sessionOverrideInfo={sessionOverrideMap?.get(combined.slot.id)}
                            teacherOverride={groupTeacherMap?.get(combined.slot.id)}
                            dashboardMode={dashboardMode}
                            onSelectTeacher={onSelectTeacher}
                            {...subProps}
                          />
                        );
                      }
                      // This column is consumed by a prior combined cell (colSpan)
                      return null;
                    }

                    // Individual slot
                    const slot = findSlotForCell(
                      sectionSlots,
                      day,
                      time,
                      col.grade,
                      col.cls,
                      col.room
                    );
                    const cellKey = `${time}_${col.grade}_${col.cls}_${col.room}`;
                    const subProps = getCellSubProps(slot);
                    return (
                      <ExcelCell
                        key={cellKey}
                        slot={slot}
                        colSpan={1}
                        isAdmin={isAdmin}
                        isDragOver={dragState.overCell === cellKey}
                        isDragSource={
                          slot ? dragState.draggingId === slot.id : false
                        }
                        onDragStart={
                          slot ? (e) => handleDragStart(e, slot) : undefined
                        }
                        onDragOver={(e) => handleDragOver(e, cellKey)}
                        onDragLeave={handleDragLeave}
                        onDrop={(e) =>
                          handleDrop(e, time, col.grade, col.cls, col.room)
                        }
                        onDragEnd={handleDragEnd}
                        onEdit={onEdit}
                        biweeklyAnchors={biweeklyAnchors}
                        holidays={holidays}
                        examPeriods={examPeriods}
                        sessionNumber={
                          slot && sessionCountMap
                            ? sessionCountMap.get(slot.id) || 0
                            : 0
                        }
                        sessionOverrideInfo={slot ? sessionOverrideMap?.get(slot.id) : undefined}
                        teacherOverride={slot ? groupTeacherMap?.get(slot.id) : undefined}
                        dashboardMode={dashboardMode}
                            onSelectTeacher={onSelectTeacher}
                        {...subProps}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
