import { describe, expect, it } from "vitest";
import { missingSessionCtxInputs, SESSION_CTX_REQUIRED_INPUTS } from "./useSessionCtx";

describe("missingSessionCtxInputs (第N回の材料の渡し忘れ)", () => {
  it("undefined の材料だけを挙げる (空配列は渡したとみなす)", () => {
    expect(
      missingSessionCtxInputs({ holidays: [], examPeriods: [], daySchedules: [], adjustments: [] })
    ).toEqual([]);
    expect(missingSessionCtxInputs({ holidays: [], examPeriods: [], daySchedules: [] })).toEqual([
      "adjustments",
    ]);
    expect(missingSessionCtxInputs({})).toEqual([...SESSION_CTX_REQUIRED_INPUTS]);
  });
});
