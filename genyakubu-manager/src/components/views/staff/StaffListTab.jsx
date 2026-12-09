import { useMemo, useState } from "react";
import {
  staffMonthlyAbsenceDates,
  staffMonthlyPendingAbsenceDates,
} from "../../../data";
import { useMonthTeachingRows } from "../../../hooks/useMonthTeachingRows";
import { attendanceDatesFor, isSubTaught } from "../../../utils/staffAttendanceDates";
import { S } from "../../../styles/common";
import { colors } from "../../../styles/tokens";
import { isSlotForTeacher } from "../../../utils/biweekly";
import { useToasts } from "../../../hooks/useToasts";
import { KanaField } from "./KanaField";
import { StaffAttendanceCalendar } from "./StaffAttendanceCalendar";

// バイト一覧タブ : 新規追加フォーム + 各バイトの担当教科 + 今月の出勤状況。
export function StaffListTab({
  partTimeStaff,
  sortedPartTimeStaff,
  allTeachers,
  teacherKana,
  onSetStaffKana,
  subjectCategories,
  subjectsByCat,
  slots,
  timetables,
  subs,
  holidays,
  examPeriods,
  displayCutoff,
  daySchedules,
  adjustments = [],
  biweeklyAnchors = [],
  nowYear,
  nowMonth,
  staffMonth,
  setStaffMonth,
  newStaff,
  setNewStaff,
  handleAddStaff,
  onDelStaff,
  onToggleStaffSubject,
  isAdmin,
}) {
  const toasts = useToasts();
  const [exporting, setExporting] = useState(false);

  // 今月の出勤状況は授業時間の集計 (バイト出勤表) と同じ判定で出す。曜日 × 休講で
  // 数え直すと、隔週の担当しない週・合同で吸収された日・振替で他の日へ出た日まで
  // 出勤日になる (utils/staffAttendanceDates)
  const { rows: monthTeachingRows, taughtSubKeys } = useMonthTeachingRows({
    year: nowYear,
    month: nowMonth,
    slots,
    subs,
    adjustments,
    daySchedules,
    timetables,
    displayCutoff,
    holidays,
    examPeriods,
    biweeklyAnchors,
    enabled: !!subs,
  });
  const taughtSubs = useMemo(
    () => (subs || []).filter((s) => isSubTaught(s, taughtSubKeys)),
    [subs, taughtSubKeys]
  );

  // 出勤可能時間調査 Excel。exceljs をメインバンドルから外すため、
  // ボタン押下時に dynamic import する (講習ビルダーの Excel 出力と同じ)。
  const handleExportSurvey = async () => {
    setExporting(true);
    try {
      const { downloadStaffSurveyExcel } = await import("../../../utils/staffSurveyExport");
      await downloadStaffSurveyExcel({
        staffNames: sortedPartTimeStaff.map((s) => s.name),
        slots,
        timetables,
      });
      toasts.success(`出勤可能時間調査の Excel を出力しました (${sortedPartTimeStaff.length} 名分)`);
    } catch (e) {
      console.error(e);
      toasts.error("Excel の生成に失敗しました");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: 8,
          marginBottom: 10,
        }}
      >
        {setStaffMonth && (
          <label style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, marginRight: "auto" }}>
            出勤状況の月:
            <input
              type="month"
              value={staffMonth}
              onChange={(e) => e.target.value && setStaffMonth(e.target.value)}
              aria-label="出勤状況の対象月"
              style={{ ...S.input, width: "auto", fontSize: 12, padding: "3px 6px" }}
            />
          </label>
        )}
        <span style={{ fontSize: 11, color: "#888" }}>
          現在の時間割の担当コマ入りの記入用紙 (1 人 1 シート)
        </span>
        <button
          type="button"
          onClick={handleExportSurvey}
          disabled={exporting || partTimeStaff.length === 0}
          title="現在の時間割で入っているコマを網掛け表示し、出勤できる時間帯を記入してもらう調査票を Excel で出力します"
          style={S.btn(false)}
        >
          {exporting ? "生成中…" : "📥 出勤可能時間調査 (Excel)"}
        </button>
      </div>
      <div
        style={{
          background: "#fff",
          padding: 14,
          borderRadius: 8,
          border: "1px solid #e0e0e0",
          marginBottom: 12,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
          バイトを追加
        </div>
        {isAdmin && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              value={newStaff}
              onChange={(e) => setNewStaff(e.target.value)}
              placeholder="名前を入力"
              list="staff-candidates"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAddStaff();
              }}
              style={{ ...S.input, width: "100%", maxWidth: 240 }}
            />
            <datalist id="staff-candidates">
              {allTeachers
                .filter((t) => !partTimeStaff.some((s) => s.name === t))
                .map((t) => (
                  <option key={t} value={t} />
                ))}
            </datalist>
            <button onClick={handleAddStaff} style={S.btn(true)}>
              ＋ 追加
            </button>
          </div>
        )}
        <div style={{ fontSize: 11, color: "#888", marginTop: 6 }}>
          ※ 既存講師名を入れると候補補完されます
        </div>
      </div>

      {partTimeStaff.length === 0 ? (
        <div
          style={{
            background: "#fff",
            borderRadius: 8,
            border: "1px solid #e0e0e0",
            textAlign: "center",
            color: "#bbb",
            padding: 30,
            fontSize: 13,
          }}
        >
          登録されていません
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {sortedPartTimeStaff.map((staff) => {
            const cnt = slots.filter((s) => isSlotForTeacher(s, staff.name)).length;
            return (
              <div
                key={staff.name}
                style={{
                  background: "#fff",
                  borderRadius: 8,
                  border: "1px solid #e0e0e0",
                  padding: "12px 16px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 800, fontSize: 15 }}>{staff.name}</span>
                    <span style={{ marginLeft: 10, fontSize: 11, color: "#888" }}>
                      担当コマ: {cnt}
                    </span>
                    <span style={{ marginLeft: 10, fontSize: 11, color: "#888" }}>
                      担当教科: {staff.subjectIds.length}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <KanaField
                      name={staff.name}
                      kana={teacherKana[staff.name] || ""}
                      onSave={onSetStaffKana}
                      disabled={!isAdmin}
                    />
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onDelStaff(staff.name)}
                      aria-label={`${staff.name} を削除`}
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontSize: 14,
                        color: colors.danger,
                      }}
                    >
                      ✕
                    </button>
                  )}
                  </div>
                </div>

                {subjectCategories.length === 0 ? (
                  <div style={{ fontSize: 11, color: "#bbb" }}>
                    教科マスターが未登録です。「教科マスター」タブから追加してください。
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                      background: "#f8f9fa",
                      borderRadius: 6,
                      padding: 10,
                    }}
                  >
                    {subjectCategories.map((cat) => {
                      const catSubjects = subjectsByCat.get(cat.id) || [];
                      if (catSubjects.length === 0) return null;
                      return (
                        <div key={cat.id}>
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: cat.color || "#555",
                              marginBottom: 4,
                            }}
                          >
                            {cat.name}
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {catSubjects.map((subj) => {
                              const checked = staff.subjectIds.includes(subj.id);
                              return (
                                <label
                                  key={subj.id}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "3px 8px",
                                    borderRadius: 14,
                                    fontSize: 11,
                                    cursor: "pointer",
                                    background: checked ? (cat.color || "#4a7") : "#fff",
                                    color: checked ? "#fff" : "#555",
                                    border: `1px solid ${checked ? (cat.color || "#4a7") : "#ccc"}`,
                                    fontWeight: checked ? 700 : 400,
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      onToggleStaffSubject(staff.name, subj.id)
                                    }
                                    style={{ margin: 0, accentColor: cat.color || "#4a7" }}
                                  />
                                  {subj.name}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 今月の出勤状況 */}
                {subs && (() => {
                  const { regularDates, workDates } = attendanceDatesFor(
                    monthTeachingRows,
                    staff.name
                  );
                  const absenceDates = staffMonthlyAbsenceDates(
                    taughtSubs,
                    staff.name,
                    nowYear,
                    nowMonth
                  );
                  const pendingAbsenceDates = staffMonthlyPendingAbsenceDates(
                    subs,
                    staff.name,
                    nowYear,
                    nowMonth
                  );
                  return (
                    <div
                      style={{
                        marginTop: 8,
                        background: "#f0f7ff",
                        borderRadius: 6,
                        padding: "8px 10px",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 11, color: "#4a6a9a", marginBottom: 6 }}>
                        {nowMonth}月の出勤状況
                      </div>
                      <StaffAttendanceCalendar
                        year={nowYear}
                        month={nowMonth}
                        regularDates={regularDates}
                        workDates={workDates}
                        absenceDates={absenceDates}
                        pendingAbsenceDates={pendingAbsenceDates}
                      />
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
