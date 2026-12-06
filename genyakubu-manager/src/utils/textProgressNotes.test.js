import { describe, expect, it } from "vitest";
import { TEXT_PROGRESS_NOTE_MAX, migrateTextProgressNotes, setTextProgressNote } from "./textProgressNotes";

describe("テキスト進度表の注記", () => {
  it("日付キーの文字列だけ残す (RTDB の null・空の注記・日付でないキーは捨てる)", () => {
    expect(migrateTextProgressNotes(null)).toEqual({});
    expect(migrateTextProgressNotes([])).toEqual({});
    expect(
      migrateTextProgressNotes({
        "2027-01-30": " ※１限目テキスト回数の関係で時間割変更。 ",
        "2027-02-01": "",
        "1/30": "x",
        "2027-02-02": 3,
      })
    ).toEqual({ "2027-01-30": "※１限目テキスト回数の関係で時間割変更。" });
  });

  it("書き換え・消す・長さの上限", () => {
    const a = setTextProgressNote({}, "2027-01-30", "注記");
    expect(a).toEqual({ "2027-01-30": "注記" });
    expect(setTextProgressNote(a, "2027-01-30", "  ")).toEqual({});
    expect(setTextProgressNote({}, "2027-01-30", "あ".repeat(500))["2027-01-30"]).toHaveLength(TEXT_PROGRESS_NOTE_MAX);
  });
});
