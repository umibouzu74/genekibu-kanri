// テキスト進度表のテスト用の合成データ (2026 年度 3学期の形だけを写したもの)。
// 実際の時間割・予定表は入れない。曜日の並びは見本の 3学期と同じ
// (中1 = 月・木、中2 = 火・金、附中 = 水、プレップ = 土)。
import { makeEventHelpers } from "../components/views/dashboardHelpers";

export const TERM_TIMETABLES = [
  { id: 1, name: "2026 2学期", startDate: "2026-08-25", endDate: "2026-12-24", grades: [] },
  { id: 2, name: "2026 3学期", startDate: "2027-01-08", endDate: "2027-03-18", grades: [] },
];

const L = (id, day, time, grade, cls, subj, over = {}) => ({
  id,
  day,
  time,
  grade,
  cls,
  room: "601",
  subj,
  teacher: `T${id}`,
  note: "",
  timetableId: 2,
  ...over,
});
const P1 = "18:55-19:40";
const P2 = "19:50-20:35";
const P3 = "20:45-21:30";
const PT = "21:35-21:50";

export const TERM_SLOTS = [
  // 中1 月
  L(101, "月", P1, "中1", "S/AB", "社会"),
  L(102, "月", P2, "中1", "S", "英/数", { note: "隔週(T103)" }),
  L(103, "月", P2, "中1", "AB", "数/英", { note: "隔週(T102)" }),
  L(104, "月", P3, "中1", "S/AB", "国語"),
  L(105, "月", PT, "中1", "S/AB", "確認テスト"),
  // 中1 木
  L(111, "木", P1, "中1", "S/AB", "理科"),
  L(112, "木", P2, "中1", "S", "数学"),
  L(113, "木", P2, "中1", "AB", "英語"),
  L(114, "木", P3, "中1", "S", "英語"),
  L(115, "木", P3, "中1", "AB", "数学"),
  L(116, "木", PT, "中1", "S/AB", "確認テスト"),
  // 中2 火
  L(121, "火", P1, "中2", "S/AB/C", "社会"),
  L(122, "火", P2, "中2", "S", "数学"),
  L(123, "火", P2, "中2", "AB", "英語"),
  L(124, "火", P2, "中2", "C", "英語"),
  L(125, "火", P3, "中2", "S", "英語"),
  L(126, "火", P3, "中2", "AB", "数学"),
  L(127, "火", P3, "中2", "C", "数学"),
  L(128, "火", PT, "中2", "S/AB/C", "確認テスト"),
  // 中2 金
  L(131, "金", P1, "中2", "S/AB/C", "理科"),
  L(132, "金", P2, "中2", "S", "国語"),
  L(133, "金", P2, "中2", "AB", "数/英", { note: "隔週(T134)" }),
  L(134, "金", P2, "中2", "C", "英/数", { note: "隔週(T133)" }),
  L(135, "金", P3, "中2", "S", "英/数", { note: "隔週(T136)" }),
  L(136, "金", P3, "中2", "AB/C", "国語"),
  L(137, "金", PT, "中2", "S/AB/C", "確認テスト"),
  // 附中 水
  L(141, "水", "16:25-17:25", "附中1", "-", "英語"),
  L(142, "水", "17:35-18:35", "附中1", "-", "数学"),
  L(143, "水", "16:25-17:25", "附中2", "-", "国語"),
  L(144, "水", "17:35-18:35", "附中2", "-", "理科"),
  L(145, "水", "21:00-21:30", "附中", "-", "確認テスト"),
  // プレップ 土
  L(151, "土", "18:30-20:00", "中1-3", "-", "英語·数学·理科", { note: "プレップ個別指導" }),
  // 2学期の同じ曜日のコマ (期をまたいで二重に出ないこと)
  L(901, "月", P1, "中1", "S/AB", "社会", { timetableId: 1 }),
];

const H = (id, date, over = {}) => ({ id, date, label: "休講", scope: ["全部"], ...over });

export const TERM_HOLIDAYS = [
  H(1, "2027-01-01", { label: "正月休み" }),
  H(2, "2027-01-02", { label: "正月休み" }),
  H(3, "2027-01-03", { label: "正月休み" }),
  H(4, "2027-01-11", { label: "成人の日" }),
  // 中1 だけ休講 (月曜)
  H(5, "2027-01-18", { scope: ["中学部"], targetGrades: ["中1"] }),
  H(6, "2027-02-23", { label: "天皇誕生日" }),
];

export const TERM_EXAMS = [
  {
    id: 1,
    name: "学年末特訓",
    startDate: "2027-02-10",
    endDate: "2027-02-18",
    targetGrades: ["中1", "中2"],
    stopsClasses: true,
  },
];

export const TERM_EVENTS = [
  { id: 1, name: "公開実力テスト", startDate: "2027-02-07", endDate: "2027-02-07", eventType: "jukuTest", targetGrades: ["中1", "中2"] },
  { id: 2, name: "第１回　クラス分けテスト", startDate: "2027-03-21", endDate: "2027-03-21", eventType: "jukuTest", targetGrades: ["中1", "中2"] },
  // 学校の予定・中3 だけの行事は出さない
  { id: 3, name: "公立中 学年末テスト", startDate: "2027-02-22", endDate: "2027-02-22", eventType: "school", targetGrades: ["中1", "中2"] },
  { id: 4, name: "中3 入試直前", startDate: "2027-03-01", endDate: "2027-03-01", eventType: "jukuTest", targetGrades: ["中3"] },
];

export const TERM_CUTOFF = {
  groups: [
    {
      label: "中学部",
      grades: ["中1", "中2", "中3", "附中1", "附中2", "附中3", "附中"],
      startDate: "2027-01-08",
      date: "2027-03-16",
      timetableId: 2,
    },
  ],
  cohorts: [],
};

/** useSessionCtx と同じ形の ctx */
export function makeTermCtx({
  slots = TERM_SLOTS,
  holidays = TERM_HOLIDAYS,
  examPeriods = TERM_EXAMS,
  adjustments = [],
  displayCutoff = TERM_CUTOFF,
  sessionOverrides = [],
  classSets = [],
  biweeklyAnchors = [{ date: "2027-01-11" }],
} = {}) {
  const helpers = makeEventHelpers(holidays, examPeriods, []);
  return {
    classSets,
    allSlots: slots,
    displayCutoff,
    timetables: TERM_TIMETABLES,
    isOffForGrade: helpers.isOffForGrade,
    biweeklyAnchors,
    holidays,
    examPeriods,
    sessionOverrides,
    daySchedules: [],
    adjustments,
    orientationOnFirstDay: true,
  };
}
