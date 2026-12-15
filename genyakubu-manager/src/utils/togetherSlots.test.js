// いっしょに行うコマ (Slot.togetherSlotId、utils/togetherSlots) の決まり。
import { describe, expect, it } from "vitest";
import {
  applyTogetherForTeacher,
  applyTogetherOnDate,
  buildTogetherIndex,
  hasTogetherLinks,
  isSlotRunningOn,
  isTogetherPair,
  remapTogetherSlotId,
  stripDanglingTogether,
  togetherAloneLabel,
  togetherCandidates,
  togetherLeadTeachersOn,
  togetherPartnerId,
  togetherStateOn,
  unlinkTogetherTo,
  validateTogether,
  withTogetherFollowers,
} from "./togetherSlots";

// 2026-12-12 / 12-19 は土曜
const SAT1 = "2026-12-12";
const SAT2 = "2026-12-19";

const MID = {
  id: 732,
  timetableId: 3,
  day: "土",
  time: "18:30-20:10",
  grade: "中1-3",
  cls: "-",
  room: "亀73",
  subj: "プレップ個別指導",
  teacher: "香川·福江·川井",
  note: "",
};
const HIGH = {
  id: 734,
  timetableId: 3,
  day: "土",
  time: "18:30-20:10",
  grade: "高1高2",
  cls: "-",
  room: "亀73",
  subj: "高予備プレップ",
  teacher: "",
  note: "",
  togetherSlotId: 732,
};
const OTHER = {
  id: 900,
  timetableId: 3,
  day: "土",
  time: "17:00-18:20",
  grade: "中2",
  cls: "A",
  room: "601",
  subj: "数学",
  teacher: "奥村",
  note: "",
};
const SLOTS = [MID, HIGH, OTHER];

// 中学側は 12/12 で終講、高校側は 12/19 で終講
const DISPLAY_CUTOFF = {
  groups: [],
  cohorts: [
    { id: "M|中1-3|土", date: SAT1, timetableId: 3 },
    { id: "H|高1高2|高予備プレップ", date: SAT2, timetableId: 3 },
  ],
};
const CTX = { displayCutoff: DISPLAY_CUTOFF };

describe("togetherPartnerId / isTogetherPair", () => {
  it("数値の id だけを相手として読む (自分自身・文字列は無し)", () => {
    expect(togetherPartnerId(HIGH)).toBe(732);
    expect(togetherPartnerId(MID)).toBeNull();
    expect(togetherPartnerId({ id: 1, togetherSlotId: 1 })).toBeNull();
    expect(togetherPartnerId({ id: 1, togetherSlotId: "2" })).toBeNull();
  });
  it("どちら向きでも結び付いた組と分かる", () => {
    expect(isTogetherPair(MID, HIGH)).toBe(true);
    expect(isTogetherPair(HIGH, MID)).toBe(true);
    expect(isTogetherPair(MID, OTHER)).toBe(false);
  });
});

describe("buildTogetherIndex", () => {
  it("相手が居て同じ曜日の結び付けだけを有効にする", () => {
    const idx = buildTogetherIndex(SLOTS);
    expect(idx.any).toBe(true);
    expect(idx.leadOf.get(734)).toBe(MID);
    expect(idx.followersByLead.get(732)).toEqual([HIGH]);
  });
  it("相手が居ない・曜日が違う・連鎖する結び付けは無かったことにする", () => {
    expect(hasTogetherLinks([{ ...HIGH, togetherSlotId: 999 }])).toBe(false);
    expect(hasTogetherLinks([MID, { ...HIGH, day: "金" }])).toBe(false);
    const chained = [{ ...MID, togetherSlotId: 900 }, HIGH, OTHER];
    const idx = buildTogetherIndex(chained);
    // MID → OTHER は有効、HIGH → MID は MID が付いていく側なので無効
    expect(idx.leadOf.get(732)).toBe(OTHER);
    expect(idx.leadOf.has(734)).toBe(false);
  });
  it("結び付けが無ければ入力をそのまま返す", () => {
    const plain = [MID, OTHER];
    expect(hasTogetherLinks(plain)).toBe(false);
    const day = [MID, OTHER];
    expect(applyTogetherOnDate(day, SAT2, { allSlots: plain, ctx: CTX })).toBe(day);
    expect(applyTogetherForTeacher(day, SAT2, "香川", { allSlots: plain, ctx: CTX })).toBe(day);
    expect(withTogetherFollowers(day, plain)).toBe(day);
  });
});

describe("isSlotRunningOn", () => {
  it("曜日・終講日・休講日・テスト期間・コマ休講・時間割の期間で決める", () => {
    expect(isSlotRunningOn(MID, SAT1, CTX)).toBe(true);
    expect(isSlotRunningOn(MID, SAT2, CTX)).toBe(false); // 終講後
    expect(isSlotRunningOn(HIGH, SAT2, CTX)).toBe(true);
    expect(isSlotRunningOn(MID, "2026-12-11", CTX)).toBe(false); // 金曜
    const holidays = [{ date: SAT1, label: "休講", scope: ["中学部"], targetGrades: [] }];
    expect(isSlotRunningOn(MID, SAT1, { ...CTX, holidays })).toBe(false);
    expect(isSlotRunningOn(HIGH, SAT1, { ...CTX, holidays })).toBe(true);
    const adjustments = [{ id: 1, type: "cancel", date: SAT1, slotId: 732 }];
    expect(isSlotRunningOn(MID, SAT1, { ...CTX, adjustments })).toBe(false);
    const timetables = [{ id: 3, name: "2学期", startDate: "2026-08-25", endDate: "2026-12-13" }];
    expect(isSlotRunningOn(HIGH, SAT2, { ...CTX, timetables })).toBe(false);
    expect(isSlotRunningOn(MID, SAT1, { isOffForGrade: () => true })).toBe(false);
  });
});

describe("togetherStateOn / applyTogetherOnDate", () => {
  it("両方実施の日は何も変えない", () => {
    expect(togetherStateOn(HIGH, SAT1, { allSlots: SLOTS, ctx: CTX })).toBeNull();
    expect(togetherStateOn(MID, SAT1, { allSlots: SLOTS, ctx: CTX })).toBeNull();
    const day = [MID, HIGH, OTHER];
    expect(applyTogetherOnDate(day, SAT1, { allSlots: SLOTS, ctx: CTX })).toBe(day);
  });

  it("高校側だけの日は高校側に中学側のその日の担当を入れる (「高のみ」)", () => {
    expect(togetherStateOn(HIGH, SAT2, { allSlots: SLOTS, ctx: CTX })).toEqual({
      role: "follower",
      lead: MID,
    });
    const out = applyTogetherOnDate([HIGH, OTHER], SAT2, { allSlots: SLOTS, ctx: CTX });
    expect(out[0]).toMatchObject({
      id: 734,
      teacher: "香川·福江·川井",
      togetherAlone: "follower",
      togetherLeadId: 732,
    });
    expect(togetherAloneLabel(out[0])).toBe("高のみ");
    expect(out[1]).toBe(OTHER);
    // 保存済みのコマは書き換えない
    expect(HIGH.teacher).toBe("");
  });

  it("中学側だけの日は中学側に「中のみ」を付ける", () => {
    const holidays = [{ date: SAT1, label: "高校部休講", scope: ["高校部"], targetGrades: [] }];
    const ctx = { ...CTX, holidays };
    expect(togetherStateOn(MID, SAT1, { allSlots: SLOTS, ctx })).toMatchObject({ role: "lead" });
    const out = applyTogetherOnDate([MID], SAT1, { allSlots: SLOTS, ctx });
    expect(out[0]).toMatchObject({ id: 732, togetherAlone: "lead", teacher: MID.teacher });
    expect(togetherAloneLabel(out[0])).toBe("中のみ");
  });

  it("担当の切り替え・隔週は中学側のその日の担当に従う", () => {
    const lead = {
      ...MID,
      teacherChanges: [{ from: "2026-12-19", teacher: "香川·川井" }],
    };
    const follower = { ...HIGH, teacherChanges: [{ from: "2026-09-01", teacher: "誰か" }] };
    const slots = [lead, follower];
    expect(togetherLeadTeachersOn(lead, SAT2, CTX)).toEqual(["香川", "川井"]);
    const [lent] = applyTogetherOnDate([follower], SAT2, { allSlots: slots, ctx: CTX });
    expect(lent.teacher).toBe("香川·川井");
    // 付いていく側の担当の切り替えは使わない (担当は中学側だけで持つ)
    expect(lent.teacherChanges).toBeUndefined();
  });
});

describe("applyTogetherForTeacher (講師の予定)", () => {
  const mine = withTogetherFollowers([MID], SLOTS);

  it("講師の予定には付いていく側も候補に載せる", () => {
    expect(mine.map((s) => s.id)).toEqual([732, 734]);
  });

  it("両方実施の日は中学側の 1 行だけ (タグなし)", () => {
    const out = applyTogetherForTeacher(mine, SAT1, "香川", { allSlots: SLOTS, ctx: CTX });
    expect(out.map((s) => s.id)).toEqual([732]);
    expect(out[0].togetherAlone).toBeUndefined();
  });

  it("高校側だけの日は高校側の 1 行 (「高のみ」)、中学側は出さない", () => {
    // 月間・週間では中学側は終講で既に外れているが、残っていても 2 行にしない
    const out = applyTogetherForTeacher(mine, SAT2, "福江", { allSlots: SLOTS, ctx: CTX });
    expect(out.map((s) => s.id)).toEqual([734]);
    expect(out[0]).toMatchObject({ togetherAlone: "follower", teacher: "香川·福江·川井" });
  });

  it("中学側の担当でない講師には高校側を出さない", () => {
    const out = applyTogetherForTeacher([HIGH], SAT2, "奥村", { allSlots: SLOTS, ctx: CTX });
    expect(out).toEqual([]);
  });

  it("中学側だけの日は「中のみ」", () => {
    const holidays = [{ date: SAT1, label: "高校部休講", scope: ["高校部"], targetGrades: [] }];
    const out = applyTogetherForTeacher(mine, SAT1, "川井", {
      allSlots: SLOTS,
      ctx: { ...CTX, holidays },
    });
    expect(out.map((s) => [s.id, s.togetherAlone])).toEqual([[732, "lead"]]);
  });
});

describe("結び付けの後始末", () => {
  it("相手のコマを消したら結び付けを外す", () => {
    const { slots, unlinkedIds } = unlinkTogetherTo([HIGH, OTHER], [732]);
    expect(unlinkedIds).toEqual([734]);
    expect(slots[0].togetherSlotId).toBeUndefined();
    expect(slots[1]).toBe(OTHER);
    const same = [HIGH, OTHER];
    expect(unlinkTogetherTo(same, [900]).slots).toBe(same);
  });

  it("相手の居ない結び付けを外す (相手が居れば同じ配列)", () => {
    expect(stripDanglingTogether(SLOTS)).toBe(SLOTS);
    const out = stripDanglingTogether([HIGH, OTHER]);
    expect(out[0].togetherSlotId).toBeUndefined();
  });

  it("複製では新しいコマ同士に付け替え、相手が複製されなければ外す", () => {
    const idMap = new Map([
      [732, 828],
      [734, 830],
    ]);
    expect(remapTogetherSlotId({ ...HIGH, id: 830 }, idMap).togetherSlotId).toBe(828);
    expect(remapTogetherSlotId({ ...HIGH, id: 830 }, new Map()).togetherSlotId).toBeUndefined();
    expect(remapTogetherSlotId(OTHER, idMap)).toBe(OTHER);
  });
});

describe("コマの編集画面の候補と検証", () => {
  it("同じ時間割・同じ曜日のコマを、同じ時刻のものを先に並べる", () => {
    const other = { ...OTHER, id: 901, timetableId: 4 };
    const friday = { ...OTHER, id: 902, day: "金" };
    const { same, others } = togetherCandidates(HIGH, [MID, HIGH, OTHER, other, friday]);
    expect(same.map((s) => s.id)).toEqual([732]);
    expect(others.map((s) => s.id)).toEqual([900]);
  });

  it("付いていく側のコマは候補にしない (連鎖させない)", () => {
    const another = { ...HIGH, id: 735, grade: "高3" };
    const { same } = togetherCandidates(another, [MID, HIGH, another]);
    expect(same.map((s) => s.id)).toEqual([732]);
  });

  it("保存できない結び付けを止める", () => {
    expect(validateTogether(HIGH, SLOTS)).toBeNull();
    expect(validateTogether({ ...HIGH, togetherSlotId: 999 }, SLOTS)).toMatch(/見つかりません/);
    expect(validateTogether({ ...HIGH, day: "金" }, SLOTS)).toMatch(/同じ曜日/);
    expect(validateTogether({ ...HIGH, timetableId: 4 }, SLOTS)).toMatch(/同じ時間割/);
    // 担当を持つ側 (ほかのコマが結び付いている) は、ほかのコマに結び付けられない
    expect(validateTogether({ ...MID, togetherSlotId: 900 }, SLOTS)).toMatch(/担当を持つ側/);
    // 付いていく側のコマ (OTHER → MID) を相手には選べない
    const withFollower = [{ ...OTHER, togetherSlotId: 732 }, MID, HIGH];
    expect(validateTogether(HIGH, withFollower)).toBeNull();
    expect(validateTogether({ ...HIGH, togetherSlotId: 900 }, withFollower)).toMatch(
      /ほかのコマに結び付いています/
    );
  });
});
