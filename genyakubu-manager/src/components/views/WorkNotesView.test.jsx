// @vitest-environment jsdom
// 作業メモ (Claude 用): 3 区分の追加・テキスト表示・閲覧者は読むだけ・削除は元の位置へ
// 戻せる・引継ぎメモへの転記と常設メモからの取り込み、を固定する。
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { WorkNotesView } from "./WorkNotesView";
import { ToastProvider } from "../../hooks/useToasts";
import { ConfirmProvider } from "../../hooks/useConfirm";
import { EMPTY_WORK_NOTES } from "../../utils/workNotes";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 3, 12, 0, 0)); // 2026-12-03
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Harness({ initial = EMPTY_WORK_NOTES, canEdit = true, handover = null, onHandoverSpy, initialShowText = false }) {
  const [notes, setNotes] = useState(initial);
  const [showText, setShowText] = useState(initialShowText);
  const [hn, setHn] = useState(handover);
  return (
    <>
      <WorkNotesView
        notes={notes}
        onSave={(next) => setNotes((prev) => (typeof next === "function" ? next(prev) : next))}
        canEdit={canEdit}
        showText={showText}
        onShowTextChange={setShowText}
        handoverNotes={hn}
        onSaveHandover={
          hn
            ? (next) =>
                setHn((prev) => {
                  const v = typeof next === "function" ? next(prev) : next;
                  onHandoverSpy?.(v);
                  return v;
                })
            : undefined
        }
        teacherNames={["福江", "井上"]}
      />
      <output data-testid="state">{JSON.stringify(notes)}</output>
    </>
  );
}

const renderView = (props = {}) =>
  render(
    <ToastProvider
      render={(toasts) => (
        <div data-testid="toasts">
          {toasts.map((t) => (
            <div key={t.id}>
              {t.message}
              {t.action && <button onClick={t.action.onClick}>{t.action.label}</button>}
            </div>
          ))}
        </div>
      )}
    >
      <ConfirmProvider>
        <Harness {...props} />
      </ConfirmProvider>
    </ToastProvider>
  );

const state = () => JSON.parse(screen.getByTestId("state").textContent);

describe("WorkNotesView", () => {
  it("方針・進行中・作業ログを足せて、全部をテキストで表示できる", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "＋ 方針を足す" }));
    fireEvent.change(screen.getByLabelText("見出し"), { target: { value: "予備校部は早く帰す" } });
    fireEvent.change(screen.getByLabelText("分類"), { target: { value: "koshu" } });
    fireEvent.click(screen.getByRole("button", { name: "＋ 追加" }));
    expect(state().policies[0]).toMatchObject({ id: 1, title: "予備校部は早く帰す", category: "koshu", updatedOn: "2026-12-03" });

    fireEvent.click(screen.getByRole("button", { name: "＋ 足す" }));
    fireEvent.change(screen.getByLabelText("件名"), { target: { value: "1/14 3限を決める" } });
    fireEvent.change(screen.getByLabelText(/関係する先生/), { target: { value: "福江・井上" } });
    fireEvent.click(screen.getAllByRole("button", { name: "＋ 追加" })[1]);
    expect(state().tasks[0]).toMatchObject({ title: "1/14 3限を決める", teachers: ["福江", "井上"], status: "todo", createdOn: "2026-12-03" });

    fireEvent.click(screen.getByRole("button", { name: "＋ 書く" }));
    fireEvent.change(screen.getByLabelText("要約 (1 行)"), { target: { value: "中3直前を入れた" } });
    fireEvent.click(screen.getAllByRole("button", { name: "＋ 追加" })[2]);
    expect(state().logs[0]).toMatchObject({ date: "2026-12-03", summary: "中3直前を入れた" });

    fireEvent.click(screen.getByRole("button", { name: "📋 全部をテキストで表示・コピー" }));
    const pre = screen.getByTestId("work-notes-text");
    expect(pre.textContent).toContain("予備校部は早く帰す");
    expect(pre.textContent).toContain("1/14 3限を決める");
    expect(pre.textContent).toContain("中3直前を入れた");
  });

  it("閲覧者は読むだけ (追加・編集・削除のボタンを出さない)", () => {
    renderView({
      canEdit: false,
      initial: { policies: [{ id: 1, title: "方針A", category: "all" }], tasks: [], logs: [] },
      initialShowText: true,
    });
    expect(screen.getByText("方針A")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /方針を足す/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "方針A を編集" })).toBeNull();
    expect(screen.getByTestId("work-notes-text").textContent).toContain("方針A");
  });

  it("消した方針は「元に戻す」で同じ位置へ戻る。並べ替えできる", () => {
    renderView({
      initial: {
        policies: [
          { id: 1, title: "A", category: "all" },
          { id: 2, title: "B", category: "all" },
          { id: 3, title: "C", category: "all" },
        ],
        tasks: [],
        logs: [],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "B を削除" }));
    expect(state().policies.map((p) => p.title)).toEqual(["A", "C"]);
    fireEvent.click(within(screen.getByTestId("toasts")).getByRole("button", { name: "元に戻す" }));
    expect(state().policies.map((p) => p.title)).toEqual(["A", "B", "C"]);
    fireEvent.click(screen.getByRole("button", { name: "C を上へ" }));
    expect(state().policies.map((p) => p.title)).toEqual(["A", "C", "B"]);
  });

  it("完了にすると完了日が付き、折りたたみに入る", () => {
    renderView({ initial: { policies: [], tasks: [{ id: 1, title: "T1", status: "todo" }], logs: [] } });
    fireEvent.change(screen.getByLabelText("T1 の状態"), { target: { value: "done" } });
    expect(state().tasks[0]).toMatchObject({ status: "done", doneOn: "2026-12-03" });
    expect(screen.getByText("✅ 完了したもの (1 件)")).toBeInTheDocument();
  });

  it("引継ぎメモに転記・常設メモから方針を取り込む", async () => {
    const spy = vi.fn();
    renderView({
      initial: { policies: [], tasks: [], logs: [{ id: 1, date: "2026-12-01", summary: "冬期の方針を決めた" }] },
      handover: [
        {
          id: 7,
          date: "2026-11-01",
          title: "【常設・作業前に読む】講習時間割の組み方の方針",
          category: "行事・講習",
          pinned: true,
          body: "■ 予備校部\n早く帰す\n■ バイト\n2コマ連続",
        },
      ],
      onHandoverSpy: spy,
    });
    fireEvent.click(screen.getByRole("button", { name: "冬期の方針を決めた を引継ぎメモに転記" }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "転記" }));
    });
    expect(spy).toHaveBeenLastCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 8, title: "冬期の方針を決めた", annual: true })])
    );

    fireEvent.click(screen.getByRole("button", { name: "📥 引継ぎメモの常設メモから方針を取り込む" }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "取り込む" }));
    });
    expect(state().policies.map((p) => p.title)).toEqual(["予備校部", "バイト"]);
  });
});
