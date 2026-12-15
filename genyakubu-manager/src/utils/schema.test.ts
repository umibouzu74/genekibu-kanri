import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  isBiweeklyAnchor,
  isCardForget,
  isCutoffGroup,
  isDaySchedule,
  isExamPeriod,
  isExamPrepSchedule,
  isExtraLesson,
  isFuzokuPlan,
  isHandoverNote,
  isHoliday,
  isOffsiteLesson,
  isPartTimeStaffObject,
  isScheduleAdjustment,
  isSlot,
  isSpecialEvent,
  isSub,
  isSubject,
  isSubjectCategory,
  isYobikoEvent,
  isYoteihyoConfirmation,
  isYoteihyoMappingEntry,
  migrateExportBundle,
  nextNumericId,
  validateExportBundle,
} from "./schema";

const goodSlot = {
  id: 1,
  day: "月",
  time: "19:00-20:20",
  grade: "中1",
  cls: "S",
  room: "601",
  subj: "英語",
  teacher: "山田",
  note: "",
};

const goodHoliday = { date: "2026-01-01", label: "元日", scope: ["全部"] };

const goodSub = {
  id: 1,
  date: "2026-04-10",
  slotId: 1,
  originalTeacher: "山田",
  substitute: "鈴木",
  status: "confirmed",
  memo: "",
};

describe("type guards", () => {
  it("isSlot accepts a valid slot", () => {
    expect(isSlot(goodSlot)).toBe(true);
  });

  it("isSlot accepts a slot with valid biweeklyAnchors", () => {
    expect(
      isSlot({
        ...goodSlot,
        biweeklyAnchors: [{ date: "2026-04-06", weekType: "A" }],
      })
    ).toBe(true);
  });

  it("isSlot accepts a slot with empty biweeklyAnchors", () => {
    expect(isSlot({ ...goodSlot, biweeklyAnchors: [] })).toBe(true);
  });

  it("isSlot accepts a slot without biweeklyAnchors (undefined)", () => {
    expect(isSlot({ ...goodSlot, biweeklyAnchors: undefined })).toBe(true);
  });

  it("isSlot rejects a slot with invalid biweeklyAnchors", () => {
    expect(isSlot({ ...goodSlot, biweeklyAnchors: "bad" })).toBe(false);
    expect(
      isSlot({ ...goodSlot, biweeklyAnchors: [{ date: "2026-04-06" }] })
    ).toBe(false); // missing weekType
  });

  it("isSlot rejects a slot without id", () => {
    expect(isSlot({ ...goodSlot, id: undefined })).toBe(false);
  });

  it("isSlot rejects non-objects", () => {
    expect(isSlot(null)).toBe(false);
    expect(isSlot("nope")).toBe(false);
    expect(isSlot([])).toBe(false);
  });

  it("isHoliday requires a date string", () => {
    expect(isHoliday(goodHoliday)).toBe(true);
    expect(isHoliday({ label: "x" })).toBe(false);
  });

  it("isHoliday accepts new-format with targetGrades and subjKeywords", () => {
    expect(
      isHoliday({
        id: 1,
        date: "2026-06-04",
        label: "高松西試験",
        scope: ["高校部"],
        targetGrades: ["高1"],
        subjKeywords: ["高松西"],
      })
    ).toBe(true);
  });

  it("isHoliday rejects invalid targetGrades", () => {
    expect(isHoliday({ date: "2026-01-01", targetGrades: "bad" })).toBe(false);
  });

  it("isSub accepts numeric and string slotId", () => {
    expect(isSub(goodSub)).toBe(true);
    expect(isSub({ ...goodSub, slotId: "abc" })).toBe(true);
    expect(isSub({ ...goodSub, slotId: null })).toBe(false);
  });

  it("isSubjectCategory requires id and name", () => {
    expect(isSubjectCategory({ id: 1, name: "文系" })).toBe(true);
    expect(isSubjectCategory({ id: 1, name: "文系", color: "#c44" })).toBe(true);
    expect(isSubjectCategory({ name: "文系" })).toBe(false);
    expect(isSubjectCategory({ id: 1 })).toBe(false);
  });

  it("isSubject requires id, name and numeric categoryId", () => {
    expect(isSubject({ id: 1, name: "英語", categoryId: 1 })).toBe(true);
    expect(isSubject({ id: 1, name: "英語" })).toBe(false);
    expect(isSubject({ id: 1, name: "英語", categoryId: "1" })).toBe(false);
  });

  it("isPartTimeStaffObject requires name and subjectIds array", () => {
    expect(isPartTimeStaffObject({ name: "田中", subjectIds: [] })).toBe(true);
    expect(isPartTimeStaffObject({ name: "田中", subjectIds: [1, 2] })).toBe(true);
    expect(isPartTimeStaffObject({ name: "田���" })).toBe(false);
    expect(isPartTimeStaffObject("田中")).toBe(false);
  });

  it("isBiweeklyAnchor requires date string and weekType 'A'", () => {
    expect(isBiweeklyAnchor({ date: "2026-04-06", weekType: "A" })).toBe(true);
    expect(isBiweeklyAnchor({ date: "2026-04-06", weekType: "B" })).toBe(false);
    expect(isBiweeklyAnchor({ date: "2026-04-06" })).toBe(false);
    expect(isBiweeklyAnchor({ weekType: "A" })).toBe(false);
    expect(isBiweeklyAnchor("2026-04-06")).toBe(false);
    expect(isBiweeklyAnchor(null)).toBe(false);
  });

  it("isScheduleAdjustment requires id, date, type, slotId", () => {
    expect(
      isScheduleAdjustment({ id: 1, date: "2026-04-10", type: "move", slotId: 3, memo: "" })
    ).toBe(true);
    expect(
      isScheduleAdjustment({ id: 2, date: "2026-04-10", type: "combine", slotId: 3, combineSlotIds: [4] })
    ).toBe(true);
    expect(
      isScheduleAdjustment({
        id: 3,
        date: "2026-04-10",
        type: "reschedule",
        slotId: 3,
        targetDate: "2026-04-17",
        targetTime: "19:00-20:20",
        memo: "",
      })
    ).toBe(true);
    // reschedule は targetDate が ISO 形式必須
    expect(
      isScheduleAdjustment({
        id: 4,
        date: "2026-04-10",
        type: "reschedule",
        slotId: 3,
        memo: "",
      })
    ).toBe(false);
    expect(
      isScheduleAdjustment({
        id: 5,
        date: "2026-04-10",
        type: "reschedule",
        slotId: 3,
        targetDate: "not-a-date",
        memo: "",
      })
    ).toBe(false);
    // targetTeacher は文字列のみ
    expect(
      isScheduleAdjustment({
        id: 6,
        date: "2026-04-10",
        type: "reschedule",
        slotId: 3,
        targetDate: "2026-04-17",
        targetTeacher: 123,
        memo: "",
      })
    ).toBe(false);
    expect(
      isScheduleAdjustment({ id: 1, date: "2026-04-10", type: "cancel", slotId: 3 })
    ).toBe(true); // "cancel" = コマ休講 (v18)
    expect(
      isScheduleAdjustment({ id: 1, date: "2026-04-10", type: "skip", slotId: 3 })
    ).toBe(false); // unknown type
    expect(
      isScheduleAdjustment({ date: "2026-04-10", type: "move", slotId: 3 })
    ).toBe(false); // missing id
    expect(isScheduleAdjustment(null)).toBe(false);
  });

  it("isExamPeriod requires id, name, startDate, endDate, targetGrades", () => {
    expect(
      isExamPeriod({
        id: 1,
        name: "1学期中間テスト",
        startDate: "2026-05-08",
        endDate: "2026-05-14",
        targetGrades: ["中1", "中2", "中3"],
      })
    ).toBe(true);
    expect(
      isExamPeriod({
        id: 2,
        name: "期末テスト",
        startDate: "2026-06-20",
        endDate: "2026-06-26",
        targetGrades: [],
      })
    ).toBe(true); // empty = all grades
    expect(
      isExamPeriod({ name: "テスト", startDate: "2026-05-08", endDate: "2026-05-14", targetGrades: [] })
    ).toBe(false); // missing id
    expect(
      isExamPeriod({ id: 1, startDate: "2026-05-08", endDate: "2026-05-14", targetGrades: [] })
    ).toBe(false); // missing name
    expect(
      isExamPeriod({ id: 1, name: "テスト", startDate: "2026-05-08", endDate: "2026-05-14" })
    ).toBe(false); // missing targetGrades
    expect(isExamPeriod(null)).toBe(false);
  });

  it("isExamPeriod: 考査日は日付の文字列の配列、出典は文字列", () => {
    const base = { id: 1, name: "桜井2学期中間", startDate: "2026-10-06", endDate: "2026-10-16", targetGrades: [] };
    expect(isExamPeriod({ ...base, examDates: ["2026-10-13", "2026-10-14"], source: "2026桜井" })).toBe(true);
    expect(isExamPeriod({ ...base, examDates: "2026-10-13" })).toBe(false);
    expect(isExamPeriod({ ...base, examDates: ["10/13"] })).toBe(false);
    expect(isExamPeriod({ ...base, source: 1 })).toBe(false);
  });

  it("isExamPrepSchedule requires examPeriodId and days with valid periods", () => {
    expect(
      isExamPrepSchedule({
        examPeriodId: 1,
        days: [
          {
            date: "2026-05-08",
            periods: [{ no: 1, start: "18:00", end: "18:50" }],
            assignments: { 福武: [1] },
          },
        ],
      })
    ).toBe(true);
    // assignments 欠落は許容（Firebase RTDB が空オブジェクトを破棄するため）
    expect(
      isExamPrepSchedule({
        examPeriodId: 1,
        days: [
          { date: "2026-05-08", periods: [{ no: 1, start: "18:00", end: "18:50" }] },
        ],
      })
    ).toBe(true);
    // 値が配列でない assignments は不正
    expect(
      isExamPrepSchedule({
        examPeriodId: 1,
        days: [
          {
            date: "2026-05-08",
            periods: [{ no: 1, start: "18:00", end: "18:50" }],
            assignments: { 福武: "not-an-array" },
          },
        ],
      })
    ).toBe(false);
    expect(isExamPrepSchedule(null)).toBe(false);
    expect(isExamPrepSchedule({ examPeriodId: 1 })).toBe(false); // days 欠落
  });

  it("isSpecialEvent requires id, name, dates, eventType, targetGrades", () => {
    expect(
      isSpecialEvent({
        id: 1,
        name: "修学旅行",
        startDate: "2026-05-08",
        endDate: "2026-05-12",
        eventType: "school",
        targetGrades: ["高2"],
        memo: "",
      })
    ).toBe(true);
    // memo は省略可（migrateSpecialEvents が補完する）
    expect(
      isSpecialEvent({
        id: 1,
        name: "テスト発表",
        startDate: "2026-05-01",
        endDate: "2026-05-01",
        eventType: "jukuTest",
        targetGrades: [],
      })
    ).toBe(true);
    // 不正な eventType は弾く
    expect(
      isSpecialEvent({
        id: 1,
        name: "x",
        startDate: "2026-05-01",
        endDate: "2026-05-01",
        eventType: "bogus",
        targetGrades: [],
      })
    ).toBe(false);
    // targetGrades が配列でない
    expect(
      isSpecialEvent({
        id: 1,
        name: "x",
        startDate: "2026-05-01",
        endDate: "2026-05-01",
        eventType: "other",
        targetGrades: "全部",
      })
    ).toBe(false);
    expect(isSpecialEvent(null)).toBe(false);
  });
});

describe("validateExportBundle", () => {
  it("returns ok for an empty object", () => {
    expect(validateExportBundle({})).toEqual({ ok: true, data: {} });
  });

  it("accepts a well-formed bundle (legacy partTimeStaff)", () => {
    const bundle = {
      schemaVersion: 1,
      slots: [goodSlot],
      holidays: [goodHoliday],
      substitutions: [goodSub],
      partTimeStaff: ["田中"],
      biweeklyBase: "2026-04-01",
    };
    const r = validateExportBundle(bundle);
    expect(r.ok).toBe(true);
    expect(r.data).toEqual(bundle);
  });

  it("accepts a well-formed v2 bundle with subjects", () => {
    const bundle = {
      schemaVersion: 2,
      slots: [goodSlot],
      holidays: [goodHoliday],
      substitutions: [goodSub],
      partTimeStaff: [{ name: "田中", subjectIds: [1, 2] }],
      subjectCategories: [{ id: 1, name: "文系", color: "#c44" }],
      subjects: [{ id: 1, name: "英語", categoryId: 1 }],
      biweeklyBase: "2026-04-01",
    };
    const r = validateExportBundle(bundle);
    expect(r.ok).toBe(true);
    expect(r.data).toEqual(bundle);
  });

  it("rejects malformed partTimeStaff entries", () => {
    const r = validateExportBundle({
      partTimeStaff: ["田中", { name: "山田" }], // subjectIds missing
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("partTimeStaff[1]");
  });

  it("rejects malformed subject categories", () => {
    const r = validateExportBundle({
      subjectCategories: [{ id: 1, name: "文系" }, { name: "理系" }],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("subjectCategories[1]");
  });

  it("rejects malformed subjects", () => {
    const r = validateExportBundle({
      subjects: [{ id: 1, name: "英語", categoryId: 1 }, { id: 2, name: "数学" }],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("subjects[1]");
  });

  it("rejects non-objects", () => {
    expect(validateExportBundle(null).ok).toBe(false);
    expect(validateExportBundle([]).ok).toBe(false);
    expect(validateExportBundle("foo").ok).toBe(false);
  });

  it("reports the bad index for an invalid slot", () => {
    const r = validateExportBundle({
      slots: [goodSlot, { ...goodSlot, teacher: 42 }],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("slots[1]");
  });

  it("reports the bad index for an invalid holiday", () => {
    const r = validateExportBundle({ holidays: [goodHoliday, {}] });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("holidays[1]");
  });

  it("rejects non-array slots", () => {
    const r = validateExportBundle({ slots: "nope" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/slots/);
  });

  it("rejects non-string biweeklyBase", () => {
    const r = validateExportBundle({ biweeklyBase: 123 });
    expect(r.ok).toBe(false);
  });

  it("accepts a well-formed v3 bundle with biweeklyAnchors", () => {
    const bundle = {
      schemaVersion: 3,
      slots: [goodSlot],
      biweeklyAnchors: [
        { date: "2026-04-06", weekType: "A" as const },
        { date: "2026-06-08", weekType: "A" as const },
      ],
    };
    const r = validateExportBundle(bundle);
    expect(r.ok).toBe(true);
  });

  it("accepts an empty biweeklyAnchors array", () => {
    const r = validateExportBundle({ biweeklyAnchors: [] });
    expect(r.ok).toBe(true);
  });

  it("rejects non-array biweeklyAnchors", () => {
    const r = validateExportBundle({ biweeklyAnchors: "bad" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/biweeklyAnchors/);
  });

  it("rejects malformed biweeklyAnchors entries", () => {
    const r = validateExportBundle({
      biweeklyAnchors: [
        { date: "2026-04-06", weekType: "A" },
        { date: "2026-06-08" }, // missing weekType
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("biweeklyAnchors[1]");
  });

  it("accepts a well-formed adjustments array", () => {
    const r = validateExportBundle({
      adjustments: [
        { id: 1, date: "2026-04-10", type: "move", slotId: 3, targetTime: "20:30-21:50", memo: "" },
        { id: 2, date: "2026-04-10", type: "combine", slotId: 3, combineSlotIds: [4], memo: "" },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it("accepts an empty adjustments array", () => {
    const r = validateExportBundle({ adjustments: [] });
    expect(r.ok).toBe(true);
  });

  it("rejects non-array adjustments", () => {
    const r = validateExportBundle({ adjustments: "bad" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/adjustments/);
  });

  it("rejects malformed adjustments entries", () => {
    const r = validateExportBundle({
      adjustments: [
        { id: 1, date: "2026-04-10", type: "move", slotId: 3 },
        { date: "2026-04-10", type: "move", slotId: 3 }, // missing id
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("adjustments[1]");
  });

  it("accepts a well-formed examPeriods array", () => {
    const r = validateExportBundle({
      examPeriods: [
        { id: 1, name: "1学期中間テスト", startDate: "2026-05-08", endDate: "2026-05-14", targetGrades: ["中1", "中2"] },
        { id: 2, name: "期末テスト", startDate: "2026-06-20", endDate: "2026-06-26", targetGrades: [] },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it("accepts an empty examPeriods array", () => {
    const r = validateExportBundle({ examPeriods: [] });
    expect(r.ok).toBe(true);
  });

  it("rejects non-array examPeriods", () => {
    const r = validateExportBundle({ examPeriods: "bad" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/examPeriods/);
  });

  it("rejects malformed examPeriods entries", () => {
    const r = validateExportBundle({
      examPeriods: [
        { id: 1, name: "テスト", startDate: "2026-05-08", endDate: "2026-05-14", targetGrades: [] },
        { name: "テスト2", startDate: "2026-06-01", endDate: "2026-06-07", targetGrades: [] }, // missing id
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.path).toBe("examPeriods[1]");
  });
});

describe("migrateExportBundle", () => {
  // クラウド (RTDB) は空配列・null をキーごと消すので、クラウドの値をそのまま
  // 書き出したバックアップには grades: [] / date: null が無い (2026-12-16 の
  // 実際のバックアップが「timetables[0] の形式が不正です」で読み込めなかった)
  it("クラウドが消した時間割の grades・学年グループの date を補って読める", () => {
    const raw = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      timetables: [
        { id: 1, name: "2026 1学期", type: "regular", startDate: "2026-04-07", endDate: "2026-08-24" },
        { id: 2, name: "新しい時間割", type: "regular" },
      ],
      displayCutoff: {
        groups: [
          { label: "中1・2", grades: ["中1", "中2"], startDate: "2026-08-25" },
          { label: "中1・2", grades: ["中1"], date: "2026-08-24", timetableId: 1 },
        ],
        cohorts: [{ id: "M|中3|土", label: "中3 土", grade: "中3" }],
      },
    };
    const out = migrateExportBundle(raw) as Record<string, any>;
    expect(out.timetables[0].grades).toEqual([]);
    expect(out.timetables[1]).toMatchObject({ startDate: null, endDate: null, grades: [] });
    expect(out.displayCutoff.groups[0].date).toBeNull();
    expect(out.displayCutoff.groups[1].date).toBe("2026-08-24");
    expect(out.displayCutoff.cohorts[0].date).toBeNull();
    expect(validateExportBundle(out).ok).toBe(true);
    // 中身のある値は変えない
    expect(out.timetables[0]).toMatchObject({ startDate: "2026-04-07", endDate: "2026-08-24" });
  });

  it("adds schemaVersion on unversioned payloads", () => {
    const out = migrateExportBundle({ slots: [] }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("fills in default scope for holidays without one", () => {
    const out = migrateExportBundle({
      holidays: [{ date: "2026-05-04", label: "みどりの日" }],
    }) as Record<string, unknown>;
    const holidays = out.holidays as Array<Record<string, unknown>>;
    expect(holidays[0].scope).toEqual(["全部"]);
  });

  it("leaves existing scope untouched", () => {
    const out = migrateExportBundle({
      schemaVersion: 1,
      holidays: [{ date: "2026-05-04", label: "x", scope: ["中学部"] }],
    }) as Record<string, unknown>;
    const holidays = out.holidays as Array<Record<string, unknown>>;
    expect(holidays[0].scope).toEqual(["中学部"]);
  });

  it("passes through non-object inputs unchanged", () => {
    expect(migrateExportBundle(null)).toBe(null);
    expect(migrateExportBundle("x")).toBe("x");
  });

  it("v1 → v2: converts partTimeStaff from string[] to object array", () => {
    const out = migrateExportBundle({
      schemaVersion: 1,
      partTimeStaff: ["福武", "河野"],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.partTimeStaff).toEqual([
      { name: "福武", subjectIds: [] },
      { name: "河野", subjectIds: [] },
    ]);
  });

  it("v1 → v2: initialises subjectCategories and subjects as empty arrays", () => {
    const out = migrateExportBundle({
      schemaVersion: 1,
      partTimeStaff: [],
    }) as Record<string, unknown>;
    expect(out.subjectCategories).toEqual([]);
    expect(out.subjects).toEqual([]);
  });

  it("v1 → v2: preserves already-migrated object partTimeStaff", () => {
    const out = migrateExportBundle({
      schemaVersion: 1,
      partTimeStaff: [{ name: "福武", subjectIds: [1, 2] }],
    }) as Record<string, unknown>;
    expect(out.partTimeStaff).toEqual([{ name: "福武", subjectIds: [1, 2] }]);
  });

  it("v1 → v2: migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 0,
      partTimeStaff: ["福武"],
      holidays: [{ date: "2026-05-04", label: "みどりの日" }],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("v2 → v3: converts biweeklyBase to biweeklyAnchors", () => {
    const out = migrateExportBundle({
      schemaVersion: 2,
      biweeklyBase: "2026-04-06",
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.biweeklyAnchors).toEqual([
      { date: "2026-04-06", weekType: "A" },
    ]);
    // biweeklyBase is preserved for backward compat
    expect(out.biweeklyBase).toBe("2026-04-06");
  });

  it("v2 → v3: initialises empty biweeklyAnchors when biweeklyBase is empty", () => {
    const out = migrateExportBundle({
      schemaVersion: 2,
      biweeklyBase: "",
    }) as Record<string, unknown>;
    expect(out.biweeklyAnchors).toEqual([]);
  });

  it("v2 → v3: initialises empty biweeklyAnchors when biweeklyBase is absent", () => {
    const out = migrateExportBundle({
      schemaVersion: 2,
    }) as Record<string, unknown>;
    expect(out.biweeklyAnchors).toEqual([]);
  });

  it("v2 → v3: migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 2,
      biweeklyBase: "2026-04-06",
      partTimeStaff: [{ name: "福武", subjectIds: [] }],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("full migration v0 → v3 produces valid bundle", () => {
    const out = migrateExportBundle({
      partTimeStaff: ["福武"],
      holidays: [{ date: "2026-05-04", label: "みどりの日" }],
      biweeklyBase: "2026-04-06",
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
    const data = v.data!;
    expect(data.biweeklyAnchors).toEqual([
      { date: "2026-04-06", weekType: "A" },
    ]);
  });

  it("v4 → v5: preserves slots with per-slot biweeklyAnchors", () => {
    const slotWithAnchors = {
      ...goodSlot,
      note: "隔週(河野)",
      biweeklyAnchors: [{ date: "2026-06-08", weekType: "A" }],
    };
    const out = migrateExportBundle({
      schemaVersion: 4,
      slots: [slotWithAnchors],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const slots = out.slots as Array<Record<string, unknown>>;
    expect(slots[0].biweeklyAnchors).toEqual([
      { date: "2026-06-08", weekType: "A" },
    ]);
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("v4 → v5: slots without biweeklyAnchors remain valid", () => {
    const out = migrateExportBundle({
      schemaVersion: 4,
      slots: [goodSlot],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("v5 → v6: adds empty examPeriods when missing", () => {
    const out = migrateExportBundle({
      schemaVersion: 5,
      slots: [goodSlot],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.examPeriods).toEqual([]);
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("v5 → v6: preserves existing examPeriods", () => {
    const existing = [
      { id: 1, name: "中間テスト", startDate: "2026-05-08", endDate: "2026-05-14", targetGrades: ["中1"] },
    ];
    const out = migrateExportBundle({
      schemaVersion: 5,
      examPeriods: existing,
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.examPeriods).toEqual(existing);
  });
});

describe("v6 → v7 migration: CutoffGroup startDate", () => {
  it("adds startDate: null to existing cutoff groups", () => {
    const out = migrateExportBundle({
      schemaVersion: 6,
      displayCutoff: {
        groups: [
          { label: "中1・2", grades: ["中1", "中2"], date: "2026-07-18" },
          { label: "高3", grades: ["高3"], date: null },
        ],
      },
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const dc = out.displayCutoff as { groups: Array<{ startDate: unknown; date: unknown }> };
    expect(dc.groups[0].startDate).toBe(null);
    expect(dc.groups[0].date).toBe("2026-07-18");
    expect(dc.groups[1].startDate).toBe(null);
    expect(dc.groups[1].date).toBe(null);
  });

  it("preserves existing startDate if present", () => {
    const out = migrateExportBundle({
      schemaVersion: 6,
      displayCutoff: {
        groups: [
          { label: "中", grades: ["中1"], startDate: "2026-04-01", date: "2026-07-18" },
        ],
      },
    }) as Record<string, unknown>;
    const dc = out.displayCutoff as { groups: Array<{ startDate: unknown }> };
    expect(dc.groups[0].startDate).toBe("2026-04-01");
  });
});

describe("isCutoffGroup with startDate", () => {
  it("accepts group with startDate", () => {
    expect(isCutoffGroup({ label: "中", grades: ["中1"], startDate: "2026-04-01", date: null })).toBe(true);
  });

  it("accepts group with null startDate", () => {
    expect(isCutoffGroup({ label: "中", grades: ["中1"], startDate: null, date: null })).toBe(true);
  });

  it("accepts group without startDate (undefined)", () => {
    expect(isCutoffGroup({ label: "中", grades: ["中1"], date: null })).toBe(true);
  });

  it("rejects group with invalid startDate", () => {
    expect(isCutoffGroup({ label: "中", grades: ["中1"], startDate: 123, date: null })).toBe(false);
  });
});

describe("isCutoffGroup with orientationFirstDay", () => {
  it("accepts boolean orientationFirstDay", () => {
    expect(
      isCutoffGroup({ label: "中", grades: ["中1"], date: null, orientationFirstDay: false })
    ).toBe(true);
    expect(
      isCutoffGroup({ label: "中", grades: ["中1"], date: null, orientationFirstDay: true })
    ).toBe(true);
  });

  it("accepts missing / null orientationFirstDay (従来データ)", () => {
    expect(isCutoffGroup({ label: "中", grades: ["中1"], date: null })).toBe(true);
    expect(
      isCutoffGroup({ label: "中", grades: ["中1"], date: null, orientationFirstDay: null })
    ).toBe(true);
  });

  it("rejects non-boolean orientationFirstDay", () => {
    expect(
      isCutoffGroup({ label: "中", grades: ["中1"], date: null, orientationFirstDay: "yes" })
    ).toBe(false);
  });
});

describe("v7 → v8 migration: Holiday id, targetGrades, subjKeywords", () => {
  it("adds id, targetGrades, subjKeywords to holidays without them", () => {
    const out = migrateExportBundle({
      schemaVersion: 7,
      holidays: [
        { date: "2026-06-04", label: "休講", scope: ["高校部"] },
        { date: "2026-06-05", label: "テスト", scope: ["全部"] },
      ],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const holidays = out.holidays as Array<Record<string, unknown>>;
    expect(holidays[0].id).toBe(1);
    expect(holidays[0].targetGrades).toEqual([]);
    expect(holidays[0].subjKeywords).toEqual([]);
    expect(holidays[1].id).toBe(2);
  });

  it("preserves existing id, targetGrades, subjKeywords", () => {
    const out = migrateExportBundle({
      schemaVersion: 7,
      holidays: [
        { id: 99, date: "2026-06-04", label: "x", scope: ["高校部"], targetGrades: ["高1"], subjKeywords: ["高松西"] },
      ],
    }) as Record<string, unknown>;
    const holidays = out.holidays as Array<Record<string, unknown>>;
    expect(holidays[0].id).toBe(99);
    expect(holidays[0].targetGrades).toEqual(["高1"]);
    expect(holidays[0].subjKeywords).toEqual(["高松西"]);
  });

  it("v7 migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 7,
      holidays: [{ date: "2026-06-04", label: "休講", scope: ["高校部"] }],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });
});

describe("v8 → v9 migration: classSets 初期化", () => {
  it("adds empty classSets when missing", () => {
    const out = migrateExportBundle({
      schemaVersion: 8,
      slots: [],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.classSets).toEqual([]);
  });

  it("preserves existing classSets", () => {
    const existing = [
      { id: 1, label: "中3 数学", slotIds: [100, 101] },
    ];
    const out = migrateExportBundle({
      schemaVersion: 8,
      classSets: existing,
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.classSets).toEqual(existing);
  });

  it("v8 migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 8,
      slots: [],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("rejects classSets with malformed entries", () => {
    const bundle = {
      schemaVersion: 9,
      classSets: [{ id: "not-a-number", label: "x", slotIds: [1] }],
    };
    const v = validateExportBundle(bundle);
    expect(v.ok).toBe(false);
  });
});

describe("v12 → v13 migration: specialEvents 初期化", () => {
  it("adds empty specialEvents when missing", () => {
    const out = migrateExportBundle({
      schemaVersion: 12,
      slots: [],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.specialEvents).toEqual([]);
  });

  it("preserves existing specialEvents", () => {
    const existing = [
      {
        id: 1,
        name: "修学旅行",
        startDate: "2026-05-08",
        endDate: "2026-05-12",
        eventType: "school",
        targetGrades: ["高2"],
        memo: "",
      },
    ];
    const out = migrateExportBundle({
      schemaVersion: 12,
      specialEvents: existing,
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.specialEvents).toEqual(existing);
  });

  it("v12 migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 12,
      slots: [],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });
});

describe("isExtraLesson (追加授業)", () => {
  const good = {
    id: 1,
    date: "2026-07-25",
    time: "18:30-19:30",
    grade: "中3",
    subj: "英語",
    teacher: "堀上",
  };

  it("必須フィールドが揃っていれば true (任意フィールドは省略可)", () => {
    expect(isExtraLesson(good)).toBe(true);
    expect(
      isExtraLesson({ ...good, cls: "A", room: "601", label: "夏期講習", note: "m" })
    ).toBe(true);
    expect(isExtraLesson({ ...good, teacher: "" })).toBe(true); // 担当未定も可
  });

  it("必須欠落 / 型不正 / 非 ISO 日付は false", () => {
    expect(isExtraLesson({ ...good, id: "1" })).toBe(false);
    expect(isExtraLesson({ ...good, date: "7/25" })).toBe(false);
    expect(isExtraLesson({ ...good, time: undefined })).toBe(false);
    expect(isExtraLesson({ ...good, subj: 1 })).toBe(false);
    expect(isExtraLesson({ ...good, label: 5 })).toBe(false);
    expect(isExtraLesson(null)).toBe(false);
  });
});

describe("v14 → v15 migration: extraLessons 初期化", () => {
  it("adds empty extraLessons when missing", () => {
    const out = migrateExportBundle({
      schemaVersion: 14,
      slots: [],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.extraLessons).toEqual([]);
  });

  it("preserves existing extraLessons", () => {
    const existing = [
      {
        id: 1,
        date: "2026-07-25",
        time: "18:30-19:30",
        grade: "中3",
        subj: "プレップ",
        teacher: "香川",
        label: "夏期講習",
      },
    ];
    const out = migrateExportBundle({
      schemaVersion: 14,
      extraLessons: existing,
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.extraLessons).toEqual(existing);
  });

  it("v14 migrated bundle passes validation", () => {
    const out = migrateExportBundle({ schemaVersion: 14, slots: [] });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("validateExportBundle rejects malformed extraLessons", () => {
    const v = validateExportBundle({
      extraLessons: [{ id: 1, date: "bad", time: "18:30", grade: "中3", subj: "英語", teacher: "" }],
    });
    expect(v.ok).toBe(false);
    expect(v.error).toContain("extraLessons[0]");
  });
});

describe("isDaySchedule (特別時程)", () => {
  const good = {
    id: 1,
    date: "2026-10-07",
    label: "附属 50分授業 (17:00開始)",
    targetGrades: ["附中1", "附中2", "附中3", "附中"],
    timeMap: [{ from: "16:25-17:25", to: "17:00-17:50" }],
    cancelTimes: [],
    memo: "",
  };

  it("必須フィールドが揃っていれば true (配列フィールドは省略可 — RTDB drop)", () => {
    expect(isDaySchedule(good)).toBe(true);
    expect(
      isDaySchedule({ id: 1, date: "2026-10-07", label: "1限カット" })
    ).toBe(true);
  });

  it("必須欠落 / 型不正 / 非 ISO 日付は false", () => {
    expect(isDaySchedule({ ...good, id: "1" })).toBe(false);
    expect(isDaySchedule({ ...good, date: "10/7" })).toBe(false);
    expect(isDaySchedule({ ...good, label: 5 })).toBe(false);
    expect(isDaySchedule({ ...good, targetGrades: [1] })).toBe(false);
    expect(isDaySchedule({ ...good, timeMap: [{ from: "16:25" }] })).toBe(false);
    expect(isDaySchedule({ ...good, cancelTimes: "16:25-17:25" })).toBe(false);
    expect(isDaySchedule(null)).toBe(false);
  });
});

describe("v15 → v16 migration: daySchedules 初期化", () => {
  it("adds empty daySchedules when missing", () => {
    const out = migrateExportBundle({
      schemaVersion: 15,
      slots: [],
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.daySchedules).toEqual([]);
  });

  it("preserves existing daySchedules", () => {
    const existing = [
      {
        id: 1,
        date: "2026-10-07",
        label: "附属 1限カット",
        targetGrades: ["附中1"],
        timeMap: [],
        cancelTimes: ["16:25-17:25"],
        memo: "",
      },
    ];
    const out = migrateExportBundle({
      schemaVersion: 15,
      daySchedules: existing,
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out.daySchedules).toEqual(existing);
  });

  it("v15 migrated bundle passes validation", () => {
    const out = migrateExportBundle({ schemaVersion: 15, slots: [] });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("validateExportBundle rejects malformed daySchedules", () => {
    const v = validateExportBundle({
      daySchedules: [{ id: 1, date: "bad", label: "x" }],
    });
    expect(v.ok).toBe(false);
    expect(v.error).toContain("daySchedules[0]");
  });
});

describe("v18 → v19: fuzokuPlan (附属の授業予定)", () => {
  const plan = {
    notes: { "2026-10-07": { bus: "12:30×2 12:40×1", memo: "3時間授業" } },
    tests: { "2026-10-07": { 附中1: { subjects: ["英", "数"] }, 附中2: { none: true } } },
  };

  it("旧いバックアップには既定値を埋めない (読み込んでも今のメモを消さない)", () => {
    const out = migrateExportBundle({ schemaVersion: 18, slots: [] }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect("fuzokuPlan" in out).toBe(false);
    expect(validateExportBundle(out).ok).toBe(true);
  });

  it("既存の fuzokuPlan はそのまま通る", () => {
    const out = migrateExportBundle({ schemaVersion: 18, fuzokuPlan: plan }) as Record<
      string,
      unknown
    >;
    expect(out.fuzokuPlan).toEqual(plan);
    expect(validateExportBundle(out).ok).toBe(true);
  });

  it("isFuzokuPlan: RTDB が消した空の map は許す / 形の崩れたものは弾く", () => {
    expect(isFuzokuPlan(plan)).toBe(true);
    expect(isFuzokuPlan({})).toBe(true);
    expect(isFuzokuPlan({ notes: { "10/7": { bus: "15:30" } } })).toBe(false);
    expect(isFuzokuPlan({ notes: { "2026-10-07": { bus: 1530 } } })).toBe(false);
    expect(isFuzokuPlan({ tests: { "2026-10-07": { 附中1: { subjects: "英数" } } } })).toBe(false);
    expect(isFuzokuPlan({ tests: { "2026-10-07": { 附中1: { none: "yes" } } } })).toBe(false);
    expect(isFuzokuPlan([])).toBe(false);
  });

  it("validateExportBundle rejects malformed fuzokuPlan", () => {
    const v = validateExportBundle({ fuzokuPlan: { notes: [] } });
    expect(v.ok).toBe(false);
    expect(v.error).toContain("fuzokuPlan");
  });
});

describe("v19 → v20: handoverNotes (引継ぎメモ)", () => {
  const note = { id: 1, date: "2026-10-01", category: "事務", title: "ズバリ的中の提出催促" };

  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 19 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("handoverNotes");
  });

  it("isHandoverNote: 必須 (id・日付・見出し・分類) と任意項目の型を見る", () => {
    expect(isHandoverNote(note)).toBe(true);
    expect(isHandoverNote({ ...note, body: "9月の会議で告知済み", annual: true })).toBe(true);
    expect(isHandoverNote({ ...note, title: " " })).toBe(false);
    expect(isHandoverNote({ ...note, date: "10/1" })).toBe(false);
    expect(isHandoverNote({ ...note, annual: "yes" })).toBe(false);
  });

  it("validateExportBundle は崩れた handoverNotes を弾く", () => {
    expect(validateExportBundle({ handoverNotes: [note] }).ok).toBe(true);
    const v = validateExportBundle({ handoverNotes: [note, { id: 2 }] });
    expect(v.ok).toBe(false);
    expect(v.path).toBe("handoverNotes[1]");
  });
});

describe("v20 → v21: offsiteLessons (他校舎の授業)", () => {
  const rec = {
    id: 1,
    teacher: "石原",
    place: "村上高松",
    days: ["火", "木"],
    time: "14:50-15:40",
    startDate: "2026-10-01",
  };

  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 20 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("offsiteLessons");
  });

  it("isOffsiteLesson: 終了日未定・RTDB が落とした配列を許し、型の崩れは弾く", () => {
    expect(isOffsiteLesson(rec)).toBe(true);
    expect(isOffsiteLesson({ ...rec, endDate: "2026-10-13", skipDates: ["2026-10-06"], keepOnHolidays: true, memo: "1月？" })).toBe(true);
    // 終了時刻未定 (開始だけ)・終了日の空文字 / null は未定として通す
    expect(isOffsiteLesson({ ...rec, time: "13:30", endDate: "" })).toBe(true);
    expect(isOffsiteLesson({ ...rec, endDate: null })).toBe(true);
    const { days: _d, ...noDays } = rec;
    expect(isOffsiteLesson(noDays)).toBe(true);
    expect(isOffsiteLesson({ ...rec, startDate: "10/1" })).toBe(false);
    expect(isOffsiteLesson({ ...rec, endDate: "1月" })).toBe(false);
    expect(isOffsiteLesson({ ...rec, days: "火木" })).toBe(false);
    expect(isOffsiteLesson({ ...rec, keepOnHolidays: "yes" })).toBe(false);
    expect(isOffsiteLesson({ ...rec, teacher: undefined })).toBe(false);
  });

  it("validateExportBundle は崩れた offsiteLessons を弾く", () => {
    expect(validateExportBundle({ offsiteLessons: [rec] }).ok).toBe(true);
    const v = validateExportBundle({ offsiteLessons: [rec, { id: 2 }] });
    expect(v.ok).toBe(false);
    expect(v.path).toBe("offsiteLessons[1]");
    expect(validateExportBundle({ offsiteLessons: {} }).ok).toBe(false);
  });
});

describe("v24 → v25: yobikoEvents (予備校部の予定)", () => {
  const rec = { id: 1, name: "", startDate: "2026-10-04", endDate: "2026-10-04", kind: "closed" };

  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 24 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("yobikoEvents");
  });

  it("isYobikoEvent: 形だけを見る (終了日の欠け・知らない種別は読み込みで直すので通す)", () => {
    expect(isYobikoEvent(rec)).toBe(true);
    expect(isYobikoEvent({ ...rec, kind: "event", name: "冬期講習Ⅰ期", endDate: "2026-12-27", memo: "❶", source: "S" })).toBe(true);
    expect(isYobikoEvent({ ...rec, kind: "holiday" })).toBe(true);
    expect(isYobikoEvent({ ...rec, endDate: undefined })).toBe(true);
    expect(isYobikoEvent({ ...rec, kind: undefined })).toBe(false);
    expect(isYobikoEvent({ ...rec, startDate: "10/4" })).toBe(false);
    expect(isYobikoEvent({ ...rec, endDate: "12/27" })).toBe(false);
    expect(isYobikoEvent({ ...rec, name: undefined })).toBe(false);
    expect(isYobikoEvent({ ...rec, source: 1 })).toBe(false);
  });

  it("validateExportBundle は崩れた yobikoEvents を弾く", () => {
    expect(validateExportBundle({ yobikoEvents: [rec] }).ok).toBe(true);
    const v = validateExportBundle({ yobikoEvents: [rec, { id: 2 }] });
    expect(v.ok).toBe(false);
    expect(v.path).toBe("yobikoEvents[1]");
    expect(validateExportBundle({ yobikoEvents: {} }).ok).toBe(false);
  });
});

describe("v26 → v27: cardForgets (バイトのカード忘れ)", () => {
  const rec = { id: 1, name: "川井", date: "2026-10-03", missing: "both", inTime: "16:50" };

  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 26 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("cardForgets");
  });

  it("isCardForget: 形だけを見る (知らない種類・読めない時刻は読み込みで直すので通す)", () => {
    expect(isCardForget(rec)).toBe(true);
    expect(isCardForget({ ...rec, missing: "later", inTime: "夕方" })).toBe(true);
    expect(isCardForget({ ...rec, name: " " })).toBe(false);
    expect(isCardForget({ ...rec, date: "10/3" })).toBe(false);
    expect(isCardForget({ ...rec, id: "1" })).toBe(false);
    expect(isCardForget({ ...rec, memo: 1 })).toBe(false);
  });

  it("validateExportBundle は崩れた cardForgets を弾く", () => {
    expect(validateExportBundle({ cardForgets: [rec] }).ok).toBe(true);
    const v = validateExportBundle({ cardForgets: [rec, { id: 2 }] });
    expect(v.ok).toBe(false);
    expect(v.path).toBe("cardForgets[1]");
  });
});

describe("v22 → v23: 予定表チェックの講座の対応・確認済み", () => {
  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 22 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("yoteihyoMapping");
    expect(out).not.toHaveProperty("yoteihyoConfirmed");
  });

  it("isYoteihyoMappingEntry / isYoteihyoConfirmation", () => {
    expect(isYoteihyoMappingEntry({ course: "高1・高2|Speaking/Listening", subjects: ["高3|SpeakingListening"] })).toBe(true);
    expect(isYoteihyoMappingEntry({ course: "高1|高松西高校", skip: true })).toBe(true);
    // RTDB が落とした空の subjects も通す (読み込みで捨てる)
    expect(isYoteihyoMappingEntry({ course: "x" })).toBe(true);
    expect(isYoteihyoMappingEntry({ course: "", skip: true })).toBe(false);
    expect(isYoteihyoMappingEntry({ course: "x", subjects: "高1|a" })).toBe(false);
    expect(isYoteihyoMappingEntry({ course: "x", skip: "yes" })).toBe(false);
    const ok = { date: "2026-10-15", course: "高1|高松西", fp: "1abc", at: "2026-10-16" };
    expect(isYoteihyoConfirmation(ok)).toBe(true);
    expect(isYoteihyoConfirmation({ ...ok, at: undefined })).toBe(true);
    expect(isYoteihyoConfirmation({ ...ok, date: "10/15" })).toBe(false);
    expect(isYoteihyoConfirmation({ ...ok, fp: 1 })).toBe(false);
  });

  it("validateExportBundle は崩れた項目を弾く", () => {
    expect(
      validateExportBundle({
        yoteihyoMapping: [{ course: "a", skip: true }],
        yoteihyoConfirmed: [{ date: "2026-10-15", course: "a", fp: "x" }],
      }).ok
    ).toBe(true);
    const v = validateExportBundle({ yoteihyoConfirmed: [{ date: "2026-10-15", course: "a", fp: "x" }, { date: 1 }] });
    expect(v.ok).toBe(false);
    expect(v.path).toBe("yoteihyoConfirmed[1]");
    expect(validateExportBundle({ yoteihyoMapping: {} }).ok).toBe(false);
  });
});

describe("v13 → v14 migration: displayCutoff.cohorts 初期化", () => {
  it("adds empty cohorts to an existing displayCutoff", () => {
    const out = migrateExportBundle({
      schemaVersion: 13,
      displayCutoff: {
        groups: [{ label: "高3", grades: ["高3"], startDate: null, date: null }],
      },
    }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect((out.displayCutoff as { cohorts: unknown }).cohorts).toEqual([]);
  });

  it("preserves existing cohorts", () => {
    const cohorts = [
      { id: "H|高1|高松西", label: "高1 高松西", grade: "高1", date: "2026-07-10" },
    ];
    const out = migrateExportBundle({
      schemaVersion: 13,
      displayCutoff: {
        groups: [{ label: "高1・2", grades: ["高1", "高2"], startDate: null, date: null }],
        cohorts,
      },
    }) as Record<string, unknown>;
    expect((out.displayCutoff as { cohorts: unknown }).cohorts).toEqual(cohorts);
  });

  it("v13 migrated bundle passes validation", () => {
    const out = migrateExportBundle({
      schemaVersion: 13,
      slots: [],
    });
    const v = validateExportBundle(out);
    expect(v.ok).toBe(true);
  });

  it("rejects displayCutoff with malformed cohort entries", () => {
    const bundle = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      displayCutoff: {
        groups: [{ label: "高3", grades: ["高3"], startDate: null, date: null }],
        cohorts: [{ id: "H|高3|岡広大", label: "高3 岡広大" }], // grade/date 欠落
      },
    };
    const v = validateExportBundle(bundle);
    expect(v.ok).toBe(false);
  });

  it("rejects specialEvents with malformed entries", () => {
    const bundle = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      specialEvents: [
        {
          id: 1,
          name: "x",
          startDate: "2026-05-08",
          endDate: "2026-05-12",
          eventType: "unknown",
          targetGrades: [],
        },
      ],
    };
    const v = validateExportBundle(bundle);
    expect(v.ok).toBe(false);
  });
});

describe("nextNumericId", () => {
  it("returns 1 for an empty list", () => {
    expect(nextNumericId([])).toBe(1);
  });

  it("returns max+1 for a simple list", () => {
    expect(nextNumericId([{ id: 3 }, { id: 5 }, { id: 1 }])).toBe(6);
  });

  it("ignores NaN / non-numeric ids", () => {
    expect(nextNumericId([{ id: 2 }, { id: "abc" }, { id: 7 }])).toBe(8);
  });

  it("accepts a custom key", () => {
    expect(nextNumericId([{ pk: 10 }, { pk: 2 }], "pk")).toBe(11);
  });
});

describe("isBiweeklyAnchor ISO-8601 date check", () => {
  it("accepts a properly formatted date", () => {
    expect(isBiweeklyAnchor({ date: "2026-04-06", weekType: "A" })).toBe(true);
  });

  it("rejects malformed date strings", () => {
    expect(isBiweeklyAnchor({ date: "2026/4/6", weekType: "A" })).toBe(false);
    expect(isBiweeklyAnchor({ date: "April 6, 2026", weekType: "A" })).toBe(false);
    expect(isBiweeklyAnchor({ date: "2026-4-6", weekType: "A" })).toBe(false);
    expect(isBiweeklyAnchor({ date: "", weekType: "A" })).toBe(false);
  });
});

describe("validateExportBundle referential integrity", () => {
  // 参照切れは拒否ではなく warnings (2026-09-04)。孤立データを含む
  // バックアップも復元できるようにし、掃除はインポート後に行う。
  it("warns (does not reject) substitutions referencing a missing slotId", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      substitutions: [{ ...goodSub, slotId: 999 }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings?.[0]).toMatch(/substitutions\[0\]/);
  });

  it("accepts substitutions with a matching slotId without warnings", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      substitutions: [{ ...goodSub, slotId: 1 }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toBeUndefined();
  });

  it("warns on togetherSlotId referencing a missing slot (いっしょに行うコマ)", () => {
    const linked = validateExportBundle({
      slots: [goodSlot, { ...goodSlot, id: 2, togetherSlotId: 1 }],
    });
    expect(linked.ok).toBe(true);
    expect(linked.warnings).toBeUndefined();
    const dangling = validateExportBundle({
      slots: [goodSlot, { ...goodSlot, id: 2, togetherSlotId: 99 }],
    });
    expect(dangling.ok).toBe(true);
    expect(dangling.warnings?.[0]).toMatch(/slots\[1\]\.togetherSlotId/);
    expect(isSlot({ ...goodSlot, togetherSlotId: "1" })).toBe(false);
  });

  it("warns on classSets referencing a missing slotId", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      classSets: [{ id: 1, label: "grp", slotIds: [1, 42] }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings?.[0]).toMatch(/classSets\[0\]\.slotIds\[1\]/);
  });

  it("warns on adjustments referencing a missing slotId", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      adjustments: [
        {
          id: 1,
          date: "2026-04-10",
          type: "move",
          slotId: 404,
          memo: "",
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings?.[0]).toMatch(/adjustments\[0\]\.slotId/);
  });

  it("warns on combine adjustments with bad combineSlotIds", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      adjustments: [
        {
          id: 1,
          date: "2026-04-10",
          type: "combine",
          slotId: 1,
          combineSlotIds: [1, 99],
          memo: "",
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings?.[0]).toMatch(/adjustments\[0\]\.combineSlotIds\[1\]/);
  });

  it("warns on subjects with a missing categoryId", () => {
    const result = validateExportBundle({
      subjectCategories: [{ id: 1, name: "文系" }],
      subjects: [{ id: 1, name: "英語", categoryId: 99 }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings?.[0]).toMatch(/subjects\[0\]/);
  });

  it("collects every dangling reference, not just the first", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      substitutions: [
        { ...goodSub, slotId: 999 },
        { ...goodSub, id: 2, slotId: 998 },
      ],
      sessionOverrides: [{ id: 1, slotId: 997, date: "2026-04-10", mode: "skip" }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings?.length).toBeGreaterThanOrEqual(2);
  });

  it("skips FK checks when slots is not provided (partial import)", () => {
    const result = validateExportBundle({
      substitutions: [{ ...goodSub, slotId: 999 }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toBeUndefined();
  });

  it("does not validate combineSlotIds when adjustment type is not 'combine'", () => {
    const result = validateExportBundle({
      slots: [goodSlot],
      adjustments: [
        {
          id: 1,
          date: "2026-04-10",
          type: "move",
          slotId: 1,
          combineSlotIds: [999],
          memo: "",
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toBeUndefined();
  });

  it("does not validate categoryId FK when subjectCategories is absent", () => {
    const result = validateExportBundle({
      subjects: [{ id: 1, name: "英語", categoryId: 99 }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toBeUndefined();
  });
});

describe("validateExportBundle biweeklyAnchors format", () => {
  it("rejects slash-formatted date via validateExportBundle", () => {
    const result = validateExportBundle({
      biweeklyAnchors: [{ date: "2026/04/06", weekType: "A" }],
    });
    expect(result.ok).toBe(false);
    expect(result.path).toBe("biweeklyAnchors[0]");
  });

  it("rejects non-date string via validateExportBundle", () => {
    const result = validateExportBundle({
      biweeklyAnchors: [{ date: "invalid", weekType: "A" }],
    });
    expect(result.ok).toBe(false);
    expect(result.path).toBe("biweeklyAnchors[0]");
  });

  it("rejects empty date string via validateExportBundle", () => {
    const result = validateExportBundle({
      biweeklyAnchors: [{ date: "", weekType: "A" }],
    });
    expect(result.ok).toBe(false);
    expect(result.path).toBe("biweeklyAnchors[0]");
  });

  it("accepts a valid ISO-8601 anchor via validateExportBundle", () => {
    const result = validateExportBundle({
      biweeklyAnchors: [{ date: "2026-04-06", weekType: "A" }],
    });
    expect(result.ok).toBe(true);
  });

  it("rejects a non-array biweeklyAnchors payload", () => {
    const result = validateExportBundle({
      biweeklyAnchors: "not-an-array",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/biweeklyAnchors/);
  });
});

describe("v23 → v24: 特別イベントの表示設定", () => {
  it("specialEventDisplay は既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 23 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("specialEventDisplay");
  });

  it("validateExportBundle は真偽値以外を弾く", () => {
    expect(validateExportBundle({ specialEventDisplay: { monthTypes: { school: false } } }).ok).toBe(true);
    expect(validateExportBundle({ specialEventDisplay: {} }).ok).toBe(true);
    expect(validateExportBundle({ specialEventDisplay: { monthTypes: { school: "no" } } }).ok).toBe(false);
    expect(validateExportBundle({ specialEventDisplay: [] }).ok).toBe(false);
  });

  it("特別イベントの出典は文字列だけ", () => {
    const base = { id: 1, name: "x", startDate: "2026-11-01", endDate: "2026-11-01", eventType: "jukuTest", targetGrades: [] };
    expect(isSpecialEvent({ ...base, source: "2026中学予定表" })).toBe(true);
    expect(isSpecialEvent({ ...base, source: 1 })).toBe(false);
  });
});

describe("v27 → v28: 高校部・予備校の講習 (seniorKoshu)", () => {
  it("既定値で埋めない (無ければ現状維持)", () => {
    const out = migrateExportBundle({ schemaVersion: 27 }) as Record<string, unknown>;
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(out).not.toHaveProperty("seniorKoshu");
  });

  it("validateExportBundle は形の崩れたものを弾く", () => {
    const ok = { terms: [{ id: 1, name: "高3 Ⅰ期", dates: ["2026-12-24"] }], periods: [], lessons: [] };
    expect(validateExportBundle({ seniorKoshu: ok }).ok).toBe(true);
    expect(validateExportBundle({ seniorKoshu: { terms: [], periods: [], lessons: [] } }).ok).toBe(true);
    expect(validateExportBundle({ seniorKoshu: [] }).ok).toBe(false);
    expect(validateExportBundle({ seniorKoshu: { terms: "x" } }).ok).toBe(false);
  });
});
