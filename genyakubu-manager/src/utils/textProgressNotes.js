// テキスト進度表の日付ごとの注記 (手で書く 1 行。見本の「※１限目テキスト回数の
// 関係で時間割変更。」のようなもの)。保存は appData の genyakubu-text-progress-notes
// ({ "YYYY-MM-DD": "注記" })。閲覧は誰でも、書き換えは管理者だけ。

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// 1 日の注記の長さの上限 (紙面の 1 日ぶんの枠に収まる程度。貼り付け事故の歯止め)
export const TEXT_PROGRESS_NOTE_MAX = 200;

const isPlainObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/**
 * 保存値を整える (冪等)。日付でないキー・文字列でない値・空の注記は捨てる。
 * RTDB は空の map を消して返すので null / undefined も {} にする。
 * @returns {Record<string, string>}
 */
export function migrateTextProgressNotes(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [date, text] of Object.entries(raw)) {
    if (!ISO_DATE_RE.test(date) || typeof text !== "string") continue;
    const t = text.trim().slice(0, TEXT_PROGRESS_NOTE_MAX);
    if (t) out[date] = t;
  }
  return out;
}

/** 1 日の注記を書き換えた新しい map (空文字なら消す) */
export function setTextProgressNote(notes, date, text) {
  const next = { ...migrateTextProgressNotes(notes) };
  const t = typeof text === "string" ? text.trim().slice(0, TEXT_PROGRESS_NOTE_MAX) : "";
  if (t) next[date] = t;
  else delete next[date];
  return next;
}
