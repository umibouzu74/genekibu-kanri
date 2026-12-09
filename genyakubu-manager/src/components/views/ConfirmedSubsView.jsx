import { useCallback, useMemo, useState } from "react";
import { dateToDay } from "../../data";
import { S } from "../../styles/common";
import { encodeShareData } from "../../utils/shareCodec";
import { extraLessonsOnDate } from "../../utils/extraLessons";
import { getDaySchedulesForDate } from "../../utils/daySchedules";
import { isSlotCancelledOnDate } from "../../utils/slotCancel";
import { useToasts } from "../../hooks/useToasts";
import { useSessionCtx } from "../../hooks/useSessionCtx";
import { useToday } from "../../hooks/useToday";
import { SUB_STATE, subState } from "../../utils/substituteState";
import { DashDayRow } from "./Dashboard";
import { shiftDate } from "./dashboardHelpers";
import { isTimetableActiveForDate, isSlotBeyondCutoff } from "../../utils/timetable";
import { PrintButton } from "../PrintButton";
import { ShareLinkButton } from "../ShareLinkButton";

// Shows a Dashboard-style listing of classes on days that have at least one
// confirmed substitute.
//
// Default (future mode): only today and later confirmed subs are shown.
//
// 印刷系統: PrintButton (window.print() 直接呼び) を使う。
// ヘッダ/凡例の動的注入は不要。詳細は src/components/PrintButton.jsx 冒頭コメント。
// Past mode: toggle reveals from/to date pickers for arbitrary range lookup
// over confirmed subs whose date falls within the selected range.
export function ConfirmedSubsView({
  slots,
  holidays,
  subs,
  timetables,
  displayCutoff,
  examPeriods = [],
  // 第N回バッジ・追加授業バナー・調整カード用 (K3a: Dashboard 日別と
  // 同じ DashDayRow を使うので情報密度も揃える)
  classSets = [],
  biweeklyAnchors = [],
  sessionOverrides = [],
  adjustments = [],
  extraLessons = [],
  daySchedules = [],
}) {
  // 「今日」はタブを開いたまま日付を跨いでも更新される (useToday)
  const todayStr = useToday();
  const [showPast, setShowPast] = useState(false);
  // Past-mode defaults: last 30 days, up to yesterday (inclusive of both ends).
  const [fromDate, setFromDate] = useState(() => shiftDate(todayStr, -30));
  const [toDate, setToDate] = useState(() => shiftDate(todayStr, -1));

  // makeEventHelpers 相当のヘルパ + 第N回計算用の sessionCtx をまとめて取得
  const { sessionCtx, holidaysFor, examPeriodsFor, isOffForGrade } =
    useSessionCtx({
      classSets,
      slots,
      displayCutoff,
      timetables,
      holidays,
      examPeriods,
      biweeklyAnchors,
      sessionOverrides,
      daySchedules,
      // コマ休講 (adjustments の cancel) を第N回で飛ばす。渡し忘れると 9/19 の
      // コマ休講の後のコマが 1 多く出ていた (2026-12-09。代行確定一覧はバイトに
      // 見せる・共有するので、ほかの画面と同じ回数にする)
      adjustments,
    });

  // 「代行確定」= 確定 かつ **代行者が入っている**もの。status だけで見ると
  // 「代行なしで確定 (残りの担当者で回す)」がここに混ざり、代行者が空欄の
  // 行が並ぶ (utils/substituteState の 4 状態)。
  const cancelCtx = useMemo(
    () => ({ daySchedules, adjustments }),
    [daySchedules, adjustments]
  );
  const confirmedSubs = useMemo(
    () => subs.filter((s) => subState(s) === SUB_STATE.CONFIRMED),
    [subs]
  );

  const filteredSubs = useMemo(() => {
    // from/to は空 (クリア) を「その側は無制限」として扱う
    return showPast
      ? confirmedSubs.filter(
          (s) => (!fromDate || s.date >= fromDate) && (!toDate || s.date <= toDate)
        )
      : confirmedSubs.filter((s) => s.date >= todayStr);
  }, [confirmedSubs, showPast, fromDate, toDate, todayStr]);

  const days = useMemo(() => {
    const dates = [...new Set(filteredSubs.map((s) => s.date))].sort();
    // Past mode is shown newest-first so recent history sits at the top.
    if (showPast) dates.reverse();
    return dates.map((dateStr) => ({ dateStr, dow: dateToDay(dateStr) }));
  }, [filteredSubs, showPast]);

  const toasts = useToasts();
  const [sharing, setSharing] = useState(false);

  const handleShare = useCallback(async () => {
    if (sharing) return;
    if (filteredSubs.length === 0) {
      toasts.error("共有する代行データがありません");
      return;
    }
    setSharing(true);
    try {
      const referencedSlotIds = new Set(filteredSubs.map((s) => s.slotId));
      const referencedSlots = slots.filter((s) => referencedSlotIds.has(s.id));
      const encoded = await encodeShareData({
        slots: referencedSlots,
        substitutions: filteredSubs,
        generatedAt: new Date().toISOString(),
      });
      const url = `${window.location.origin}${window.location.pathname}#/share/${encoded}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: "代行確定情報", url });
          toasts.success("共有しました");
          return;
        } catch {
          // User cancelled or Web Share unavailable – fall through to clipboard
        }
      }
      await navigator.clipboard.writeText(url);
      toasts.success("共有リンクをコピーしました");
    } catch {
      toasts.error("共有リンクの生成に失敗しました");
    } finally {
      setSharing(false);
    }
  }, [filteredSubs, slots, sharing, toasts]);

  const rangeInvalid = showPast && !!fromDate && !!toDate && fromDate > toDate;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          background: "#fff",
          padding: "10px 14px",
          borderRadius: 10,
          border: "1px solid #e0e0e0",
        }}
      >
        <span style={{ fontWeight: 800, fontSize: 13, color: "#444" }}>
          ✅ 代行確定一覧
        </span>
        <span style={{ fontSize: 11, color: "#888" }}>
          {showPast
            ? "指定期間の確定代行を新しい順に表示します"
            : "今日以降の確定代行を日付順に表示します"}
        </span>
        <div style={{ display: "flex", gap: 4, marginLeft: 8 }}>
          <button
            type="button"
            onClick={() => setShowPast(false)}
            style={S.btn(!showPast)}
          >
            未来のみ
          </button>
          <button
            type="button"
            onClick={() => setShowPast(true)}
            style={S.btn(showPast)}
          >
            過去を表示
          </button>
        </div>
        {showPast && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={{ ...S.input, width: "auto" }}
            />
            <span style={{ fontSize: 12, color: "#666" }}>〜</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              style={{ ...S.input, width: "auto" }}
            />
          </div>
        )}
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <ShareLinkButton onClick={handleShare} busy={sharing} />
          <PrintButton style={{ fontSize: 11 }} />
          <span style={{ fontSize: 11, color: "#888" }}>{days.length}日</span>
        </span>
      </div>
      {rangeInvalid ? (
        <div
          style={{
            textAlign: "center",
            color: "#c03030",
            padding: 40,
            background: "#fff",
            borderRadius: 10,
            border: "1px solid #e0e0e0",
            fontSize: 14,
          }}
        >
          開始日が終了日より後になっています
        </div>
      ) : days.length === 0 ? (
        <div
          style={{
            textAlign: "center",
            color: "#999",
            padding: 40,
            background: "#fff",
            borderRadius: 10,
            border: "1px solid #e0e0e0",
            fontSize: 14,
          }}
        >
          {showPast
            ? "指定期間に確定済みの代行はありません"
            : "今日以降の確定済み代行はありません"}
        </div>
      ) : (
        days.map(({ dateStr, dow }) => {
          const hols = holidaysFor(dateStr);
          const daySlots = slots.filter(
            (s) =>
              s.day === dow &&
              !isOffForGrade(dateStr, s.grade, s.subj, s.id) &&
              !isSlotCancelledOnDate(s, dateStr, cancelCtx) &&
              (!timetables ||
                timetables.length === 0 ||
                isTimetableActiveForDate(
                  timetables.find((t) => t.id === (s.timetableId ?? 1)),
                  dateStr,
                  s.grade
                )) &&
              !isSlotBeyondCutoff(dateStr, s, displayCutoff)
          );
          return (
            <DashDayRow
              key={dateStr}
              date={dateStr}
              dow={dow}
              holidays={hols}
              slots={daySlots}
              subs={subs}
              adjustments={adjustments}
              examPeriodsForDate={examPeriodsFor(dateStr)}
              extraLessonsForDate={extraLessonsOnDate(extraLessons, dateStr)}
              daySchedulesForDate={getDaySchedulesForDate(daySchedules, dateStr)}
              sessionCtx={sessionCtx}
            />
          );
        })
      )}
    </div>
  );
}
