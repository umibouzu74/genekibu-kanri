import { useMemo, useState } from "react";
import { S } from "../../../styles/common";
import { sortTeacherNames } from "../../../utils/teacherKana";
import {
  TEACHER_FLAGS,
  hasProfileContent,
  indexTeacherProfiles,
  setTeacherProfile,
  splitClassList,
  toggleTeacherFlag,
} from "../../../utils/teacherProfiles";

// 講師管理の「📝 講師メモ」タブ (2026-12-03)。季節をまたいで使う先生ごとの事情
// (自由記述のメモ・フラグ・担当したい / 避けたいクラス) を 1 か所に持つ。
// 講習時間割作成は読み取り専用で受け取り (hostData.teacherProfiles)、講師プルダウンの
// 📝・出勤可能調査・違反チェック (連続出勤の対象外など) に使う。
// 書き換えは管理者だけ。並びはよみ順 (sortTeacherNames)。使用頻度では並べ替えない (A18)
export function TeacherProfilesTab({ teacherNames = [], profiles = [], onSave, isAdmin, teacherKana = {} }) {
  const index = useMemo(() => indexTeacherProfiles(profiles), [profiles]);
  const [filter, setFilter] = useState("");
  const [onlyWithMemo, setOnlyWithMemo] = useState(false);
  const [extraNames, setExtraNames] = useState([]);
  const [newName, setNewName] = useState("");

  const known = useMemo(() => new Set(teacherNames), [teacherNames]);
  const names = useMemo(() => {
    const set = new Set([...teacherNames, ...index.keys(), ...extraNames]);
    return sortTeacherNames([...set], teacherKana);
  }, [teacherNames, index, extraNames, teacherKana]);

  const q = filter.trim();
  const shown = names.filter((n) => {
    if (q && !n.includes(q)) return false;
    if (onlyWithMemo && !hasProfileContent(index.get(n))) return false;
    return true;
  });
  const withMemoCount = names.filter((n) => hasProfileContent(index.get(n))).length;

  const save = (name, patch) => onSave?.((prev) => setTeacherProfile(prev || [], name, patch));
  const toggleFlag = (name, flag, on) => onSave?.((prev) => toggleTeacherFlag(prev || [], name, flag, on));

  const addName = () => {
    const n = newName.trim();
    if (!n) return;
    if (!names.includes(n)) setExtraNames((l) => [...l, n]);
    setFilter(n);
    setNewName("");
  };

  return (
    <div>
      <div style={{ fontSize: 12, color: "#666", marginBottom: 10, lineHeight: 1.6 }}>
        季節をまたいで使う先生ごとの事情です。講習時間割作成の講師プルダウン (📝)・出勤可能調査の回答の画面に出て、
        フラグは講習の判定に効きます (「基本使わない」= 講師マスタの「使わない」の既定、
        「連続出勤の上限の対象外」= 連続出勤日数の違反に数えない、「1日3コマ以上OK」=「バイトは2コマ連続」の 3 連続を違反にしない、
        「多めに入れてよい」= 自動作成で先に試す)。担当したい / 避けたいクラスは講習の講師マスタの
        「📝 講師メモを取り込む」・新しく季節を作るときに優先クラス / 担当不可クラスへ写ります。
      </div>
      <div className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 10 }}>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="名前で絞り込む"
          aria-label="講師名で絞り込む"
          style={{ ...S.input, width: 180, padding: "6px 8px", fontSize: 13 }}
        />
        <label style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
          <input type="checkbox" checked={onlyWithMemo} onChange={(e) => setOnlyWithMemo(e.target.checked)} />
          メモのある人だけ ({withMemoCount} 名)
        </label>
        {isAdmin && (
          <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) addName();
              }}
              placeholder="一覧にいない講師"
              aria-label="一覧にいない講師の名前"
              style={{ ...S.input, width: 150, padding: "6px 8px", fontSize: 13 }}
            />
            <button type="button" onClick={addName} style={{ ...S.btn(false), padding: "6px 10px" }}>
              ＋ 加える
            </button>
          </span>
        )}
      </div>
      {shown.length === 0 ? (
        <div style={{ ...S.panel, padding: 24, textAlign: "center", color: "#999", fontSize: 13 }}>
          {names.length === 0 ? "講師が見つかりません" : "条件に合う講師がいません"}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {shown.map((name) => (
            <ProfileRow
              key={name}
              name={name}
              profile={index.get(name) || null}
              inRoster={known.has(name)}
              isAdmin={isAdmin}
              onSave={(patch) => save(name, patch)}
              onToggleFlag={(flag, on) => toggleFlag(name, flag, on)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileRow({ name, profile, inRoster, isAdmin, onSave, onToggleFlag }) {
  const flags = profile?.flags || [];
  return (
    <section
      aria-label={`${name} の講師メモ`}
      style={{ ...S.panel, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <strong style={{ fontSize: 14 }}>{name}</strong>
        {!inRoster && <span style={{ fontSize: 11, color: "#999" }}>(時間割・バイト一覧にいない)</span>}
        <span style={{ flex: 1 }} />
        {TEACHER_FLAGS.map((f) =>
          isAdmin ? (
            <label
              key={f.key}
              title={f.desc}
              style={{
                fontSize: 12,
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                padding: "2px 6px",
                borderRadius: 6,
                border: "1px solid #ddd",
                background: flags.includes(f.key) ? "#eef4ff" : "#fff",
              }}
            >
              <input
                type="checkbox"
                checked={flags.includes(f.key)}
                onChange={(e) => onToggleFlag(f.key, e.target.checked)}
              />
              {f.label}
            </label>
          ) : flags.includes(f.key) ? (
            <span
              key={f.key}
              title={f.desc}
              style={{ fontSize: 12, padding: "2px 6px", borderRadius: 6, background: "#eef4ff", border: "1px solid #c8d8f5" }}
            >
              {f.label}
            </span>
          ) : null
        )}
      </div>
      {isAdmin ? (
        <>
          <CommitTextarea
            label={`${name} のメモ`}
            value={profile?.memo || ""}
            placeholder="例: 木曜は 19:40 から亀井町。1/9 以降は午後のみ"
            onCommit={(memo) => onSave({ memo })}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <CommitInput
              label="担当したいクラス"
              ariaLabel={`${name} の担当したいクラス`}
              value={(profile?.priorityClasses || []).join("・")}
              placeholder="例: 3SS・3S"
              onCommit={(v) => onSave({ priorityClasses: splitClassList(v) })}
            />
            <CommitInput
              label="避けたいクラス"
              ariaLabel={`${name} の避けたいクラス`}
              value={(profile?.ngClasses || []).join("・")}
              placeholder="例: 1C"
              onCommit={(v) => onSave({ ngClasses: splitClassList(v) })}
            />
          </div>
        </>
      ) : (
        <>
          {profile?.memo && <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{profile.memo}</div>}
          {(profile?.priorityClasses?.length > 0 || profile?.ngClasses?.length > 0) && (
            <div style={{ fontSize: 12, color: "#555" }}>
              {profile.priorityClasses?.length > 0 && <>担当したい: {profile.priorityClasses.join("・")} </>}
              {profile.ngClasses?.length > 0 && <>避けたい: {profile.ngClasses.join("・")}</>}
            </div>
          )}
          {!hasProfileContent(profile) && <div style={{ fontSize: 12, color: "#aaa" }}>メモなし</div>}
        </>
      )}
    </section>
  );
}

// 入力中は手元に持ち、欄を離れたときに保存する (1 文字ごとに同期しない)
function CommitTextarea({ label, value, placeholder, onCommit }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? value;
  return (
    <textarea
      aria-label={label}
      value={shown}
      placeholder={placeholder}
      rows={Math.min(6, Math.max(2, shown.split("\n").length))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft != null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      style={{ ...S.input, fontSize: 13, padding: "6px 8px", resize: "vertical" }}
    />
  );
}

function CommitInput({ label, ariaLabel, value, placeholder, onCommit }) {
  const [draft, setDraft] = useState(null);
  return (
    <label style={{ fontSize: 12, color: "#555", display: "inline-flex", alignItems: "center", gap: 4, flex: "1 1 220px" }}>
      {label}
      <input
        aria-label={ariaLabel}
        value={draft ?? value}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft != null && draft !== value) onCommit(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
        }}
        style={{ ...S.input, fontSize: 13, padding: "4px 8px", flex: 1, minWidth: 0 }}
      />
    </label>
  );
}
