// @vitest-environment jsdom
// 回数補正一覧: 「補正なしなら」の列 (その補正だけ外して数えた回数) と、メモの
// 無い補正の印 (2026-12-09)。補正が残っていることに気付けるように。
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OverrideListTab } from "./OverrideListTab";

afterEach(cleanup);

const SLOT = {
  id: 4, day: "月", time: "19:00-20:20", grade: "中3", cls: "A", room: "502",
  subj: "数学", teacher: "川井", note: "",
};
const CUTOFF = {
  groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-07", orientationFirstDay: false }],
  cohorts: [],
};

describe("OverrideListTab", () => {
  it("補正なしの回数とメモの無い補正を出す", () => {
    render(
      <OverrideListTab
        sessionOverrides={[
          { id: 1, date: "2026-09-21", slotId: 4, mode: "set", value: 19, memo: "", createdAt: "2026-09-20T00:00:00.000Z" },
          { id: 2, date: "2026-09-28", slotId: 4, mode: "skip", memo: "合同で消化", createdAt: "2026-09-27T00:00:00.000Z" },
        ]}
        slots={[SLOT]}
        displayCutoff={CUTOFF}
        isAdmin={false}
      />
    );
    // 期間の既定 (今月以降) では 9 月が隠れるので「すべて」にする
    fireEvent.change(screen.getByLabelText("期間"), { target: { value: "all" } });
    const table = within(screen.getByRole("table"));
    expect(table.getByText("補正なしなら")).toBeTruthy();
    const rows = table.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    // 9/21: 補正なしなら第3回。メモなし
    expect(within(rows[0]).getByText("第3回")).toBeTruthy();
    expect(within(rows[0]).getByText("⚠ メモなし")).toBeTruthy();
    // 9/28: 9/21 を⑲にした続きなので、9/28 の補正を外すと⑳
    expect(within(rows[1]).getByText("第20回")).toBeTruthy();
    expect(within(rows[1]).getByText("合同で消化")).toBeTruthy();
  });
});
