// @vitest-environment jsdom
// 代行確定一覧の第N回は、ダッシュボードと同じ数え方 (コマ休講を飛ばす)。
// useSessionCtx に adjustments を渡していなかったので、9/19 のコマ休講の後の
// コマが 1 多く出ていた (2026-12-09)。
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmedSubsView } from "./ConfirmedSubsView";
import { ToastProvider } from "../../hooks/useToasts";
import { buildSessionCountMap } from "../../utils/sessionCount";
import { buildSessionCtxFor } from "../../utils/slotGradeChange";

afterEach(cleanup);

// 2026-09-05 は土曜
const slot = {
  id: 1,
  day: "土",
  time: "10:00-11:20",
  grade: "中3",
  cls: "一般",
  room: "501",
  subj: "数学A",
  teacher: "河野",
  note: "",
  timetableId: 1,
};
const timetables = [{ id: 1, name: "2学期", type: "regular", grades: [], startDate: "2026-09-01", endDate: null }];
const displayCutoff = {
  groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-05", orientationFirstDay: false }],
  cohorts: [],
};
// 9/5 ①、9/12 ②、9/19 コマ休講、9/26 ③ (河野 → 福江 の代行確定)
const adjustments = [{ id: 1, date: "2026-09-19", type: "cancel", slotId: 1, memo: "" }];
const subs = [
  { id: 1, date: "2026-09-26", slotId: 1, originalTeacher: "河野", substitute: "福江", status: "confirmed", memo: "" },
];

describe("ConfirmedSubsView の第N回", () => {
  it("コマ休講の後の日で、ダッシュボードと同じ回数を出す", () => {
    render(
      <ToastProvider render={() => null}>
        <ConfirmedSubsView
          slots={[slot]}
          holidays={[]}
          subs={subs}
          timetables={timetables}
          displayCutoff={displayCutoff}
          examPeriods={[]}
          adjustments={adjustments}
          daySchedules={[]}
        />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "過去を表示" }));
    const [from, to] = document.querySelectorAll('input[type="date"]');
    fireEvent.change(from, { target: { value: "2026-09-01" } });
    fireEvent.change(to, { target: { value: "2026-09-30" } });

    const dashboard = buildSessionCountMap(
      [slot],
      "2026-09-26",
      buildSessionCtxFor([slot], { displayCutoff, timetables, adjustments })
    ).get(1);
    expect(dashboard).toBe(3);
    expect(screen.getByLabelText("第3回")).toBeTruthy();
    expect(screen.queryByLabelText("第4回")).toBeNull();
  });
});
