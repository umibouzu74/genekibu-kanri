import { useEffect, useId, useMemo, useState } from "react";
import { activeTeachersOnDate, getAbsenceDaySlots } from "../../utils/absenceHelpers";
import { SUB_STATUS, SUB_STATUS_KEYS, sortSlots as sortS } from "../../data";
import { S } from "../../styles/common";
import { colors } from "../../styles/tokens";
import { getSlotTeachers } from "../../utils/biweekly";
import { pickSubjectId } from "../../utils/subjectMatch";
import { sortTeacherNames } from "../../utils/teacherKana";
import { FieldError } from "../FieldError";
import { buildTakenSlotTeachers, isSlotFullyTaken as slotFullyTaken } from "./slotTaken";

// ─── 単一コマ代行フォーム ──────────────────────────────────────────
// SubstituteForm の "single" モード相当。
// フォーム入力 state (f) と "全員表示" トグルは親で保持し、モード切替時
// にも維持される (UX: ユーザが途中でモード切替しても入力が消えない)。
export function SingleSubForm({
  sub,
  date,
  dayOfDate,
  slots,
  subs,
  partTimeStaff,
  subjects,
  teacherKana = {},
  biweeklyAnchors = [],
  holidays = [],
  examPeriods = [],
  // その日に有効なコマだけを並べるための材料 (時間割の有効期間 / 表示期間)
  timetables = [],
  displayCutoff = null,
  daySchedules = [],
  adjustments = [],
  f,
  setF,
  showAllCandidates,
  setShowAllCandidates,
  onSave,
  onCancel,
}) {
  const formId = useId();
  const slotInputId = `${formId}-slot`;
  const slotErrorId = `${slotInputId}-err`;
  const teacherErrorId = `${formId}-orig-teacher-err`;
  const teacherGroupId = `${formId}-orig-teacher-label`;
  const subInputId = `${formId}-substitute`;
  const statusGroupId = `${formId}-status-label`;
  const memoInputId = `${formId}-memo`;
  const datalistId = `${formId}-sub-teacher-list`;
  const [errors, setErrors] = useState({});

  const up = (k, v) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors((p) => ({ ...p, [k]: undefined }));
  };

  const staffNameSet = useMemo(
    () => new Set(partTimeStaff.map((s) => s.name)),
    [partTimeStaff]
  );

  // すでに代行記録がある slotId → 登録済み教師名の Set (同日内)。
  // 判定は 1日分まとめて代行と共有 (./slotTaken)
  const takenSlotTeachers = useMemo(
    () => buildTakenSlotTeachers(subs, date, { excludeSubId: sub?.id ?? null }),
    [subs, date, sub]
  );

  const isSlotFullyTaken = (s) => slotFullyTaken(s, takenSlotTeachers);

  // 並べるのは「その日に有効な時間割のコマ」だけ。曜日だけで絞ると、
  // 期切替で残してある旧期の同名コマ (終了日入り) が並び、そちらに登録した
  // 代行はスケジュールのどこにも出ない (2026-09-10 の中3C 社会)。
  // 判定は欠勤登録と同じ getAbsenceDaySlots (時間割の有効期間 + 表示期間)
  // いっしょに行うコマ (土曜のプレップ) は、高校側だけ実施の日に中学側の担当を
  // 高校側のコマに入れる (高校側のコマで代行を登録できるように)
  const daySlots = useMemo(
    () =>
      getAbsenceDaySlots(slots, date, dayOfDate, {
        timetables,
        displayCutoff,
        together: { holidays, examPeriods, daySchedules, adjustments, biweeklyAnchors },
      }),
    [
      slots,
      date,
      dayOfDate,
      timetables,
      displayCutoff,
      holidays,
      examPeriods,
      daySchedules,
      adjustments,
      biweeklyAnchors,
    ]
  );
  // 編集中のレコードが期間外のコマを指していたら、その 1 件だけは残して
  // 選び直せるようにする (無いと select が空になり何を直すのか分からない)
  const outOfRangeSlotIds = useMemo(() => {
    if (!sub?.slotId) return new Set();
    if (daySlots.some((s) => s.id === sub.slotId)) return new Set();
    const cur = slots.find((s) => s.id === sub.slotId);
    return cur && cur.day === dayOfDate ? new Set([cur.id]) : new Set();
  }, [sub?.slotId, daySlots, slots, dayOfDate]);
  const slotOptions = useMemo(() => {
    if (!dayOfDate) return [];
    const extra = slots.filter((s) => outOfRangeSlotIds.has(s.id));
    const filtered = sortS(
      [...daySlots, ...extra].filter((s) => !isSlotFullyTaken(s))
    );
    const hasPT = (s) => getSlotTeachers(s).some((t) => staffNameSet.has(t));
    return [
      ...filtered.filter((s) => hasPT(s)),
      ...filtered.filter((s) => !hasPT(s)),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- takenSlotTeachers covered by subs/date/sub
  }, [slots, daySlots, outOfRangeSlotIds, dayOfDate, staffNameSet, subs, date, sub]);

  // その日のコマ (担当の切り替え・いっしょに行うコマを当てたもの) を先に引く
  const selectedSlot = useMemo(
    () =>
      daySlots.find((s) => s.id === Number(f.slotId)) ||
      slots.find((s) => s.id === Number(f.slotId)) ||
      null,
    [daySlots, slots, f.slotId]
  );
  // 「その日に実際に担当する講師」。隔週は A/B を解く (B 週なら note の
  // パートナー)。講師欄のままだと B 週のコマに A 週の主担当で代行が付く
  const selectedSlotTeachers = useMemo(
    () =>
      selectedSlot
        ? activeTeachersOnDate(selectedSlot, date, { biweeklyAnchors, holidays, examPeriods })
        : [],
    [selectedSlot, date, biweeklyAnchors, holidays, examPeriods]
  );
  const isMultiTeacher = selectedSlotTeachers.length > 1;

  // slot / 日付が変わったら元講師を自動入力 (単一教師のみ)。日付で A/B が
  // 変わるので日付にも追従する
  useEffect(() => {
    if (!selectedSlot) return;
    const teachers = selectedSlotTeachers;
    if (teachers.length === 1 && teachers[0] !== f.originalTeacher) {
      setF((p) => ({ ...p, originalTeacher: teachers[0] }));
    } else if (teachers.length > 1) {
      if (!teachers.includes(f.originalTeacher)) {
        setF((p) => ({ ...p, originalTeacher: "" }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only on slot / date change
  }, [selectedSlot?.id, selectedSlotTeachers]);

  const matchedSubjectId = useMemo(
    () => pickSubjectId(selectedSlot?.subj, subjects),
    [selectedSlot?.subj, subjects]
  );
  const matchedSubject = useMemo(
    () =>
      matchedSubjectId
        ? subjects.find((s) => s.id === matchedSubjectId) || null
        : null,
    [matchedSubjectId, subjects]
  );
  const filteredPartTimeStaff = useMemo(() => {
    if (!matchedSubjectId || showAllCandidates) return partTimeStaff;
    return partTimeStaff.filter((s) => s.subjectIds.includes(matchedSubjectId));
  }, [partTimeStaff, matchedSubjectId, showAllCandidates]);
  const allTeachers = useMemo(() => {
    const set = new Set(filteredPartTimeStaff.map((s) => s.name));
    if (!matchedSubjectId || showAllCandidates) {
      // 講師欄は "香川·福江" のように複数名のことがあるので分解して足す
      slots.forEach((s) => getSlotTeachers(s).forEach((t) => set.add(t)));
    }
    return sortTeacherNames([...set], teacherKana);
  }, [slots, filteredPartTimeStaff, matchedSubjectId, showAllCandidates, teacherKana]);

  const handleSave = () => {
    const errs = {};
    if (!f.slotId) errs.slotId = "コマを選択してください";
    if (isMultiTeacher && !f.originalTeacher)
      errs.originalTeacher = "元講師を選択してください";
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    onSave({ ...f, date, slotId: Number(f.slotId) });
  };

  return (
    <>
      <div>
        <label htmlFor={slotInputId} style={S.formLabel}>
          対象コマ <span style={{ color: colors.danger }} aria-label="必須">*</span>
        </label>
        <select
          id={slotInputId}
          value={f.slotId}
          onChange={(e) => up("slotId", e.target.value)}
          aria-invalid={errors.slotId ? "true" : undefined}
          aria-describedby={errors.slotId ? slotErrorId : undefined}
          style={{ ...S.input, borderColor: errors.slotId ? colors.danger : "#ccc" }}
        >
          <option value="">-- コマを選択 --</option>
          {slotOptions.map((s) => {
            const hasPT = getSlotTeachers(s).some((t) => staffNameSet.has(t));
            return (
              <option key={s.id} value={s.id}>
                {hasPT ? "★ " : ""}
                {s.time} / {s.grade}
                {s.cls && s.cls !== "-" ? s.cls : ""} / {s.subj} / {s.teacher}
                {s.room ? ` (${s.room})` : ""}
                {outOfRangeSlotIds.has(s.id) ? " ⚠ この日は有効期間外" : ""}
              </option>
            );
          })}
        </select>
        {dayOfDate === null && (
          <div style={{ fontSize: 10, color: "#888", marginTop: 2 }}>
            ※ 日付を選ぶと該当曜日のコマが表示されます
          </div>
        )}
        {dayOfDate && slotOptions.length === 0 && (
          <div style={{ fontSize: 10, color: "#888", marginTop: 2 }}>
            該当コマがありません (代行済みを除く)
          </div>
        )}
        {selectedSlot && outOfRangeSlotIds.has(selectedSlot.id) && (
          <div style={{ fontSize: 10, color: colors.danger, marginTop: 2 }}>
            {`⚠ このコマの時間割は ${date} に有効ではないため、スケジュールには出ません。同じ曜日の有効なコマを選び直してください`}
          </div>
        )}
        <FieldError id={slotErrorId}>{errors.slotId}</FieldError>
      </div>

      {selectedSlot && (
        <div
          style={{
            background: "#f5f7fa",
            borderRadius: 6,
            padding: "8px 12px",
            fontSize: 11,
            color: "#555",
          }}
        >
          {isMultiTeacher ? (
            <>
              <div id={teacherGroupId} style={{ marginBottom: 6 }}>
                元講師（{selectedSlotTeachers.length}名）: 代行が必要な講師を選択
                {selectedSlot.note && (
                  <span style={{ marginLeft: 6, color: "#e67a00" }}>
                    ({selectedSlot.note})
                  </span>
                )}
              </div>
              <div
                role="radiogroup"
                aria-labelledby={teacherGroupId}
                aria-describedby={errors.originalTeacher ? teacherErrorId : undefined}
                style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
              >
                {selectedSlotTeachers.map((t) => {
                  const active = f.originalTeacher === t;
                  const alreadyTaken =
                    takenSlotTeachers.get(Number(f.slotId))?.has(t) ?? false;
                  return (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={alreadyTaken}
                      onClick={() => up("originalTeacher", t)}
                      style={{
                        padding: "4px 12px",
                        borderRadius: 6,
                        cursor: alreadyTaken ? "not-allowed" : "pointer",
                        fontSize: 12,
                        fontWeight: 700,
                        background: alreadyTaken
                          ? "#eee"
                          : active
                            ? "#1a1a2e"
                            : "#fff",
                        color: alreadyTaken
                          ? "#aaa"
                          : active
                            ? "#fff"
                            : "#333",
                        border: `2px solid ${alreadyTaken ? "#ddd" : active ? "#1a1a2e" : "#ccc"}`,
                        textDecoration: alreadyTaken ? "line-through" : "none",
                      }}
                    >
                      {t}
                      {alreadyTaken ? (
                        " (登録済)"
                      ) : staffNameSet.has(t) ? (
                        <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.7 }}>
                          ★
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <FieldError id={teacherErrorId} style={{ marginTop: 4 }}>
                {errors.originalTeacher}
              </FieldError>
            </>
          ) : (
            <>
              元講師:{" "}
              <b style={{ color: "#1a1a2e", fontSize: 13 }}>
                {selectedSlot.teacher}
              </b>
              {selectedSlot.note && (
                <span style={{ marginLeft: 10, color: "#e67a00" }}>
                  ({selectedSlot.note})
                </span>
              )}
            </>
          )}
        </div>
      )}

      <div>
        <label htmlFor={subInputId} style={S.formLabel}>
          代行者
        </label>
        {matchedSubject && (
          <div
            style={{
              fontSize: 10,
              color: "#555",
              background: "#f0f8ea",
              border: "1px solid #cde5b8",
              borderRadius: 4,
              padding: "4px 8px",
              marginBottom: 4,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <span>
              教科「<b>{matchedSubject.name}</b>」を担当できるバイトに絞り込み中 (
              {filteredPartTimeStaff.length} 名)
            </span>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={showAllCandidates}
                onChange={(e) => setShowAllCandidates(e.target.checked)}
                style={{ margin: 0 }}
              />
              全員表示
            </label>
          </div>
        )}
        <input
          id={subInputId}
          list={datalistId}
          value={f.substitute}
          onChange={(e) => up("substitute", e.target.value)}
          placeholder="代行者名 (空欄 = 代行未定の欠勤)"
          style={S.input}
        />
        <datalist id={datalistId}>
          {allTeachers.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>

      <div>
        <div id={statusGroupId} style={S.formLabel}>
          ステータス
        </div>
        <div
          role="radiogroup"
          aria-labelledby={statusGroupId}
          style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
        >
          {SUB_STATUS_KEYS.map((k) => {
            const st = SUB_STATUS[k];
            const active = f.status === k;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => up("status", k)}
                style={{
                  padding: "5px 12px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  background: active ? st.bg : "#f5f5f5",
                  color: active ? st.color : "#888",
                  border: `2px solid ${active ? st.border : "#e0e0e0"}`,
                }}
              >
                {st.label}
              </button>
            );
          })}
        </div>
        {!f.substitute && (
          <div style={{ fontSize: 10, color: "#777", marginTop: 4 }}>
            {f.status === "confirmed"
              ? "※ 代行者なしで確定 = このコマの残りの担当者で回す (代行を探しません)"
              : "※ 代行者を空のまま「依頼中」= 欠勤・代行未定 (これから探す)"}
          </div>
        )}
      </div>

      <div>
        <label htmlFor={memoInputId} style={S.formLabel}>
          メモ
        </label>
        <textarea
          id={memoInputId}
          value={f.memo || ""}
          onChange={(e) => up("memo", e.target.value)}
          placeholder="理由・引継ぎ事項など"
          rows={3}
          style={{ ...S.input, resize: "vertical", fontFamily: "inherit" }}
        />
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button onClick={onCancel} style={S.btn(false)}>
          キャンセル
        </button>
        <button onClick={handleSave} style={S.btn(true)}>
          保存
        </button>
      </div>
    </>
  );
}
