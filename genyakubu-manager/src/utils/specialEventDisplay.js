// ─── 特別イベントの「講師の月間予定に出す」設定と長い期間の帯 ─────────
// 設定は端末ごとではなく全員共通 (管理者が決める、LS.specialEventDisplay)。
// 値は { monthTypes: { school: false, jukuTest: true, ... } }。
//
// RTDB は空の {} をノードごと消すので、**全種別の真偽値を必ず持たせる**
// (normalizeSpecialEventDisplay を読み込みの migrate に通す)。欠けた種別は
// 既定値 (constants/specialEvents の teacherMonth) で埋める。
//
// 効く場所は講師別の月間 (MonthView)・週間 (WeekView)。📋 まとめて印刷・
// 🖼 画像は MonthView を通るので揃う。イベントカレンダー・ダッシュボードは
// 全体を見る画面なので全種別を出す。判定は EventVisibilityToggles の
// isSpecialEventVisibleInTeacherView の 1 か所 (各ビューで書き起こさない)。

import {
  SPECIAL_EVENT_BAND_MIN_DAYS,
  SPECIAL_EVENT_TYPES,
  specialEventTypeMeta,
} from "../constants/specialEvents";

export const DEFAULT_SPECIAL_EVENT_DISPLAY = Object.freeze({
  monthTypes: Object.freeze(
    Object.fromEntries(SPECIAL_EVENT_TYPES.map((t) => [t.key, t.teacherMonth]))
  ),
});

export function normalizeSpecialEventDisplay(raw) {
  const src =
    raw && typeof raw === "object" && raw.monthTypes && typeof raw.monthTypes === "object"
      ? raw.monthTypes
      : {};
  const monthTypes = {};
  for (const t of SPECIAL_EVENT_TYPES) {
    monthTypes[t.key] = typeof src[t.key] === "boolean" ? src[t.key] : t.teacherMonth;
  }
  return { monthTypes };
}

// その種別を講師の月間予定に出すか。設定に無い種別 (未知の種別は "other"
// 扱い) は既定値
export function isTypeShownInTeacherMonth(display, eventType) {
  const v = display?.monthTypes?.[eventType];
  if (typeof v === "boolean") return v;
  return specialEventTypeMeta(eventType).teacherMonth;
}

// ─── 長い期間のイベント ─────────────────────────────────────────────
// 講師別の月間・週間では、期間が SPECIAL_EVENT_BAND_MIN_DAYS 日以上の
// イベントを日のセルに出さず、上部の帯 (「この月: 📚 中3 直前ポイント
// 1/12〜3/4」) にまとめる。イベントカレンダーは続きのバーのままでよい。

const dayNumber = (ds) => {
  const [y, m, d] = String(ds || "").split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1) / 86400000;
};

// 開始日〜終了日の日数 (両端を含む)。単日 = 1
export function specialEventSpanDays(ev) {
  if (!ev?.startDate) return 0;
  const end = ev.endDate || ev.startDate;
  return Math.max(1, dayNumber(end) - dayNumber(ev.startDate) + 1);
}

export function isBandSpecialEvent(ev) {
  return specialEventSpanDays(ev) >= SPECIAL_EVENT_BAND_MIN_DAYS;
}

// 帯に出すイベント (期間が from〜to と重なる長いもの)。開始日順
export function bandSpecialEventsInRange(events, from, to) {
  return (events || [])
    .filter(
      (ev) =>
        isBandSpecialEvent(ev) &&
        ev.startDate <= to &&
        (ev.endDate || ev.startDate) >= from
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id);
}

// ─── 講習の期間 (講師別の月間の右上の小さい字、2026-12-17) ─────────────
// 種別「講習」の特別イベント (「中3 直前ポイント 火木①」) は講習の期間のお知らせで、
// その講師の授業ではない。授業のカードと同じ色つきの箱で出すとバイトが自分の授業と
// 見間違えたので、講師別の月間 (MonthView → まとめて印刷・画像) では本体の箱にせず、
// 日付の行の右上 (考査期間の名前と同じ場所、考査の下) に講習の青緑の文字だけで出し、
// セルの上の辺に講習の色の線を引く。背景は塗らない (背景の色は考査期間だけの意味)。
// 時間などの全文は title (ホバー) に残す。表示するか (種別の設定・表示のトグル) は
// 今までどおり isSpecialEventVisibleInTeacherView が決める。

export const COURSE_NOTICE_COLOR = Object.freeze({
  text: specialEventTypeMeta("course").fg,
  line: specialEventTypeMeta("course").accent,
});

/** 右上の小さい字で出すイベント (種別「講習」) か */
export function isCourseNoticeEvent(ev) {
  return ev?.eventType === "course";
}

// 略称の無い講習の名前を短くする規則 (人が略称を入れれば使わない)。
// 学年・曜日・回数は落とさない (別の学年の講習と区別できなくなるので)
const COURSE_SHORTEN_RULES = Object.freeze([
  [/直前ポイント/g, "直前P"],
  [/演習/g, ""],
]);

/** 「中3 直前ポイント演習 火木①」→「中3 直前P 火木①」 */
export function autoCourseShortName(name) {
  const base = String(name || "")
    .replace(/\u3000/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let s = base;
  for (const [re, to] of COURSE_SHORTEN_RULES) s = s.replace(re, to);
  s = s.replace(/\s+/g, " ").trim();
  return s || base;
}

/**
 * 右上に出す短い文字。「講習 直前P 火木①」「冬期講習（後半）」。
 * 略称 (ev.shortName、特別イベントの「略称」欄) があればそれ、無ければ autoCourseShortName。
 * 名前に「講習」が入っていなければ頭に「講習 」を付ける (授業ではなく講習の期間だと分かるように)
 */
export function courseNoticeLabel(ev) {
  const own = typeof ev?.shortName === "string" ? ev.shortName.trim() : "";
  const short = own || autoCourseShortName(ev?.name);
  if (!short) return "講習";
  return short.includes("講習") ? short : `講習 ${short}`;
}
