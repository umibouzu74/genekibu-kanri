// ─── 回数補正 (sessionOverrides) を画面で見分けるための文言と色 ──────────
// 第N回のバッジは、補正 (set / skip) で決まった番号でも通常の番号と同じ見た目
// だったので、補正が残っていることに気付けなかった (2026-12-11 の中3A ⑲)。
// 補正のある回は 紫 + 「補」の印 (白黒の紙面でも分かる) にし、説明に「補正なし
// なら第何回か」を出す。番号の数え方 (utils/sessionCount) は変えない。
//
// 文言はここに集める (バッジの title・欠勤組み換えのカードの行・補正一覧・
// 補正の入力欄で同じ言い方にする)。

import { fmtIsoLocal } from "./dateHelpers";

/** 補正のある回のバッジの色 (欠勤組み換えの補正の行と同じ紫) */
export const SESSION_OVERRIDE_COLOR = "#6a3d8e";
/** 補正のある回の行の地の色 */
export const SESSION_OVERRIDE_BG = "#f4edf8";
/** バッジに添える印 (色だけに頼らない) */
export const SESSION_OVERRIDE_MARK = "補";

const numText = (n) => (n > 0 ? `第${n}回` : "回数なし");

/**
 * 「補正なしなら第18回」(補正なしでも数えない日なら「補正なしなら回数なし」)。
 * @param {number} baseNumber
 * @returns {string}
 */
export function withoutOverrideText(baseNumber) {
  return `補正なしなら${numText(baseNumber)}`;
}

/**
 * バッジ・カードの 1 行目に出す補正の要約。
 * - set:  「第19回（回数補正。補正なしなら第18回）」
 * - skip: 「回数に数えない（補正。第18回と表示。補正なしなら第18回）」
 * @param {number} n 表示している回数 (補正を反映した値)
 * @param {{override: object, baseNumber: number}} info
 * @returns {string}
 */
export function sessionOverrideSummary(n, info) {
  const ov = info?.override;
  if (!ov) return n > 0 ? `第${n}回` : "";
  const base = withoutOverrideText(info.baseNumber);
  if (ov.mode === "skip") {
    const shown = ov.displayAs > 0 ? `第${ov.displayAs}回と表示。` : "";
    return `回数に数えない（補正。${shown}${base}）`;
  }
  return `${numText(n)}（回数補正。${base}）`;
}

/**
 * バッジの title (説明) 。要約 / メモ / 登録日を改行で並べる。
 * @param {number} n
 * @param {{override: object, baseNumber: number} | null | undefined} info
 * @returns {string}
 */
export function sessionBadgeTitle(n, info) {
  const ov = info?.override;
  if (!ov) return n > 0 ? `第${n}回` : "";
  const memo = String(ov.memo || "").trim();
  const lines = [sessionOverrideSummary(n, info), memo ? `メモ: ${memo}` : "メモなし"];
  if (ov.createdAt) lines.push(`登録: ${fmtIsoLocal(ov.createdAt)}`);
  return lines.join("\n");
}

/**
 * 欠勤組み換えのカードの補正の行 (保存済みの補正)。下書きの行と同じ場所・色に出す。
 * - set:  「第19回 (補正・補正なしなら第18回)」
 * - skip: 「カウント外 (補正・補正なしなら第18回)」/ displayAs があれば「第18回表示・カウント外 (…)」
 * @param {{override: object, baseNumber: number}} info
 * @returns {string}
 */
export function sessionOverrideCardLabel(info) {
  const ov = info?.override;
  if (!ov) return "";
  const base = withoutOverrideText(info.baseNumber);
  if (ov.mode === "skip") {
    const head = ov.displayAs > 0 ? `第${ov.displayAs}回表示・カウント外` : "カウント外";
    return `${head} (補正・${base})`;
  }
  return `第${ov.value}回 (補正・${base})`;
}

/**
 * 補正を保存する前の注意 (止めはしない)。
 * - 「補正なしだと第18回です」は常に (補正なしでも数えない日は「回数なし」)
 * - 指定した回が補正なしより大きい → 「第18回が欠番になります」(18〜19 のように範囲)
 * - 小さい → 「同じ番号が 2 回出ます（第17回）」
 * - カウントしない → 「この回を数えないので、以降の回が 1 つずつ前にずれます」
 * @param {{mode: "set" | "skip", value?: number, displayAs?: number}} draft
 * @param {number} baseNumber 補正なしの回数
 * @returns {{base: string, warning: string | null}}
 */
export function overrideGapNotice(draft, baseNumber) {
  const base = baseNumber > 0 ? `補正なしだと第${baseNumber}回です` : "補正なしだと回数に数えない日です";
  if (!(baseNumber > 0) || !draft) return { base, warning: null };
  if (draft.mode === "skip") {
    if (draft.displayAs > 0 && draft.displayAs !== baseNumber) {
      return {
        base,
        warning: `第${draft.displayAs}回と表示し、以降の回はこの番号を飛ばします`,
      };
    }
    return { base, warning: "この回を数えないので、以降の回が 1 つずつ前にずれます" };
  }
  const v = Number(draft.value);
  if (!Number.isFinite(v) || v < 1 || v === baseNumber) return { base, warning: null };
  if (v > baseNumber) {
    const missing = v - 1 === baseNumber ? `第${baseNumber}回` : `第${baseNumber}〜${v - 1}回`;
    return { base, warning: `${missing}が欠番になります` };
  }
  const dup = v === baseNumber - 1 ? `第${v}回` : `第${v}〜${baseNumber - 1}回`;
  return { base, warning: `同じ番号が 2 回出ます（${dup}）` };
}
