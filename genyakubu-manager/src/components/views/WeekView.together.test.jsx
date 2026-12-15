// @vitest-environment jsdom
// 週間ビューのいっしょに行うコマ (utils/togetherSlots)。列の日付で判定する:
// 12/12 の週は中学のプレップ、12/19 の週 (中学は終講) は高校のプレップ (高のみ)。
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { WeekView } from "./WeekView";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const base = { timetableId: 3, day: "土", cls: "-", room: "亀73", note: "" };
const MID = { ...base, id: 732, time: "18:30-20:10", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const HIGH = { ...base, id: 734, time: "18:30-20:10", grade: "高1高2", subj: "高予備プレップ", teacher: "" };

function renderWeek(today, slots) {
  vi.useFakeTimers();
  vi.setSystemTime(today);
  return render(
    <WeekView
      teacher="香川"
      slots={slots}
      subs={[]}
      adjustments={[]}
      classSets={[]}
      biweeklyAnchors={[]}
      sessionOverrides={[]}
      holidays={[]}
      examPeriods={[]}
      displayCutoff={{
        groups: [],
        cohorts: [
          { id: "M|中1-3|土", date: "2026-12-12", timetableId: 3 },
          { id: "H|高1高2|高予備プレップ", date: "2026-12-19", timetableId: 3 },
        ],
      }}
      timetables={[{ id: 3, name: "2026 2学期", startDate: "2026-08-25", endDate: "2026-12-31" }]}
    />
  );
}

describe("WeekView のいっしょに行うコマ", () => {
  it("両方実施の週は中学側だけ (結び付ける前と同じ)", () => {
    renderWeek(new Date(2026, 11, 10, 12), [MID, { ...HIGH, togetherSlotId: 732 }]);
    expect(screen.getAllByText(/プレップ個別指導/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/高予備プレップ/)).toBeNull();
    expect(screen.queryByText("高のみ")).toBeNull();
  });

  it("中学が終講した週は高校側を「高のみ」付きで出す", () => {
    renderWeek(new Date(2026, 11, 17, 12), [MID, { ...HIGH, togetherSlotId: 732 }]);
    expect(screen.getAllByText(/高予備プレップ/).length).toBeGreaterThan(0);
    expect(screen.getByText("高のみ")).toBeInTheDocument();
  });

  it("結び付けていなければ高校側は出ない (従来どおり)", () => {
    renderWeek(new Date(2026, 11, 17, 12), [MID, HIGH]);
    expect(screen.queryByText(/高予備プレップ/)).toBeNull();
  });
});
