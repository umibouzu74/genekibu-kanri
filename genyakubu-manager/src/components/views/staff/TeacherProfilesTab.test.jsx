// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TeacherProfilesTab } from "./TeacherProfilesTab";

afterEach(cleanup);

// onSave は updater を受ける (useSyncedStorage と同じ)。手元で当てて結果を返す
function harness(initial = []) {
  let value = initial;
  const onSave = vi.fn((next) => {
    value = typeof next === "function" ? next(value) : next;
  });
  return { onSave, get value() { return value; } };
}

describe("講師管理の「📝 講師メモ」", () => {
  it("管理者はフラグ・メモ・クラスを直せる (メモは欄を離れたときに保存)", () => {
    const h = harness();
    render(<TeacherProfilesTab teacherNames={["井上", "片岡"]} profiles={[]} onSave={h.onSave} isAdmin />);
    const row = screen.getByRole("region", { name: "井上 の講師メモ" });
    fireEvent.click(within(row).getByRole("checkbox", { name: "連続出勤の上限の対象外" }));
    expect(h.value).toEqual([{ name: "井上", flags: ["streakExempt"] }]);
    const memo = within(row).getByRole("textbox", { name: "井上 のメモ" });
    fireEvent.change(memo, { target: { value: "木曜は 19:40 から亀井町" } });
    expect(h.onSave).toHaveBeenCalledTimes(1);
    fireEvent.blur(memo);
    fireEvent.change(within(row).getByRole("textbox", { name: "井上 の担当したいクラス" }), { target: { value: "3SS・3S" } });
    fireEvent.blur(within(row).getByRole("textbox", { name: "井上 の担当したいクラス" }));
    expect(h.value).toEqual([
      { name: "井上", memo: "木曜は 19:40 から亀井町", flags: ["streakExempt"], priorityClasses: ["3SS", "3S"] },
    ]);
  });

  it("閲覧者は読むだけ。メモのある人だけに絞れる", () => {
    render(
      <TeacherProfilesTab
        teacherNames={["井上", "片岡"]}
        profiles={[{ name: "井上", memo: "午後のみ", flags: ["generous"] }]}
        isAdmin={false}
      />
    );
    expect(screen.queryByRole("checkbox", { name: "多めに入れてよい" })).toBeNull();
    expect(screen.getByText("午後のみ")).toBeInTheDocument();
    expect(screen.getByText("多めに入れてよい")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /メモのある人だけ/ }));
    expect(screen.queryByRole("region", { name: "片岡 の講師メモ" })).toBeNull();
  });
});
