// ─── 講師メモ (先生ごとの事情、2026-12-03) ───────────────────────────
// 季節をまたいで使う講師の事情を本体の講師管理に 1 か所で持つ。講習時間割作成は
// 読み取り専用で受け取り (hostData.teacherProfiles)、講師プルダウン・出勤可能調査・
// 違反チェックに使う。講師の月間 (管理者向けの表示だけ) にも出す。
//
// 1 人 = { name, memo?, flags?, priorityClasses?, ngClasses? }
//   - memo   … 自由記述 (「木曜は 19:40 から亀井町」)。1 行目がプルダウンの横の目印
//   - flags  … TEACHER_FLAGS の key の配列
//   - priorityClasses / ngClasses … 担当したい / 避けたいクラス (講習のクラス名)。
//     講習時間割作成が新しく季節を作るとき・「講師メモを取り込む」で講師マスタへ写す
//
// 名前で持つ (teacherKana と同じく、時間割のコマにしか出ない常勤にも付けたい)。
// RTDB のキーに名前を使わないよう配列で保存する。空の項目はキーごと持たない。

/** フラグの一覧 (画面の並び) */
export const TEACHER_FLAGS = Object.freeze([
  Object.freeze({
    key: "generous",
    label: "多めに入れてよい",
    short: "多め可",
    desc: "自動作成で先に試す (日の上限は講習の設定のまま)",
  }),
  Object.freeze({
    key: "streakExempt",
    label: "連続出勤の上限の対象外",
    short: "連続可",
    desc: "講習の「連続出勤日数の上限」の違反に数えない",
  }),
  Object.freeze({
    key: "threePlus",
    label: "1日3コマ以上OK",
    short: "3コマ可",
    desc: "「バイトは2コマ連続」の 3 コマ連続を違反にしない",
  }),
  Object.freeze({
    key: "unused",
    label: "基本使わない",
    short: "使わない",
    desc: "講習時間割作成の「使わない」の既定になる (講師マスタで個別に変えられる)",
  }),
]);

const FLAG_KEYS = new Set(TEACHER_FLAGS.map((f) => f.key));

export const teacherFlagMeta = (key) => TEACHER_FLAGS.find((f) => f.key === key) || null;

const str = (v) => (typeof v === "string" ? v.trim() : "");

/** クラス名の並び (「・」「、」「,」・改行区切り)。重複は落とす */
export function splitClassList(value) {
  const src = Array.isArray(value) ? value : String(value ?? "").split(/[・･、,，\n]+/);
  const out = [];
  for (const v of src) {
    const s = str(v);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/** 1 人分を整える。名前が無い・中身が空なら null */
export function normalizeTeacherProfile(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const name = str(p.name);
  if (!name) return null;
  const out = { name };
  const memo = typeof p.memo === "string" ? p.memo.replace(/\s+$/, "").replace(/^\s*\n/, "") : "";
  if (memo.trim()) out.memo = memo;
  const flags = (Array.isArray(p.flags) ? p.flags : []).filter(
    (f, i, a) => FLAG_KEYS.has(f) && a.indexOf(f) === i
  );
  if (flags.length) out.flags = TEACHER_FLAGS.map((f) => f.key).filter((k) => flags.includes(k));
  const pri = splitClassList(p.priorityClasses);
  if (pri.length) out.priorityClasses = pri;
  const ng = splitClassList(p.ngClasses);
  if (ng.length) out.ngClasses = ng;
  return Object.keys(out).length > 1 ? out : null;
}

/** 保存値を整える (冪等)。名前の重複は後勝ち (直前の編集を残す) */
export function migrateTeacherProfiles(raw) {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.values(raw)
      : [];
  const byName = new Map();
  for (const p of list) {
    const v = normalizeTeacherProfile(p);
    if (v) byName.set(v.name, v);
  }
  return [...byName.values()];
}

/** 名前 → 講師メモ */
export function indexTeacherProfiles(list) {
  const map = new Map();
  for (const p of list || []) if (p?.name) map.set(p.name, p);
  return map;
}

/**
 * 1 人分を書き換えた一覧 (patch を当てる)。中身が空になったらその人を外す。
 * 並びは名前の初出順のまま (画面の並びは講師管理の側で決める)
 */
export function setTeacherProfile(list, name, patch) {
  const base = migrateTeacherProfiles(list);
  const key = str(name);
  if (!key) return base;
  const cur = base.find((p) => p.name === key) || { name: key };
  const next = normalizeTeacherProfile({ ...cur, ...patch, name: key });
  const rest = base.filter((p) => p.name !== key);
  if (!next) return rest;
  const idx = base.findIndex((p) => p.name === key);
  if (idx < 0) return [...rest, next];
  return [...base.slice(0, idx), next, ...base.slice(idx + 1)];
}

/** フラグを付け外しした一覧 */
export function toggleTeacherFlag(list, name, flag, on) {
  const cur = indexTeacherProfiles(migrateTeacherProfiles(list)).get(str(name));
  const flags = new Set(cur?.flags || []);
  if (on) flags.add(flag);
  else flags.delete(flag);
  return setTeacherProfile(list, name, { flags: [...flags] });
}

export const hasTeacherFlag = (profile, flag) => Boolean(profile?.flags?.includes(flag));

/** メモの 1 行目 (プルダウンの横の目印・一覧の 1 行) */
export function memoFirstLine(profile) {
  const line = String(profile?.memo || "")
    .split("\n")
    .map((s) => s.trim())
    .find(Boolean);
  return line || "";
}

/** フラグの短い表示 (「多め可・3コマ可」)。無ければ "" */
export function flagSummary(profile) {
  return (profile?.flags || [])
    .map((k) => teacherFlagMeta(k)?.short)
    .filter(Boolean)
    .join("・");
}

/** プルダウン・一覧の 1 行の説明 (フラグ + メモの 1 行目) */
export function profileHint(profile) {
  return [flagSummary(profile), memoFirstLine(profile)].filter(Boolean).join(" / ");
}

/** 講師の事情として表示できるものがあるか */
export const hasProfileContent = (profile) =>
  Boolean(
    profile &&
      (profile.memo ||
        profile.flags?.length ||
        profile.priorityClasses?.length ||
        profile.ngClasses?.length)
  );
