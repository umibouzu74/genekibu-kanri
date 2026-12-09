// @vitest-environment jsdom
// 週間ビューの「直近2週間のイベント」に休講を出す。曜日マスは日付を持たない
// ので休講バッジは立たない = ここに出さないと週間ビューのどこにも出ない。
// 部門 / 学年 / 教科の読み方はダッシュボードと同じ (makeEventHelpers)。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { WeekView } from "./WeekView";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 1, 12, 0, 0)); // 2026-12-01 (火) → 窓は 12/1〜12/15
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const MON_SLOT = {
  id: 1,
  day: "月",
  time: "19:00-20:20",
  grade: "中3",
  cls: "S",
  room: "602",
  subj: "数学",
  teacher: "堀上",
  note: "",
};

function renderWeek(props = {}) {
  return render(
    <WeekView
      teacher="堀上"
      slots={[MON_SLOT]}
      subs={[]}
      adjustments={[]}
      classSets={[]}
      biweeklyAnchors={[]}
      sessionOverrides={[]}
      holidays={[]}
      examPeriods={[]}
      displayCutoff={null}
      timetables={[]}
      {...props}
    />
  );
}

describe("WeekView の直近 2 週間の休講", () => {
  it("自分のコマに当たる休講を 🚫 付きで出す (当たるコマも添える)", () => {
    renderWeek({
      holidays: [{ id: 1, date: "2026-12-07", label: "創立記念日", scope: ["全部"] }],
    });
    expect(screen.getByText("直近2週間のイベント:")).toBeTruthy();
    const chip = screen.getByTitle(/創立記念日/);
    expect(chip.textContent).toContain("🚫 創立記念日");
    expect(chip.textContent).toContain("中3S 数学");
    expect(chip.textContent).toContain("2026-12-07");
  });

  it("部門が違う休講 (高校部だけ) は中学部のコマには当たらないので出さない", () => {
    renderWeek({
      holidays: [{ id: 1, date: "2026-12-07", label: "高校休講", scope: ["高校部"] }],
    });
    expect(screen.queryByText(/高校休講/)).toBeNull();
  });

  it("学年で絞った休講は対象学年のコマにだけ当たる", () => {
    const mid1 = { ...MON_SLOT, id: 2, grade: "中1", cls: "A", subj: "英語" };
    renderWeek({
      slots: [MON_SLOT, mid1],
      holidays: [
        { id: 1, date: "2026-12-07", label: "中1休み", scope: ["全部"], targetGrades: ["中1"] },
      ],
    });
    const chip = screen.getByTitle(/中1休み/);
    expect(chip.textContent).toContain("中1A 英語");
    expect(chip.textContent).not.toContain("中3S 数学");
  });

  it("14 日より先の休講と、自分のコマが無い曜日の休講は出さない", () => {
    renderWeek({
      holidays: [
        { id: 1, date: "2026-12-21", label: "冬休み", scope: ["全部"] },
        { id: 2, date: "2026-12-09", label: "水曜休講", scope: ["全部"] },
      ],
    });
    expect(screen.queryByText("直近2週間のイベント:")).toBeNull();
  });

  it("時間割の有効期間外・終講後の日の休講は出さない (その日に実施されないコマ)", () => {
    const ttSlot = { ...MON_SLOT, timetableId: "t1" };
    // 12/7 (月) の休講。時間割は 12/5 で終わっているので 12/7 のコマは無い
    const { unmount } = renderWeek({
      slots: [ttSlot],
      timetables: [{ id: "t1", name: "前期", startDate: "2026-04-01", endDate: "2026-12-05" }],
      holidays: [{ id: 1, date: "2026-12-07", label: "創立記念日", scope: ["全部"] }],
    });
    expect(screen.queryByText("直近2週間のイベント:")).toBeNull();
    unmount();
    // 表示期間設定 (学年グループの終了日) が 12/5 でも同じ
    renderWeek({
      displayCutoff: { groups: [{ id: "g", label: "中学部", grades: ["中3"], startDate: "2026-04-01", date: "2026-12-05" }] },
      holidays: [{ id: 1, date: "2026-12-07", label: "創立記念日", scope: ["全部"] }],
    });
    expect(screen.queryByText("直近2週間のイベント:")).toBeNull();
  });

  it("隔週コマは休講日の担当週の講師にだけ出す", () => {
    const bi = { ...MON_SLOT, id: 3, subj: "英/数", note: "隔週(河野)" };
    const anchors = [{ date: "2026-12-07", weekType: "A" }];
    // 12/7 は A 週 → 堀上の担当 → 出る
    const { unmount } = renderWeek({
      slots: [bi],
      biweeklyAnchors: anchors,
      holidays: [{ id: 1, date: "2026-12-07", label: "創立記念日", scope: ["全部"] }],
    });
    expect(screen.getByTitle(/創立記念日/)).toBeTruthy();
    unmount();
    // 12/14 は B 週 → 河野の担当 → 堀上には出さない
    renderWeek({
      slots: [bi],
      biweeklyAnchors: anchors,
      holidays: [{ id: 2, date: "2026-12-14", label: "B週の休講", scope: ["全部"] }],
    });
    expect(screen.queryByTitle(/B週の休講/)).toBeNull();
  });
});

// 基準週の切替。今日 = 2026-12-01 (火) → 今週は 11/30 (月) 〜 12/5 (土)。
// 週を送ると列の日付・隔週 A/B・お知らせの 2 週間窓 (基準日から 14 日) が
// いっしょに動く
describe("WeekView の基準週", () => {
  const range = () => screen.getByTestId("week-range").textContent;

  it("既定は今週。列の見出しに日付が付き、今日の列に「今日」が出る", () => {
    renderWeek();
    expect(range()).toContain("11/30 (月) 〜 12/5 (土)");
    expect(range()).toContain("今週");
    expect(screen.getByText("11/30")).toBeTruthy();
    expect(screen.getByText("12/5")).toBeTruthy();
    // 「今日」バッジは火曜 (12/1) の列にだけ
    const todayCol = document.querySelector(".week-col-today");
    expect(todayCol).not.toBeNull();
    expect(within(todayCol).getByText("12/1")).toBeTruthy();
    expect(within(todayCol).getByText("今日")).toBeTruthy();
  });

  it("◀ ▶ と ← → で週を送り、今週 / t で戻る", () => {
    renderWeek();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    expect(range()).toContain("12/7 (月) 〜 12/12 (土)");
    expect(range()).not.toContain("今週");
    expect(document.querySelector(".week-col-today")).toBeNull();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(range()).toContain("11/23 (月) 〜 11/28 (土)");
    fireEvent.keyDown(window, { key: "t" });
    expect(range()).toContain("11/30 (月) 〜 12/5 (土)");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(range()).toContain("12/7 (月) 〜 12/12 (土)");
    fireEvent.click(screen.getByRole("button", { name: "今週" }));
    expect(range()).toContain("11/30 (月) 〜 12/5 (土)");
  });

  it("基準日を日付入力で選べる。日曜は翌週 (月〜土の表なので)", () => {
    renderWeek();
    fireEvent.change(screen.getByLabelText("表示する週"), { target: { value: "2026-12-20" } }); // 日
    expect(range()).toContain("12/21 (月) 〜 12/26 (土)");
    fireEvent.change(screen.getByLabelText("表示する週"), { target: { value: "2026-12-16" } }); // 水
    expect(range()).toContain("12/14 (月) 〜 12/19 (土)");
  });

  it("お知らせの 2 週間窓は基準日から数える (週を送ると先の休講が入ってくる)", () => {
    renderWeek({
      holidays: [{ id: 1, date: "2026-12-21", label: "冬休み", scope: ["全部"] }],
    });
    // 今日基準 (12/1〜12/15) では 12/21 は窓の外
    expect(screen.queryByTitle(/冬休み/)).toBeNull();
    expect(screen.queryByText(/のイベント:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    // 基準日 12/8 → 窓 12/8〜12/22 に入る。見出しは「直近2週間」ではなく実際の窓
    expect(screen.getByTitle(/冬休み/)).toBeTruthy();
    expect(screen.getByText("12/8〜12/22 のイベント:")).toBeTruthy();
    fireEvent.keyDown(window, { key: "t" });
    expect(screen.queryByText(/のイベント:/)).toBeNull();
  });

  it("他のお知らせバナーの見出しも週を送ると実際の窓になる", () => {
    renderWeek({
      subs: [
        {
          id: 1,
          date: "2026-12-21",
          slotId: 1,
          originalTeacher: "堀上",
          substitute: "河野",
          status: "confirmed",
        },
      ],
    });
    expect(screen.queryByText(/代行予定/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    expect(screen.getByText("🔄 12/8〜12/22 の代行予定 (1件)")).toBeTruthy();
  });

  it("隔週コマは表示中の週の担当側にだけ出る", () => {
    const bi = { ...MON_SLOT, id: 3, subj: "英/数", note: "隔週(河野)" };
    // 12/7 = A 週 (堀上)。今週 (11/30) は B 週 = 河野の担当
    renderWeek({ slots: [bi], biweeklyAnchors: [{ date: "2026-12-07", weekType: "A" }] });
    expect(screen.queryByText(/（隔週）/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    expect(screen.getByText("英（隔週）")).toBeTruthy();
  });

  it("日曜は翌週を「今週」として扱う (t / 今週 が効き、注記を出す)", () => {
    vi.setSystemTime(new Date(2026, 11, 6, 12, 0, 0)); // 2026-12-06 (日)
    renderWeek();
    expect(range()).toContain("12/7 (月) 〜 12/12 (土)");
    expect(range()).toContain("今週");
    expect(range()).toContain("(日曜のため翌週を表示)");
    // 今日 (日曜) の列は無い
    expect(document.querySelector(".week-col-today")).toBeNull();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(range()).toContain("12/14 (月) 〜 12/19 (土)");
    expect(range()).not.toContain("今週");
    expect(range()).not.toContain("翌週");
    fireEvent.keyDown(window, { key: "t" });
    expect(range()).toContain("12/7 (月) 〜 12/12 (土)");
    expect(range()).toContain("今週");
    // 前の週 (11/30〜) は今週ではない
    fireEvent.click(screen.getByRole("button", { name: "◀ 前の週" }));
    expect(range()).toContain("11/30 (月) 〜 12/5 (土)");
    expect(range()).not.toContain("今週");
  });

  it("平日は注記を出さず、日付入力は見出し「表示する週」で読める", () => {
    renderWeek();
    expect(range()).not.toContain("翌週");
    expect(screen.getByLabelText("表示する週").type).toBe("date");
    expect(screen.getByTestId("week-range").getAttribute("aria-live")).toBe("polite");
  });

  it("どの時間割のコマを出すかは列の日付で決まる (端末ごとの選択に左右されない)", () => {
    // 12/3 (木) から後期。今週 (11/30〜) の月曜は前期、来週の月曜は後期
    const timetables = [
      { id: 1, name: "前期", type: "regular", startDate: "2026-04-01", endDate: "2026-12-02", grades: [] },
      { id: 2, name: "後期", type: "regular", startDate: "2026-12-03", endDate: null, grades: [] },
    ];
    const zenki = { ...MON_SLOT, id: 11, subj: "前期の数学", timetableId: 1 };
    const kouki = { ...MON_SLOT, id: 12, subj: "後期の理科", timetableId: 2 };
    renderWeek({ slots: [zenki, kouki], timetables });
    expect(screen.getByText("前期の数学")).toBeTruthy();
    expect(screen.queryByText("後期の理科")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    expect(screen.queryByText("前期の数学")).toBeNull();
    expect(screen.getByText("後期の理科")).toBeTruthy();
  });

  it("講師を切り替えても週は保つ (同じ週で見比べるため)", () => {
    const { rerender } = renderWeek();
    fireEvent.click(screen.getByRole("button", { name: "次の週 ▶" }));
    rerender(
      <WeekView
        teacher="河野"
        slots={[MON_SLOT]}
        subs={[]}
        adjustments={[]}
        classSets={[]}
        biweeklyAnchors={[]}
        sessionOverrides={[]}
        holidays={[]}
        examPeriods={[]}
        displayCutoff={null}
        timetables={[]}
      />
    );
    expect(range()).toContain("12/7 (月) 〜 12/12 (土)");
  });
});

// 他校舎の授業 (utils/offsiteLessons): 毎週の予定なので曜日の列に通常コマと
// 開始時刻順で並べる。この週だけ無い日 (休み・塾の休講日) は取消線で残す
describe("WeekView の他校舎の授業", () => {
  // 表示中の週は 2026-11-30 (月) 〜 12-05 (土)
  const OFFSITE = [
    { id: 4, teacher: "堀上", place: "大手前丸亀", days: ["月", "水"], time: "13:30", startDate: "2026-10-14", skipDates: ["2026-12-02"] },
    { id: 5, teacher: "石原", place: "村上高松", days: ["月"], time: "14:50-15:40", startDate: "2026-10-01" },
  ];

  it("自分の予定だけを列に出し、通常コマより前 (開始時刻順) に並べる", () => {
    const onOpenOffsite = vi.fn();
    const { container } = renderWeek({ offsiteLessons: OFFSITE, onOpenOffsite });
    const cards = [...container.querySelectorAll("[title^='[他校舎の授業]']")];
    expect(cards).toHaveLength(2); // 月 (11/30) と 水 (12/2、休み)
    const mon = cards[0];
    expect(mon.textContent).toContain("大手前丸亀");
    expect(mon.textContent).toContain("13:30〜 (終了未定)");
    // 月曜の列で他校舎 (13:30) が 19:00 の数学より先
    const monCol = mon.parentElement;
    expect(monCol.textContent.indexOf("大手前丸亀")).toBeLessThan(monCol.textContent.indexOf("数学"));
    expect(container.textContent).not.toContain("村上高松");
    fireEvent.click(mon);
    expect(onOpenOffsite).toHaveBeenCalledWith({ id: 4 });
  });

  it("休みにした日は取消線で残し、理由を書く", () => {
    const { container } = renderWeek({ offsiteLessons: OFFSITE });
    const wed = [...container.querySelectorAll("[title^='[他校舎の授業]']")][1];
    expect(wed.textContent).toContain("この日は休み");
  });
});

// 合同の本体に代行がある日 (2026-12-09)。吸収された側の講師の週間には本体の
// 「その日に教える人」(代行者) を出す。
describe("WeekView 合同の本体の代行", () => {
  const HOST = { ...MON_SLOT, id: 583, day: "金", time: "19:50-20:40", cls: "A", teacher: "川井" };
  const ABS = { ...HOST, id: 582, cls: "S", teacher: "堀上" };

  it("本体の講師欄ではなく代行者の名前を出す", () => {
    renderWeek({
      slots: [HOST, ABS],
      adjustments: [{ id: 1, date: "2026-12-11", type: "combine", slotId: 583, combineSlotIds: [582] }],
      subs: [{ id: 1, date: "2026-12-11", slotId: 583, originalTeacher: "川井", substitute: "福江", status: "confirmed" }],
    });
    expect(screen.getAllByText(/\(福江\)/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\(川井\)/)).toBeNull();
    expect(screen.getByTitle(/合同で吸収/).getAttribute("title")).toBe(
      "2026-12-11 合同で吸収\n→ 中3A 数学 (福江)"
    );
  });
});
