import { useMemo, useState } from "react";
import { useToday } from "../../hooks/useToday";
import { useToasts } from "../../hooks/useToasts";
import { useConfirm } from "../../hooks/useConfirm";
import { S, colors } from "../../styles/common";
import { addHandoverNote } from "../../utils/handoverNotes";
import {
  WORK_POLICY_CATEGORIES,
  WORK_TASK_STATUSES,
  addWorkNote,
  handoverDraftFrom,
  isStandingHandoverNote,
  migrateWorkNotes,
  movePolicy,
  newPoliciesOnly,
  policiesFromHandoverNote,
  policyCategoryLabel,
  removeWorkNote,
  restoreWorkNote,
  shortDate,
  sortLogsDesc,
  splitNameList,
  splitTasks,
  taskStatusMeta,
  updateWorkNote,
  workNotesToText,
} from "../../utils/workNotes";

// ─── 作業メモ (Claude 用) ─────────────────────────────────────────────
// Claude (Claude in Chrome) に頼む作業の方針・進行中のこと・作業ログを残す画面。
// Claude は会話ごとに記憶が切れるので、毎回ここ (`?view=work-notes`) を開いて読む。
// 「全部をテキストで表示・コピー」で 3 区分を 1 つのテキストにする (get_page_text で
// 一度に読める / チャットに貼れる)。`?view=work-notes&text=1` で開くと最初から出る。
//
// 閲覧は誰でも、書き込みは管理者だけ (canEdit)。引継ぎメモとは保存先を分け、
// 残したい項目だけ「引継ぎメモに転記」で写す (引継ぎメモは管理者だけが読めるので、
// 転記と取り込みは引継ぎメモを読める人だけ)。
// 削除は cascade なし → 6 秒の「元に戻す」(同じ位置へ戻す)。組み立ては utils/workNotes。

const sectionTitle = { fontSize: 15, fontWeight: 800, margin: 0 };
const smallBtn = { ...S.btn(false), padding: "2px 10px", fontSize: 11 };
const chip = (bg, fg) => ({
  display: "inline-block",
  padding: "1px 8px",
  borderRadius: 10,
  background: bg,
  color: fg,
  fontSize: 11,
  fontWeight: 700,
  whiteSpace: "nowrap",
});
const CATEGORY_TONE = {
  koshu: { bg: "#f6ecff", fg: "#6a2a9e" },
  regular: { bg: "#e8f2ea", fg: "#1f6a3a" },
  all: { bg: "#eef2ff", fg: "#1a1a6e" },
};
const STATUS_TONE = {
  todo: { bg: "#ececf0", fg: "#444" },
  waiting: { bg: "#fff1e6", fg: "#a04a00" },
  hold: { bg: "#fffbe6", fg: "#8a6000" },
  done: { bg: "#e8f5e8", fg: "#2a7a2a" },
};
const fieldLabel = { display: "flex", flexDirection: "column", gap: 2, fontSize: 12, fontWeight: 700 };
const bodyText = { fontSize: 13, color: "#333", whiteSpace: "pre-wrap", margin: 0, lineHeight: 1.6 };

const emptyPolicy = () => ({ title: "", category: "all", body: "" });
const emptyTask = () => ({ title: "", detail: "", status: "todo", teachers: "", due: "" });
const emptyLog = (date) => ({ date, summary: "", detail: "", ref: "" });

function PolicyForm({ draft, onChange, onSubmit, onCancel, submitLabel, idPrefix }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ ...fieldLabel, flex: "1 1 260px" }} htmlFor={`${idPrefix}-title`}>
          見出し
          <input
            id={`${idPrefix}-title`}
            value={draft.title}
            onChange={(e) => onChange({ ...draft, title: e.target.value })}
            placeholder="例: 予備校部の先生は中1・2の夜は早く帰れるように"
            style={S.input}
          />
        </label>
        <label style={fieldLabel} htmlFor={`${idPrefix}-category`}>
          分類
          <select
            id={`${idPrefix}-category`}
            value={draft.category}
            onChange={(e) => onChange({ ...draft, category: e.target.value })}
            style={{ ...S.input, width: "auto" }}
          >
            {WORK_POLICY_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label style={fieldLabel} htmlFor={`${idPrefix}-body`}>
        本文 (任意。改行・「- 」の箇条書きのまま残ります)
        <textarea
          id={`${idPrefix}-body`}
          value={draft.body}
          onChange={(e) => onChange({ ...draft, body: e.target.value })}
          rows={4}
          style={{ ...S.input, fontFamily: "inherit" }}
        />
      </label>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" style={S.btn(true)}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} style={S.btn(false)}>
            キャンセル
          </button>
        )}
      </div>
    </form>
  );
}

function TaskForm({ draft, onChange, onSubmit, onCancel, submitLabel, idPrefix, teacherListId }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ ...fieldLabel, flex: "1 1 260px" }} htmlFor={`${idPrefix}-title`}>
          件名
          <input
            id={`${idPrefix}-title`}
            value={draft.title}
            onChange={(e) => onChange({ ...draft, title: e.target.value })}
            placeholder="例: 中3直前 火木の 1/14 3限の講師を決める"
            style={S.input}
          />
        </label>
        <label style={fieldLabel} htmlFor={`${idPrefix}-status`}>
          状態
          <select
            id={`${idPrefix}-status`}
            value={draft.status}
            onChange={(e) => onChange({ ...draft, status: e.target.value })}
            style={{ ...S.input, width: "auto" }}
          >
            {WORK_TASK_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldLabel} htmlFor={`${idPrefix}-due`}>
          期限 (任意)
          <input
            id={`${idPrefix}-due`}
            type="date"
            value={draft.due}
            onChange={(e) => onChange({ ...draft, due: e.target.value })}
            style={{ ...S.input, width: "auto" }}
          />
        </label>
      </div>
      <label style={fieldLabel} htmlFor={`${idPrefix}-teachers`}>
        関係する先生 (任意。「・」区切りで何人でも)
        <input
          id={`${idPrefix}-teachers`}
          value={draft.teachers}
          onChange={(e) => onChange({ ...draft, teachers: e.target.value })}
          list={teacherListId}
          placeholder="例: 福江・井上"
          style={S.input}
        />
      </label>
      <label style={fieldLabel} htmlFor={`${idPrefix}-detail`}>
        詳細 (任意)
        <textarea
          id={`${idPrefix}-detail`}
          value={draft.detail}
          onChange={(e) => onChange({ ...draft, detail: e.target.value })}
          rows={3}
          style={{ ...S.input, fontFamily: "inherit" }}
        />
      </label>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" style={S.btn(true)}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} style={S.btn(false)}>
            キャンセル
          </button>
        )}
      </div>
    </form>
  );
}

function LogForm({ draft, onChange, onSubmit, onCancel, submitLabel, idPrefix }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={fieldLabel} htmlFor={`${idPrefix}-date`}>
          日付
          <input
            id={`${idPrefix}-date`}
            type="date"
            value={draft.date}
            onChange={(e) => onChange({ ...draft, date: e.target.value })}
            style={{ ...S.input, width: "auto" }}
          />
        </label>
        <label style={{ ...fieldLabel, flex: "1 1 260px" }} htmlFor={`${idPrefix}-summary`}>
          要約 (1 行)
          <input
            id={`${idPrefix}-summary`}
            value={draft.summary}
            onChange={(e) => onChange({ ...draft, summary: e.target.value })}
            placeholder="例: 中3直前 火木 1/14〜1/16 の講師を入れた (残り 3 コマ)"
            style={S.input}
          />
        </label>
      </div>
      <label style={fieldLabel} htmlFor={`${idPrefix}-ref`}>
        関係するタブ・スナップショット名 (任意)
        <input
          id={`${idPrefix}-ref`}
          value={draft.ref}
          onChange={(e) => onChange({ ...draft, ref: e.target.value })}
          placeholder="例: 中3直前 火木 / 12/03 中3直前 火木"
          style={S.input}
        />
      </label>
      <label style={fieldLabel} htmlFor={`${idPrefix}-detail`}>
        詳細 (任意)
        <textarea
          id={`${idPrefix}-detail`}
          value={draft.detail}
          onChange={(e) => onChange({ ...draft, detail: e.target.value })}
          rows={3}
          style={{ ...S.input, fontFamily: "inherit" }}
        />
      </label>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" style={S.btn(true)}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} style={S.btn(false)}>
            キャンセル
          </button>
        )}
      </div>
    </form>
  );
}

function ItemActions({ label, onEdit, onRemove, onTransfer, onUp, onDown }) {
  return (
    <span className="no-print" style={{ marginLeft: "auto", display: "flex", gap: 4, flexWrap: "wrap" }}>
      {onUp && (
        <button type="button" onClick={onUp} aria-label={`${label} を上へ`} style={smallBtn}>
          ↑
        </button>
      )}
      {onDown && (
        <button type="button" onClick={onDown} aria-label={`${label} を下へ`} style={smallBtn}>
          ↓
        </button>
      )}
      {onTransfer && (
        <button
          type="button"
          onClick={onTransfer}
          aria-label={`${label} を引継ぎメモに転記`}
          style={smallBtn}
        >
          📝 引継ぎメモに転記
        </button>
      )}
      {onEdit && (
        <button type="button" onClick={onEdit} aria-label={`${label} を編集`} style={smallBtn}>
          編集
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${label} を削除`}
          style={{ ...smallBtn, color: colors.danger }}
        >
          削除
        </button>
      )}
    </span>
  );
}

export function WorkNotesView({
  notes: rawNotes,
  onSave,
  canEdit = false,
  showText = false,
  onShowTextChange,
  handoverNotes = null,
  onSaveHandover,
  onOpenHandover,
  teacherNames = [],
}) {
  const today = useToday();
  const toasts = useToasts();
  const confirm = useConfirm();
  const notes = useMemo(() => migrateWorkNotes(rawNotes), [rawNotes]);
  const [policyDraft, setPolicyDraft] = useState(emptyPolicy);
  const [taskDraft, setTaskDraft] = useState(emptyTask);
  const [logDraft, setLogDraft] = useState(() => emptyLog(today));
  const [editing, setEditing] = useState(null); // { section, id, draft }
  const [categoryFilter, setCategoryFilter] = useState("");
  const [addOpen, setAddOpen] = useState({ policies: false, tasks: false, logs: false });

  const text = useMemo(() => workNotesToText(notes, { generatedOn: today }), [notes, today]);
  const { open: openTasks, done: doneTasks } = useMemo(() => splitTasks(notes.tasks), [notes.tasks]);
  const logs = useMemo(() => sortLogsDesc(notes.logs), [notes.logs]);
  const policies = useMemo(
    () => notes.policies.filter((p) => !categoryFilter || p.category === categoryFilter),
    [notes.policies, categoryFilter]
  );
  const standingNotes = useMemo(
    () => (handoverNotes || []).filter(isStandingHandoverNote),
    [handoverNotes]
  );

  const save = (updater) => onSave?.((prev) => updater(migrateWorkNotes(prev)));

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toasts.success("作業メモのテキストをコピーしました");
    } catch {
      toasts.error("コピーできませんでした。テキストを選んでコピーしてください");
    }
  };

  // ── 方針 ──
  const addPolicy = () => {
    if (!policyDraft.title.trim()) return toasts.error("見出しを入れてください");
    save((prev) => addWorkNote(prev, "policies", { ...policyDraft, updatedOn: today }));
    setPolicyDraft(emptyPolicy());
    toasts.success("方針を追加しました");
  };
  // ── 進行中 ──
  const taskPayload = (d, prevItem) => ({
    ...d,
    teachers: splitNameList(d.teachers),
    due: d.due || undefined,
    doneOn: d.status === "done" ? prevItem?.doneOn || today : undefined,
  });
  const addTask = () => {
    if (!taskDraft.title.trim()) return toasts.error("件名を入れてください");
    save((prev) => addWorkNote(prev, "tasks", { ...taskPayload(taskDraft), createdOn: today }));
    setTaskDraft(emptyTask());
    toasts.success("進行中・保留に追加しました");
  };
  const setTaskStatus = (t, status) =>
    save((prev) =>
      updateWorkNote(prev, "tasks", t.id, {
        status,
        doneOn: status === "done" ? t.doneOn || today : undefined,
      })
    );
  // ── 作業ログ ──
  const addLog = () => {
    if (!logDraft.summary.trim()) return toasts.error("要約を 1 行で入れてください");
    if (!logDraft.date) return toasts.error("日付を入れてください");
    save((prev) => addWorkNote(prev, "logs", logDraft));
    setLogDraft(emptyLog(logDraft.date));
    toasts.success("作業ログを追加しました");
  };

  const startEdit = (section, item) => {
    const draft =
      section === "policies"
        ? { title: item.title, category: item.category, body: item.body || "" }
        : section === "tasks"
          ? {
              title: item.title,
              detail: item.detail || "",
              status: item.status,
              teachers: (item.teachers || []).join("・"),
              due: item.due || "",
            }
          : { date: item.date, summary: item.summary, detail: item.detail || "", ref: item.ref || "" };
    setEditing({ section, id: item.id, draft });
  };
  const saveEdit = () => {
    if (!editing) return;
    const { section, id, draft } = editing;
    if (section === "policies" && !draft.title.trim()) return toasts.error("見出しを入れてください");
    if (section === "tasks" && !draft.title.trim()) return toasts.error("件名を入れてください");
    if (section === "logs" && (!draft.summary.trim() || !draft.date))
      return toasts.error("日付と要約を入れてください");
    const prevItem = notes[section].find((x) => x.id === id);
    const patch =
      section === "policies"
        ? { ...draft, updatedOn: today }
        : section === "tasks"
          ? taskPayload(draft, prevItem)
          : draft;
    save((prev) => updateWorkNote(prev, section, id, patch));
    setEditing(null);
    toasts.success("更新しました");
  };

  const remove = (section, item, label) => {
    const { removed, index } = removeWorkNote(notes, section, item.id);
    if (!removed) return;
    save((prev) => removeWorkNote(prev, section, item.id).notes);
    toasts.push(`${label}を削除しました`, {
      tone: "info",
      duration: 6000,
      action: {
        label: "元に戻す",
        onClick: () => save((prev) => restoreWorkNote(prev, section, removed, index)),
      },
    });
  };

  const transfer = async (section, item) => {
    if (!onSaveHandover) return;
    const kind = await confirm({
      title: "引継ぎメモに転記",
      message: `「${section === "logs" ? item.summary : item.title}」を引継ぎメモに写します。どこに残しますか?`,
      choices: [
        { value: "pinned", label: "📚 いつでも必要なこと", description: "日付に縛られない手順・方針" },
        { value: "annual", label: "🔁 毎年のこと", description: "毎年この時期に起きること (月別の並びに出る)" },
      ],
      defaultChoice: section === "logs" ? "annual" : "pinned",
      okLabel: "転記",
    });
    if (!kind) return;
    const draft = handoverDraftFrom(item, section, kind, today);
    onSaveHandover((prev) => addHandoverNote(prev || [], draft, new Date().toISOString()));
    toasts.success("引継ぎメモに転記しました", {
      ...(onOpenHandover ? { action: { label: "開く", onClick: () => onOpenHandover() } } : {}),
    });
  };

  const importFromHandover = async () => {
    const drafts = standingNotes.flatMap((n) => policiesFromHandoverNote(n));
    const fresh = newPoliciesOnly(notes.policies, drafts);
    if (fresh.length === 0) {
      toasts.info(
        standingNotes.length === 0
          ? "引継ぎメモの「いつでも必要なこと」に常設メモ (見出しに「常設」「作業前」「方針」) がありません"
          : "常設メモの見出しはすべて方針にあります"
      );
      return;
    }
    const ok = await confirm({
      title: "引継ぎメモから方針を取り込む",
      message:
        `引継ぎメモの常設メモ (${standingNotes.map((n) => `「${n.title}」`).join("")}) から ` +
        `${fresh.length} 件の方針を足します (同じ見出しの方針は飛ばします)。\n\n` +
        fresh.map((p) => `・${p.title} [${policyCategoryLabel(p.category)}]`).join("\n"),
      okLabel: "取り込む",
    });
    if (!ok) return;
    save((prev) => fresh.reduce((acc, p) => addWorkNote(acc, "policies", { ...p, updatedOn: today }), prev));
    toasts.success(`方針を ${fresh.length} 件取り込みました (分類は見出しから推した仮のものです)`);
  };

  const isEditing = (section, id) => editing?.section === section && editing.id === id;
  const editForm = (section, Form, extra = {}) => (
    <Form
      idPrefix={`work-${section}-edit-${editing.id}`}
      draft={editing.draft}
      onChange={(draft) => setEditing((e) => ({ ...e, draft }))}
      onSubmit={saveEdit}
      onCancel={() => setEditing(null)}
      submitLabel="保存"
      {...extra}
    />
  );
  const teacherListId = "work-notes-teacher-names";

  const sectionBox = { ...S.panel, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 };
  const card = (tone) => ({
    border: `1px solid ${colors.border}`,
    borderLeft: `4px solid ${tone}`,
    borderRadius: 6,
    padding: "8px 10px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    background: "#fff",
  });
  const addToggle = (key, label) =>
    canEdit && (
      <button
        type="button"
        onClick={() => setAddOpen((o) => ({ ...o, [key]: !o[key] }))}
        aria-expanded={addOpen[key]}
        className="no-print"
        style={{ ...smallBtn, padding: "4px 10px", fontSize: 12 }}
      >
        {addOpen[key] ? "▲ 閉じる" : `＋ ${label}`}
      </button>
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-work-notes>
      <datalist id={teacherListId}>
        {teacherNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <section className="no-print" style={{ ...S.panel, padding: "10px 12px", background: colors.infoSoft, borderColor: colors.infoBorder }}>
        <div style={{ fontSize: 13, lineHeight: 1.7 }}>
          Claude に登録・講習時間割の入力を頼むときの<b>方針</b>・<b>進行中のこと</b>・<b>作業ログ</b>
          を残す場所です。Claude は作業の前にこの画面 (
          <code>?view=work-notes&amp;text=1</code>) を開いて読みます。
          {!canEdit && " 書き込みは管理者だけです。"}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <button
            type="button"
            onClick={() => onShowTextChange?.(!showText)}
            aria-expanded={showText}
            aria-controls="work-notes-text"
            style={S.btn(showText)}
          >
            📋 全部をテキストで表示・コピー
          </button>
          {canEdit && onSaveHandover && (
            <button type="button" onClick={importFromHandover} style={S.btn(false)}>
              📥 引継ぎメモの常設メモから方針を取り込む
            </button>
          )}
        </div>
      </section>

      {showText && (
        <section aria-label="作業メモのテキスト" style={{ ...S.panel, padding: "10px 12px" }}>
          <div className="no-print" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
            <b style={{ fontSize: 13 }}>テキスト (3 区分をまとめたもの)</b>
            <button type="button" onClick={copyText} style={{ ...smallBtn, padding: "4px 12px", fontSize: 12 }}>
              コピー
            </button>
            <button
              type="button"
              onClick={() => onShowTextChange?.(false)}
              style={{ ...smallBtn, padding: "4px 12px", fontSize: 12 }}
            >
              閉じる
            </button>
          </div>
          <pre
            id="work-notes-text"
            data-testid="work-notes-text"
            style={{
              margin: 0,
              padding: 10,
              background: colors.surfaceAlt,
              border: `1px solid ${colors.border}`,
              borderRadius: 6,
              fontSize: 12,
              lineHeight: 1.6,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              maxHeight: "70vh",
              overflow: "auto",
              userSelect: "all",
            }}
          >
            {text}
          </pre>
        </section>
      )}

      {/* ── 1. 方針・ルール ── */}
      <section aria-labelledby="work-policies-title" style={sectionBox}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h2 id="work-policies-title" style={sectionTitle}>
            📌 方針・ルール (常設) <span style={{ fontWeight: 400, fontSize: 12 }}>{notes.policies.length} 件</span>
          </h2>
          <select
            aria-label="方針を分類で絞る"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="no-print"
            style={{ ...S.input, width: "auto", padding: "3px 6px", fontSize: 12 }}
          >
            <option value="">すべての分類</option>
            {WORK_POLICY_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          {addToggle("policies", "方針を足す")}
        </div>
        {canEdit && addOpen.policies && (
          <div className="no-print" style={{ borderBottom: `1px dashed ${colors.border}`, paddingBottom: 8 }}>
            <PolicyForm
              idPrefix="work-policy-new"
              draft={policyDraft}
              onChange={setPolicyDraft}
              onSubmit={addPolicy}
              submitLabel="＋ 追加"
            />
          </div>
        )}
        {policies.length === 0 && <div style={{ fontSize: 13, color: colors.inkMuted }}>まだありません</div>}
        {policies.map((p) => {
          const idx = notes.policies.findIndex((x) => x.id === p.id);
          const tone = CATEGORY_TONE[p.category] || CATEGORY_TONE.all;
          return (
            <article key={p.id} style={card(tone.fg)} data-work-policy={p.id}>
              {isEditing("policies", p.id) ? (
                editForm("policies", PolicyForm)
              ) : (
                <>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: colors.inkMuted }}>{idx + 1}.</span>
                    <span style={chip(tone.bg, tone.fg)}>{policyCategoryLabel(p.category)}</span>
                    {p.updatedOn && (
                      <span style={{ fontSize: 11, color: colors.inkMuted }}>{p.updatedOn} 更新</span>
                    )}
                    <ItemActions
                      label={p.title}
                      onUp={canEdit && !categoryFilter && idx > 0 ? () => save((prev) => movePolicy(prev, p.id, -1)) : undefined}
                      onDown={
                        canEdit && !categoryFilter && idx < notes.policies.length - 1
                          ? () => save((prev) => movePolicy(prev, p.id, 1))
                          : undefined
                      }
                      onTransfer={canEdit && onSaveHandover ? () => transfer("policies", p) : undefined}
                      onEdit={canEdit ? () => startEdit("policies", p) : undefined}
                      onRemove={canEdit ? () => remove("policies", p, "方針") : undefined}
                    />
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{p.title}</div>
                  {p.body && <p style={bodyText}>{p.body}</p>}
                </>
              )}
            </article>
          );
        })}
      </section>

      {/* ── 2. 進行中・保留 ── */}
      <section aria-labelledby="work-tasks-title" style={sectionBox}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h2 id="work-tasks-title" style={sectionTitle}>
            🚧 進行中・保留{" "}
            <span style={{ fontWeight: 400, fontSize: 12 }}>
              未完了 {openTasks.length} 件 / 完了 {doneTasks.length} 件
            </span>
          </h2>
          {addToggle("tasks", "足す")}
        </div>
        {canEdit && addOpen.tasks && (
          <div className="no-print" style={{ borderBottom: `1px dashed ${colors.border}`, paddingBottom: 8 }}>
            <TaskForm
              idPrefix="work-task-new"
              draft={taskDraft}
              onChange={setTaskDraft}
              onSubmit={addTask}
              submitLabel="＋ 追加"
              teacherListId={teacherListId}
            />
          </div>
        )}
        {openTasks.length === 0 && <div style={{ fontSize: 13, color: colors.inkMuted }}>未完了のものはありません</div>}
        {openTasks.map((t) => renderTask(t))}
        {doneTasks.length > 0 && (
          <details>
            <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
              ✅ 完了したもの ({doneTasks.length} 件)
            </summary>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
              {doneTasks.map((t) => renderTask(t))}
            </div>
          </details>
        )}
      </section>

      {/* ── 3. 作業ログ ── */}
      <section aria-labelledby="work-logs-title" style={sectionBox}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h2 id="work-logs-title" style={sectionTitle}>
            🗒 作業ログ (新しい順) <span style={{ fontWeight: 400, fontSize: 12 }}>{logs.length} 件</span>
          </h2>
          {addToggle("logs", "書く")}
        </div>
        {canEdit && addOpen.logs && (
          <div className="no-print" style={{ borderBottom: `1px dashed ${colors.border}`, paddingBottom: 8 }}>
            <LogForm idPrefix="work-log-new" draft={logDraft} onChange={setLogDraft} onSubmit={addLog} submitLabel="＋ 追加" />
          </div>
        )}
        {logs.length === 0 && <div style={{ fontSize: 13, color: colors.inkMuted }}>まだありません</div>}
        {logs.map((l) => (
          <article key={l.id} style={card(colors.accentBlue)} data-work-log={l.id}>
            {isEditing("logs", l.id) ? (
              editForm("logs", LogForm)
            ) : (
              <>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: colors.inkMuted }}>{l.date}</span>
                  {l.ref && <span style={chip("#eef6f8", "#2e6a7e")}>{l.ref}</span>}
                  <ItemActions
                    label={l.summary}
                    onTransfer={canEdit && onSaveHandover ? () => transfer("logs", l) : undefined}
                    onEdit={canEdit ? () => startEdit("logs", l) : undefined}
                    onRemove={canEdit ? () => remove("logs", l, "作業ログ") : undefined}
                  />
                </div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{l.summary}</div>
                {l.detail && <p style={bodyText}>{l.detail}</p>}
              </>
            )}
          </article>
        ))}
      </section>
    </div>
  );

  function renderTask(t) {
    const meta = taskStatusMeta(t.status);
    const tone = STATUS_TONE[t.status] || STATUS_TONE.todo;
    const overdue = t.status !== "done" && t.due && t.due < today;
    return (
      <article key={t.id} style={card(tone.fg)} data-work-task={t.id}>
        {isEditing("tasks", t.id) ? (
          editForm("tasks", TaskForm, { teacherListId })
        ) : (
          <>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {canEdit ? (
                <select
                  aria-label={`${t.title} の状態`}
                  value={t.status}
                  onChange={(e) => setTaskStatus(t, e.target.value)}
                  style={{ ...S.input, width: "auto", padding: "2px 6px", fontSize: 12 }}
                >
                  {WORK_TASK_STATUSES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.icon} {s.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span style={chip(tone.bg, tone.fg)}>
                  {meta.icon} {meta.label}
                </span>
              )}
              {t.due && (
                <span style={{ fontSize: 12, fontWeight: 700, color: overdue ? colors.danger : colors.inkMuted }}>
                  期限 {shortDate(t.due)}
                  {overdue ? " (過ぎています)" : ""}
                </span>
              )}
              {(t.teachers || []).map((n) => (
                <span key={n} style={chip("#eef4fb", "#2a5a8a")}>
                  {n}
                </span>
              ))}
              <ItemActions
                label={t.title}
                onEdit={canEdit ? () => startEdit("tasks", t) : undefined}
                onRemove={canEdit ? () => remove("tasks", t, "進行中・保留の項目") : undefined}
              />
            </div>
            <div style={{ fontWeight: 700, fontSize: 14, textDecoration: t.status === "done" ? "line-through" : "none" }}>
              {t.title}
            </div>
            {t.detail && <p style={bodyText}>{t.detail}</p>}
            <div style={{ fontSize: 11, color: colors.inkMuted }}>
              {[t.createdOn ? `作成 ${t.createdOn}` : "", t.doneOn ? `完了 ${t.doneOn}` : ""].filter(Boolean).join(" ・ ")}
            </div>
          </>
        )}
      </article>
    );
  }
}
