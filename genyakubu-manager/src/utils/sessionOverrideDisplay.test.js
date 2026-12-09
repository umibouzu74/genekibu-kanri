import { describe, expect, it } from "vitest";
import {
  overrideGapNotice,
  sessionBadgeTitle,
  sessionOverrideCardLabel,
  sessionOverrideSummary,
  withoutOverrideText,
} from "./sessionOverrideDisplay";

const setOv = { mode: "set", value: 19, memo: "12/4 の振替ぶん", createdAt: "2026-12-09T01:00:00.000Z" };
const skipOv = { mode: "skip", memo: "" };

describe("回数補正の文言", () => {
  it("補正なしの回数", () => {
    expect(withoutOverrideText(18)).toBe("補正なしなら第18回");
    expect(withoutOverrideText(0)).toBe("補正なしなら回数なし");
  });

  it("要約 (set / skip / displayAs)", () => {
    expect(sessionOverrideSummary(19, { override: setOv, baseNumber: 18 })).toBe(
      "第19回（回数補正。補正なしなら第18回）"
    );
    expect(sessionOverrideSummary(0, { override: skipOv, baseNumber: 18 })).toBe(
      "回数に数えない（補正。補正なしなら第18回）"
    );
    expect(
      sessionOverrideSummary(18, { override: { mode: "skip", displayAs: 18 }, baseNumber: 18 })
    ).toBe("回数に数えない（補正。第18回と表示。補正なしなら第18回）");
    // 補正が無ければ素の第N回
    expect(sessionOverrideSummary(5, null)).toBe("第5回");
  });

  it("バッジの説明は 要約 / メモ / 登録日", () => {
    const title = sessionBadgeTitle(19, { override: setOv, baseNumber: 18 });
    const lines = title.split("\n");
    expect(lines[0]).toBe("第19回（回数補正。補正なしなら第18回）");
    expect(lines[1]).toBe("メモ: 12/4 の振替ぶん");
    expect(lines[2]).toMatch(/^登録: 2026-12-09 \d\d:00$/);
    expect(sessionBadgeTitle(0, { override: skipOv, baseNumber: 18 })).toBe(
      "回数に数えない（補正。補正なしなら第18回）\nメモなし"
    );
    expect(sessionBadgeTitle(7, null)).toBe("第7回");
  });

  it("欠勤組み換えのカードの補正の行", () => {
    expect(sessionOverrideCardLabel({ override: setOv, baseNumber: 18 })).toBe(
      "第19回 (補正・補正なしなら第18回)"
    );
    expect(sessionOverrideCardLabel({ override: skipOv, baseNumber: 18 })).toBe(
      "カウント外 (補正・補正なしなら第18回)"
    );
    expect(
      sessionOverrideCardLabel({ override: { mode: "skip", displayAs: 17 }, baseNumber: 18 })
    ).toBe("第17回表示・カウント外 (補正・補正なしなら第18回)");
  });
});

describe("overrideGapNotice (保存する前の注意)", () => {
  it("補正なしの回数は常に出す", () => {
    expect(overrideGapNotice({ mode: "set", value: 18 }, 18)).toEqual({
      base: "補正なしだと第18回です",
      warning: null,
    });
    expect(overrideGapNotice({ mode: "set", value: 3 }, 0).base).toBe(
      "補正なしだと回数に数えない日です"
    );
  });

  it("大きくすると欠番、小さくすると同じ番号が 2 回", () => {
    expect(overrideGapNotice({ mode: "set", value: 19 }, 18).warning).toBe("第18回が欠番になります");
    expect(overrideGapNotice({ mode: "set", value: 21 }, 18).warning).toBe(
      "第18〜20回が欠番になります"
    );
    expect(overrideGapNotice({ mode: "set", value: 17 }, 18).warning).toBe(
      "同じ番号が 2 回出ます（第17回）"
    );
    expect(overrideGapNotice({ mode: "set", value: 15 }, 18).warning).toBe(
      "同じ番号が 2 回出ます（第15〜17回）"
    );
  });

  it("カウントしない", () => {
    expect(overrideGapNotice({ mode: "skip" }, 18).warning).toBe(
      "この回を数えないので、以降の回が 1 つずつ前にずれます"
    );
    expect(overrideGapNotice({ mode: "skip", displayAs: 17 }, 18).warning).toBe(
      "第17回と表示し、以降の回はこの番号を飛ばします"
    );
  });
});
