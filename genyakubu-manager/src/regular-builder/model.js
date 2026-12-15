// ─── 通常時間割作成 (regular-builder) のドメインモデル ──────────────
// 講習時間割作成 (timetable-builder) の操作感を「曜日 × 時限 × クラス」の
// 通常時間割向けに再構成した専用サブシステム。講習版とはデータモデル・
// 保存先とも独立で、互いに影響しない。
//
// RegularProject = {
//   version: 1,
//   name: string,                 // 例 "2026 後期"
//   periods:  [{ id, label, time }],          // 時限プール (時刻付き, 全タブ共通)
//   subjects: string[],                        // 科目マスタ
//   teachers: [{                               // 講師マスタ
//     name,
//     kana?,                                   // よみ (プルダウンのアイウエオ順)
//     subjects?: string[],                     // 担当科目 (subjects の語彙)
//     ngSlots?: [{ day, time? }],              // NG (不在)。time 無し = 終日
//     maxPerDay?, maxPerWeek?,                 // コマ数上限 (無し = 無制限)
//   }],
//   rooms: string[],                           // 教室マスタ (入力候補 + 表記ゆれ検出)
//   campusTravelMinutes?: number,              // 本校 ↔ 亀井町の移動に必要な分数
//                                              // (未設定 = 校舎移動をチェックしない)
//   approvedConflicts?: string[],              // 承認済みの重なり (conflicts.conflictKey)
//   snapshots?: [{ id, name, createdAt, data }],
//   tabs: [{
//     id, name, grade,                         // grade は反映時の slot.grade
//     group,                                   // セクション名の手動上書き (空 = 自動)
//     classes: [{ id, label, room }],          // room はクラス既定教室 (セルで上書き可)
//     days: string[],                          // 使う曜日 ("月".."日")
//     periodIds: number[],                     // 使う時限 (periods プールの id)
//     schedule: { [cellKey]: Cell },           // cellKey = `${day}|${periodId}|${classId}`
//   }],
// }
// Cell = { subj?, teacher?, room?, note?, locked? }
//   teacher は "·" 区切りで複数可。locked: true は編集・クリア・入替・
//   貼り付けを防ぐ「固定」フラグ (確定済みコマの誤操作防止。反映には無関係)

import { splitTeacherField } from "../utils/biweekly";
import { nextNumericId } from "../utils/schema";

export const REGULAR_DAYS = ["月", "火", "水", "木", "金", "土", "日"];

export const DEFAULT_SUBJECTS = ["英語", "数学", "国語", "理科", "社会"];

export function createDefaultProject() {
  return {
    version: 1,
    name: "新しい通常時間割",
    periods: [],
    subjects: [...DEFAULT_SUBJECTS],
    teachers: [],
    // 教室マスタ (任意)。入力補完の候補と「マスタに無い教室」の検出に使う。
    // 教室重複チェックと亀井町判定は文字列一致なので、表記ゆれ ("５０1" と
    // "501" など) があると黙って検出をすり抜ける — それに気付くための土台
    rooms: [],
    tabs: [],
  };
}

// ─── ワークスペース (複数プロジェクト) ──────────────────────────────
// 「2026 1学期」「2026 2学期」のように複数の時間割案を並行して持てる
// ように、保存単位はプロジェクト配列 + アクティブ id のワークスペース。
// RegularWorkspace = { version: 2, activeProjectId, projects: [{id, ...RegularProject}] }

export function createDefaultWorkspace() {
  return {
    version: 2,
    activeProjectId: 1,
    projects: [{ id: 1, ...createDefaultProject() }],
  };
}

// ─── セルキー ───────────────────────────────────────────────────────
// 区切りに "|" を使う (曜日は 1 文字、id は数値なので衝突しない)。

export function makeCellKey(day, periodId, classId) {
  return `${day}|${periodId}|${classId}`;
}

export function parseCellKey(key) {
  const [day, periodId, classId] = String(key).split("|");
  return { day, periodId: Number(periodId), classId: Number(classId) };
}

// ─── セル参照 (タブ横断) ────────────────────────────────────────────
// 曜日ビューは複数タブ (学年) のセルを 1 つの表に並べるため、タブ id を
// 含む `${tabId}:${cellKey}` を一意参照に使う (conflicts.entryRef と同形)。

export function makeCellRef(tabId, cellKey) {
  return `${tabId}:${cellKey}`;
}

export function parseCellRef(ref) {
  const s = String(ref);
  const i = s.indexOf(":");
  return { tabId: Number(s.slice(0, i)), key: s.slice(i + 1) };
}

// ─── セル入替 (D&D スワップ) ────────────────────────────────────────

/**
 * schedule マップの 2 セルの中身を入れ替えた新しいマップを返す (純関数)。
 * 片側が空セル (キーなし) なら実質「移動」になり、空いた側のキーは残さない。
 */
export function swapScheduleCells(schedule, keyA, keyB) {
  if (keyA === keyB) return schedule;
  const next = { ...schedule };
  const a = schedule[keyA];
  const b = schedule[keyB];
  if (b) next[keyA] = b;
  else delete next[keyA];
  if (a) next[keyB] = a;
  else delete next[keyB];
  return next;
}

/**
 * ref (`tabId:cellKey`) で指した 2 セルの中身を入れ替えた新しい tabs 配列を
 * 返す (純関数)。同一タブ内は swapScheduleCells に委譲。タブをまたぐ場合も
 * 片側が空セルなら移動になり、空いた側のキーは残さない。
 * 参照先のタブが見つからない・どちらかがロック中 (locked) なら元の配列を
 * そのまま返す (ロックは固定 — D&D でも動かさない)。
 */
export function swapCellsAcrossTabs(tabs, refA, refB) {
  if (refA === refB) return tabs;
  const a = parseCellRef(refA);
  const b = parseCellRef(refB);
  const cellOf = (r) => tabs.find((t) => t.id === r.tabId)?.schedule?.[r.key];
  if (cellOf(a)?.locked || cellOf(b)?.locked) return tabs;
  if (a.tabId === b.tabId) {
    return tabs.map((t) =>
      t.id === a.tabId
        ? { ...t, schedule: swapScheduleCells(t.schedule, a.key, b.key) }
        : t
    );
  }
  const tabA = tabs.find((t) => t.id === a.tabId);
  const tabB = tabs.find((t) => t.id === b.tabId);
  if (!tabA || !tabB) return tabs;
  const cellA = tabA.schedule[a.key];
  const cellB = tabB.schedule[b.key];
  const put = (schedule, key, cell) => {
    const next = { ...schedule };
    if (cell) next[key] = cell;
    else delete next[key];
    return next;
  };
  return tabs.map((t) => {
    if (t.id === a.tabId) return { ...t, schedule: put(t.schedule, a.key, cellB) };
    if (t.id === b.tabId) return { ...t, schedule: put(t.schedule, b.key, cellA) };
    return t;
  });
}

// ─── セルのコピー配置 (Ctrl+ドラッグ / 貼り付け) ────────────────────

/**
 * refA のセル内容を refB へコピーした新しい tabs 配列を返す (純関数)。
 * 入替 (swapCellsAcrossTabs) と違い、コピー元は残り、コピー先は上書き。
 * コピー元が空・参照先タブ無し・コピー先がロック中は何もしない。
 * ロックはコピーに引き継がない (複製は編集できる状態で置く)。
 */
export function copyCellAcrossTabs(tabs, refA, refB) {
  if (refA === refB) return tabs;
  const a = parseCellRef(refA);
  const b = parseCellRef(refB);
  const tabA = tabs.find((t) => t.id === a.tabId);
  const tabB = tabs.find((t) => t.id === b.tabId);
  if (!tabA || !tabB) return tabs;
  const cell = tabA.schedule[a.key];
  if (!cell) return tabs;
  if (tabB.schedule[b.key]?.locked) return tabs;
  const { locked: _locked, ...content } = cell;
  return tabs.map((t) =>
    t.id === b.tabId
      ? { ...t, schedule: { ...t.schedule, [b.key]: content } }
      : t
  );
}

// ─── セルのロック (固定) ────────────────────────────────────────────

/**
 * refs で指したセルの locked フラグを付け外しした新しい tabs 配列を返す
 * (純関数)。中身のあるセルだけが対象 (空セルのロックは意味を持たない)。
 * @returns {{tabs: object[], changed: number}} changed = 変化したセル数
 */
export function setCellsLocked(tabs, refs, locked) {
  const keysByTab = new Map();
  for (const ref of refs) {
    const { tabId, key } = parseCellRef(ref);
    if (!keysByTab.has(tabId)) keysByTab.set(tabId, []);
    keysByTab.get(tabId).push(key);
  }
  let changed = 0;
  const next = tabs.map((t) => {
    const keys = keysByTab.get(t.id);
    if (!keys) return t;
    let touched = false;
    const schedule = { ...t.schedule };
    for (const key of keys) {
      const cell = schedule[key];
      if (!cell || !!cell.locked === locked) continue;
      if (locked) schedule[key] = { ...cell, locked: true };
      else {
        const { locked: _l, ...rest } = cell;
        schedule[key] = rest;
      }
      touched = true;
      changed++;
    }
    return touched ? { ...t, schedule } : t;
  });
  return { tabs: next, changed };
}

// ─── 時限の一括時刻シフト ───────────────────────────────────────────
// 「全体を 15 分後ろへ」のような期切替の時刻変更を、時限を 1 つずつ
// 打ち直さずに済ませる。本体側の TimeBulkEditPanel (コマの時刻を書き
// 換える) と違い、こちらは時限プールの定義そのものを動かす — セルは
// 時限 id で紐づいているので、コマの中身は動かない。

const SHIFT_TIME_RE = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/;

const shiftClock = (h, m, delta) => {
  const total = h * 60 + m + delta;
  // 0:00 未満・24:00 以上は丸めずに範囲外として扱う (呼び出し側で弾く)
  if (total < 0 || total >= 24 * 60) return null;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
    total % 60
  ).padStart(2, "0")}`;
};

/**
 * 時限プールの時刻を一括で前後にずらした新しいプロジェクトを返す (純関数)。
 * 書式外・時刻未設定の時限、ずらすと 0:00〜24:00 の外に出る時限は据え置く。
 * @param {number} deltaMinutes 正 = 後ろへ、負 = 前へ
 * @param {{periodIds?: number[]}} [opts] 対象を絞る (省略時は全時限)
 * @returns {{project: object, shifted: number, skipped: string[]}}
 *   skipped = ずらせなかった時限のラベル (時刻未設定・書式不正・範囲外)
 */
export function shiftPeriodTimes(project, deltaMinutes, { periodIds } = {}) {
  const delta = Number(deltaMinutes);
  if (!Number.isFinite(delta) || delta === 0) {
    return { project, shifted: 0, skipped: [] };
  }
  const target = periodIds ? new Set(periodIds) : null;
  let shifted = 0;
  const skipped = [];
  const periods = (project.periods || []).map((p) => {
    if (target && !target.has(p.id)) return p;
    const m = String(p.time || "").trim().match(SHIFT_TIME_RE);
    const label = p.label || p.time || `id:${p.id}`;
    if (!m) {
      if ((p.time || "").trim()) skipped.push(label);
      return p;
    }
    const start = shiftClock(Number(m[1]), Number(m[2]), delta);
    const end = shiftClock(Number(m[3]), Number(m[4]), delta);
    if (!start || !end) {
      skipped.push(label);
      return p;
    }
    shifted++;
    return { ...p, time: `${start}-${end}` };
  });
  return {
    project: shifted > 0 ? { ...project, periods } : project,
    shifted,
    skipped,
  };
}

// ─── 時限 / クラスの削除 (セルまで含めた後始末) ─────────────────────
// 時限・クラスを消しても schedule のセルは残る (キーが id 参照のため)。
// 残すと ① 保存容量を食い続け ② 次に追加した時限・クラスが同じ id を
// 受け取った瞬間に「消したはずのコマ」が復活する。削除時にセルごと
// 落とし、追加時の id も schedule に現れる id を含めて採番する。

/** 時限 id を参照するセルの総数 (全タブ) */
export function countCellsForPeriod(project, periodId) {
  let n = 0;
  for (const tab of project.tabs || []) {
    for (const key of Object.keys(tab.schedule || {})) {
      if (parseCellKey(key).periodId === periodId) n++;
    }
  }
  return n;
}

/**
 * 時限をプールから削除し、各タブの periodIds とその時限のセルも落とした
 * 新しいプロジェクトを返す (純関数)。
 * @returns {{project: object, removedCells: number}}
 */
export function removePeriodFromProject(project, periodId) {
  let removedCells = 0;
  const tabs = (project.tabs || []).map((t) => {
    const schedule = {};
    let touched = false;
    for (const [key, cell] of Object.entries(t.schedule || {})) {
      if (parseCellKey(key).periodId === periodId) {
        removedCells++;
        touched = true;
        continue;
      }
      schedule[key] = cell;
    }
    const periodIds = (t.periodIds || []).filter((pid) => pid !== periodId);
    if (!touched && periodIds.length === (t.periodIds || []).length) return t;
    return { ...t, periodIds, schedule };
  });
  return {
    project: {
      ...project,
      periods: (project.periods || []).filter((p) => p.id !== periodId),
      tabs,
    },
    removedCells,
  };
}

/** クラス列を参照するセルの数 (そのタブ内) */
export function countCellsForClass(tab, classId) {
  let n = 0;
  for (const key of Object.keys(tab?.schedule || {})) {
    if (parseCellKey(key).classId === classId) n++;
  }
  return n;
}

/**
 * クラス列を削除し、その列のセルも落とした新しいタブを返す (純関数)。
 * @returns {{tab: object, removedCells: number}}
 */
export function removeClassFromTab(tab, classId) {
  let removedCells = 0;
  const schedule = {};
  for (const [key, cell] of Object.entries(tab.schedule || {})) {
    if (parseCellKey(key).classId === classId) {
      removedCells++;
      continue;
    }
    schedule[key] = cell;
  }
  return {
    tab: {
      ...tab,
      classes: (tab.classes || []).filter((c) => c.id !== classId),
      schedule,
    },
    removedCells,
  };
}

/**
 * 次のクラス id。定義済みのクラスだけでなく **schedule に現れる classId も
 * 見る** — 取込・JSON 読み込み・過去の削除で残った孤立セルの id を再利用
 * すると、新しい列にそのセルが現れてしまうため。
 */
export function nextClassId(tab) {
  let max = 0;
  for (const c of tab?.classes || []) {
    const v = Number(c?.id);
    if (Number.isFinite(v) && v > max) max = v;
  }
  for (const key of Object.keys(tab?.schedule || {})) {
    const v = parseCellKey(key).classId;
    if (Number.isFinite(v) && v > max) max = v;
  }
  return max + 1;
}

/** 次の時限 id。nextClassId と同じ理由で periodIds と schedule も見る */
export function nextPeriodId(project) {
  let max = 0;
  for (const p of project?.periods || []) {
    const v = Number(p?.id);
    if (Number.isFinite(v) && v > max) max = v;
  }
  for (const tab of project?.tabs || []) {
    for (const pid of tab.periodIds || []) {
      const v = Number(pid);
      if (Number.isFinite(v) && v > max) max = v;
    }
    for (const key of Object.keys(tab.schedule || {})) {
      const v = parseCellKey(key).periodId;
      if (Number.isFinite(v) && v > max) max = v;
    }
  }
  return max + 1;
}

// ─── クラス列の既定教室の変更 (列のコマと連動) ──────────────────────

/**
 * クラス列の既定教室 (基本・全曜日) を変更した新しい tabs 配列を返す
 * (純関数)。セルの実効教室は「セル上書き → 曜日別既定 → クラス既定」
 * (effectiveRoom) なので、上書きの無いセルは自動で新しい既定教室に
 * 追従する。上書きがその曜日の新しい実効既定と同じセルは上書きを外して
 * 既定追従へ正規化する (取込が「既定と同じ上書き」を作らないのと同じ
 * 状態に揃える)。新既定と同じになった曜日別既定 (roomByDay) も冗長に
 * なるので外す。別教室の上書き (個別指定)・別教室の曜日別既定・ロック中
 * のセルには触れない。
 * @returns {{tabs: object[], changed: boolean, oldRoom: string, newRoom: string,
 *            normalized: number, kept: number}}
 *   normalized = 上書きを外して既定追従に戻したセル数、
 *   kept = 別教室の個別指定のまま残ったセル数
 */
export function setClassRoom(tabs, tabId, classId, room) {
  const newRoom = (room || "").trim();
  const tab = tabs.find((t) => t.id === tabId);
  const cls = tab?.classes?.find((c) => c.id === classId);
  const oldRoom = (cls?.room || "").trim();
  if (!cls || oldRoom === newRoom) {
    return { tabs, changed: false, oldRoom, newRoom, normalized: 0, kept: 0 };
  }
  const roomByDay = { ...(cls.roomByDay || {}) };
  for (const [d, r] of Object.entries(roomByDay)) {
    if (!(r || "").trim() || (r || "").trim() === newRoom) delete roomByDay[d];
  }
  const dayRoom = (d) => (roomByDay[d] || "").trim() || newRoom;
  let normalized = 0;
  let kept = 0;
  const schedule = {};
  for (const [key, cell] of Object.entries(tab.schedule || {})) {
    const pos = parseCellKey(key);
    if (pos.classId !== classId) {
      schedule[key] = cell;
      continue;
    }
    const override = (cell.room || "").trim();
    if (override && override === dayRoom(pos.day) && !cell.locked) {
      const { room: _r, ...rest } = cell;
      // 教室だけのセルは中身が無くなるので削除 (onCellChange と同じ扱い)
      if (["subj", "teacher", "note"].some((f) => (rest[f] || "").trim())) {
        schedule[key] = rest;
      }
      normalized++;
    } else {
      if (override && override !== dayRoom(pos.day)) kept++;
      schedule[key] = cell;
    }
  }
  const next = tabs.map((t) =>
    t.id === tabId
      ? {
          ...t,
          classes: t.classes.map((c) => {
            if (c.id !== classId) return c;
            const nc = { ...c, room: newRoom };
            if (Object.keys(roomByDay).length) nc.roomByDay = roomByDay;
            else delete nc.roomByDay;
            return nc;
          }),
          schedule,
        }
      : t
  );
  return { tabs: next, changed: true, oldRoom, newRoom, normalized, kept };
}

/**
 * クラス列の「この曜日だけ」の既定教室を変更した新しい tabs 配列を返す
 * (純関数)。基本の既定教室 (cls.room) には触れず、roomByDay[day] を
 * 設定 / 解除する。空文字・基本と同じ値は「この曜日の指定を外して基本に
 * 戻す」。その曜日のこの列で、新しい実効既定と同じセル上書きは
 * setClassRoom と同じく既定追従へ正規化する (別教室・ロック中は保持)。
 * @returns {{tabs: object[], changed: boolean, oldRoom: string, newRoom: string,
 *            normalized: number, kept: number}}
 *   oldRoom / newRoom はその曜日の実効既定 (変更前 / 変更後)
 */
export function setClassRoomForDay(tabs, tabId, classId, day, room) {
  const input = (room || "").trim();
  const tab = tabs.find((t) => t.id === tabId);
  const cls = tab?.classes?.find((c) => c.id === classId);
  if (!cls) {
    return { tabs, changed: false, oldRoom: "", newRoom: "", normalized: 0, kept: 0 };
  }
  const base = (cls.room || "").trim();
  const before = ((cls.roomByDay || {})[day] || "").trim();
  const after = input && input !== base ? input : "";
  const oldRoom = before || base;
  const newRoom = after || base;
  if (before === after) {
    return { tabs, changed: false, oldRoom, newRoom, normalized: 0, kept: 0 };
  }
  let normalized = 0;
  let kept = 0;
  const schedule = {};
  for (const [key, cell] of Object.entries(tab.schedule || {})) {
    const pos = parseCellKey(key);
    if (pos.classId !== classId || pos.day !== day) {
      schedule[key] = cell;
      continue;
    }
    const override = (cell.room || "").trim();
    if (override && override === newRoom && !cell.locked) {
      const { room: _r, ...rest } = cell;
      if (["subj", "teacher", "note"].some((f) => (rest[f] || "").trim())) {
        schedule[key] = rest;
      }
      normalized++;
    } else {
      if (override && override !== newRoom) kept++;
      schedule[key] = cell;
    }
  }
  const next = tabs.map((t) =>
    t.id === tabId
      ? {
          ...t,
          classes: t.classes.map((c) => {
            if (c.id !== classId) return c;
            const roomByDay = { ...(c.roomByDay || {}) };
            if (after) roomByDay[day] = after;
            else delete roomByDay[day];
            const nc = { ...c };
            if (Object.keys(roomByDay).length) nc.roomByDay = roomByDay;
            else delete nc.roomByDay;
            return nc;
          }),
          schedule,
        }
      : t
  );
  return { tabs: next, changed: true, oldRoom, newRoom, normalized, kept };
}

// ─── スナップショット (プロジェクトの名前付き保存) ──────────────────
// 講習ビルダーのスナップショットに相当。別案を試す前に現在の状態を残し、
// いつでも差分を見て復元できる。snapshot.data はプロジェクト本体のコピー
// (snapshots 自身と id は含めない — 入れ子と参照の混線を防ぐ)。

/**
 * 現在の状態をスナップショットとして追加した新しいプロジェクトを返す。
 * @param {number} now 保存時刻 (Date.now())。テストから固定値を渡せる
 */
export function addSnapshot(project, name, now) {
  const { snapshots = [], id: _id, ...data } = project;
  return {
    ...project,
    snapshots: [
      ...snapshots,
      { id: nextNumericId(snapshots), name, createdAt: now, data },
    ],
  };
}

// 「無いこともある」トップレベルのフィールド。復元は spread なので、
// 保存時に無かったフィールドは現在の値が残ってしまう (保存時に存在
// しなかった承認・設定が生き返る)。フィールドを増やしたらここに足す。
const OPTIONAL_PROJECT_FIELDS = ["approvedConflicts", "campusTravelMinutes"];

/**
 * スナップショットの保存時の状態に戻した新しいプロジェクトを返す。
 * snapshots 一覧と id は現在のまま維持する。任意フィールド
 * (OPTIONAL_PROJECT_FIELDS) は保存時に無ければ復元後も持たない。
 * 見つからなければ元のまま。
 */
export function restoreSnapshot(project, snapshotId) {
  const snap = (project.snapshots || []).find((s) => s.id === snapshotId);
  if (!snap) return project;
  const restored = { ...project, ...snap.data, snapshots: project.snapshots };
  for (const field of OPTIONAL_PROJECT_FIELDS) {
    if (!(field in snap.data)) delete restored[field];
  }
  return restored;
}

// ─── 講師のリネーム (マスタ + 割当セルの追従) ───────────────────────

/**
 * 講師マスタの名前を変更し、全タブの割当セル (teacher フィールド) も
 * 追従させた新しいプロジェクトを返す (純関数)。
 * - 複数講師 ("·" 区切り) は該当名だけを置換し、置換で同名が並んだ場合は
 *   重複を除いて詰める ("田中·山田" の 田中→山田 は "山田")
 * - 前後空白は除去。空名・同名へのリネームは何もしない (changedCells 0)
 * - 重複チェック (既存マスタ名への衝突) は呼び出し側の責務
 * @returns {{project: object, changedCells: number}}
 */
export function renameTeacherInProject(project, oldName, newName) {
  const from = (oldName || "").trim();
  const to = (newName || "").trim();
  if (!from || !to || from === to) return { project, changedCells: 0 };

  let changedCells = 0;
  const teachers = (project.teachers || []).map((t) =>
    t.name === from ? { ...t, name: to } : t
  );
  const tabs = (project.tabs || []).map((tab) => {
    let touched = false;
    const schedule = {};
    for (const [key, cell] of Object.entries(tab.schedule || {})) {
      const names = splitTeacherField(cell.teacher);
      if (names.includes(from)) {
        const next = [];
        for (const n of names) {
          const nn = n === from ? to : n;
          if (!next.includes(nn)) next.push(nn);
        }
        schedule[key] = { ...cell, teacher: next.join("·") };
        changedCells++;
        touched = true;
      } else {
        schedule[key] = cell;
      }
    }
    return touched ? { ...tab, schedule } : tab;
  });
  return { project: { ...project, teachers, tabs }, changedCells };
}

/**
 * 講師が割り当てられているセル数を数える (全タブ・全曜日。"·" 区切りの
 * 複数講師も含む)。マスタからの削除前に「割当済みか」を知らせる用。
 * renameTeacherInProject と同じく残骸セルも含む生の schedule 基準。
 */
export function countTeacherAssignments(project, name) {
  let count = 0;
  for (const tab of project.tabs || []) {
    for (const cell of Object.values(tab.schedule || {})) {
      if (splitTeacherField(cell.teacher).includes(name)) count++;
    }
  }
  return count;
}

// ─── サニタイズ (useSyncedStorage の migrate 用) ────────────────────
// 同期で壊れたペイロードが来ても UI が落ちないよう、最低限の形に整える。
// 解釈不能なら null を返し、呼び出し側で「直前の値を保持」に倒す。

const str = (v, fallback = "") => (typeof v === "string" ? v : fallback);
const numOr = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function sanitizeCell(raw) {
  if (!raw || typeof raw !== "object") return null;
  const cell = {};
  if (str(raw.subj)) cell.subj = str(raw.subj);
  if (str(raw.teacher)) cell.teacher = str(raw.teacher);
  if (str(raw.room)) cell.room = str(raw.room);
  if (str(raw.note)) cell.note = str(raw.note);
  if (Object.keys(cell).length === 0) return null; // locked だけの空セルも落とす
  if (raw.locked === true) cell.locked = true;
  // いっしょに行うコマの相手の位置 (本体の Slot.togetherSlotId から取り込んだもの。
  // conflicts.isTogetherEntryPair / reflect の linkTogether が読む)
  const t = raw.together;
  if (t && typeof t === "object" && str(t.grade)) {
    cell.together = { grade: str(t.grade), cls: str(t.cls), subj: str(t.subj) };
  }
  return cell;
}

export function sanitizeProject(raw) {
  if (!raw || typeof raw !== "object") return null;
  const base = createDefaultProject();
  const p = {
    ...base,
    version: 1,
    name: str(raw.name, base.name),
  };
  p.periods = Array.isArray(raw.periods)
    ? raw.periods
        .filter((x) => x && typeof x === "object")
        .map((x, i) => ({
          id: numOr(x.id, i + 1),
          label: str(x.label),
          time: str(x.time),
        }))
    : [];
  p.subjects = Array.isArray(raw.subjects)
    ? raw.subjects.map((s) => str(s)).filter(Boolean)
    : [...DEFAULT_SUBJECTS];
  // 教室マスタ (任意)。空文字・重複は落とす
  p.rooms = Array.isArray(raw.rooms)
    ? [...new Set(raw.rooms.map((r) => str(r).trim()).filter(Boolean))]
    : [];
  p.teachers = Array.isArray(raw.teachers)
    ? raw.teachers
        .map((t) => {
          const teacher = { name: str(t?.name) };
          // よみ (アイウエオ順の並べ替えキー) と担当科目 (プルダウンの
          // 科目別グループ)。どちらも任意 — 未設定でも従来どおり動く
          const kana = str(t?.kana).trim();
          if (kana) teacher.kana = kana;
          if (Array.isArray(t?.subjects)) {
            const subs = [
              ...new Set(t.subjects.map((s) => str(s).trim()).filter(Boolean)),
            ];
            if (subs.length) teacher.subjects = subs;
          }
          // NG (不在): day は既知の曜日のみ、time は文字列のみ受け入れる
          if (Array.isArray(t?.ngSlots)) {
            const slots = t.ngSlots
              .filter(
                (s) => s && typeof s === "object" && REGULAR_DAYS.includes(s.day)
              )
              .map((s) => {
                const slot = { day: s.day };
                if (str(s.time)) slot.time = str(s.time);
                return slot;
              });
            if (slots.length) teacher.ngSlots = slots;
          }
          // 上限: 正の数のみ (0 や負値は「未設定」に倒す)
          const perDay = Number(t?.maxPerDay);
          if (Number.isFinite(perDay) && perDay > 0) teacher.maxPerDay = perDay;
          const perWeek = Number(t?.maxPerWeek);
          if (Number.isFinite(perWeek) && perWeek > 0) teacher.maxPerWeek = perWeek;
          return teacher;
        })
        .filter((t) => t.name)
    : [];
  // 承認済みの重なり (conflicts.conflictKey の配列)。任意フィールド
  if (Array.isArray(raw.approvedConflicts)) {
    p.approvedConflicts = raw.approvedConflicts.map((s) => str(s)).filter(Boolean);
  }
  // 校舎間 (本校 ↔ 亀井町) の移動に必要な分数。正の数のみ。
  // 未設定 = 校舎移動のチェックをしない (conflicts.computeConflicts)
  const travel = Number(raw.campusTravelMinutes);
  if (Number.isFinite(travel) && travel > 0) p.campusTravelMinutes = travel;
  // スナップショット (任意)。data は snapshots を除いて再帰サニタイズする
  // (入れ子を剥がすことで悪意ある深いネストでも再帰は 2 段で止まる)
  if (Array.isArray(raw.snapshots)) {
    const snaps = raw.snapshots
      .filter((s) => s && typeof s === "object" && s.data && typeof s.data === "object")
      .map((s, i) => {
        const dataRaw = { ...s.data };
        delete dataRaw.snapshots;
        const data = sanitizeProject(dataRaw);
        if (!data) return null;
        return {
          id: numOr(s.id, i + 1),
          name: str(s.name, `案 ${i + 1}`),
          createdAt: numOr(s.createdAt, 0),
          data,
        };
      })
      .filter(Boolean);
    if (snaps.length) p.snapshots = snaps;
  }
  p.tabs = Array.isArray(raw.tabs)
    ? raw.tabs
        .filter((x) => x && typeof x === "object")
        .map((x, i) => {
          const tab = {
            id: numOr(x.id, i + 1),
            name: str(x.name, `タブ${i + 1}`),
            grade: str(x.grade),
            group: str(x.group),
            classes: Array.isArray(x.classes)
              ? x.classes
                  .filter((c) => c && typeof c === "object")
                  .map((c, j) => {
                    const out = {
                      id: numOr(c.id, j + 1),
                      label: str(c.label),
                      room: str(c.room),
                    };
                    // 曜日別の既定教室 (任意)。既知の曜日 × 空でない文字列のみ
                    if (c.roomByDay && typeof c.roomByDay === "object") {
                      const byDay = {};
                      for (const [d, r] of Object.entries(c.roomByDay)) {
                        if (REGULAR_DAYS.includes(d) && str(r).trim()) {
                          byDay[d] = str(r);
                        }
                      }
                      if (Object.keys(byDay).length) out.roomByDay = byDay;
                    }
                    return out;
                  })
              : [],
            days: Array.isArray(x.days)
              ? x.days.filter((d) => REGULAR_DAYS.includes(d))
              : [],
            periodIds: Array.isArray(x.periodIds)
              ? x.periodIds.map((n) => numOr(n, null)).filter((n) => n != null)
              : [],
            schedule: {},
          };
          if (x.schedule && typeof x.schedule === "object") {
            for (const [key, cellRaw] of Object.entries(x.schedule)) {
              const cell = sanitizeCell(cellRaw);
              if (cell) tab.schedule[key] = cell;
            }
          }
          return tab;
        })
    : [];
  return p;
}

/**
 * ワークスペースのサニタイズ (useSyncedStorage の migrate 用)。
 * v1 の単一プロジェクト形状 (top-level に tabs がある) は 1 プロジェクトの
 * ワークスペースに包んで引き継ぐ。解釈不能なら null。
 */
export function sanitizeWorkspace(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (Array.isArray(raw.tabs)) {
    const p = sanitizeProject(raw);
    if (!p) return null;
    return { version: 2, activeProjectId: 1, projects: [{ id: 1, ...p }] };
  }
  if (!Array.isArray(raw.projects)) return null;
  const projects = raw.projects
    .map((x, i) => {
      const p = sanitizeProject(x);
      return p ? { id: numOr(x?.id, i + 1), ...p } : null;
    })
    .filter(Boolean);
  if (projects.length === 0) return null;
  const activeProjectId = projects.some((p) => p.id === raw.activeProjectId)
    ? raw.activeProjectId
    : projects[0].id;
  return { version: 2, activeProjectId, projects };
}

// ─── 本校 / 亀井町 の表示分割 ───────────────────────────────────────
// 亀井町校舎の教室は「亀◯◯」。取込 (importTimetable) と曜日ビューの
// 表示分割の両方で使う建物判定。

export const isAnnexRoom = (room) => /^亀/.test((room || "").trim());

/**
 * クラス列の建物判定。セルの実効教室 (セル上書き → 曜日別既定 → クラス
 * 既定) の多数決で決め、セルが無い (または教室不明の) 列は既定教室で
 * 判定する。同数も既定教室に倒す。実データには列の既定教室と実コマの
 * 教室 (セル上書き) が食い違う列があるため、既定教室だけでは判定しない。
 * @returns {"main" | "annex"}
 */
export function classCampus(tab, cls) {
  let annex = 0;
  let main = 0;
  for (const [key, cell] of Object.entries(tab.schedule || {})) {
    const pos = parseCellKey(key);
    if (pos.classId !== cls.id) continue;
    const room = (cell.room || "").trim() || classRoomForDay(cls, pos.day);
    if (!room) continue;
    if (isAnnexRoom(room)) annex++;
    else main++;
  }
  if (annex !== main) return annex > main ? "annex" : "main";
  return isAnnexRoom(cls.room) ? "annex" : "main";
}

// タブの時限を「渡したクラス列のセルが実際に使っている時限」に絞る。
// 1 つも無い場合 (セル未入力の建物側など) は全時限のまま返す。
function usedPeriodIds(tab, classes) {
  const clsIds = new Set(classes.map((c) => c.id));
  const used = new Set();
  for (const key of Object.keys(tab.schedule || {})) {
    const { periodId, classId } = parseCellKey(key);
    if (clsIds.has(classId)) used.add(periodId);
  }
  const ids = (tab.periodIds || []).filter((id) => used.has(id));
  return ids.length ? ids : tab.periodIds || [];
}

/**
 * 表示用にタブを本校 / 亀井町のクラス列で分割する。両方の建物のクラス列を
 * 持つタブだけ 2 つの仮想タブになり、時限もそれぞれの建物のセルが使う
 * ものに絞られる (時刻体系の違う建物同士で空行・空きマスが乱立しない)。
 * tab.id / classId / schedule は元のまま — セル編集・D&D 入替・重複
 * チェックの参照 (`tabId:cellKey`) はそのまま機能する表示専用の変形。
 * 全タブに campus ("main" | "annex") を注釈する。
 */
export function splitTabsByCampus(tabs) {
  return tabs.flatMap((t) => {
    const main = [];
    const annex = [];
    for (const c of t.classes || []) {
      (classCampus(t, c) === "annex" ? annex : main).push(c);
    }
    if (main.length === 0 || annex.length === 0) {
      return [{ ...t, campus: annex.length ? "annex" : "main" }];
    }
    return [
      { ...t, campus: "main", classes: main, periodIds: usedPeriodIds(t, main) },
      {
        ...t,
        campus: "annex",
        classes: annex,
        periodIds: usedPeriodIds(t, annex),
        // 手動グループも建物で分ける (同名のままだと同じセクションに
        // 戻ってしまい分割の意味がなくなる)
        group: t.group ? `${t.group}（亀井町）` : "",
      },
    ];
  });
}

// ─── セクション分け (曜日ビューの表の単位) ──────────────────────────
// ダッシュボードの時間割ビューと同じく、曜日ビューは「時間軸を共有する
// 学年のまとまり」ごとに別テーブルにする。
// - tab.group (手動のグループ名) があればその名前でまとめる
// - 未設定の学年は「時限セットが包含関係 (⊆) にある学年」を推移的に
//   自動で同じセクションへ。中1 ⊆ 中3 のような「同じ時間割系で一部の
//   時限だけ使う」関係はまとまり、高校の講座のように時刻がばらつく中で
//   たまたま 1 コマ重なるだけの学年 (本校と亀井町など) は併合しない
//   (「1 つでも共有で併合」は実データで無関係な学年を巻き込んだ)
// 並びはタブの定義順 (各セクションの先頭タブの位置)。

/**
 * @param {{splitCampus?: boolean}} [opts]
 *   splitCampus: 本校と亀井町 (教室「亀◯◯」) のクラス列を別セクションに
 *   分けて表示する (splitTabsByCampus)。自動クラスタリングも建物を跨いで
 *   併合しない。
 * @returns {{key: string, name: string, auto: boolean, tabs: object[]}[]}
 */
export function computeSections(project, day, { splitCampus = false } = {}) {
  let dayTabs = (project.tabs || []).filter(
    (t) =>
      (t.days || []).includes(day) &&
      (t.classes || []).length > 0 &&
      (t.periodIds || []).length > 0
  );
  if (splitCampus) dayTabs = splitTabsByCampus(dayTabs);
  // 両建物が存在する日だけ自動セクション名に（本校）/（亀井町）を付ける
  // (亀井町の無いプロジェクトで「（本校）」だけが並ぶのはノイズ)
  const labelCampus =
    splitCampus &&
    dayTabs.some((t) => t.campus === "annex") &&
    dayTabs.some((t) => t.campus === "main");

  const manual = new Map(); // グループ名 → tabs
  const autoTabs = [];
  for (const t of dayTabs) {
    const g = (t.group || "").trim();
    if (g) {
      if (!manual.has(g)) manual.set(g, []);
      manual.get(g).push(t);
    } else {
      autoTabs.push(t);
    }
  }

  // 時限セットが包含関係の学年を推移的にまとめる (小規模なので単純マージで
  // 十分)。大きいセットの学年が複数クラスタを橋渡しすることもある
  const isSubset = (a, b) => [...a].every((id) => b.has(id));
  const clusters = []; // {ids: Set<periodId>, tabs: [], campus}
  for (const t of autoTabs) {
    const mine = new Set(t.periodIds || []);
    // splitCampus 時は建物を跨いで併合しない (亀井町の時限セットが本校を
    // 包含していても別セクションのまま)。splitCampus off では campus は
    // 全タブ undefined なので従来どおり
    const hit = clusters.filter(
      (c) =>
        c.campus === t.campus && (isSubset(mine, c.ids) || isSubset(c.ids, mine))
    );
    if (hit.length === 0) {
      clusters.push({ ids: new Set(t.periodIds), tabs: [t], campus: t.campus });
    } else {
      const base = hit[0];
      base.tabs.push(t);
      for (const id of t.periodIds) base.ids.add(id);
      for (const c of hit.slice(1)) {
        base.tabs.push(...c.tabs);
        for (const id of c.ids) base.ids.add(id);
        clusters.splice(clusters.indexOf(c), 1);
      }
    }
  }

  const order = new Map((project.tabs || []).map((t, i) => [t.id, i]));
  const sections = [
    ...[...manual.entries()].map(([name, tabs]) => ({
      key: `g:${name}`,
      name,
      auto: false,
      tabs,
    })),
    ...clusters.map((c) => ({
      // 分割された本校側と亀井町側はタブ id が同じになるため、key に建物を
      // 含めて衝突を避ける (React key・折りたたみ状態のキーに使われる)
      key: `a:${c.tabs.map((t) => t.id).sort((x, y) => x - y).join("-")}${
        c.campus === "annex" ? ":亀" : ""
      }`,
      name: "",
      auto: true,
      campus: c.campus,
      tabs: c.tabs,
    })),
  ];
  for (const s of sections) {
    s.tabs.sort((a, b) => order.get(a.id) - order.get(b.id));
    if (s.auto) {
      s.name = s.tabs.map((t) => t.name).join("・");
      if (labelCampus) {
        s.name += s.campus === "annex" ? "（亀井町）" : "（本校）";
      }
    }
  }
  sections.sort((a, b) => order.get(a.tabs[0].id) - order.get(b.tabs[0].id));
  return sections;
}

// ─── 参照ヘルパ ─────────────────────────────────────────────────────

export function findPeriod(project, periodId) {
  return project.periods.find((p) => p.id === periodId) || null;
}

/** タブで使う時限を periods プールの並び順で返す */
export function tabPeriods(project, tab) {
  const use = new Set(tab.periodIds || []);
  return project.periods.filter((p) => use.has(p.id));
}

/**
 * タブの全セルを「解決済みエントリ」に展開する。存在しない時限/クラス/
 * 曜日を指すセル (設定変更後の残骸) は落とす。
 * @returns {{tab, day, period, cls, cell, key}[]}
 */
export function resolveTabEntries(project, tab) {
  const out = [];
  const dayset = new Set(tab.days || []);
  const periodById = new Map(project.periods.map((p) => [p.id, p]));
  const useP = new Set(tab.periodIds || []);
  const classById = new Map((tab.classes || []).map((c) => [c.id, c]));
  for (const [key, cell] of Object.entries(tab.schedule || {})) {
    const { day, periodId, classId } = parseCellKey(key);
    if (!dayset.has(day)) continue;
    if (!useP.has(periodId)) continue;
    const period = periodById.get(periodId);
    const cls = classById.get(classId);
    if (!period || !cls) continue;
    out.push({ tab, day, period, cls, cell, key });
  }
  return out;
}

/** プロジェクト全体の解決済みエントリ (衝突チェック・反映の共通入口) */
export function resolveAllEntries(project) {
  return (project.tabs || []).flatMap((tab) => resolveTabEntries(project, tab));
}

/**
 * クラス列のその曜日の既定教室 (曜日別 roomByDay[day] → 基本 room の順)。
 * 「木曜だけ亀63、他は亀21」のような曜日別の教室を表す。roomByDay の
 * 無い列は従来どおり基本の既定教室 1 つで全曜日をまかなう。
 */
export function classRoomForDay(cls, day) {
  return (
    (((cls?.roomByDay || {})[day] || "").trim()) || ((cls?.room || "").trim())
  );
}

/**
 * プロジェクトで実際に使われている教室と、その使用状況を数える。
 * 「マスタに無い教室」を洗い出して表記ゆれに気付くための集計。
 * - cells: 実効教室がその教室のコマ数 (resolveAllEntries 基準 = 残骸は除く)
 * - columns: その教室を既定にしているクラス列の数 (曜日別既定を含む)
 * @returns {{room: string, cells: number, columns: number}[]} 教室名順
 */
export function collectRoomUsage(project) {
  const usage = new Map();
  const bump = (room, field) => {
    const key = (room || "").trim();
    if (!key) return;
    if (!usage.has(key)) usage.set(key, { room: key, cells: 0, columns: 0 });
    usage.get(key)[field]++;
  };
  for (const tab of project?.tabs || []) {
    for (const cls of tab.classes || []) {
      bump(cls.room, "columns");
      for (const r of Object.values(cls.roomByDay || {})) bump(r, "columns");
    }
  }
  for (const e of resolveAllEntries(project || {})) bump(effectiveRoom(e), "cells");
  return [...usage.values()].sort((a, b) =>
    a.room.localeCompare(b.room, "ja", { numeric: true })
  );
}

/** セルの実効教室 (セル上書き → 曜日別既定 → クラス既定の順) */
export function effectiveRoom(entry) {
  return (entry.cell.room || "").trim() || classRoomForDay(entry.cls, entry.day);
}
