import { useMemo, useState } from "react";
import { DAY_COLOR as DC, dateToDay, gradeColor as GC } from "../../../data";
import { ICON_BTN_CLASS, S } from "../../../styles/common";
import { sortTeacherNames } from "../../../utils/teacherKana";
import { getSlotTeachers, slotOnDate } from "../../../utils/biweekly";
import { fmtDateWeekday, fmtIsoLocal } from "../../../utils/dateHelpers";
import { groupTeacherNames } from "../../../utils/groupTeacherNames";
import { useListPeriod } from "../../../hooks/useListPeriod";
import { ListPeriodSelect } from "../../ListPeriodFilter";
import { useSessionCtx } from "../../../hooks/useSessionCtx";
import { computeSessionNumberWithoutOverride } from "../../../utils/sessionCount";

// 回数補正一覧タブ: sessionOverrides を月 / 講師 / モードでフィルタして表示。
// 削除は removeWithUndo (6 秒間 Undo 可能なトースト)。
// 「🚑」ボタンで該当日の欠勤組み換えに遷移する。
export function OverrideListTab({
  sessionOverrides,
  slots,
  // 「補正なしなら第何回か」を数えるための材料 (ほかの画面と同じ useSessionCtx)
  classSets = [],
  displayCutoff = null,
  timetables = [],
  holidays = [],
  examPeriods = [],
  biweeklyAnchors = [],
  daySchedules = [],
  adjustments = [],
  isAdmin,
  partTimeStaff = [],
  subjects = [],
  teacherKana = {},
  onDel,
  onJumpToDate,
}) {
  // 期間 (今月以降 / 月を指定 / すべて)。代行一覧・休講などの一覧と同じ
  const period = useListPeriod();
  const { sessionCtx } = useSessionCtx({
    classSets,
    slots,
    displayCutoff,
    timetables,
    holidays,
    examPeriods,
    biweeklyAnchors,
    sessionOverrides,
    daySchedules,
    adjustments,
  });
  const [fTeacher, setFTeacher] = useState("");
  const [fMode, setFMode] = useState("");
  // sortBy: "date" (補正対象日昇順) / "createdAt-desc" (作成日時 新→古)
  const [sortBy, setSortBy] = useState("date");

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
    let r = period.apply([...sessionOverrides], (o) => [o.date, o.date]);
    if (fTeacher) {
      r = r.filter((o) => {
        const slot = slotMap[o.slotId];
        return slot && getSlotTeachers(slotOnDate(slot, o.date)).includes(fTeacher);
      });
    }
    if (fMode) r = r.filter((o) => o.mode === fMode);
    return r.sort((a, b) => {
      if (sortBy === "createdAt-desc") {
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
  }, [sessionOverrides, period, fTeacher, fMode, slotMap, sortBy]);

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
        <ListPeriodSelect period={period} idPrefix="ov-list-filter" />
        <div>
          <label
            htmlFor="ov-list-filter-teacher"
            style={{ fontSize: 10, fontWeight: 700, display: "block", marginBottom: 2 }}
          >
            講師
          </label>
          <select
            id="ov-list-filter-teacher"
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
            htmlFor="ov-list-filter-mode"
            style={{ fontSize: 10, fontWeight: 700, display: "block", marginBottom: 2 }}
          >
            種別
          </label>
          <select
            id="ov-list-filter-mode"
            value={fMode}
            onChange={(e) => setFMode(e.target.value)}
            style={{ ...S.input, width: "auto", minWidth: 90 }}
          >
            <option value="">すべて</option>
            <option value="set">回数指定</option>
            <option value="skip">スキップ</option>
          </select>
        </div>
        <button
          onClick={() => {
            period.setMode("all");
            setFTeacher("");
            setFMode("");
          }}
          style={{ ...S.btn(false), fontSize: 11 }}
        >
          クリア
        </button>
      </div>

      <div style={{ fontSize: 12, color: "#888", marginBottom: 6 }}>
        {filtered.length} / {sessionOverrides.length} 件表示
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
          // 空状態に作成場所への案内を出す (K3d)
          <div
            style={{ textAlign: "center", color: "#888", padding: 40, fontSize: 13 }}
          >
            <div style={{ fontWeight: 700, color: "#555", marginBottom: 6 }}>
              該当する回数補正はありません
            </div>
            <div style={{ fontSize: 11, color: "#888" }}>
              回数補正は「欠勤組み換え」画面の第N回調整から登録されます
            </div>
          </div>
        ) : (
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12,
              minWidth: 760,
            }}
          >
            <thead>
              <tr style={{ background: "#1a1a2e", color: "#fff" }}>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  日付
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  時間
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  学年
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left" }}>科目</th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  講師
                </th>
                <th scope="col" style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  内容
                </th>
                <th
                  scope="col"
                  style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}
                  title="その日のこの補正だけを外して数えた回数 (ほかの補正は効かせたまま)"
                >
                  補正なしなら
                </th>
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
                  title="クリックで作成日時の新しい順 / 補正対象日昇順 を切り替え"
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
              {filtered.map((ov, i) => {
                // その日の担当 (担当の切り替え) で出す
                const slot = slotMap[ov.slotId] && slotOnDate(slotMap[ov.slotId], ov.date);
                const gc = slot ? GC(slot.grade) : { b: "#eee", f: "#888" };
                const dow = dateToDay(ov.date);
                const baseNumber =
                  slotMap[ov.slotId] && displayCutoff
                    ? computeSessionNumberWithoutOverride(slotMap[ov.slotId], ov.date, sessionCtx)
                    : null;
                const memoText = String(ov.memo || "").trim();
                return (
                  <tr
                    key={ov.id}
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
                      {ov.date}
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
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      {slot?.time || "-"}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      {slot ? (
                        <span
                          style={{
                            background: gc.b,
                            color: gc.f,
                            borderRadius: 4,
                            padding: "1px 6px",
                            fontSize: 10,
                            fontWeight: 700,
                          }}
                        >
                          {slot.grade}
                          {slot.cls && slot.cls !== "-" ? slot.cls : ""}
                        </span>
                      ) : (
                        "(削除済)"
                      )}
                    </td>
                    <td style={{ padding: "8px 10px", fontWeight: 600 }}>
                      {slot?.subj || "-"}
                      {slot?.room ? (
                        <span style={{ color: "#999", fontSize: 10, marginLeft: 4 }}>
                          {slot.room}
                        </span>
                      ) : null}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      {slot?.teacher || "-"}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      {ov.mode === "set" ? (
                        <span
                          style={{
                            background: "#e3f0ff",
                            color: "#1f4d80",
                            borderRadius: 4,
                            padding: "2px 8px",
                            fontWeight: 700,
                          }}
                        >
                          回数指定: 第{ov.value}回
                        </span>
                      ) : (
                        <span
                          style={{
                            background: "#fff3e0",
                            color: "#a65a00",
                            borderRadius: 4,
                            padding: "2px 8px",
                            fontWeight: 700,
                          }}
                        >
                          スキップ
                          {ov.displayAs ? ` (表示: 第${ov.displayAs}回)` : ""}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap", fontSize: 12 }}>
                      {baseNumber == null ? (
                        <span style={{ color: "#ccc" }}>-</span>
                      ) : baseNumber > 0 ? (
                        `第${baseNumber}回`
                      ) : (
                        <span style={{ color: "#888" }}>回数なし</span>
                      )}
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
                      title={ov.memo}
                    >
                      {memoText ? (
                        ov.memo
                      ) : (
                        <span
                          style={{
                            color: "#8a4b00",
                            background: "#fff1d6",
                            borderRadius: 3,
                            padding: "0 4px",
                            fontWeight: 700,
                          }}
                          title="理由が書かれていません。外してよいか確かめてください"
                        >
                          ⚠ メモなし
                        </span>
                      )}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 10,
                        color: "#999",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {fmtIsoLocal(ov.createdAt)}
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
                        {onJumpToDate && ov.date && (
                          <button
                            type="button"
                            onClick={() => onJumpToDate(ov.date)}
                            aria-label={`${fmtDateWeekday(ov.date)} の欠勤組み換えを開く`}
                            title={`${fmtDateWeekday(ov.date)} の欠勤組み換えを開く`}
                            className={ICON_BTN_CLASS}
                            style={{ ...S.iconBtn, marginRight: 2 }}
                          >
                            🚑
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDel(ov.id)}
                          aria-label={`${ov.date} の回数補正を削除`}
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
