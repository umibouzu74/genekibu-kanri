import { useMemo, useState } from "react";
import { DAY_COLOR as DC, dateToDay, gradeColor as GC } from "../../../data";
import { ICON_BTN_CLASS, S } from "../../../styles/common";
import { sortTeacherNames } from "../../../utils/teacherKana";
import { getSlotTeachers, slotOnDate, splitTeacherField } from "../../../utils/biweekly";
import { fmtDateWeekday, fmtIsoLocal } from "../../../utils/dateHelpers";
import { groupTeacherNames } from "../../../utils/groupTeacherNames";
import { useListPeriod } from "../../../hooks/useListPeriod";
import { ListPeriodSelect } from "../../ListPeriodFilter";
import { isDateInListPeriod } from "../../../utils/listPeriod";
import { incomingCombineNote } from "../../../utils/adjustmentDisplay";
import {
  formatAssignments,
  slotTeacherAssignments,
  unconfirmedAssignmentRecord,
} from "../../../utils/effectiveTeachers";
import { subStateMeta } from "../../../utils/substituteState";

// 時間割調整一覧タブ: adjustments (合同 / 移動 / 振替 / コマ休講) を月 / 講師 / 種別で
// フィルタ表示。1 行 = 1 件の調整。削除は removeWithUndo。
// 「🚑」ボタンで該当日の欠勤組み換えに遷移する。

const TYPE_META = {
  combine: { label: "合同授業", bg: "#e6f4ea", fg: "#1e6f3a" },
  move: { label: "コマ移動", bg: "#e8eef9", fg: "#2a4a8a" },
  reschedule: { label: "別日振替", bg: "#fdecea", fg: "#a52a2a" },
  cancel: { label: "コマ休講", bg: "#f5f5f5", fg: "#6a6a6a" },
};

// teacherText を渡すとその日の担当 (代行なら「川井→福江」) を出す。渡さなければ
// 講師欄 (合同以外の行)
function SlotChip({ slot, fallback, teacherText, teacherColor }) {
  if (!slot) {
    return (
      <span style={{ color: "#bbb", fontSize: 11 }}>{fallback || "(削除済)"}</span>
    );
  }
  const gc = GC(slot.grade);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "2px 6px",
        borderRadius: 4,
        background: "#f0f4f8",
        fontSize: 11,
        fontWeight: 600,
        marginRight: 4,
        marginBottom: 2,
      }}
    >
      <span
        style={{
          background: gc.b,
          color: gc.f,
          borderRadius: 3,
          padding: "0 4px",
          fontSize: 10,
          fontWeight: 700,
        }}
      >
        {slot.grade}
        {slot.cls && slot.cls !== "-" ? slot.cls : ""}
      </span>
      <span>{slot.subj}</span>
      <span style={{ color: teacherColor || "#666", fontWeight: 400 }}>
        {teacherText || slot.teacher}
      </span>
    </span>
  );
}

// 合同の行のコマの担当。その日の担当 (隔週の A/B・代行を反映。授業時間の集計と
// 同じ決め方 = utils/effectiveTeachers)。代行なら「川井→福江」
function DatedSlotChip({ slot, date, teacherCtx }) {
  if (!slot) return <SlotChip slot={slot} />;
  const assignments = slotTeacherAssignments(slot, date, teacherCtx.subs, teacherCtx);
  const pending = unconfirmedAssignmentRecord(assignments);
  return (
    <SlotChip
      slot={slot}
      teacherText={formatAssignments(assignments) || slot.teacher}
      teacherColor={pending ? subStateMeta(pending)?.color : undefined}
    />
  );
}

function detailFor(adj, slotMap, adjustments = [], teacherCtx = null) {
  if (adj.type === "cancel") {
    return (
      <span style={{ color: "#666", fontSize: 11 }}>
        この日はこのコマだけ休講 (第N回は進めない)
      </span>
    );
  }
  if (adj.type === "combine") {
    const ids = adj.combineSlotIds || [];
    if (ids.length === 0) return <span style={{ color: "#bbb" }}>-</span>;
    return (
      <div>
        <div style={{ fontSize: 10, color: "#666", marginBottom: 2 }}>合同コマ:</div>
        {ids.map((id) =>
          teacherCtx ? (
            <DatedSlotChip key={id} slot={slotMap[id]} date={adj.date} teacherCtx={teacherCtx} />
          ) : (
            <SlotChip key={id} slot={slotMap[id]} />
          )
        )}
      </div>
    );
  }
  if (adj.type === "move") {
    return (
      <span>
        <span style={{ color: "#666", fontSize: 11 }}>移動先: </span>
        <span style={{ fontWeight: 700 }}>{adj.targetTime || "-"}</span>
      </span>
    );
  }
  if (adj.type === "reschedule") {
    const dow = adj.targetDate ? dateToDay(adj.targetDate) : null;
    // 振替先で合同にしたもの (欠勤組み換えの振替先の日で設定)
    const combineNote = incomingCombineNote(adj, adjustments, (id) => slotMap[id]);
    return (
      <span>
        <span style={{ color: "#666", fontSize: 11 }}>振替先: </span>
        <span style={{ fontWeight: 700 }}>{adj.targetDate || "-"}</span>
        {dow && (
          <span
            style={{
              marginLeft: 4,
              fontSize: 10,
              color: DC[dow],
              fontWeight: 700,
            }}
          >
            ({dow})
          </span>
        )}
        {adj.targetTime && (
          <span style={{ marginLeft: 6, color: "#666", fontSize: 11 }}>
            {adj.targetTime}
          </span>
        )}
        {adj.targetRoom && adj.targetRoom !== slotMap[adj.slotId]?.room && (
          <span style={{ marginLeft: 6, color: "#555", fontSize: 11, fontWeight: 700 }}>
            @{adj.targetRoom}
          </span>
        )}
        {adj.targetTeacher && adj.targetTeacher !== slotMap[adj.slotId]?.teacher && (
          <span style={{ marginLeft: 6, color: "#2a7a4a", fontSize: 11 }}>
            → {adj.targetTeacher}
          </span>
        )}
        {combineNote && (
          <span style={{ marginLeft: 6, color: "#7a4a10", fontSize: 11, fontWeight: 700 }}>
            {combineNote}
          </span>
        )}
      </span>
    );
  }
  return null;
}

export function AdjustmentListTab({
  adjustments,
  slots,
  // 合同の行の担当を「その日の担当」(代行・隔週の A/B を反映) で出すため
  subs = [],
  biweeklyAnchors = [],
  holidays = [],
  examPeriods = [],
  isAdmin,
  partTimeStaff = [],
  subjects = [],
  teacherKana = {},
  onDel,
  onJumpToDate,
  onOpenDayReschedule,
  onOpenTestPrep,
}) {
  // 期間 (今月以降 / 月を指定 / すべて)。代行一覧・休講などの一覧と同じ
  const period = useListPeriod();
  const [fTeacher, setFTeacher] = useState("");
  const [fType, setFType] = useState("");
  // sortBy: "date" (源泉日昇順) / "createdAt-desc" (作成日時 新→古)
  const [sortBy, setSortBy] = useState("date");

  const teacherCtx = useMemo(
    () => ({ subs, biweeklyAnchors, holidays, examPeriods }),
    [subs, biweeklyAnchors, holidays, examPeriods]
  );

  const slotMap = useMemo(() => {
    const m = {};
    slots.forEach((s) => {
      m[s.id] = s;
    });
    return m;
  }, [slots]);

  const allTeachers = useMemo(() => {
    const set = new Set();
    slots.forEach((s) => {
      for (const t of getSlotTeachers(s)) set.add(t);
    });
    return sortTeacherNames([...set], teacherKana);
  }, [slots, teacherKana]);
  const teacherGroups = useMemo(
    () => groupTeacherNames(allTeachers, { slots, partTimeStaff, subjects, teacherKana }),
    [allTeachers, slots, partTimeStaff, subjects, teacherKana],
  );

  const filtered = useMemo(() => {
    let r = (adjustments || []).filter((a) => TYPE_META[a.type]);
    if (fType) r = r.filter((a) => a.type === fType);
    if (period.mode !== "all") {
      r = r.filter((a) => {
        if (isDateInListPeriod(a.date, period)) return true;
        if (a.type === "reschedule" && isDateInListPeriod(a.targetDate, period)) return true;
        return false;
      });
    }
    if (fTeacher) {
      r = r.filter((a) => {
        const ids = [a.slotId, ...(a.combineSlotIds || [])];
        const hit = ids.some((id) => {
          const slot = slotMap[id];
          return slot && getSlotTeachers(slotOnDate(slot, a.date)).includes(fTeacher);
        });
        if (hit) return true;
        // 振替先の担当も複数担当 (「香川·福江」) がありうるので 1 人ずつ見る
        if (a.type === "reschedule" && splitTeacherField(a.targetTeacher).includes(fTeacher)) {
          return true;
        }
        return false;
      });
    }
    return r.sort((a, b) => {
      if (sortBy === "createdAt-desc") {
        // createdAt 新→古。同値時は id 降順 (新しいレコードを上)。
        const ac = a.createdAt || "";
        const bc = b.createdAt || "";
        const c = bc.localeCompare(ac);
        if (c !== 0) return c;
        return (b.id || 0) - (a.id || 0);
      }
      const c = (a.date || "").localeCompare(b.date || "");
      if (c !== 0) return c;
      return (a.id || 0) - (b.id || 0);
    });
  }, [adjustments, period, fTeacher, fType, slotMap, sortBy]);

  const totalCount = useMemo(
    () => (adjustments || []).filter((a) => TYPE_META[a.type]).length,
    [adjustments]
  );

  return (
    <div>
      <div
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 12,
          flexWrap: "wrap",
          background: "#fff",
          padding: 12,
          borderRadius: 8,
          border: "1px solid #e0e0e0",
          alignItems: "flex-end",
        }}
      >
        <ListPeriodSelect period={period} idPrefix="adj-list-filter" />
        <div>
          <label
            htmlFor="adj-list-filter-teacher"
            style={{ fontSize: 10, fontWeight: 700, display: "block", marginBottom: 2 }}
          >
            講師
          </label>
          <select
            id="adj-list-filter-teacher"
            value={fTeacher}
            onChange={(e) => setFTeacher(e.target.value)}
            style={{ ...S.input, width: "auto", minWidth: 110 }}
          >
            <option value="">すべて</option>
            {teacherGroups.map((g) => (
              <optgroup key={g.key} label={g.label}>
                {g.teachers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="adj-list-filter-type"
            style={{ fontSize: 10, fontWeight: 700, display: "block", marginBottom: 2 }}
          >
            種別
          </label>
          <select
            id="adj-list-filter-type"
            value={fType}
            onChange={(e) => setFType(e.target.value)}
            style={{ ...S.input, width: "auto", minWidth: 100 }}
          >
            <option value="">すべて</option>
            <option value="combine">合同授業</option>
            <option value="move">コマ移動</option>
            <option value="reschedule">別日振替</option>
            <option value="cancel">コマ休講</option>
          </select>
        </div>
        <button
          onClick={() => {
            period.setMode("all");
            setFTeacher("");
            setFType("");
          }}
          style={{ ...S.btn(false), fontSize: 11 }}
        >
          クリア
        </button>
        {isAdmin && onOpenTestPrep && (
          <button
            type="button"
            onClick={onOpenTestPrep}
            title="コースを選んで 1 コマずつ振替 (別の日・時間・教室へ) / 追加授業を登録する"
            style={{
              ...S.btn(false),
              marginLeft: "auto",
              fontSize: 12,
              background: "#fff",
              border: "1px solid #c44040",
              color: "#a52a2a",
              fontWeight: 700,
            }}
          >
            🎯 テスト対策の振替・追加
          </button>
        )}
        {isAdmin && onOpenDayReschedule && (
          <button
            type="button"
            onClick={onOpenDayReschedule}
            title="ある日の授業をまとめて別の日へ振り替える"
            style={{
              ...S.btn(false),
              marginLeft: isAdmin && onOpenTestPrep ? 0 : "auto",
              fontSize: 12,
              background: "#fff",
              border: "1px solid #c44040",
              color: "#a52a2a",
              fontWeight: 700,
            }}
          >
            📅 日まるごと振替
          </button>
        )}
      </div>

      <div style={{ fontSize: 12, color: "#888", marginBottom: 6 }}>
        {filtered.length} / {totalCount} 件表示
      </div>
      <div
        style={{
          background: "#fff",
          borderRadius: 8,
          border: "1px solid #e0e0e0",
          overflow: "auto",
        }}
      >
        {filtered.length === 0 ? (
          // 空状態に作成場所への案内を出す (K3d。調整はこの画面ではなく
          // 欠勤組み換え / ダッシュボード時間割の操作から作られる)
          <div
            style={{ textAlign: "center", color: "#888", padding: 40, fontSize: 13 }}
          >
            <div style={{ fontWeight: 700, color: "#555", marginBottom: 6 }}>
              該当する時間割調整はありません
            </div>
            <div style={{ fontSize: 11, color: "#888" }}>
              合同・移動・振替・コマ休講は「欠勤組み換え」画面のコマ操作から登録されます。
              <br />
              ある日の授業をまるごと別の日へ移すときは「📅 日まるごと振替」から。
            </div>
          </div>
        ) : (
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12,
              minWidth: 880,
            }}
          >
            <thead>
              <tr style={{ background: "#1a1a2e", color: "#fff" }}>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  日付
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "center", whiteSpace: "nowrap" }}>
                  種別
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  対象コマ
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left" }}>詳細</th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left" }}>メモ</th>
                <th scope="col"
                  tabIndex={0}
                  aria-sort={sortBy === "createdAt-desc" ? "descending" : "none"}
                  style={{
                    padding: "8px 10px",
                    textAlign: "left",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                  onClick={() =>
                    setSortBy((s) =>
                      s === "createdAt-desc" ? "date" : "createdAt-desc"
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSortBy((s) =>
                        s === "createdAt-desc" ? "date" : "createdAt-desc"
                      );
                    }
                  }}
                  title="クリックで作成日時の新しい順 / 源泉日昇順 を切り替え"
                >
                  作成日時{" "}
                  <span className="no-print" aria-hidden="true">
                    {sortBy === "createdAt-desc" ? "↓" : "↕"}
                  </span>
                </th>
                {isAdmin && (
                  <th scope="col"
                    className="no-print"
                    style={{ padding: "8px 10px", textAlign: "center", width: 80 }}
                  >
                    操作
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((adj, i) => {
                // その日の担当 (担当の切り替え) で出す
                const slot = slotMap[adj.slotId] && slotOnDate(slotMap[adj.slotId], adj.date);
                const dow = dateToDay(adj.date);
                const meta = TYPE_META[adj.type];
                // 月フィルタが reschedule の targetDate 側でヒットした場合、
                // 「源泉日: YYYY-MM-DD だけど振替先が表示月」と一目で分かるよう
                // targetDate にも小さな "★" バッジを付ける。
                const matchedViaTargetDate =
                  period.mode !== "all" &&
                  adj.type === "reschedule" &&
                  !isDateInListPeriod(adj.date, period) &&
                  isDateInListPeriod(adj.targetDate, period);
                return (
                  <tr
                    key={adj.id}
                    style={{
                      background: i % 2 ? "#f8f9fa" : "#fff",
                      borderTop: "1px solid #eee",
                    }}
                  >
                    <td
                      style={{
                        padding: "8px 10px",
                        whiteSpace: "nowrap",
                        fontWeight: 700,
                      }}
                    >
                      {adj.date}
                      {dow && (
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 10,
                            color: DC[dow],
                            fontWeight: 700,
                          }}
                        >
                          ({dow})
                        </span>
                      )}
                      {matchedViaTargetDate && (
                        <span
                          title="月フィルタは振替先の日付でヒットしています"
                          style={{
                            marginLeft: 4,
                            fontSize: 9,
                            color: "#a65a00",
                            background: "#fff3e0",
                            padding: "1px 4px",
                            borderRadius: 3,
                            fontWeight: 700,
                            verticalAlign: "middle",
                          }}
                        >
                          振替先一致
                        </span>
                      )}
                      {slot?.time && (
                        <div style={{ fontSize: 10, color: "#888", fontWeight: 400 }}>
                          {slot.time}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "8px 10px", textAlign: "center" }}>
                      <span
                        style={{
                          background: meta.bg,
                          color: meta.fg,
                          borderRadius: 4,
                          padding: "2px 8px",
                          fontSize: 11,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {meta.label}
                      </span>
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      {adj.type === "combine" ? (
                        <DatedSlotChip slot={slot} date={adj.date} teacherCtx={teacherCtx} />
                      ) : (
                        <SlotChip slot={slot} />
                      )}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      {detailFor(adj, slotMap, adjustments, teacherCtx)}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 11,
                        color: "#666",
                        maxWidth: 200,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={adj.memo}
                    >
                      {adj.memo || <span style={{ color: "#ccc" }}>-</span>}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 10,
                        color: "#999",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {fmtIsoLocal(adj.createdAt)}
                    </td>
                    {isAdmin && (
                      <td
                        className="no-print"
                        style={{
                          padding: "8px 10px",
                          textAlign: "center",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {onJumpToDate && adj.date && (
                          <button
                            type="button"
                            onClick={() => onJumpToDate(adj.date)}
                            aria-label={`${fmtDateWeekday(adj.date)} の欠勤組み換えを開く`}
                            title={`${fmtDateWeekday(adj.date)} の欠勤組み換えを開く`}
                            className={ICON_BTN_CLASS}
                            style={{ ...S.iconBtn, marginRight: 2 }}
                          >
                            🚑
                          </button>
                        )}
                        {onJumpToDate &&
                          adj.type === "reschedule" &&
                          adj.targetDate && (
                            <button
                              type="button"
                              onClick={() => onJumpToDate(adj.targetDate)}
                              aria-label={`振替先 ${fmtDateWeekday(adj.targetDate)} の欠勤組み換えを開く`}
                              title={`振替先 ${fmtDateWeekday(adj.targetDate)} の欠勤組み換えを開く`}
                              className={ICON_BTN_CLASS}
                              style={{ ...S.iconBtn, fontSize: 12, marginRight: 2 }}
                            >
                              🚑→
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => onDel(adj.id)}
                          aria-label={`${adj.date} の${meta.label}を削除`}
                          className={ICON_BTN_CLASS}
                          style={S.iconBtn}
                        >
                          🗑
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
