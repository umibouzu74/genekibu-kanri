// @vitest-environment jsdom
// 講師別の 1 日タイムライン + 操作欄 (閲覧・印刷専用の汎用部品)。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TeacherDayBoard } from "./TeacherDayBoard";

const SUBJECTS = [
  { id: 1, name: "英語", aliases: ["英"] },
  { id: 4, name: "数学", aliases: ["数"] },
];
let seq = 0;
const lesson = (date, teacher, time, o = {}) => ({
  key: `k${++seq}`,
  date,
  teacher,
  time,
  source: "koshu",
  grade: "中3",
  cls: "3S",
  subj: "英語",
  room: "501",
  place: "本校",
  notes: [],
  ...o,
});
const DATA = [
  lesson("2026-12-25", "堀上", "09:00-09:50"),
  lesson("2026-12-25", "堀上", "10:00-10:50", { subj: "数学", cls: "3A" }),
  lesson("2026-12-25", "石原", "09:20-10:50", { source: "senior", grade: "高1", cls: "", subj: "英語 総合", place: "亀井町" }),
  lesson("2026-12-25", "石原", "11:00-11:50"),
  lesson("2026-12-26", "片岡", "09:00-09:50", { subj: "数学" }),
  lesson("2026-12-28", "片岡", "09:00-09:50", { subj: "数学", draft: true }),
  // 本体の通常授業・追加授業 (講習のコマと見分けるため薄い灰色の帯)
  lesson("2026-12-26", "片岡", "19:50-20:40", { source: "regular", grade: "中2", cls: "AB", subj: "数学", room: "401" }),
  lesson("2026-12-26", "片岡", "17:00-17:50", { source: "extra", grade: "中2", cls: "", subj: "数学", room: "401" }),
];
const lessonsForRange = (start, end) => {
  const m = new Map();
  for (const l of DATA) {
    if (l.date < start || l.date > end) continue;
    if (!m.has(l.date)) m.set(l.date, []);
    m.get(l.date).push(l);
  }
  return m;
};

const setup = (props = {}) =>
  render(
    <TeacherDayBoard
      lessonsForRange={lessonsForRange}
      title="2026 冬期講習"
      todayStr="2026-11-30"
      courseDates={["2026-12-25", "2026-12-26", "2026-12-28"]}
      subjects={SUBJECTS}
      rosterNames={["堀上", "石原", "片岡", "河野"]}
      subjectsOf={(n) => ({ 堀上: ["英語", "数学"], 石原: ["英語"], 片岡: ["数学"] })[n] || []}
      storageKey="test.teacher_day"
      {...props}
    />
  );
const rowsOf = (subject) =>
  [...document.querySelectorAll(`.tdl-main .tdl-group[data-subject="${subject}"] .tdl-row[data-teacher]`)].map(
    (r) => r.dataset.teacher
  );

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("TeacherDayBoard", () => {
  it("今日以降で最初の講習の日を開き、教科ごとに講師の行と帯を出す", () => {
    setup();
    expect(screen.getByLabelText("表示する日")).toHaveValue("2026-12-25");
    expect(screen.getByRole("heading", { name: /2026年12月25日\(金\) 講師別タイムライン/ })).toBeInTheDocument();
    expect(rowsOf("英語")).toEqual(["石原", "堀上"]);
    expect(rowsOf("数学")).toEqual(["堀上"]);
    // 帯の文字は学年・クラス。全文 (時刻・教科・教室・場所) は title
    const bar = document.querySelector('.tdl-group[data-subject="英語"] .tdl-row[data-teacher="堀上"] .tdl-bar');
    expect(bar).toHaveTextContent("3S");
    expect(bar.title).toContain("09:00-09:50 中3 3S 英語");
    expect(bar.title).toContain("教室 501");
    // 数学の行では英語のコマは薄い (他教科) + 教科の 1 文字
    const dim = document.querySelector('.tdl-group[data-subject="数学"] .tdl-row[data-teacher="堀上"] .tdl-bar--dim');
    expect(dim).toHaveTextContent("英");
    expect(dim.title).toContain("他教科のコマ");
  });

  it("亀井町の印と、亀井町 → 本校の間が短い移動 (NG) を帯の間と下の注意に出す", () => {
    setup();
    const row = document.querySelector('.tdl-group[data-subject="英語"] .tdl-row[data-teacher="石原"]');
    expect(within(row).getByText("亀")).toBeInTheDocument();
    const link = row.querySelector(".tdl-link");
    expect(link.dataset.travel).toBe("ng");
    expect(link).toHaveTextContent("移動10分");
    expect(screen.getByText(/注意 \(1 件\)/)).toBeInTheDocument();
    expect(screen.getByText(/亀井町 → 本校 の移動/, { selector: ".tdl-notices span" })).toBeInTheDocument();
  });

  it("前後の日へ移る・日付を選ぶ。見ている日は sessionStorage に覚える", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "次の日" }));
    expect(screen.getByLabelText("表示する日")).toHaveValue("2026-12-26");
    expect(rowsOf("数学")).toEqual(["片岡"]);
    fireEvent.click(screen.getByRole("button", { name: "次の日" }));
    expect(screen.getByText("この日のコマはありません。")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("講習の日から選ぶ"), { target: { value: "2026-12-28" } });
    expect(rowsOf("数学")).toEqual(["片岡"]);
    // 作成中の講習のコマには「作」の印
    expect(document.querySelector(".tdl-main .tdl-bar--draft")).toHaveTextContent("作");
    expect(JSON.parse(sessionStorage.getItem("test.teacher_day")).date).toBe("2026-12-28");
    cleanup();
    setup();
    expect(screen.getByLabelText("表示する日")).toHaveValue("2026-12-28");
  });

  it("本体の通常授業・追加授業は薄い灰色の帯 + 「通」「追」の札 (講習のコマと見分ける)", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "次の日" }));
    const row = document.querySelector('.tdl-main .tdl-group[data-subject="数学"] .tdl-row[data-teacher="片岡"]');
    const bars = [...row.querySelectorAll(".tdl-bar")];
    const bySource = (src) => bars.filter((b) => b.dataset.source === src);
    expect(bySource("koshu")).toHaveLength(1);
    expect(bySource("koshu")[0].classList.contains("tdl-bar--regular")).toBe(false);
    expect(bySource("regular")[0].classList.contains("tdl-bar--regular")).toBe(true);
    expect(bySource("regular")[0]).toHaveTextContent("通");
    expect(bySource("extra")[0].classList.contains("tdl-bar--regular")).toBe(true);
    expect(bySource("extra")[0]).toHaveTextContent("追");
    expect(screen.getByLabelText("凡例")).toHaveTextContent("通常授業");
  });

  it("全員表示でコマの無い講師も担当教科のところに出す", () => {
    setup();
    expect(rowsOf("数学")).toEqual(["堀上"]);
    fireEvent.click(screen.getByLabelText("全員表示"));
    expect(rowsOf("数学")).toEqual(["片岡", "堀上"]);
    expect(rowsOf("その他")).toEqual(["河野"]);
  });

  it("紙に収まるかの目安を出す。紙の大きさ・教科ごとに改ページを選べる", () => {
    setup();
    expect(screen.getByRole("status")).toHaveTextContent("3 行。A4 横 1 枚に収まります");
    fireEvent.click(screen.getByRole("button", { name: "B4・A3" }));
    expect(screen.getByRole("status")).toHaveTextContent("B4・A3 横 1 枚に収まります");
    fireEvent.click(screen.getByLabelText("教科ごとに改ページ"));
    expect(screen.getByRole("status")).toHaveTextContent("教科ごとに 2 枚");
    expect(document.querySelector(".tdl-main .tdl-day")).toHaveClass("tdl-day--split");
    // 2 つ目の教科に、紙面用の見出しと時間軸の繰り返しがある
    expect(document.querySelectorAll(".tdl-main .tdl-rehead")).toHaveLength(1);
  });

  it("印刷は window.print()。期間でまとめては日ごとの紙面を印刷専用の欄に並べてから刷る (コマのある日だけ)", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const onNotify = vi.fn();
    setup({ onNotify });
    fireEvent.click(screen.getByRole("button", { name: /^🖨 印刷/ }));
    expect(print).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /期間でまとめて/ }));
    const panel = screen.getByRole("group", { name: "期間でまとめて印刷" });
    // 既定の期間は講習の最初の日〜最後の日
    expect(within(panel).getByLabelText("開始日")).toHaveValue("2026-12-25");
    expect(within(panel).getByLabelText("終了日")).toHaveValue("2026-12-28");
    await act(async () => {
      fireEvent.click(within(panel).getByRole("button", { name: /この期間を印刷/ }));
    });
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    // 12/27 (コマなし) は飛ばす
    expect([...document.querySelectorAll(".tdl-batch .tdl-day")].map((d) => d.dataset.date)).toEqual([
      "2026-12-25",
      "2026-12-26",
      "2026-12-28",
    ]);
    expect(document.querySelector(".tdl-board")).toHaveClass("tdl-board--batching");
    expect(onNotify).toHaveBeenCalledWith(expect.stringContaining("3 日分"), "success");
    // 印刷が終わると印刷専用の欄を片付ける
    act(() => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(document.querySelector(".tdl-batch")).toBeNull();
  });

  it("期間が逆・コマの無い期間は刷らずに知らせる", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const onNotify = vi.fn();
    setup({ onNotify });
    fireEvent.click(screen.getByRole("button", { name: /期間でまとめて/ }));
    const panel = screen.getByRole("group", { name: "期間でまとめて印刷" });
    fireEvent.change(within(panel).getByLabelText("終了日"), { target: { value: "2026-12-20" } });
    expect(within(panel).getByText("終了日が開始日より前です")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /この期間を印刷/ })).toBeDisabled();
    fireEvent.change(within(panel).getByLabelText("開始日"), { target: { value: "2026-12-10" } });
    await act(async () => {
      fireEvent.click(within(panel).getByRole("button", { name: /この期間を印刷/ }));
    });
    expect(onNotify).toHaveBeenCalledWith("この期間にコマのある日がありません", "warning");
    expect(print).not.toHaveBeenCalled();
  });
});
