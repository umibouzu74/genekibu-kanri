// @vitest-environment jsdom
// いっしょに行うコマ (utils/togetherSlots) の講師の月間予定。2026 2学期の土曜の
// プレップ (中学 732/731 ↔ 高校 734/733) で、
//   - 12/12 (中学・高校とも実施) は結び付ける前と同じ中学側の 1 行ずつ
//   - 12/19 (高校だけ実施) は高校側を「高のみ」付きで出す
//   - 中学部全体の休講日の土曜も同じ
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { MonthView } from "./MonthView";

afterEach(cleanup);

const base = { timetableId: 3, day: "土", cls: "-", room: "亀73", note: "" };
const MID_1 = { ...base, id: 732, time: "18:30-20:10", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const MID_2 = { ...base, id: 731, time: "20:20-21:50", grade: "中1-3", subj: "プレップ個別指導", teacher: "香川·福江·川井" };
const HIGH_1 = { ...base, id: 734, time: "18:30-20:10", grade: "高1高2", subj: "高予備プレップ", teacher: "" };
const HIGH_2 = { ...base, id: 733, time: "20:20-21:50", grade: "高1高2", subj: "高予備プレップ", teacher: "" };
const UNLINKED = [MID_1, MID_2, HIGH_1, HIGH_2];
const LINKED = [MID_1, MID_2, { ...HIGH_1, togetherSlotId: 732 }, { ...HIGH_2, togetherSlotId: 731 }];

const props = {
  teacher: "香川",
  holidays: [],
  subs: [],
  adjustments: [],
  year: 2026,
  month: 12,
  isAdmin: false,
  timetables: [{ id: 3, name: "2026 2学期", startDate: "2026-08-25", endDate: "2026-12-31" }],
  displayCutoff: {
    groups: [],
    cohorts: [
      { id: "M|中1-3|土", date: "2026-12-12", timetableId: 3 },
      { id: "H|高1高2|高予備プレップ", date: "2026-12-19", timetableId: 3 },
    ],
  },
  examPeriods: [],
  examPrepSchedules: [],
  specialEvents: [],
  extraLessons: [],
  classSets: [],
  biweeklyAnchors: [],
  sessionOverrides: [],
};

function cellOf(container, day) {
  const cell = [...container.querySelectorAll(".month-print-cell")].find(
    (c) => c.querySelector(".day-number-link > span")?.textContent.trim() === String(day)
  );
  if (!cell) throw new Error(`${day} 日のセルが見つかりません`);
  return cell;
}

const cardTexts = (cell) =>
  [...cell.querySelectorAll(".month-print-card")].map((c) => c.textContent);

describe("MonthView: いっしょに行うコマ", () => {
  it("両方実施の 12/12 は中学側の 2 行だけ (結び付ける前と同じ・タグなし)", () => {
    const linked = render(<MonthView {...props} slots={LINKED} />);
    const linkedCards = cardTexts(cellOf(linked.container, 12));
    cleanup();
    const plain = render(<MonthView {...props} slots={UNLINKED} />);
    const plainCards = cardTexts(cellOf(plain.container, 12));
    expect(linkedCards).toEqual(plainCards);
    expect(linkedCards).toHaveLength(2);
    expect(linkedCards.join("")).toContain("プレップ個別指導");
    expect(linkedCards.join("")).not.toContain("高予備プレップ");
    expect(linkedCards.join("")).not.toContain("のみ");
  });

  it("高校だけ実施の 12/19 は高校側を「高のみ」付きで出す (同じ時間に 2 行並べない)", () => {
    const { container } = render(<MonthView {...props} slots={LINKED} />);
    const cell = cellOf(container, 19);
    const cards = cardTexts(cell);
    expect(cards).toHaveLength(2);
    for (const text of cards) {
      expect(text).toContain("高予備プレップ");
      expect(text).toContain("高のみ");
      expect(text).not.toContain("プレップ個別指導");
    }
    expect(within(cell).getAllByText("高のみ")).toHaveLength(2);
  });

  it("結び付ける前は 12/19 に何も出ない (今まで消えていた)", () => {
    const { container } = render(<MonthView {...props} slots={UNLINKED} />);
    expect(cardTexts(cellOf(container, 19))).toEqual([]);
  });

  it("中学部全体の休講日の土曜も高校側を出す", () => {
    const holidays = [{ id: 1, date: "2026-12-05", label: "中学部休講", scope: ["中学部"], targetGrades: [] }];
    const { container } = render(<MonthView {...props} slots={LINKED} holidays={holidays} />);
    const cards = cardTexts(cellOf(container, 5));
    expect(cards).toHaveLength(2);
    expect(cards.every((t) => t.includes("高予備プレップ") && t.includes("高のみ"))).toBe(true);
  });

  it("中学側の担当でない講師には出さない", () => {
    const { container } = render(<MonthView {...props} teacher="堀上" slots={LINKED} />);
    expect(cardTexts(cellOf(container, 19))).toEqual([]);
  });
});
