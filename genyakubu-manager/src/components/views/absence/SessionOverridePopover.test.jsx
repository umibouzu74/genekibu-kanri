// @vitest-environment jsdom
// 回数補正の入力欄: 保存する前に「補正なしだと第18回です」と、欠番・同じ番号の
// 重なりを知らせる (止めはしない)。メモを促す (2026-12-09)。
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionOverridePopover } from "./SessionOverridePopover";

afterEach(cleanup);

function renderPopover(props = {}) {
  const onSave = vi.fn();
  render(
    <SessionOverridePopover
      anchorRect={{ top: 10, bottom: 20, left: 10, right: 20 }}
      initial={null}
      currentSessionNumber={18}
      baseSessionNumber={18}
      onSave={onSave}
      onClose={() => {}}
      {...props}
    />
  );
  return { onSave };
}

describe("SessionOverridePopover の注意", () => {
  it("補正なしの回数を出し、大きくすると欠番、小さくすると重なりを知らせる", () => {
    renderPopover();
    expect(screen.getByRole("status").textContent).toBe("補正なしだと第18回です");
    const input = screen.getByPlaceholderText("例: 4");
    fireEvent.change(input, { target: { value: "19" } });
    expect(screen.getByRole("status").textContent).toContain("⚠ 第18回が欠番になります");
    fireEvent.change(input, { target: { value: "17" } });
    expect(screen.getByRole("status").textContent).toContain("⚠ 同じ番号が 2 回出ます（第17回）");
  });

  it("注意があっても保存はできる。メモが空なら促す", () => {
    const { onSave } = renderPopover();
    expect(screen.getByText(/理由を書いておくと/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("例: 4"), { target: { value: "19" } });
    fireEvent.change(screen.getByLabelText("メモ（なぜ補正したか）"), { target: { value: "振替ぶん" } });
    expect(screen.queryByText(/理由を書いておくと/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "適用" }));
    expect(onSave).toHaveBeenCalledWith({ mode: "set", value: 19, memo: "振替ぶん" });
  });

  it("保存済みの補正を見せ、外し方を案内する", () => {
    renderPopover({
      currentSessionNumber: 19,
      savedOverride: { mode: "set", value: 19, memo: "" },
    });
    expect(screen.getByText(/保存済みの補正: 第19回 \(補正・補正なしなら第18回\)（メモなし）/)).toBeTruthy();
    expect(screen.getByText(/「回数補正」の一覧から削除/)).toBeTruthy();
  });
});
