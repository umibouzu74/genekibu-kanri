import { isValidDateStr } from "./dateHelpers";

// ─── 作業メモ (Claude 用) ─────────────────────────────────────────────
// アプリの登録・講習時間割の入力を Claude (Claude in Chrome) に頼むとき、
// 会話ごとに記憶が切れる Claude が毎回ここから読めるようにする置き場。
// 引継ぎメモ (後任への申し送り) とは保存先を分ける — 作業ログが増えても
// 申し送りが埋もれないように。必要なものは各項目の「引継ぎメモに転記」で写す。
//
// 3 つの区分:
//   - policies 方針・ルール (常設)。並びは人が決める (配列の順 = 画面の順)
//   - tasks    進行中・保留。状態 (未着手・確認待ち・保留・完了) と関係する先生・期限
//   - logs     作業ログ。日付の新しい順
//
// 保存先は appData/ (閲覧は誰でも、書き込みは管理者だけ。useAppData)。
// 「全部をテキストで表示」(workNotesToText) は 3 区分を 1 つの Markdown 風の
// テキストにする。Claude は get_page_text で一度に読み、チャットにも貼れる。

/** 方針の分類 (講習・通常授業・全体) */
export const WORK_POLICY_CATEGORIES = Object.freeze([
  Object.freeze({ key: "koshu", label: "講習" }),
  Object.freeze({ key: "regular", label: "通常授業" }),
  Object.freeze({ key: "all", label: "全体" }),
]);
export const DEFAULT_POLICY_CATEGORY = "all";

/** 進行中・保留の状態 (並びは画面の並び) */
export const WORK_TASK_STATUSES = Object.freeze([
  Object.freeze({ key: "todo", label: "未着手", icon: "⬜" }),
  Object.freeze({ key: "waiting", label: "確認待ち", icon: "❓" }),
  Object.freeze({ key: "hold", label: "保留", icon: "⏸" }),
  Object.freeze({ key: "done", label: "完了", icon: "✅" }),
]);
export const DEFAULT_TASK_STATUS = "todo";

const POLICY_CATEGORY_KEYS = new Set(WORK_POLICY_CATEGORIES.map((c) => c.key));
const TASK_STATUS_KEYS = new Set(WORK_TASK_STATUSES.map((s) => s.key));

export const policyCategoryLabel = (key) =>
  WORK_POLICY_CATEGORIES.find((c) => c.key === key)?.label || "全体";
export const taskStatusMeta = (key) =>
  WORK_TASK_STATUSES.find((s) => s.key === key) || WORK_TASK_STATUSES[0];

/** RTDB が空の配列を消すので、空の作業メモはこの形 (読み込みで必ず 3 つの配列を持たせる) */
export const EMPTY_WORK_NOTES = Object.freeze({
  policies: Object.freeze([]),
  tasks: Object.freeze([]),
  logs: Object.freeze([]),
});

const str = (v) => (typeof v === "string" ? v.trim() : "");
// 本文は行頭の字下げ・空行を保つ (Markdown 風に書くので)。前後の空行だけ落とす
const text = (v) => (typeof v === "string" ? v.replace(/^\s*\n/, "").replace(/\s+$/, "") : "");

const toList = (raw) =>
  Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];

/** 名前の並び (「・」「、」「,」・改行・空白区切り)。重複は落とす */
export function splitNameList(value) {
  const src = Array.isArray(value) ? value : String(value ?? "").split(/[・･、,，\n\s]+/);
  const out = [];
  for (const v of src) {
    const s = str(v);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const validId = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** 方針 1 件を整える。id / 見出しが無ければ null。undefined は含めない */
export function normalizePolicy(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const id = validId(p.id);
  const title = str(p.title);
  if (id == null || !title) return null;
  const out = {
    id,
    title,
    category: POLICY_CATEGORY_KEYS.has(p.category) ? p.category : DEFAULT_POLICY_CATEGORY,
  };
  const body = text(p.body);
  if (body) out.body = body;
  if (isValidDateStr(str(p.updatedOn))) out.updatedOn = str(p.updatedOn);
  return out;
}

/** 進行中・保留 1 件を整える */
export function normalizeTask(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  const id = validId(t.id);
  const title = str(t.title);
  if (id == null || !title) return null;
  const out = {
    id,
    title,
    status: TASK_STATUS_KEYS.has(t.status) ? t.status : DEFAULT_TASK_STATUS,
  };
  const detail = text(t.detail);
  if (detail) out.detail = detail;
  const teachers = splitNameList(t.teachers);
  if (teachers.length) out.teachers = teachers;
  if (isValidDateStr(str(t.due))) out.due = str(t.due);
  if (isValidDateStr(str(t.createdOn))) out.createdOn = str(t.createdOn);
  if (out.status === "done" && isValidDateStr(str(t.doneOn))) out.doneOn = str(t.doneOn);
  return out;
}

/** 作業ログ 1 件を整える。日付・要約が必須 */
export function normalizeLog(l) {
  if (!l || typeof l !== "object" || Array.isArray(l)) return null;
  const id = validId(l.id);
  const date = str(l.date);
  const summary = str(l.summary);
  if (id == null || !isValidDateStr(date) || !summary) return null;
  const out = { id, date, summary };
  const detail = text(l.detail);
  if (detail) out.detail = detail;
  const ref = str(l.ref);
  if (ref) out.ref = ref;
  return out;
}

function migrateList(raw, normalize) {
  const out = [];
  const seen = new Set();
  for (const x of toList(raw)) {
    const v = normalize(x);
    if (!v || seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out;
}

/** 保存値を整える (冪等)。RTDB が消した配列は空で補う */
export function migrateWorkNotes(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    policies: migrateList(src.policies, normalizePolicy),
    tasks: migrateList(src.tasks, normalizeTask),
    logs: migrateList(src.logs, normalizeLog),
  };
}

const nextId = (list) => list.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;

/**
 * 区分に 1 件足す (id は区分の中の最大 + 1)。形にならなければ元のまま。
 * 方針は末尾に、作業ログ・進行中は先頭に足しても並びは表示側で決まる (末尾に足す)
 */
export function addWorkNote(notes, section, draft) {
  const base = migrateWorkNotes(notes);
  const list = base[section];
  if (!list) return base;
  const normalize = NORMALIZERS[section];
  const item = normalize({ ...draft, id: nextId(list) });
  if (!item) return base;
  return { ...base, [section]: [...list, item] };
}

/** 1 件を書き換える (id は保つ) */
export function updateWorkNote(notes, section, id, draft) {
  const base = migrateWorkNotes(notes);
  const list = base[section];
  if (!list) return base;
  const normalize = NORMALIZERS[section];
  return {
    ...base,
    [section]: list.map((x) => (x.id === id ? normalize({ ...x, ...draft, id }) || x : x)),
  };
}

/** 1 件を消す。消したものと位置を返す (「元に戻す」で同じ位置へ戻すため) */
export function removeWorkNote(notes, section, id) {
  const base = migrateWorkNotes(notes);
  const list = base[section] || [];
  const index = list.findIndex((x) => x.id === id);
  if (index < 0) return { notes: base, removed: null, index: -1 };
  return {
    notes: { ...base, [section]: list.filter((x) => x.id !== id) },
    removed: list[index],
    index,
  };
}

/** 消したものを元の位置へ戻す。同じ id が既にあれば何もしない (同期で戻っていたとき) */
export function restoreWorkNote(notes, section, item, index) {
  const base = migrateWorkNotes(notes);
  const list = base[section] || [];
  if (!item || list.some((x) => x.id === item.id)) return base;
  const at = Math.max(0, Math.min(index, list.length));
  return { ...base, [section]: [...list.slice(0, at), item, ...list.slice(at)] };
}

/** 方針の並べ替え (delta = -1 で上へ、+1 で下へ) */
export function movePolicy(notes, id, delta) {
  const base = migrateWorkNotes(notes);
  const list = [...base.policies];
  const i = list.findIndex((p) => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return base;
  [list[i], list[j]] = [list[j], list[i]];
  return { ...base, policies: list };
}

const NORMALIZERS = { policies: normalizePolicy, tasks: normalizeTask, logs: normalizeLog };

/** 作業ログの並び (日付の新しい順、同じ日は後から書いた方を上) */
export function sortLogsDesc(logs) {
  return [...(logs || [])].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.id - a.id
  );
}

const statusOrder = (s) => WORK_TASK_STATUSES.findIndex((x) => x.key === s);

/**
 * 進行中・保留を、まだ終わっていないもの / 完了に分ける。終わっていないものは
 * 状態の並び → 期限の近い順 (期限なしは後ろ) → 作成の古い順。完了は完了日の新しい順
 */
export function splitTasks(tasks) {
  const open = [];
  const done = [];
  for (const t of tasks || []) (t.status === "done" ? done : open).push(t);
  open.sort(
    (a, b) =>
      statusOrder(a.status) - statusOrder(b.status) ||
      (a.due || "9999").localeCompare(b.due || "9999") ||
      a.id - b.id
  );
  done.sort((a, b) => (b.doneOn || "").localeCompare(a.doneOn || "") || b.id - a.id);
  return { open, done };
}

/** "2026-12-03" → "12/3" */
export function shortDate(ymd) {
  if (!isValidDateStr(ymd)) return "";
  const [, m, d] = ymd.split("-").map(Number);
  return `${m}/${d}`;
}

const indentBody = (body) =>
  String(body || "")
    .split("\n")
    .map((line) => (line ? `  ${line}` : ""))
    .join("\n");

/**
 * 3 区分をまとめた Markdown 風のテキスト (「全部をテキストで表示・コピー」)。
 * Claude が get_page_text で一度に読む / チャットに貼る用。完了したものも
 * 末尾に短く並べる (同じ作業を二度しないように)。
 */
export function workNotesToText(notes, { generatedOn = "", logLimit = 0 } = {}) {
  const { policies, tasks, logs } = migrateWorkNotes(notes);
  const lines = [];
  lines.push(`# 作業メモ (Claude 用)${generatedOn ? ` — ${generatedOn} 時点` : ""}`);
  lines.push("");

  lines.push(`## 1. 方針・ルール (常設) — ${policies.length} 件`);
  if (policies.length === 0) lines.push("(なし)");
  policies.forEach((p, i) => {
    const meta = [policyCategoryLabel(p.category), p.updatedOn ? `${p.updatedOn} 更新` : ""]
      .filter(Boolean)
      .join(" / ");
    lines.push(`### ${i + 1}. ${p.title} [${meta}]`);
    if (p.body) lines.push(p.body);
    lines.push("");
  });
  if (policies.length === 0) lines.push("");

  const { open, done } = splitTasks(tasks);
  lines.push(`## 2. 進行中・保留 — 未完了 ${open.length} 件 / 完了 ${done.length} 件`);
  if (open.length === 0) lines.push("(未完了なし)");
  for (const t of open) {
    const meta = [
      taskStatusMeta(t.status).label,
      t.teachers?.length ? `先生: ${t.teachers.join("・")}` : "",
      t.due ? `期限: ${t.due}` : "",
      t.createdOn ? `作成: ${t.createdOn}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    lines.push(`- [${taskStatusMeta(t.status).label}] ${t.title} (${meta})`);
    if (t.detail) lines.push(indentBody(t.detail));
  }
  if (done.length > 0) {
    lines.push("");
    lines.push("### 完了したもの");
    for (const t of done) {
      const meta = [
        t.teachers?.length ? `先生: ${t.teachers.join("・")}` : "",
        t.doneOn ? `完了: ${t.doneOn}` : "",
      ]
        .filter(Boolean)
        .join(" / ");
      lines.push(`- [完了] ${t.title}${meta ? ` (${meta})` : ""}`);
    }
  }
  lines.push("");

  const sorted = sortLogsDesc(logs);
  const shown = logLimit > 0 ? sorted.slice(0, logLimit) : sorted;
  lines.push(
    `## 3. 作業ログ (新しい順) — ${logs.length} 件${shown.length < sorted.length ? ` (うち新しい ${shown.length} 件)` : ""}`
  );
  if (logs.length === 0) lines.push("(なし)");
  for (const l of shown) {
    lines.push(`- ${l.date} ${l.summary}${l.ref ? ` [${l.ref}]` : ""}`);
    if (l.detail) lines.push(indentBody(l.detail));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// ─── 引継ぎメモとの行き来 ───────────────────────────────────────────

/** 引継ぎメモの「【常設・作業前に読む】…」のような常設メモか */
export const isStandingHandoverNote = (n) =>
  Boolean(n?.pinned) && /常設|作業前|方針/.test(String(n?.title || ""));

// 見出しの行: "## 見出し" / "■ 見出し" / "【見出し】" / "◆ 見出し"
const HEADING_RE = /^\s*(?:#{1,4}\s+(.+)|[■◆●▼]\s*(.+)|【([^】]+)】\s*(.*))$/;

/**
 * 引継ぎメモの常設メモを方針の下書きに分ける。本文に見出しの行 (## / ■ / 【】)
 * があれば見出しごとに 1 件、無ければメモ全体で 1 件。分類は見出しの語から
 * (講習 / 通常 を含めばその分類、どちらでもなければ全体)。
 * @returns {{title: string, body: string, category: string}[]}
 */
export function policiesFromHandoverNote(note) {
  if (!note) return [];
  const body = [note.body, note.advice ? `→ ${note.advice}` : ""].filter(Boolean).join("\n");
  const lines = String(body || "").split("\n");
  // 最初の見出しより前の行は、メモの見出しの下にまとめる
  const head = { title: str(note.title), lines: [] };
  const sections = [head];
  let cur = head;
  for (const line of lines) {
    const m = line.match(HEADING_RE);
    if (m) {
      cur = { title: str(m[1] || m[2] || [m[3], m[4]].filter(Boolean).join(" ")), lines: [] };
      sections.push(cur);
    } else {
      cur.lines.push(line);
    }
  }
  // 見出しで分けたのに、頭の部分に本文が無ければ頭は落とす
  if (sections.length > 1 && !text(head.lines.join("\n"))) sections.shift();
  return sections
    .map((s) => {
      const b = text(s.lines.join("\n"));
      return {
        title: s.title || str(note.title) || "方針",
        body: b,
        category: guessPolicyCategory(`${s.title}\n${b}`),
      };
    })
    .filter((p) => p.title && (p.body || sections.length === 1));
}

/** 見出し・本文の語から分類を推す (人が後で直せる。入力補助) */
export function guessPolicyCategory(s) {
  const v = String(s || "");
  const koshu = /講習|直前|弱点|冬期|夏期|春期/.test(v);
  const regular = /通常授業|通常時間割|時間割の/.test(v);
  if (koshu && !regular) return "koshu";
  if (regular && !koshu) return "regular";
  return "all";
}

/**
 * 取り込む方針のうち、同じ見出しの方針が既にあるものを除いた一覧
 * (2 度押しで二重にしない)
 */
export function newPoliciesOnly(existing, drafts) {
  const titles = new Set((existing || []).map((p) => p.title));
  return (drafts || []).filter((d) => !titles.has(str(d.title)));
}

/**
 * 方針 / 作業ログ → 引継ぎメモの下書き。kind = "pinned" (いつでも必要なこと) /
 * "annual" (毎年のこと)。分類は「その他」(引継ぎメモの分類から選び直せる)
 */
export function handoverDraftFrom(item, section, kind, today) {
  const isLog = section === "logs";
  const title = isLog ? item.summary : item.title;
  const body = isLog ? item.detail || "" : item.body || "";
  return {
    date: isLog ? item.date : today,
    category: section === "policies" && item.category === "koshu" ? "行事・講習" : "その他",
    title,
    body: [body, isLog && item.ref ? `(関係: ${item.ref})` : "", "(作業メモから転記)"]
      .filter(Boolean)
      .join("\n"),
    advice: "",
    annual: kind === "annual",
    pinned: kind === "pinned",
  };
}
