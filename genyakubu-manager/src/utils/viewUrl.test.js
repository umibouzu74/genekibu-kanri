import { describe, expect, it } from "vitest";
import { urlForView, urlParams, viewFromUrl } from "./viewUrl";

describe("viewFromUrl", () => {
  it("?view= と #hash の両方を読む", () => {
    expect(viewFromUrl({ search: "?view=work-notes", hash: "" })).toBe("work-notes");
    expect(viewFromUrl({ search: "?view=work_notes", hash: "" })).toBe("work-notes");
    expect(viewFromUrl({ search: "", hash: "#work-notes" })).toBe("work-notes");
    expect(viewFromUrl({ search: "", hash: "#/builder" })).toBe("builder");
  });
  it("知らない値・共有リンクは null", () => {
    expect(viewFromUrl({ search: "?view=nope", hash: "" })).toBeNull();
    expect(viewFromUrl({ search: "", hash: "#/share/abc" })).toBeNull();
    expect(viewFromUrl(null)).toBeNull();
  });
});

describe("urlParams / urlForView", () => {
  it("季節とテキスト表示", () => {
    expect(urlParams({ search: "?view=builder&season=winter" })).toEqual({ season: "winter", text: false });
    expect(urlParams({ search: "?view=work-notes&text=1" }).text).toBe(true);
  });
  it("view 以外の検索パラメータを残し、画面の hash は外す", () => {
    expect(urlForView({ pathname: "/app/", search: "?a=1", hash: "#work-notes" }, "dash")).toBe(
      "/app/?a=1&view=dash"
    );
    expect(urlForView({ pathname: "/", search: "?view=work-notes&text=1", hash: "" }, "work-notes")).toBe(
      "/?view=work-notes&text=1"
    );
    // 別の画面へ移ったらテキスト表示・季節の指定は外す
    expect(urlForView({ pathname: "/", search: "?view=builder&season=winter&text=1", hash: "" }, "dash")).toBe(
      "/?view=dash"
    );
    // 画面の指定でない hash は残す
    expect(urlForView({ pathname: "/", search: "", hash: "#x1" }, "dash")).toBe("/?view=dash#x1");
  });
});
