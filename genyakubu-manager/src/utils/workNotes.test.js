import { describe, expect, it } from "vitest";
import {
  EMPTY_WORK_NOTES,
  addWorkNote,
  handoverDraftFrom,
  isStandingHandoverNote,
  migrateWorkNotes,
  movePolicy,
  newPoliciesOnly,
  policiesFromHandoverNote,
  removeWorkNote,
  restoreWorkNote,
  sortLogsDesc,
  splitTasks,
  updateWorkNote,
  workNotesToText,
} from "./workNotes";

describe("migrateWorkNotes", () => {
  it("RTDB が消した配列を補い、形にならないものを落とす", () => {
    expect(migrateWorkNotes(null)).toEqual({ policies: [], tasks: [], logs: [] });
    const out = migrateWorkNotes({
      policies: { 0: { id: 1, title: " 方針A ", category: "koshu", body: "本文\n" }, 1: { id: 2 } },
      logs: [{ id: 1, date: "2026-12-03", summary: "やった" }, { id: 2, date: "bad", summary: "x" }],
      tasks: [{ id: 1, title: "件名", status: "nope", teachers: "福江・井上・福江" }],
    });
    expect(out.policies).toEqual([{ id: 1, title: "方針A", category: "koshu", body: "本文" }]);
    expect(out.logs).toHaveLength(1);
    expect(out.tasks[0]).toEqual({ id: 1, title: "件名", status: "todo", teachers: ["福江", "井上"] });
  });

  it("冪等", () => {
    const once = migrateWorkNotes({ policies: [{ id: 3, title: "x", category: "all" }] });
    expect(migrateWorkNotes(once)).toEqual(once);
  });
});

describe("編集の操作", () => {
  it("足す・直す・消して元の位置へ戻す・並べ替え", () => {
    let n = addWorkNote(EMPTY_WORK_NOTES, "policies", { title: "A", category: "all" });
    n = addWorkNote(n, "policies", { title: "B", category: "koshu" });
    n = addWorkNote(n, "policies", { title: "C", category: "regular" });
    expect(n.policies.map((p) => [p.id, p.title])).toEqual([[1, "A"], [2, "B"], [3, "C"]]);
    n = updateWorkNote(n, "policies", 2, { title: "B2" });
    expect(n.policies[1].title).toBe("B2");
    const { notes: removedNotes, removed, index } = removeWorkNote(n, "policies", 2);
    expect(removedNotes.policies.map((p) => p.title)).toEqual(["A", "C"]);
    const back = restoreWorkNote(removedNotes, "policies", removed, index);
    expect(back.policies.map((p) => p.title)).toEqual(["A", "B2", "C"]);
    // 同期で戻っていたら二重にしない
    expect(restoreWorkNote(back, "policies", removed, index).policies).toHaveLength(3);
    expect(movePolicy(back, 3, -1).policies.map((p) => p.title)).toEqual(["A", "C", "B2"]);
    expect(movePolicy(back, 1, -1).policies.map((p) => p.title)).toEqual(["A", "B2", "C"]);
  });

  it("完了したものは完了日を持ち、未完了に戻すと消える", () => {
    let n = addWorkNote(EMPTY_WORK_NOTES, "tasks", { title: "T", status: "done", doneOn: "2026-12-01" });
    expect(n.tasks[0].doneOn).toBe("2026-12-01");
    n = updateWorkNote(n, "tasks", 1, { status: "hold" });
    expect(n.tasks[0].doneOn).toBeUndefined();
  });
});

describe("並び", () => {
  it("作業ログは新しい順、進行中は状態 → 期限の順で完了は分ける", () => {
    const logs = [
      { id: 1, date: "2026-12-01", summary: "a" },
      { id: 2, date: "2026-12-03", summary: "b" },
      { id: 3, date: "2026-12-03", summary: "c" },
    ];
    expect(sortLogsDesc(logs).map((l) => l.id)).toEqual([3, 2, 1]);
    const { open, done } = splitTasks([
      { id: 1, title: "x", status: "hold" },
      { id: 2, title: "y", status: "todo", due: "2026-12-10" },
      { id: 3, title: "z", status: "todo", due: "2026-12-05" },
      { id: 4, title: "w", status: "done", doneOn: "2026-12-02" },
    ]);
    expect(open.map((t) => t.id)).toEqual([3, 2, 1]);
    expect(done.map((t) => t.id)).toEqual([4]);
  });
});

describe("workNotesToText", () => {
  it("3 区分を 1 つのテキストにする", () => {
    const text = workNotesToText(
      {
        policies: [{ id: 1, title: "予備校部は早く帰す", category: "koshu", body: "- 夜1コマなら1限", updatedOn: "2026-12-01" }],
        tasks: [
          { id: 1, title: "1/14 3限を決める", status: "waiting", teachers: ["福江"], due: "2026-12-10" },
          { id: 2, title: "済んだこと", status: "done", doneOn: "2026-12-02" },
        ],
        logs: [{ id: 1, date: "2026-12-03", summary: "中3直前を入れた", ref: "中3直前 火木", detail: "残り3" }],
      },
      { generatedOn: "2026-12-03" }
    );
    expect(text).toContain("# 作業メモ (Claude 用) — 2026-12-03 時点");
    expect(text).toContain("## 1. 方針・ルール (常設) — 1 件");
    expect(text).toContain("### 1. 予備校部は早く帰す [講習 / 2026-12-01 更新]");
    expect(text).toContain("- 夜1コマなら1限");
    expect(text).toContain("- [確認待ち] 1/14 3限を決める (確認待ち / 先生: 福江 / 期限: 2026-12-10)");
    expect(text).toContain("- [完了] 済んだこと (完了: 2026-12-02)");
    expect(text).toContain("- 2026-12-03 中3直前を入れた [中3直前 火木]");
    expect(text).toContain("  残り3");
  });

  it("空でも見出しは出す", () => {
    const text = workNotesToText(EMPTY_WORK_NOTES);
    expect(text).toContain("## 2. 進行中・保留 — 未完了 0 件 / 完了 0 件");
    expect(text).toContain("(なし)");
  });
});

describe("引継ぎメモとの行き来", () => {
  const standing = {
    id: 5,
    date: "2026-11-01",
    title: "【常設・作業前に読む】講習時間割の組み方の方針と先生ごとの事情",
    category: "行事・講習",
    pinned: true,
    body: "前置き\n■ 講習の方針\n- 予備校部は早く帰す\n■ 先生ごとの事情\n- 井上: 連続OK\n",
  };

  it("常設メモを見分ける", () => {
    expect(isStandingHandoverNote(standing)).toBe(true);
    expect(isStandingHandoverNote({ ...standing, pinned: false })).toBe(false);
  });

  it("見出しごとに方針に分ける (見出しの前の文はメモの見出しの下)", () => {
    const drafts = policiesFromHandoverNote(standing);
    expect(drafts.map((d) => d.title)).toEqual([
      standing.title,
      "講習の方針",
      "先生ごとの事情",
    ]);
    expect(drafts[0].body).toBe("前置き");
    expect(drafts[1]).toMatchObject({ body: "- 予備校部は早く帰す", category: "koshu" });
  });

  it("見出しが無ければ 1 件。同じ見出しの方針は飛ばす", () => {
    const one = policiesFromHandoverNote({ ...standing, body: "ただの本文" });
    expect(one).toHaveLength(1);
    expect(newPoliciesOnly([{ id: 1, title: standing.title }], one)).toEqual([]);
  });

  it("引継ぎメモの下書き (いつでも必要なこと / 毎年のこと)", () => {
    const d = handoverDraftFrom({ id: 1, title: "方針", body: "本文", category: "koshu" }, "policies", "pinned", "2026-12-03");
    expect(d).toMatchObject({ date: "2026-12-03", title: "方針", pinned: true, annual: false, category: "行事・講習" });
    const l = handoverDraftFrom({ id: 1, date: "2026-12-01", summary: "ログ", ref: "タブ" }, "logs", "annual", "2026-12-03");
    expect(l).toMatchObject({ date: "2026-12-01", title: "ログ", annual: true, pinned: false });
    expect(l.body).toContain("(関係: タブ)");
  });
});
