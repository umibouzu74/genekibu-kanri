// 講師別の 1 日タイムラインの「その日のコマ一覧」(utils/teacherDayLessons)。
// 実施判定は既存の集計に委ねているので、ここは形と場所・二重除けを固定する。
import { describe, expect, it } from "vitest";
import { collectDayLessons } from "./teacherDayLessons";

// 2026-12-25 (金)
const D = "2026-12-25";
const slot = (id, o = {}) => ({
  id,
  day: "金",
  time: "19:00-20:20",
  grade: "高2",
  cls: "",
  room: "亀21",
  subj: "高松高 英語",
  teacher: "本澤",
  note: "",
  ...o,
});
const koshu = (o = {}) => ({
  kind: "koshu",
  key: "1:1:1:堀上:英語",
  date: D,
  time: "09:00-09:50",
  periodLabel: "1限",
  teacher: "堀上",
  subj: "英語",
  grade: "中3",
  cls: "3S",
  room: "501",
  tabName: "中3",
  projectName: "2026 冬期講習",
  frameName: "",
  tentative: false,
  ...o,
});
const senior = (o = {}) => ({
  key: "1:2026-12-25",
  lessonId: 1,
  teacher: "石原",
  date: D,
  time: "09:20-10:50",
  termName: "高1・高2 Ⅰ期",
  periodName: "高校①",
  place: "亀井町",
  grade: "高1",
  course: "英語 総合",
  memo: "",
  ...o,
});

const of = (map, date = D) => map.get(date) || [];

describe("collectDayLessons", () => {
  it("通常授業は授業時間の集計と同じ結果から (代行は代行者に・教室で本校 / 亀井町)", () => {
    const map = collectDayLessons({
      startDate: D,
      endDate: D,
      lessonData: {
        slots: [slot(1), slot(2, { room: "404", teacher: "片岡", subj: "高松一 文系数学", time: "18:30-19:30" })],
        subs: [{ id: 1, date: D, slotId: 2, originalTeacher: "片岡", substitute: "奥村", status: "confirmed" }],
        extraLessons: [{ id: 1, date: D, time: "17:00-18:00", grade: "高1", subj: "補講", teacher: "本澤" }],
      },
    });
    const rows = of(map).map((l) => [l.teacher, l.source, l.time, l.place, !!l.sub]);
    expect(rows).toEqual(
      expect.arrayContaining([
        ["本澤", "regular", "19:00-20:20", "亀井町", false],
        ["奥村", "regular", "18:30-19:30", "本校", true],
        ["本澤", "extra", "17:00-18:00", "本校", false],
      ])
    );
    expect(rows).toHaveLength(3);
    expect(of(map).find((l) => l.sub).notes).toContain("片岡 の代行");
  });

  it("休講日の通常授業は出ない (実施判定は集計に委ねる)", () => {
    const map = collectDayLessons({
      startDate: D,
      endDate: D,
      lessonData: {
        slots: [slot(1)],
        holidays: [{ id: 1, date: D, label: "冬休み", scope: ["全部"], targetGrades: [], subjKeywords: [] }],
      },
    });
    expect(of(map)).toEqual([]);
  });

  it("講習のタブは本校、他学年セッションは登録の場所、高校・予備校の講習は時限の場所", () => {
    const map = collectDayLessons({
      startDate: D,
      endDate: D,
      koshuLessons: [
        koshu({ draft: true }),
        koshu({ kind: "external", key: "ext:1", teacher: "堀上", time: "15:00-16:00", subj: "面談", grade: "", cls: "" }),
        koshu({ kind: "external", key: "ext:2", teacher: "片岡", time: "16:40-18:10", subj: "高校②", place: "亀井町" }),
      ],
      seniorKoshuItems: [senior()],
    });
    expect(of(map).map((l) => [l.teacher, l.source, l.place, !!l.draft])).toEqual([
      ["堀上", "koshu", "本校", true],
      ["堀上", "external", "", false],
      ["片岡", "external", "亀井町", false],
      ["石原", "senior", "亀井町", false],
    ]);
    const s = of(map).find((l) => l.source === "senior");
    expect(s).toMatchObject({ grade: "高1", subj: "英語 総合", timeLabel: "高校①" });
    expect(s.notes).toContain("高1・高2 Ⅰ期 高校①");
  });

  it("手で入れた他学年セッションが本体の高校・予備校の講習と同じ講師・日・時刻なら 1 件だけ", () => {
    const map = collectDayLessons({
      startDate: D,
      endDate: D,
      koshuLessons: [koshu({ kind: "external", key: "ext:1", teacher: "石原", time: "09:20", subj: "高校①" })],
      seniorKoshuItems: [senior()],
    });
    expect(of(map).map((l) => l.source)).toEqual(["senior"]);
  });

  it("期間の外の日は入れない。日付ごとに分ける", () => {
    const map = collectDayLessons({
      startDate: "2026-12-25",
      endDate: "2026-12-26",
      koshuLessons: [koshu(), koshu({ key: "k2", date: "2026-12-26" }), koshu({ key: "k3", date: "2026-12-27" })],
    });
    expect([...map.keys()].sort()).toEqual(["2026-12-25", "2026-12-26"]);
  });
});
