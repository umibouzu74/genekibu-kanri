import { VIEWS } from "../constants/views";

// ─── URL で画面を開く (2026-12-03) ─────────────────────────────────────
// `?view=work-notes` / `#work-notes` のように、URL だけで画面を開けるように
// する。Claude (Claude in Chrome) が作業メモなどを直接開くため。
//
// - 読むのは起動時と hashchange / popstate のとき (App)。値は VIEWS の値
//   ("work-notes" / "builder" / "dash" …)。"_" は "-" と同じに扱う
// - URL で画面を指定して開いたときだけ、画面を移ったら URL の view を今の画面に
//   書き換える (replaceState。履歴は増やさない)。リロードで同じ画面に戻るように。
//   URL に指定の無い普段の使い方では URL を触らない (新しいタブ = メインメニュー)
// - 共有リンク (`#/share/…`) の hash は触らない (main.jsx が別に扱う)
// - 講師の週間 / 月間 (week / month) は講師を選んでいないと空の画面なので、
//   URL だけでは開かない (App が起動時の画面に倒す)
// - 講習時間割作成は `&season=winter` で季節も選べる

const VIEW_VALUES = new Set(Object.values(VIEWS));

const normalize = (v) =>
  String(v ?? "")
    .trim()
    .replace(/^#\/?/, "")
    .replace(/_/g, "-")
    .toLowerCase();

/** URL (search / hash) が指している画面。無ければ null */
export function viewFromUrl(loc) {
  if (!loc) return null;
  try {
    const params = new URLSearchParams(loc.search || "");
    const q = normalize(params.get("view"));
    if (q && VIEW_VALUES.has(q)) return q;
  } catch {
    /* 読めない search は無視 */
  }
  const hash = String(loc.hash || "");
  if (hash.startsWith("#/share/")) return null;
  const h = normalize(hash.split("?")[0]);
  return h && VIEW_VALUES.has(h) ? h : null;
}

/** URL の追加の指定 (講習の季節・作業メモのテキスト表示) */
export function urlParams(loc) {
  try {
    const params = new URLSearchParams(loc?.search || "");
    return {
      season: params.get("season") || "",
      text: params.get("text") === "1" || params.get("show") === "text",
    };
  } catch {
    return { season: "", text: false };
  }
}

/**
 * 今の画面を指す URL (path + search + hash)。view 以外の検索パラメータは残す。
 * hash が画面の指定なら外す (共有リンクの hash など、画面の指定でないものは残す)
 */
export function urlForView(loc, view) {
  const params = new URLSearchParams(loc?.search || "");
  params.set("view", view);
  // 季節・テキスト表示の指定は開いたときの 1 回だけのもの
  if (view !== VIEWS.BUILDER) params.delete("season");
  if (view !== VIEWS.WORK_NOTES) {
    params.delete("text");
    params.delete("show");
  }
  const hash = String(loc?.hash || "");
  const keepHash = hash && !viewFromUrl({ search: "", hash }) ? hash : "";
  return `${loc?.pathname || ""}?${params.toString()}${keepHash}`;
}
