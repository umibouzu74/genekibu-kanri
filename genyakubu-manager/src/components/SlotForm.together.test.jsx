// @vitest-environment jsdom
// コマの編集画面の「いっしょに行うコマ」(utils/togetherSlots)。
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SlotForm } from "./SlotForm";

afterEach(cleanup);

const base = { timetableId: 3, day: "土", cls: "-", room: "亀73", note: "" };
const MID_1 = { ...base, id: 732, time: "18:30-20:10", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const MID_2 = { ...base, id: 731, time: "20:20-21:50", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const HIGH = { ...base, id: 734, time: "18:30-20:10", grade: "高1高2", subj: "高予備プレップ", teacher: "" };
const FRIDAY = { ...MID_1, id: 600, day: "金" };
const SLOTS = [MID_1, MID_2, HIGH, FRIDAY];

describe("SlotForm のいっしょに行うコマ", () => {
  it("同じ曜日のコマを、同じ時刻のものを先に出し、選ぶと講師欄が空でも保存できる", () => {
    const onSave = vi.fn();
    render(<SlotForm slot={HIGH} slots={SLOTS} onSave={onSave} onCancel={() => {}} />);
    // 結び付ける前は講師欄が空だと保存できない (従来どおり)
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /いっしょに行うコマ/ }));
    const select = screen.getByLabelText("相手のコマ");
    const options = within(select).getAllByRole("option").map((o) => o.value);
    // (結び付けない) → 同じ時刻 (732) → ほかの時刻 (731)。金曜のコマは出さない
    expect(options).toEqual(["", "732", "731"]);
    fireEvent.change(select, { target: { value: "732" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ id: 734, teacher: "", togetherSlotId: 732 });
  });

  it("外すと togetherSlotId を保存しない", () => {
    const onSave = vi.fn();
    render(
      <SlotForm
        slot={{ ...HIGH, teacher: "香川", togetherSlotId: 732 }}
        slots={SLOTS}
        onSave={onSave}
        onCancel={() => {}}
      />
    );
    fireEvent.change(screen.getByLabelText("相手のコマ"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("togetherSlotId");
  });

  it("担当を持つ側のコマでは、結び付いているコマを一覧で出す", () => {
    render(
      <SlotForm
        slot={MID_1}
        slots={[MID_1, { ...HIGH, togetherSlotId: 732 }]}
        onSave={() => {}}
        onCancel={() => {}}
      />
    );
    expect(screen.getByText(/このコマには次のコマが結び付いています/)).toBeInTheDocument();
    expect(screen.getByText(/高予備プレップ/)).toBeInTheDocument();
    expect(screen.queryByLabelText("相手のコマ")).toBeNull();
  });

  it("結び付けの無いコマの保存形は変わらない", () => {
    const onSave = vi.fn();
    render(<SlotForm slot={MID_1} slots={SLOTS} onSave={onSave} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave.mock.calls[0][0]).toEqual(MID_1);
  });
});
