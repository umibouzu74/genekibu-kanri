// @vitest-environment jsdom
// 時間割調整一覧の合同の行: 本体・相手ともに「その日の担当」を出す (代行なら
// 「川井→福江」)。講師欄そのままでは、代行が入った合同で誰が教えるか読めない
// (2026-12-09)。
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { AdjustmentListTab } from "./AdjustmentListTab";
import { ToastProvider } from "../../../hooks/useToasts";

afterEach(cleanup);

const FRI = "2026-12-11";
const HOST = {
  id: 583, day: "金", time: "19:50-20:40", grade: "中3", cls: "A", room: "502",
  subj: "数学", teacher: "川井", note: "",
};
const ABS = { ...HOST, id: 582, cls: "S", room: "501", teacher: "河野" };
const COMBINE = { id: 1, date: FRI, type: "combine", slotId: 583, combineSlotIds: [582] };

function renderTab(props = {}) {
  return render(
    <ToastProvider render={() => null}>
      <AdjustmentListTab adjustments={[COMBINE]} slots={[HOST, ABS]} isAdmin={false} {...props} />
    </ToastProvider>
  );
}

describe("AdjustmentListTab の合同の担当", () => {
  it("代行が無ければ講師欄どおり", () => {
    renderTab();
    const table = within(screen.getByRole("table"));
    expect(table.getByText("川井")).toBeTruthy();
    expect(table.getByText("河野")).toBeTruthy();
  });

  it("本体・相手とも代行を反映して「元→代行者」と出す", () => {
    renderTab({
      subs: [
        { id: 1, date: FRI, slotId: 583, originalTeacher: "川井", substitute: "福江", status: "confirmed" },
        { id: 2, date: FRI, slotId: 582, originalTeacher: "河野", substitute: "", status: "requested" },
      ],
    });
    expect(screen.getByText("川井→福江")).toBeTruthy();
    expect(screen.getByText("河野→代行未定")).toBeTruthy();
  });
});
