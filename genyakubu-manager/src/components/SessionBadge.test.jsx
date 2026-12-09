// @vitest-environment jsdom
// 第N回のバッジ: 回数補正のある回だけ 紫 + 「補」(白黒の紙面でも印で分かる)。
// 説明に「補正なしなら第何回か」・メモ・登録日を出す (2026-12-09)。
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SessionBadge } from "./SessionBadge";

afterEach(cleanup);

const STYLE = { background: "#3a6ea5", color: "#fff" };

describe("SessionBadge", () => {
  it("補正が無ければ従来どおり (青・「第N回」)", () => {
    render(<SessionBadge n={18} style={STYLE} />);
    const badge = screen.getByLabelText("第18回");
    expect(badge.textContent).toBe("⑱");
    expect(badge.getAttribute("title")).toBe("第18回");
    expect(badge.getAttribute("data-session-override")).toBeNull();
    expect(badge.style.background).toBe("rgb(58, 110, 165)");
  });

  it("回数が無く補正も無ければ何も出さない", () => {
    const { container } = render(<SessionBadge n={0} style={STYLE} />);
    expect(container.innerHTML).toBe("");
  });

  it("補正のある回は紫 + 「補」、説明に補正なしの回数・メモ・登録日", () => {
    const info = {
      override: { mode: "set", value: 19, memo: "", createdAt: "2026-12-09T01:00:00.000Z" },
      baseNumber: 18,
    };
    render(<SessionBadge n={19} info={info} style={STYLE} />);
    const badge = screen.getByLabelText("第19回（回数補正。補正なしなら第18回）");
    expect(badge.textContent).toBe("⑲補");
    expect(badge.getAttribute("data-session-override")).toBe("set");
    expect(badge.style.background).toBe("rgb(106, 61, 142)");
    const title = badge.getAttribute("title");
    expect(title).toContain("補正なしなら第18回");
    expect(title).toContain("メモなし");
    expect(title).toContain("登録: 2026-12-09");
  });

  it("カウントしない補正で番号が無い日も「補」だけ出す", () => {
    const info = { override: { mode: "skip", memo: "合同で消化" }, baseNumber: 18 };
    render(<SessionBadge n={0} info={info} style={STYLE} />);
    const badge = screen.getByLabelText("回数に数えない（補正。補正なしなら第18回）");
    expect(badge.textContent).toBe("補");
    expect(badge.getAttribute("title")).toContain("メモ: 合同で消化");
  });
});
