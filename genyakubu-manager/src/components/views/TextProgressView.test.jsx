// @vitest-environment jsdom
// テキスト進度表: 3学期の表を描き、管理者は確テ (本科) の科目と日付ごとの注記を
// 保存できる (保存先は fuzokuPlan.tests / textProgressNotes)。閲覧者は見るだけ。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TextProgressView } from "./TextProgressView";
import { ToastProvider } from "../../hooks/useToasts";
import {
  TERM_CUTOFF,
  TERM_EVENTS,
  TERM_EXAMS,
  TERM_HOLIDAYS,
  TERM_SLOTS,
  TERM_TIMETABLES,
} from "../../utils/textProgressFixture";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 6, 12, 0, 0)); // 2026-12-06
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderView(props = {}) {
  return render(
    <ToastProvider>
      <TextProgressView
        slots={TERM_SLOTS}
        holidays={TERM_HOLIDAYS}
        examPeriods={TERM_EXAMS}
        specialEvents={TERM_EVENTS}
        timetables={TERM_TIMETABLES}
        displayCutoff={TERM_CUTOFF}
        biweeklyAnchors={[{ date: "2027-01-11" }]}
        fuzokuPlan={{ notes: {}, tests: {} }}
        textProgressNotes={{ "2027-01-30": "※１限目テキスト回数の関係で時間割変更。" }}
        {...props}
      />
    </ToastProvider>
  );
}

// updater を受け取る保存関数のモック (呼ばれた updater を今の値に当てて返す)
function saver(initial) {
  let value = initial;
  const fn = vi.fn((next) => {
    value = typeof next === "function" ? next(value) : next;
  });
  return { fn, get: () => value };
}

describe("TextProgressView", () => {
  it("3学期の 1〜3 月の表を描き、回数・確テ・注記・行事が並ぶ", () => {
    renderView();
    expect(screen.getByRole("table", { name: "2027年1月のテキスト進度表" })).toBeTruthy();
    expect(screen.getByRole("table", { name: "2027年2月のテキスト進度表" })).toBeTruthy();
    const mar = screen.getByRole("table", { name: "2027年3月のテキスト進度表" });
    expect(within(mar).getByText("第１回　クラス分けテスト", { normalizer: (t) => t })).toBeTruthy();
    const jan = screen.getByRole("table", { name: "2027年1月のテキスト進度表" });
    expect(within(jan).getAllByText("理①").length).toBeGreaterThan(0);
    expect(within(jan).getByText("※１限目テキスト回数の関係で時間割変更。")).toBeTruthy();
    // 曜日別の時間割 (凡例)
    expect(screen.getByRole("complementary", { name: "曜日別の時間割" })).toBeTruthy();
    // 閲覧者には編集のボタンを出さない
    expect(screen.queryByRole("button", { name: /の確テ:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /の注記/ })).toBeNull();
    // 印刷・Excel は誰でも
    expect(screen.getByRole("button", { name: "このビューを印刷" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Excel/ })).toBeTruthy();
  });

  it("管理者は確テ (本科) の科目を手で決められる (fuzokuPlan.tests の学年 中2)", () => {
    const plan = saver({ notes: {}, tests: {} });
    renderView({ isAdmin: true, fuzokuPlan: plan.get(), onSaveFuzokuPlan: plan.fn });
    fireEvent.click(screen.getByRole("button", { name: "1/12（火） 中2 の確テ: 数①" }));
    const dialog = screen.getByRole("dialog", { name: "1/12（火） 中2 の確テ" });
    // 自動の「数」を外して「理」にする
    fireEvent.click(within(dialog).getByRole("button", { name: "数" }));
    expect(plan.get().tests["2027-01-12"]).toBeUndefined();
    cleanup();
    const plan2 = saver({ notes: {}, tests: {} });
    renderView({ isAdmin: true, fuzokuPlan: plan2.get(), onSaveFuzokuPlan: plan2.fn });
    fireEvent.click(screen.getByRole("button", { name: "1/12（火） 中2 の確テ: 数①" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "なし" }));
    expect(plan2.get().tests["2027-01-12"]).toEqual({ 中2: { none: true } });
  });

  it("管理者は日付を押してその日の注記を書ける / 消せる", () => {
    const notes = saver({ "2027-01-30": "※１限目テキスト回数の関係で時間割変更。" });
    renderView({ isAdmin: true, textProgressNotes: notes.get(), onSaveTextProgressNotes: notes.fn });
    fireEvent.click(screen.getByRole("button", { name: "2/5（金） の注記を書く" }));
    const dialog = screen.getByRole("dialog", { name: "2/5（金） の注記" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "注記" }), {
      target: { value: "※時間割変更" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
    expect(notes.get()["2027-02-05"]).toBe("※時間割変更");
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^1\/30（土） の注記: / }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "消す" }));
    expect(notes.get()["2027-01-30"]).toBeUndefined();
  });

  it("中1・中2 のコマがある時間割が無ければ案内を出す", () => {
    renderView({ slots: TERM_SLOTS.filter((s) => !/^中[12]$/.test(s.grade)) });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(/中1・中2 の本科のコマがある時間割がありません/)).toBeTruthy();
  });
});
