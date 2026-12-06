// ─── 確認テストのローテーション (附属・本科で共通) ──────────────────
// 確認テストの科目は 英→数→国→理→社→英… と回る (2026-09-30 確定)。
//   - 附属 (水曜) は 1 回に 2 科目ずつ。期の始めは回さず、最初の週を手で決める
//     (新学期の中1 のように始まりが学年ごとに違うため)
//   - 本科 (中1・中2 の授業日) は 1 回に 1 科目ずつ。期の始めは英から
//     (テキスト進度表の確テ。2026-12-06)
// どちらも手で決めた回 (fuzokuPlan.tests[日付][学年]) が優先で、その回の
// 最後の科目の次から再開する。「なし」の回・休みの回は進めない。期
// (回数の数え直しの起点) が変わったら位置を戻す。
//
// 附属の決まりは utils/fuzokuPlan が再エクスポートしている (既存の import を
// 変えないため)。保存形は fuzokuPlan.tests のまま (本科は学年 "中1" / "中2")。

export const TEST_ROTATION = Object.freeze(["英", "数", "国", "理", "社"]);

// その回の科目を出した後の位置 (最後の科目の次)。ローテーション外の科目
// しか無ければ位置は変えない
export function nextRotationIndex(subjects, pos) {
  for (let i = (subjects || []).length - 1; i >= 0; i--) {
    const idx = TEST_ROTATION.indexOf(subjects[i]);
    if (idx !== -1) return (idx + 1) % TEST_ROTATION.length;
  }
  return pos;
}

// 位置 pos から n 科目
export function rotationSubjects(pos, n = 2) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(TEST_ROTATION[(pos + i) % TEST_ROTATION.length]);
  return out;
}

// 手で選んだ科目をローテーションの順に並べる。次の回は「最後の科目の次」
// から始まるので、並びがそのまま次の回を決める。
//   - ローテーション上で**続いている**選び方 (社・英 / 数・国 など) は、
//     その並びの頭から (社→英。英→社 にすると次の回が 数 でなく 英 から
//     始まる)。pos に関係なくこれが正しい
//   - 飛び飛びの選び方 (英・国 など) は pos (その回の手前の位置。不明なら
//     英) から数えた順
export function sortByRotation(subjects, pos) {
  const n = TEST_ROTATION.length;
  const idxs = [
    ...new Set((subjects || []).map((s) => TEST_ROTATION.indexOf(s)).filter((i) => i !== -1)),
  ];
  let base = pos == null ? 0 : pos;
  if (idxs.length > 0 && idxs.length < n) {
    const set = new Set(idxs);
    const heads = idxs.filter((i) => !set.has((i - 1 + n) % n));
    if (heads.length === 1) base = heads[0];
  }
  const dist = (s) => {
    const idx = TEST_ROTATION.indexOf(s);
    return idx === -1 ? n : (idx - base + n) % n;
  };
  return [...(subjects || [])].sort((a, b) => dist(a) - dist(b));
}

/**
 * 1 学年ぶんの確認テストの科目を、日付順にたどって決める。
 * @param {{
 *   dates: string[],                       // 授業日 (昇順)
 *   isHeld: (date: string) => boolean,     // その学年がその日に確認テストを受けるか
 *   entries: Record<string, {subjects?: string[], none?: boolean}>, // 日付 → 手動指定
 *   scopeKeyOf?: (date: string) => string | null, // 期の識別子 (変わったら位置を戻す)
 *   perDate?: number,                      // 1 回の科目数 (附属 2 / 本科 1)
 *   autoStartAt?: number | null,           // 期の始めの位置 (本科は 0 = 英。null = 手で決めるまで回さない)
 * }} args
 * @returns {Map<string, {
 *   kind: "auto" | "manual" | "none" | "off" | "unset",
 *   subjects: string[],
 *   held: boolean,
 *   posBefore: number | null,   // その回の手前の位置 (手で選ぶときの並べ替え用)
 * }>}
 *   manual は休みの判定の日でも manual (手で決めたものを優先)。held で見分ける
 */
export function resolveTestChain({
  dates,
  isHeld,
  entries,
  scopeKeyOf,
  perDate = 2,
  autoStartAt = null,
}) {
  const out = new Map();
  const start = autoStartAt == null ? null : autoStartAt;
  let pos = start;
  let lastScope = null;
  for (const date of dates || []) {
    const scope = scopeKeyOf ? scopeKeyOf(date) : null;
    if (scope != null) {
      if (lastScope != null && scope !== lastScope) pos = start;
      lastScope = scope;
    }
    const held = isHeld(date);
    const e = entries?.[date];
    const posBefore = pos;
    if (e?.none) {
      out.set(date, { kind: "none", subjects: [], held, posBefore });
    } else if (e?.subjects?.length) {
      out.set(date, { kind: "manual", subjects: [...e.subjects], held, posBefore });
      pos = nextRotationIndex(e.subjects, pos);
    } else if (!held) {
      out.set(date, { kind: "off", subjects: [], held, posBefore });
    } else if (pos == null) {
      out.set(date, { kind: "unset", subjects: [], held, posBefore });
    } else {
      const subjects = rotationSubjects(pos, perDate);
      out.set(date, { kind: "auto", subjects, held, posBefore });
      pos = nextRotationIndex(subjects, pos);
    }
  }
  return out;
}

/**
 * 科目ごとの回数 (英① 英② …) を付ける。期 (scopeKeyOf) が変わったら数え直す。
 * 数えるのは科目を出した回 (auto / manual) だけ。
 * @param {Map<string, {kind: string, subjects: string[]}>} chain resolveTestChain の結果
 * @param {(date: string) => string | null} [scopeKeyOf]
 * @returns {Map<string, {subject: string, n: number}[]>} 日付 → 科目と回数
 */
export function numberTestSubjects(chain, scopeKeyOf) {
  const out = new Map();
  let counts = new Map();
  let lastScope = null;
  for (const [date, res] of chain || []) {
    const scope = scopeKeyOf ? scopeKeyOf(date) : null;
    if (scope != null) {
      if (lastScope != null && scope !== lastScope) counts = new Map();
      lastScope = scope;
    }
    if (res.kind !== "auto" && res.kind !== "manual") continue;
    const list = [];
    for (const subject of res.subjects) {
      const n = (counts.get(subject) || 0) + 1;
      counts.set(subject, n);
      list.push({ subject, n });
    }
    out.set(date, list);
  }
  return out;
}

// 表示用 ("英 数" / "なし" / "—")
export function formatTestSubjects(result) {
  if (!result) return "";
  if (result.kind === "none") return "なし";
  if (result.subjects.length > 0) return result.subjects.join(" ");
  return "—";
}
