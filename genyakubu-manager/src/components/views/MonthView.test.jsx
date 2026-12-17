// @vitest-environment jsdom
// 月次カレンダーの講習コマ反映 (講習時間割作成からの読み取り専用表示) を固定する。
// 変換ロジック自体は utils/builderLessons.test.js が担うので、ここでは
// 「本人の分だけ載る」「カットオフ日の未確定より講習カードが優先」を見る。
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonthView } from "./MonthView";

afterEach(cleanup);

const KOSHU_LESSON = {
  kind: "koshu",
  key: "1:1:1:堀上:英語",
  date: "2026-07-24",
  dateLabel: "7/24(金)",
  time: "13:00-13:45",
  periodLabel: "1限",
  teacher: "堀上",
  subj: "英語",
  countText: "②",
  grade: "中3",
  cls: "３S/３A",
  tabName: "中3",
  projectName: "2026夏期",
};

const EXTERNAL_LESSON = {
  kind: "external",
  key: "ext:10",
  date: "2026-07-24",
  dateLabel: "7/24(金)",
  time: "09:00-10:30",
  periodLabel: "",
  teacher: "堀上",
  subj: "予備校",
  grade: "",
  cls: "",
  tabName: "",
  projectName: "2026夏期",
};

const baseProps = {
  teacher: "堀上",
  slots: [],
  holidays: [],
  subs: [],
  adjustments: [],
  year: 2026,
  month: 7,
  isAdmin: false,
  timetables: [],
  displayCutoff: null,
  examPeriods: [],
  examPrepSchedules: [],
  specialEvents: [],
  extraLessons: [],
  classSets: [],
  biweeklyAnchors: [],
  sessionOverrides: [],
};

describe("MonthView 講習コマ", () => {
  it("担当講師のセルに「講」バッジ付きカードを表示する (回数連番の丸数字付き)", () => {
    render(<MonthView {...baseProps} koshuLessons={[KOSHU_LESSON]} />);
    expect(screen.getByText("講")).toBeInTheDocument();
    expect(screen.getByText("３S/３A")).toBeInTheDocument();
    expect(screen.getByText("13:00")).toBeInTheDocument();
    // 科目名の直後に「そのクラスで何回目か」(builder / 配布用 Excel と同じ番号)
    expect(screen.getByText(/英語②/)).toBeInTheDocument();
  });

  it("クラスに教室があればカードに「@401」を添え、title にも教室を出す", () => {
    render(<MonthView {...baseProps} koshuLessons={[{ ...KOSHU_LESSON, room: "401/403" }]} />);
    expect(screen.getByText("@401/403")).toBeInTheDocument();
    expect(screen.getByText("@401/403").closest(".month-print-card").getAttribute("title")).toContain("教室 401/403");
  });

  it("講習期間の外部授業 (予備校・高校等) は「外」バッジで表示する", () => {
    render(
      <MonthView
        {...baseProps}
        koshuLessons={[KOSHU_LESSON, EXTERNAL_LESSON]}
      />
    );
    expect(screen.getByText("外")).toBeInTheDocument();
    expect(screen.getByText("09:00")).toBeInTheDocument();
    expect(screen.getByText(/予備校/)).toBeInTheDocument();
    // 講習コマ本体も同じセルに共存する
    expect(screen.getByText("講")).toBeInTheDocument();
  });

  it("仮確定の講習は「仮」の印を出し、title にも書く (2026-10-27)", () => {
    render(<MonthView {...baseProps} koshuLessons={[{ ...KOSHU_LESSON, tentative: true }]} />);
    const mark = screen.getByText("仮");
    expect(mark.closest(".month-print-card").getAttribute("title")).toContain("仮確定");
  });

  it("確定の講習には「仮」を出さない", () => {
    render(<MonthView {...baseProps} koshuLessons={[{ ...KOSHU_LESSON, tentative: false }]} />);
    expect(screen.queryByText("仮")).not.toBeInTheDocument();
  });

  it("他講師の講習コマは表示しない", () => {
    render(
      <MonthView
        {...baseProps}
        koshuLessons={[{ ...KOSHU_LESSON, teacher: "半田" }]}
      />
    );
    expect(screen.queryByText("講")).not.toBeInTheDocument();
  });

  it("カットオフ超過日でも講習コマは表示し、その日は「未確定」を出さない", () => {
    // 全学年グループの表示終了が 6/30 → 7 月の全セルがカットオフ超過
    const displayCutoff = {
      groups: [{ label: "全", grades: [], startDate: null, date: "2026-06-30" }],
    };
    render(
      <MonthView
        {...baseProps}
        displayCutoff={displayCutoff}
        koshuLessons={[KOSHU_LESSON]}
      />
    );
    expect(screen.getByText("講")).toBeInTheDocument();
    expect(screen.getByText(/英語/)).toBeInTheDocument();
    // 2026-07 は 31 日。講習コマのある 7/24 だけ「未確定」を出さない
    expect(screen.getAllByText("未確定")).toHaveLength(30);
  });
});

// 2026-12-07 は月曜、2026-12-04 は金曜。
describe("MonthView 振替で入るコマ", () => {
  const SLOT = {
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
  const RESCHEDULE = {
    id: 9,
    date: "2026-12-07",
    type: "reschedule",
    slotId: 1,
    targetDate: "2026-12-04",
  };
  const decProps = { ...baseProps, year: 2026, month: 12, slots: [SLOT] };

  it("振替先が全日休講でも「振」カードを消さない", () => {
    const { rerender } = render(
      <MonthView {...decProps} adjustments={[RESCHEDULE]} />
    );
    // 振替元 (12/7 の「振」バッジ) と振替先 (12/4 の振替カード) で 2 枚
    expect(screen.getAllByText("振")).toHaveLength(2);

    // 振替先を全日休講にしても枚数は変わらない (休講の巻き添えで消さない)
    rerender(
      <MonthView
        {...decProps}
        adjustments={[RESCHEDULE]}
        holidays={[
          { id: 1, date: "2026-12-04", label: "創立記念日", scope: ["全部"] },
        ]}
      />
    );
    expect(screen.getAllByText("振")).toHaveLength(2);
  });

  // 振替先の担当を `adj.targetTeacher || slot.teacher` の完全一致で見ていた
  // ため、複数担当のコマ・隔週のパートナーの週は振替先のカードが丸ごと
  // 消えていた (2026-10-03)。振替元の 12/7 と振替先の 12/4 で 2 枚出る
  it("複数担当のコマの振替は、担当の 1 人から見ても振替先にカードを出す", () => {
    render(
      <MonthView
        {...decProps}
        slots={[{ ...SLOT, teacher: "堀上·河野" }]}
        adjustments={[RESCHEDULE]}
      />
    );
    expect(screen.getAllByText("振")).toHaveLength(2);
  });

  it("隔週コマの B 週の振替は、パートナーの月間の振替先に出す", () => {
    // 11/30 (月) を A 週の起点にすると 12/7 は B 週 = パートナー (堀上) の週
    render(
      <MonthView
        {...decProps}
        slots={[{ ...SLOT, teacher: "河野", note: "隔週(堀上)" }]}
        biweeklyAnchors={[{ date: "2026-11-30" }]}
        adjustments={[RESCHEDULE]}
      />
    );
    expect(screen.getAllByText("振")).toHaveLength(2);
  });

  it("その日のコマが全部よそへ行ったら日付の横に「振替で休み」を出す", () => {
    render(<MonthView {...decProps} adjustments={[RESCHEDULE]} />);
    // 12/7 (月) だけが空になる。他の月曜は通常どおりなので 1 日分だけ
    expect(screen.getAllByText("↻ 振替で休み")).toHaveLength(1);
    // カードには行き先を出す (取消線だけだとどこへ行ったか分からない)
    expect(screen.getByText("→12/4")).toBeInTheDocument();
  });

  // 振替ピッカーは「振替先の担当」に元担当を既定で書き込んでいた。担当が
  // 自分のままの振替まで「手を離れていない」と読むと、休みの表示が丸ごと
  // 消える (2026-08-21 の再発防止)。
  it("振替先の担当が元担当のままでも「振替で休み」を出す", () => {
    render(
      <MonthView
        {...decProps}
        adjustments={[{ ...RESCHEDULE, targetTeacher: "堀上" }]}
      />
    );
    expect(screen.getAllByText("↻ 振替で休み")).toHaveLength(1);
    // 担当は変わっていないので行き先に名前は出さない
    expect(screen.getByText("→12/4")).toBeInTheDocument();
  });

  it("同じ日に残るコマがあれば「振替で休み」とは言わない", () => {
    const stays = { ...SLOT, id: 2, time: "17:30-18:50", subj: "英語" };
    render(
      <MonthView
        {...decProps}
        slots={[SLOT, stays]}
        adjustments={[RESCHEDULE]}
      />
    );
    expect(screen.queryByText("↻ 振替で休み")).not.toBeInTheDocument();
  });

  it("代行に出したコマは取消線 + 代行者名を出し、全部なら「代行で休み」", () => {
    render(
      <MonthView
        {...decProps}
        subs={[
          {
            id: 5,
            date: "2026-12-07",
            slotId: 1,
            originalTeacher: "堀上",
            substitute: "河野",
            status: "confirmed",
          },
        ]}
      />
    );
    // 誰に渡したかをカードに出す (これまでは tooltip だけだった)
    expect(screen.getByText("→ 河野")).toBeInTheDocument();
    expect(screen.getAllByText("代 代行で休み")).toHaveLength(1);
  });

  it("代行と振替が混ざった日は「担当なし」とまとめる", () => {
    const stays = { ...SLOT, id: 2, time: "17:30-18:50", subj: "英語" };
    render(
      <MonthView
        {...decProps}
        slots={[SLOT, stays]}
        adjustments={[RESCHEDULE]}
        subs={[
          {
            id: 5,
            date: "2026-12-07",
            slotId: 2,
            originalTeacher: "堀上",
            substitute: "河野",
            status: "confirmed",
          },
        ]}
      />
    );
    expect(screen.getAllByText("この日は担当なし")).toHaveLength(1);
  });

  it("他人のコマを代行する日は誰の代わりかを出す (休みにはしない)", () => {
    const other = { ...SLOT, id: 3, teacher: "河野" };
    render(
      <MonthView
        {...decProps}
        slots={[other]}
        subs={[
          {
            id: 6,
            date: "2026-12-07",
            slotId: 3,
            originalTeacher: "河野",
            substitute: "堀上",
            status: "confirmed",
          },
        ]}
      />
    );
    expect(screen.getByText("(河野 の代行)")).toBeInTheDocument();
    expect(screen.queryByText(/休み|担当なし/)).not.toBeInTheDocument();
  });

  it("担当が違う振替は表示しない", () => {
    render(
      <MonthView
        {...decProps}
        slots={[{ ...SLOT, teacher: "河野" }]}
        adjustments={[RESCHEDULE]}
      />
    );
    expect(screen.queryByText("振")).not.toBeInTheDocument();
  });
});

// 2026-12-07 は月曜。
describe("MonthView 欠勤 (代行未定) とカードの並び", () => {
  const SLOT = {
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
  const decProps = { ...baseProps, year: 2026, month: 12, slots: [SLOT] };

  it("代行者が未定の欠勤も「代行未定」として出す", () => {
    render(
      <MonthView
        {...decProps}
        subs={[
          {
            id: 5,
            date: "2026-12-07",
            slotId: 1,
            originalTeacher: "堀上",
            substitute: "",
            status: "requested",
          },
        ]}
      />
    );
    expect(screen.getByText("代行未定")).toBeInTheDocument();
    // 「代行で休み」だと代行者が見つかったように読めるので出し分ける
    expect(screen.getAllByText("欠 欠勤")).toHaveLength(1);
    expect(screen.queryByText("代 代行で休み")).not.toBeInTheDocument();
  });

  it("特訓シフトのカードも時系列の中に並ぶ", () => {
    render(
      <MonthView
        {...decProps}
        examPeriods={[
          {
            id: 1,
            name: "2学期期末",
            startDate: "2026-12-07",
            endDate: "2026-12-11",
            targetGrades: [],
            // 授業は続く扱い (高校テスト等)。通常コマと特訓の並びを見たい。
            stopsClasses: false,
          },
        ]}
        examPrepSchedules={[
          {
            examPeriodId: 1,
            days: [
              {
                date: "2026-12-07",
                periods: [
                  { no: 1, start: "14:00", end: "15:00" },
                  { no: 2, start: "15:10", end: "16:10" },
                ],
                assignments: { 堀上: [1, 2] },
              },
            ],
          },
        ]}
      />
    );
    expect(screen.getByText("特訓")).toBeTruthy();
    // 14:00 開始なので 19:00 の通常コマより前
    const cells = [...document.querySelectorAll(".month-print-cell")];
    const dec7 = cells.find((c) => c.textContent.startsWith("7"));
    const times = [...dec7.querySelectorAll(".month-print-card b")].map(
      (b) => b.textContent
    );
    expect(times).toEqual(["14:00", "19:00"]);
  });

  it("1 日のカードは種類をまたいで開始時刻順に並べる", () => {
    const other = { ...SLOT, id: 3, teacher: "河野", time: "17:30-18:50" };
    const { container } = render(
      <MonthView
        {...decProps}
        slots={[SLOT, other]}
        extraLessons={[
          {
            id: 7,
            date: "2026-12-07",
            time: "21:00-21:45",
            grade: "中3",
            cls: "S",
            subj: "確認テスト",
            teacher: "堀上",
          },
        ]}
        subs={[
          {
            id: 6,
            date: "2026-12-07",
            slotId: 3,
            originalTeacher: "河野",
            substitute: "堀上",
            status: "confirmed",
          },
        ]}
      />
    );
    // 12/7 のセルに 3 枚 (代行 17:30 / 通常 19:00 / 追加授業 21:00)。
    // 種類ごとに固めると 17:30 の代行が最後に来てしまう。
    const cells = [...container.querySelectorAll(".month-print-cell")];
    const dec7 = cells.find((c) => c.textContent.startsWith("7"));
    const times = [...dec7.querySelectorAll(".month-print-card b")].map(
      (b) => b.textContent
    );
    expect(times).toEqual(["17:30", "19:00", "21:00"]);
  });
});

// 1 コマを 3 人で担当するコマ (プレップ)。同じ (日付, コマ) に複数の
// 代行レコードが立つので、自分のぶんだけを見ないと他人の欠勤が自分の
// カレンダーに出る / 自分の欠勤が消える (2026-08-21)。
describe("MonthView 多担任コマの代行", () => {
  const PREP = {
    id: 5,
    day: "月",
    time: "18:30-20:00",
    grade: "中1-3",
    cls: "-",
    room: "亀73",
    subj: "英語·数学·理科",
    teacher: "香川·福江·堀上",
    note: "",
  };
  const decProps = { ...baseProps, year: 2026, month: 12, slots: [PREP] };
  const KAGAWA_ABSENT = {
    id: 1,
    date: "2026-12-07",
    slotId: 5,
    originalTeacher: "香川",
    substitute: "",
    status: "requested",
  };

  it("他の講師の欠勤を自分のカレンダーに出さない", () => {
    render(<MonthView {...decProps} subs={[KAGAWA_ABSENT]} />);
    // 堀上のカレンダー: 香川が休むだけなので堀上は通常どおり担当
    expect(screen.queryByText(/代行未定/)).toBeNull();
    expect(screen.queryByText(/休み|担当なし/)).toBeNull();
  });

  it("同じコマに 2 件あっても自分のぶんを拾う", () => {
    render(
      <MonthView
        {...decProps}
        subs={[
          KAGAWA_ABSENT,
          {
            id: 2,
            date: "2026-12-07",
            slotId: 5,
            originalTeacher: "堀上",
            substitute: "杉原",
            status: "confirmed",
          },
        ]}
      />
    );
    // 堀上のぶん (→ 杉原) が出る。香川のぶんに引きずられない
    expect(screen.getByText("→ 杉原")).toBeTruthy();
    expect(screen.getAllByText("代 代行で休み")).toHaveLength(1);
  });
});

// 日付の数字から「その日」へ跳ぶ (ダッシュボード / 欠勤組み換え)。
// どちらも任意の prop で、渡さなければ数字は素の文字のまま。
describe("MonthView 日付から跳ぶ", () => {
  const decProps = { ...baseProps, year: 2026, month: 12 };

  it("onSelectDate があれば日付の数字がボタンになり、その日付を渡す。凡例も出る", () => {
    const onSelectDate = vi.fn();
    render(<MonthView {...decProps} onSelectDate={onSelectDate} />);
    fireEvent.click(screen.getByRole("button", { name: "2026-12-07 (月) をダッシュボードで見る" }));
    expect(onSelectDate).toHaveBeenCalledWith("2026-12-07");
    expect(screen.getByTestId("day-number-legend").textContent).toBe(
      "日付クリック = その日のダッシュボード"
    );
  });

  it("管理者で onJumpToAbsenceFlow があれば 🚑 が出る (紙面には出さない)。凡例に 🚑 が加わる", () => {
    const onJumpToAbsenceFlow = vi.fn();
    render(
      <MonthView
        {...decProps}
        isAdmin
        onSelectDate={vi.fn()}
        onJumpToAbsenceFlow={onJumpToAbsenceFlow}
      />
    );
    const btn = screen.getByRole("button", { name: "2026-12-07 (月) の欠勤組み換えを開く" });
    expect(btn.getAttribute("title")).toBe("2026-12-07 (月) の欠勤組み換えを開く");
    expect(btn.className).toContain("no-print");
    fireEvent.click(btn);
    expect(onJumpToAbsenceFlow).toHaveBeenCalledWith("2026-12-07");
    expect(screen.getByTestId("day-number-legend").textContent).toBe(
      "日付クリック = その日のダッシュボード / 🚑 = 欠勤組み換え"
    );
  });

  it("閲覧者には 🚑 を出さない (凡例にも出ない)", () => {
    render(<MonthView {...decProps} isAdmin={false} onJumpToAbsenceFlow={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /の欠勤組み換えを開く$/ })).toBeNull();
    expect(screen.queryByTestId("day-number-legend")).toBeNull();
  });

  it("どちらも渡さなければ日付はボタンにならない (凡例も無し)", () => {
    render(<MonthView {...decProps} />);
    expect(screen.queryByRole("button", { name: /をダッシュボードで見る$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /の欠勤組み換えを開く$/ })).toBeNull();
    expect(screen.queryByTestId("day-number-legend")).toBeNull();
  });
});

describe("MonthView 日曜列と過ぎた日", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const gridColumns = (container) =>
    container.querySelector(".month-print-grid").style.gridTemplateColumns;

  it("日曜に何も載らない月は日曜列を細くする (紙面も同じ列幅)", () => {
    const { container } = render(<MonthView {...baseProps} />);
    expect(gridColumns(container)).toBe("minmax(40px,0.4fr) repeat(6,minmax(0,1fr))");
  });

  it("日曜にこの講師の予定 (講習コマ) があれば 7 列均等のまま", () => {
    // 2026-07-26 は日曜
    const { container } = render(
      <MonthView
        {...baseProps}
        koshuLessons={[{ ...KOSHU_LESSON, date: "2026-07-26", dateLabel: "7/26(日)" }]}
      />
    );
    expect(gridColumns(container)).toBe("repeat(7,minmax(0,1fr))");
  });

  it("日曜が全日休講なだけなら細いまま (休講名は細い列で折り返す)", () => {
    const { container } = render(
      <MonthView
        {...baseProps}
        holidays={[{ date: "2026-07-19", label: "テスト休講", scope: ["全部"] }]}
      />
    );
    expect(gridColumns(container)).toBe("minmax(40px,0.4fr) repeat(6,minmax(0,1fr))");
  });

  it("今日より前の日だけ .month-past (画面で薄く出す印) が付く", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 6, 15, 10, 0, 0));
    const { container } = render(<MonthView {...baseProps} />);
    const cells = [...container.querySelectorAll(".month-print-cell")];
    expect(cells).toHaveLength(31);
    // 7/1〜7/14 が過去、7/15 (今日) 以降は通常
    expect(cells.slice(0, 14).every((c) => c.classList.contains("month-past"))).toBe(true);
    expect(cells.slice(14).some((c) => c.classList.contains("month-past"))).toBe(false);
  });
});

// 他校舎の授業 (utils/offsiteLessons)。講師の予定として日付ごとのカードに
// 出し、塾の休講日 (全体) は既定で他校舎も休み。カレンダーの上に一覧と登録の
// 導線を出す。
describe("MonthView 他校舎の授業", () => {
  const OFFSITE = [
    { id: 3, teacher: "堀上", place: "村上高松", days: ["火", "木"], time: "14:50-15:40", startDate: "2026-10-01", endDate: "2026-10-13" },
    { id: 4, teacher: "堀上", place: "大手前丸亀", days: ["月", "水"], time: "13:30", startDate: "2026-10-14" },
    // 他人の予定は出さない
    { id: 5, teacher: "石原", place: "村上高松", days: ["火", "木"], time: "14:50-15:40", startDate: "2026-10-01" },
  ];
  const MON_SLOT = {
    id: 1, day: "月", time: "19:00-20:20", grade: "中3", cls: "S", room: "602", subj: "数学", teacher: "堀上", note: "",
  };
  const octProps = { ...baseProps, year: 2026, month: 10, slots: [MON_SLOT], offsiteLessons: OFFSITE };
  const cellOf = (container, d) =>
    [...container.querySelectorAll(".month-print-cell")].find((c) =>
      c.textContent.startsWith(String(d))
    );
  const cardTimes = (cell) => [...cell.querySelectorAll(".month-print-card b")].map((b) => b.textContent);

  afterEach(() => vi.useRealTimers());

  it("行く日にだけ「他」カードを出し、通常コマと開始時刻順に並べる", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 2, 12));
    const { container } = render(
      <MonthView
        {...octProps}
        holidays={[{ id: 1, date: "2026-10-08", label: "臨時休講", scope: ["全部"], targetGrades: [], subjKeywords: [] }]}
      />
    );
    // 10/6 (火): 村上高松 14:50
    expect(cardTimes(cellOf(container, 6))).toEqual(["14:50"]);
    // 10/8 (木) は塾の全体休講日なので他校舎も休み
    expect(cardTimes(cellOf(container, 8))).toEqual([]);
    // 10/15 (木) は村上高松の終了後
    expect(cardTimes(cellOf(container, 15))).toEqual([]);
    // 10/19 (月): 大手前丸亀 13:30〜 (終了未定) → 19:00 の通常コマ
    const oct19 = cellOf(container, 19);
    expect(cardTimes(oct19)).toEqual(["13:30〜", "19:00"]);
    expect(oct19.textContent).toContain("大手前丸亀");
    // 村上高松 10/1・10/6・10/13 (10/8 は休講) + 大手前丸亀 10/14〜10/28 の月水 5 日
    expect(screen.getAllByText("他").length).toBe(3 + 5);
  });

  it("カレンダーの上にこの講師の予定を並べ、押すとその 1 件を開く。管理者には登録の導線", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 2, 12));
    const onOpenOffsite = vi.fn();
    render(<MonthView {...octProps} isAdmin onOpenOffsite={onOpenOffsite} />);
    const row = screen.getByLabelText("堀上 の他校舎の授業");
    expect(row.textContent).toContain("村上高松 火・木 14:50-15:40");
    expect(row.textContent).toContain("大手前丸亀 月・水 13:30〜 (終了未定)");
    expect(row.textContent).not.toContain("石原");
    fireEvent.click(screen.getByRole("button", { name: /大手前丸亀 月・水/ }));
    expect(onOpenOffsite).toHaveBeenLastCalledWith({ id: 4 });
    fireEvent.click(screen.getByRole("button", { name: "＋ 他校舎の授業を登録" }));
    expect(onOpenOffsite).toHaveBeenLastCalledWith({ teacher: "堀上" });
    // カードからも開ける
    fireEvent.click(screen.getAllByTitle(/\[他校舎の授業\] 村上高松/)[0]);
    expect(onOpenOffsite).toHaveBeenLastCalledWith({ id: 3 });
  });

  it("閲覧者で予定が無ければ一覧の行は出さない", () => {
    render(<MonthView {...octProps} offsiteLessons={[]} />);
    expect(screen.queryByLabelText("堀上 の他校舎の授業")).toBeNull();
  });

  it("特訓が残る日は「代行で休み」にしない (特訓も塾に来る仕事)", () => {
    const { container } = render(
      <MonthView
        {...baseProps}
        year={2026}
        month={12}
        slots={[MON_SLOT]}
        subs={[{ id: 1, date: "2026-12-07", slotId: 1, originalTeacher: "堀上", substitute: "河野", status: "confirmed" }]}
        examPeriods={[{ id: 1, name: "期末", startDate: "2026-12-07", endDate: "2026-12-11", targetGrades: [], stopsClasses: false }]}
        examPrepSchedules={[
          {
            examPeriodId: 1,
            days: [{ date: "2026-12-07", periods: [{ no: 1, start: "14:00", end: "15:00" }], assignments: { 堀上: [1] } }],
          },
        ]}
      />
    );
    const dec7 = cellOf(container, 7);
    expect(dec7.textContent).toContain("特訓");
    expect(dec7.textContent).not.toContain("代行で休み");
  });
});

// 有給・半休 (2026-10-16)。管理者の画面だけで、紙面・画像には載せない (no-print)。
// 講師が現役部 常勤なら日付の横の 🌴 からその日の有給・半休を入れられる
describe("MonthView の有給・半休", () => {
  const leave = {
    records: [{ id: 1, name: "堀上", date: "2026-07-10", kind: "pm", memo: "通院" }],
    grants: [],
  };

  it("記録のある日に 🌴 の印を出し (no-print)、押すとその日を直せる", () => {
    const onEditLeave = vi.fn();
    render(<MonthView {...baseProps} staffLeave={leave} onEditLeave={onEditLeave} />);
    const chip = screen.getByRole("button", { name: "休暇: 午後半休" });
    expect(chip.className).toMatch(/no-print/);
    fireEvent.click(chip);
    expect(onEditLeave).toHaveBeenCalledWith("2026-07-10");
  });

  it("記録の無い日は日付の横の 🌴 から入れる (onEditLeave を渡したときだけ)", () => {
    const onEditLeave = vi.fn();
    const { unmount } = render(
      <MonthView {...baseProps} staffLeave={leave} onEditLeave={onEditLeave} />
    );
    fireEvent.click(screen.getByRole("button", { name: "2026-07-13 (月) の有給・半休を入れる" }));
    expect(onEditLeave).toHaveBeenCalledWith("2026-07-13");
    // 記録のある日には 🌴 (入れる) を重ねて出さない
    expect(screen.queryByRole("button", { name: "2026-07-10 (金) の有給・半休を入れる" })).toBeNull();
    unmount();
    render(<MonthView {...baseProps} staffLeave={leave} />);
    expect(screen.queryByRole("button", { name: /の有給・半休を入れる/ })).toBeNull();
  });
});

// バイトのカード忘れ (2026-10-27)。印は誰にでも出す (経理が見る) が画面だけ
// (no-print: 月間は画像にしてバイトへ送るので本人の勤怠の記録を広げない)。
// 記録するのは管理者で、今日までの日付の横の 💳 から
describe("MonthView のカード忘れ", () => {
  const cardForgets = [
    { id: 1, name: "堀上", date: "2026-07-10", missing: "both", inTime: "16:50", memo: "責任者確認" },
    { id: 2, name: "福江", date: "2026-07-11", missing: "in" },
  ];
  afterEach(() => vi.useRealTimers());

  it("記録のある日に 💳 の印を出す (閲覧者も見える・no-print・本人の分だけ)", () => {
    render(<MonthView {...baseProps} cardForgets={cardForgets} />);
    const chips = screen.getAllByText("💳カード忘れ");
    expect(chips).toHaveLength(1);
    expect(chips[0].className).toMatch(/no-print/);
    expect(chips[0].getAttribute("title")).toContain("出勤・退勤の打刻なし (出勤 16:50)。責任者確認");
    // 閲覧者 (onEditCardForget なし) には記録するボタンを出さない
    expect(screen.queryByRole("button", { name: /のカード忘れを記録する/ })).toBeNull();
  });

  it("管理者は今日までの予定のある日の 💳 から記録し、印から直す", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0));
    const onEdit = vi.fn();
    const slots = ["月", "木", "金"].map((day, i) => ({
      id: i + 1,
      day,
      time: "19:00-20:00",
      grade: "中2",
      cls: "A",
      subj: "数学",
      room: "",
      note: "",
      teacher: "堀上",
    }));
    render(<MonthView {...baseProps} slots={slots} cardForgets={cardForgets} onEditCardForget={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: "2026-07-13 (月) のカード忘れを記録する" }));
    expect(onEdit).toHaveBeenLastCalledWith("2026-07-13");
    // 予定の無い日・先の日・記録のある日には出さない
    expect(screen.queryByRole("button", { name: "2026-07-14 (火) のカード忘れを記録する" })).toBeNull();
    expect(screen.queryByRole("button", { name: "2026-07-16 (木) のカード忘れを記録する" })).toBeNull();
    expect(screen.queryByRole("button", { name: "2026-07-10 (金) のカード忘れを記録する" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^カード忘れ: 出勤・退勤の打刻なし/ }));
    expect(onEdit).toHaveBeenLastCalledWith("2026-07-10");
  });
});

// 特別イベント: 講師の月間予定に出す種別 (全員共通の設定) で絞り、期間が長い
// もの (8 日以上) は日のセルではなく月の上部の帯に 1 回だけ出す
describe("MonthView 特別イベントの種別と長い期間の帯", () => {
  const SE = (id, name, startDate, endDate, eventType) => ({
    id,
    name,
    startDate,
    endDate,
    eventType,
    targetGrades: [],
    memo: "",
    tags: [],
  });
  const events = [
    SE(1, "中3 直前ポイント", "2026-06-15", "2026-08-04", "course"),
    SE(2, "公開実力テスト", "2026-07-11", "2026-07-11", "jukuTest"),
    SE(3, "公立中 終業式", "2026-07-17", "2026-07-17", "school"),
    SE(4, "夏期講習 (前半)", "2026-07-21", "2026-07-27", "course"),
  ];
  const props = { ...baseProps, specialEvents: events, visibility: { special: true } };
  const cellText = (container) =>
    [...container.querySelectorAll(".month-print-cell")].map((c) => c.textContent).join("|");

  it("長いものは帯に (セルには出さない)。7 日以下はセル", () => {
    const { container } = render(<MonthView {...props} />);
    const band = container.querySelector(".month-print-band");
    expect(band).toHaveTextContent("この月:");
    expect(band).toHaveTextContent("中3 直前ポイント");
    expect(band).toHaveTextContent("6/15〜8/4");
    expect(cellText(container)).not.toContain("直前ポイント");
    expect(cellText(container)).toContain("夏期講習 (前半)");
    expect(band).not.toHaveTextContent("夏期講習");
  });

  it("既定では学校の予定を出さない。設定で出すようにできる", () => {
    const { container, rerender } = render(<MonthView {...props} />);
    expect(cellText(container)).toContain("公開実力テスト");
    expect(cellText(container)).not.toContain("終業式");
    rerender(
      <MonthView
        {...props}
        specialEventDisplay={{ monthTypes: { school: true, jukuTest: false } }}
      />
    );
    expect(cellText(container)).toContain("終業式");
    expect(cellText(container)).not.toContain("公開実力テスト");
  });

  it("特別イベントの表示トグルが OFF なら帯も出さない", () => {
    const { container } = render(<MonthView {...props} visibility={{ special: false }} />);
    expect(container.querySelector(".month-print-band")).toBeNull();
  });
});

// 講習の期間 (種別「講習」の特別イベント) は授業のカードと見間違えないよう、本体の箱に
// せず日付の行の右上に小さい字で出し、セルの上の辺に線を引く (2026-12-17)
describe("MonthView 講習の期間のお知らせ", () => {
  const SE = (id, name, date, eventType, extra = {}) => ({
    id,
    name,
    startDate: date,
    endDate: date,
    eventType,
    targetGrades: [],
    memo: "",
    tags: [],
    ...extra,
  });
  const events = [
    SE(1, "中3 直前ポイント 火木①", "2027-01-12", "course", { memo: "18:00〜21:20" }),
    SE(2, "弱点補強演習①", "2027-01-12", "course", { shortName: "弱点補強①" }),
    SE(3, "公立プレテスト", "2027-01-12", "jukuTest"),
    SE(4, "冬期講習（後半）", "2027-01-07", "course"),
  ];
  const exam = {
    id: 9,
    name: "桜井卒業考査",
    startDate: "2027-01-12",
    endDate: "2027-01-12",
    targetGrades: [],
    tags: ["桜井"],
    stopsClasses: false,
  };
  const props = {
    ...baseProps,
    year: 2027,
    month: 1,
    specialEvents: events,
    examPeriods: [exam],
    visibility: { special: true, exam: true },
  };
  const cellOf = (container, d) =>
    [...container.querySelectorAll(".month-print-cell")].find(
      (c) => c.querySelector(".day-number-link > span")?.textContent.trim() === String(d)
    );

  it("右上に短い字で出し、本体の箱にしない (行事は本体の箱のまま)", () => {
    const { container } = render(<MonthView {...props} />);
    const cell = cellOf(container, 12);
    const notices = [...cell.querySelectorAll(".month-course-notice")];
    expect(notices.map((n) => n.textContent)).toEqual([
      "講習 中3 直前P 火木①",
      "講習 弱点補強①",
    ]);
    // 時間はホバー (title) に残す
    expect(notices[0].getAttribute("title")).toBe("講習: 中3 直前ポイント 火木①\n18:00〜21:20");
    // 本体には行事の箱だけ (講習の名前は本体に出ない)
    const notice = cell.querySelector(".month-notice");
    const bodyText = cell.textContent.replace(notice.textContent, "");
    expect(bodyText).toContain("公立プレテスト");
    expect(bodyText).not.toContain("直前");
    expect(bodyText).not.toContain("弱点補強");
  });

  it("考査と同じ日は考査の下に並べる", () => {
    const { container } = render(<MonthView {...props} />);
    const notice = cellOf(container, 12).querySelector(".month-notice");
    const lines = [...notice.children].map((c) => c.textContent);
    expect(lines[0]).toBe("桜井卒業考査[桜井]");
    expect(lines.slice(1)).toEqual(["講習 中3 直前P 火木①", "講習 弱点補強①"]);
  });

  it("講習の日はセルの上の辺に線を引き、背景は塗らない", () => {
    const { container } = render(<MonthView {...props} />);
    const day7 = cellOf(container, 7);
    expect(day7.querySelector(".month-course-line")).not.toBeNull();
    expect(day7.querySelector(".month-course-notice")).toHaveTextContent("冬期講習（後半）");
    // 講習だけの日の背景は考査期間の色にしない
    expect(day7.style.background).not.toBe("rgb(253, 245, 232)");
    expect(cellOf(container, 12).style.background).toBe("rgb(253, 245, 232)");
    expect(cellOf(container, 8).querySelector(".month-course-line")).toBeNull();
  });

  it("「表示:」で特別イベントを隠せば講習のお知らせも線も出さない", () => {
    const { container } = render(
      <MonthView {...props} visibility={{ special: false, exam: true }} />
    );
    expect(container.querySelector(".month-course-notice")).toBeNull();
    expect(container.querySelector(".month-course-line")).toBeNull();
    // 考査は出たまま
    expect(cellOf(container, 12).querySelector(".month-notice")).toHaveTextContent("桜井卒業考査");
  });

  it("講習を月間予定に出さない設定なら右上にも出さない", () => {
    const { container } = render(
      <MonthView {...props} specialEventDisplay={{ monthTypes: { course: false } }} />
    );
    expect(container.querySelector(".month-course-notice")).toBeNull();
    expect(container.querySelector(".month-course-line")).toBeNull();
  });

  it("紙面・画像の下に凡例を 1 行入れる (.month-print-root の中)", () => {
    const { container } = render(<MonthView {...props} />);
    const foot = container.querySelector(".month-print-root .month-print-footnote");
    expect(foot.textContent).toBe(
      "時刻つきのカード＝あなたの授業　右上の小さい字＝期間のお知らせ（講習・考査など）"
    );
  });
});

describe("MonthView 高校・予備校の講習 (本体に登録したもの)", () => {
  const SENIOR = {
    key: "1:2026-07-24",
    lessonId: 1,
    teacher: "堀上",
    date: "2026-07-24",
    time: "12:25-13:35",
    termName: "高3 Ⅰ期",
    periodName: "予備校３限",
    grade: "高3",
    course: "共通テスト英語",
    memo: "",
  };

  it("「講」バッジ + 学年 + 講座名のカードを出し、title に期・時限を書く", () => {
    render(<MonthView {...baseProps} seniorKoshuLessons={[SENIOR, { ...SENIOR, key: "x", teacher: "半田" }]} />);
    expect(screen.getAllByText("講")).toHaveLength(1);
    expect(screen.getByText("高3")).toBeInTheDocument();
    expect(screen.getByText("12:25")).toBeInTheDocument();
    const card = screen.getByText(/共通テスト英語/).closest(".month-print-card");
    expect(card.getAttribute("title")).toContain("[高校・予備校の講習: 高3 Ⅰ期 予備校３限] 高3 共通テスト英語 (12:25-13:35)");
  });

  it("カードを押すと高校・予備校の講習の画面を開く", () => {
    const onOpen = vi.fn();
    render(<MonthView {...baseProps} seniorKoshuLessons={[SENIOR]} onOpenSeniorKoshu={onOpen} />);
    fireEvent.click(screen.getByText(/共通テスト英語/).closest(".month-print-card"));
    expect(onOpen).toHaveBeenCalled();
  });
});

describe("MonthView 担当の切り替え (A5)", () => {
  const slot = {
    id: 624,
    day: "火",
    time: "19:40-20:40",
    grade: "高1",
    cls: "",
    room: "",
    subj: "高松桜井 数学",
    teacher: "小見山",
    note: "",
    teacherChanges: [{ from: "2026-10-27", teacher: "福江" }],
  };
  const cardDates = () =>
    [...document.querySelectorAll(".month-print-card")]
      .filter((c) => c.textContent.includes("桜井"))
      .length;

  it("開始日より前は旧担当、開始日からは新担当の月間に出し、両方に変更の 1 行を出す", () => {
    render(<MonthView {...baseProps} teacher="福江" slots={[slot]} year={2026} month={10} />);
    // 10 月の火曜は 6・13・20・27 → 福江は 27 日の 1 回だけ
    expect(cardDates()).toBe(1);
    expect(screen.getByText(/10\/27〜 福江（前：小見山）/)).toBeInTheDocument();
    cleanup();
    render(<MonthView {...baseProps} teacher="小見山" slots={[slot]} year={2026} month={10} />);
    expect(cardDates()).toBe(3);
    expect(screen.getByText(/10\/27〜 福江（前：小見山）/)).toBeInTheDocument();
    cleanup();
    render(<MonthView {...baseProps} teacher="小見山" slots={[slot]} year={2026} month={11} />);
    expect(cardDates()).toBe(0);
  });
});

// 講師の不在期間 (P2-6)。日付の横に「🧳不在」、月の上に期間。どちらも画面だけ
// (no-print: 月間は画像にしてバイトへ送るので講師の事情を広げない)
describe("MonthView の不在期間", () => {
  const aways = [
    { id: 1, teacher: "堀上", startDate: "2026-06-29", endDate: "2026-07-02", memo: "研修" },
    { id: 2, teacher: "福江", startDate: "2026-07-10", endDate: "2026-07-11" },
  ];

  it("この講師の期間の日だけに印を出し、月の上に期間を並べる (no-print)", () => {
    const onOpen = vi.fn();
    const { container } = render(<MonthView {...baseProps} teacherAways={aways} onOpenTeacherAway={onOpen} />);
    // 7/1・7/2 の 2 日 (6/29・6/30 は前の月)。福江の分は出さない
    const chips = screen.getAllByRole("button", { name: "堀上 不在 6/29〜7/2 (研修)" });
    expect(chips).toHaveLength(2);
    for (const c of chips) expect(c.className).toMatch(/no-print/);
    const banner = screen.getByRole("group", { name: "堀上 の不在期間" });
    expect(banner.className).toMatch(/no-print/);
    expect(banner).toHaveTextContent("不在 6/29〜7/2 (研修)");
    fireEvent.click(chips[0]);
    expect(onOpen).toHaveBeenCalledWith({ id: 1 });
    // 紙面に出る部分 (no-print の外) には「不在」の字が無い
    const printable = [...container.querySelectorAll(".month-print-root *")].filter(
      (el) => !el.closest(".no-print") && el.children.length === 0
    );
    expect(printable.some((el) => /不在/.test(el.textContent))).toBe(false);
  });

  it("この月に掛からなければ何も出さない", () => {
    render(<MonthView {...baseProps} month={8} teacherAways={aways} />);
    expect(screen.queryByText("🧳不在")).toBeNull();
    expect(screen.queryByRole("group", { name: "堀上 の不在期間" })).toBeNull();
  });
});

// 合同の本体に代行がある日 (2026-12-09)。吸収された側の講師の月間には本体の
// 「その日に教える人」(代行者) を出し、吸収された側のコマの代行は代行者の月間に
// 出さない (授業時間の集計と同じ)。
describe("MonthView 合同の本体の代行", () => {
  const HOST = {
    id: 583, day: "金", time: "19:50-20:40", grade: "中3", cls: "A", room: "502",
    subj: "数学", teacher: "川井", note: "",
  };
  const ABSORBED = { ...HOST, id: 582, cls: "S", room: "501", teacher: "河野" };
  const decProps = {
    ...baseProps,
    year: 2026,
    month: 12,
    slots: [HOST, ABSORBED],
    adjustments: [
      { id: 1, date: "2026-12-11", type: "combine", slotId: 583, combineSlotIds: [582] },
    ],
  };

  it("吸収された側の講師の月間は、本体の代行者の名前で「に合同」と出す", () => {
    render(
      <MonthView
        {...decProps}
        teacher="河野"
        subs={[
          { id: 1, date: "2026-12-11", slotId: 583, originalTeacher: "川井", substitute: "福江", status: "confirmed" },
        ]}
      />
    );
    expect(screen.getByText("→ 福江 に合同")).toBeTruthy();
    expect(screen.queryByText("→ 川井 に合同")).toBeNull();
  });

  it("吸収された側のコマの代行は代行者の月間に出さない (本体の代行は出す)", () => {
    const subs = [
      // 吸収された側 (河野) の代行 → その日は誰も教えない
      { id: 2, date: "2026-12-11", slotId: 582, originalTeacher: "河野", substitute: "福江", status: "confirmed" },
      // 別の週の本体の代行 → 出す
      { id: 3, date: "2026-12-18", slotId: 583, originalTeacher: "川井", substitute: "福江", status: "confirmed" },
    ];
    const { container } = render(<MonthView {...decProps} teacher="福江" subs={subs} />);
    const cells = [...container.querySelectorAll(".month-print-cell")];
    const cellOf = (d) => cells.find((c) => c.textContent.startsWith(String(d)));
    expect(cellOf(11).querySelectorAll(".month-print-card")).toHaveLength(0);
    expect(cellOf(18).querySelectorAll(".month-print-card")).toHaveLength(1);
  });
});

// 回数補正のある回はバッジが紫 + 「補」(紙面・画像にも載る。2026-12-09)
describe("MonthView の回数補正のバッジ", () => {
  it("補正した日だけ「補」を付け、説明に補正なしの回数を出す", () => {
    const slot = {
      id: 4, day: "月", time: "19:00-20:20", grade: "中3", cls: "A", room: "502",
      subj: "数学", teacher: "堀上", note: "",
    };
    const { container } = render(
      <MonthView
        {...baseProps}
        year={2026}
        month={9}
        slots={[slot]}
        displayCutoff={{
          groups: [{ label: "中学部", grades: ["中3"], startDate: "2026-09-07", orientationFirstDay: false }],
          cohorts: [],
        }}
        sessionOverrides={[{ id: 1, date: "2026-09-21", slotId: 4, mode: "set", value: 19, memo: "" }]}
      />
    );
    const overridden = container.querySelectorAll("[data-session-override]");
    expect(overridden).toHaveLength(1);
    expect(overridden[0].textContent).toBe("⑲補");
    expect(overridden[0].getAttribute("title")).toContain("補正なしなら第3回");
    // 補正の無い日は従来どおり
    expect(screen.getByTitle("第2回").textContent).toBe("②");
  });
});
