// ─── いっしょに行うコマ (Slot.togetherSlotId、2026-12-15) ───────────────
// 土曜のプレップのように、別々のコマ (中1-3「プレップ個別指導」と
// 高1高2「高予備プレップ」) を同じ時間・同じ教室・同じ担当でいっしょに
// 行うことを表す。既存の「合同」(adjustments の combine、日付 × コマ) とは
// 別物で、時間割に常設の結び付き。
//
// - 結び付けは片側 (高校側 = 付いていく側、follower) に持たせ、もう片側
//   (中学側 = 担当を持つ側、lead) の id を指す。付いていく側の講師欄は空の
//   まま。担当は lead だけで管理する (担当の切り替え・隔週もその日の lead に従う)
// - 実施するかはそれぞれのコマで決める (表示期間・コース別終講日・休講日・
//   テスト期間・コマ休講・時間割の有効期間)。第N回・表示期間には関与しない
// - ある日について:
//   - 両方とも実施 → 何も変えない (講師の予定は lead の 1 行)
//   - 付いていく側だけ実施 → 付いていく側のコマに lead のその日の担当を
//     入れて出す (`togetherAlone: "follower"`、「高のみ」)
//   - lead だけ実施 → lead をそのまま出す (`togetherAlone: "lead"`、「中のみ」)
// - 判定はこのファイルの 1 か所。**画面ごとに togetherSlotId を見に行かない**
//
// 付いていく側に担当を入れたコマ (lent) は「その日のコマ」であって、
// slotOnDate と同じく**保存には使わない** (編集は id で保存済みのコマを
// 引き直す)。id は付いていく側のまま (代行・欠勤のレコードはそのコマに付く)。

import { dateToDay, timeStartToMin } from "./dateHelpers";
import { biweeklyActiveTeacher, isSlotForTeacher, splitTeacherField } from "./biweekly";
import { examPeriodStopsClassesOn, holidayMatches } from "./scheduleHelpers";
import { isSlotCancelledOnDate } from "./slotCancel";
import { isSlotBeyondCutoff, isTimetableActiveForDate } from "./timetable";

/** 結び付けの相手 (lead) の id。無い・自分自身なら null */
export function togetherPartnerId(slot) {
  const v = slot?.togetherSlotId;
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (v === slot.id) return null;
  return v;
}

/** 2 つのコマが結び付いているか (どちら向きでも) */
export function isTogetherPair(a, b) {
  if (!a || !b || a.id === b.id) return false;
  return togetherPartnerId(a) === b.id || togetherPartnerId(b) === a.id;
}

// allSlots ごとの索引 (byId と lead → 付いていく側)。配列が同じなら作り直さない。
const indexCache = new WeakMap();

/**
 * 結び付けの索引。有効な結び付き = 相手が居て、同じ曜日で、相手自身は
 * どこにも付いていかない (連鎖させない)。
 * @returns {{byId: Map<number, object>, followersByLead: Map<number, object[]>, leadOf: Map<number, object>, any: boolean}}
 */
export function buildTogetherIndex(allSlots) {
  if (!Array.isArray(allSlots)) {
    return { byId: new Map(), followersByLead: new Map(), leadOf: new Map(), any: false };
  }
  const cached = indexCache.get(allSlots);
  if (cached) return cached;
  const byId = new Map();
  let hasLink = false;
  for (const s of allSlots) {
    if (!s) continue;
    byId.set(s.id, s);
    if (togetherPartnerId(s) != null) hasLink = true;
  }
  const followersByLead = new Map();
  const leadOf = new Map();
  if (hasLink) {
    for (const s of allSlots) {
      const leadId = togetherPartnerId(s);
      if (leadId == null) continue;
      const lead = byId.get(leadId);
      if (!lead || lead.day !== s.day) continue;
      if (togetherPartnerId(lead) != null) continue;
      leadOf.set(s.id, lead);
      if (!followersByLead.has(lead.id)) followersByLead.set(lead.id, []);
      followersByLead.get(lead.id).push(s);
    }
  }
  const index = { byId, followersByLead, leadOf, any: leadOf.size > 0 };
  indexCache.set(allSlots, index);
  return index;
}

/** 有効な結び付けを 1 つでも持つか (無ければどの関数も入力をそのまま返す) */
export function hasTogetherLinks(allSlots) {
  return buildTogetherIndex(allSlots).any;
}

/** 付いていく側の lead (有効な結び付きが無ければ null) */
export function togetherLeadOf(slot, allSlots) {
  if (!slot) return null;
  return buildTogetherIndex(allSlots).leadOf.get(slot.id) || null;
}

/** lead に付いていくコマ (無ければ空配列) */
export function togetherFollowersOf(slot, allSlots) {
  if (!slot) return [];
  return buildTogetherIndex(allSlots).followersByLead.get(slot.id) || [];
}

function isOffOn(slot, dateStr, ctx) {
  if (typeof ctx.isOffForGrade === "function") {
    return !!ctx.isOffForGrade(dateStr, slot.grade, slot.subj, slot.id);
  }
  const hit = (ctx.holidays || []).some(
    (h) => h && h.date === dateStr && holidayMatches(h, slot.grade, slot.subj, slot.id)
  );
  if (hit) return true;
  return (ctx.examPeriods || []).some((ep) => examPeriodStopsClassesOn(ep, dateStr, slot.grade));
}

/**
 * そのコマがその日に実施されるか (日別ダッシュボード・授業時間の集計と同じ
 * 判定: 曜日・休講日・テスト期間・コマ休講 / 特別時程の部分休講・時間割の
 * 有効期間・表示期間 / コース別終講日 / 不定期のコマの実施日)。
 * ctx: { isOffForGrade? | holidays + examPeriods, daySchedules, adjustments,
 *        _cancelIndex, timetables, displayCutoff }
 * 振替 (他の日へ出る)・合同は見ない (どちらも「その日にそうする」と決めた
 * もので、相手のコマの実施には関わらない)
 */
export function isSlotRunningOn(slot, dateStr, ctx = {}) {
  if (!slot || !dateStr) return false;
  if (slot.day !== dateToDay(dateStr)) return false;
  if (isOffOn(slot, dateStr, ctx)) return false;
  if (isSlotCancelledOnDate(slot, dateStr, ctx)) return false;
  const timetables = ctx.timetables;
  if (Array.isArray(timetables) && timetables.length > 0) {
    const tt = timetables.find((t) => t.id === (slot.timetableId ?? 1));
    if (!isTimetableActiveForDate(tt, dateStr, slot.grade)) return false;
  }
  if (isSlotBeyondCutoff(dateStr, slot, ctx.displayCutoff)) return false;
  return true;
}

/** lead のその日の担当 (担当の切り替え・隔週の A/B を当てた後) */
export function togetherLeadTeachersOn(lead, dateStr, ctx = {}) {
  return splitTeacherField(
    biweeklyActiveTeacher(
      lead,
      dateStr,
      ctx.biweeklyAnchors || [],
      ctx.holidays,
      ctx.examPeriods
    )
  );
}

function lendFollower(follower, lead, dateStr, ctx) {
  const { teacherChanges: _drop, ...rest } = follower;
  return {
    ...rest,
    teacher: togetherLeadTeachersOn(lead, dateStr, ctx).join("·"),
    togetherAlone: "follower",
    togetherLeadId: lead.id,
  };
}

/**
 * その日の状態。
 * @returns {null | {role: "follower", lead: object} | {role: "lead", followers: object[]}}
 *   follower = 付いていく側だけ実施 (担当を lead から借りる)、
 *   lead = lead だけ実施。両方実施・どちらも実施しない・結び付き無しは null
 */
export function togetherStateOn(slot, dateStr, { allSlots, ctx = {} } = {}) {
  const index = buildTogetherIndex(allSlots);
  if (!index.any || !slot) return null;
  const lead = index.leadOf.get(slot.id);
  if (lead) {
    if (!isSlotRunningOn(slot, dateStr, ctx)) return null;
    if (isSlotRunningOn(lead, dateStr, ctx)) return null;
    return { role: "follower", lead };
  }
  const followers = index.followersByLead.get(slot.id);
  if (followers && followers.length > 0) {
    if (!isSlotRunningOn(slot, dateStr, ctx)) return null;
    if (followers.some((f) => isSlotRunningOn(f, dateStr, ctx))) return null;
    return { role: "lead", followers };
  }
  return null;
}

/**
 * その日のコマの一覧に結び付けを当てる (学校全体の画面: ダッシュボード・
 * タイムテーブル・欠勤組み換え・代行登録・授業時間の集計)。
 * - 付いていく側だけ実施の日: 付いていく側を lead の担当つきのコピーに
 * - lead だけ実施の日: lead に `togetherAlone: "lead"` を付けたコピーに
 * 当たるコマが無ければ同じ配列を返す。daySlots は slotsOnDate の後でも前でもよい
 * (判定は allSlots の保存済みのコマで行う)。
 * opts: { allSlots (必須。結び付けの相手を引く全コマ), ctx (isSlotRunningOn と
 *         togetherLeadTeachersOn の材料) }
 */
export function applyTogetherOnDate(daySlots, dateStr, opts = {}) {
  if (!Array.isArray(daySlots) || !dateStr) return daySlots;
  const allSlots = opts.allSlots || daySlots;
  const index = buildTogetherIndex(allSlots);
  if (!index.any) return daySlots;
  const ctx = opts.ctx || {};
  let changed = false;
  const out = daySlots.map((s) => {
    if (!s) return s;
    const raw = index.byId.get(s.id) || s;
    const state = togetherStateOn(raw, dateStr, { allSlots, ctx });
    if (!state) return s;
    changed = true;
    if (state.role === "follower") return lendFollower(s, state.lead, dateStr, ctx);
    return { ...s, togetherAlone: "lead" };
  });
  return changed ? out : daySlots;
}

/**
 * 講師の予定 (月間・週間) 用。teacherSlots (その講師が関わるコマ) に、
 * lead がその中にある付いていく側のコマを足す (日ごとに applyTogetherForTeacher
 * で担当を借りた日だけ残す)。結び付けが無ければ同じ配列を返す。
 */
export function withTogetherFollowers(teacherSlots, allSlots) {
  if (!Array.isArray(teacherSlots)) return teacherSlots;
  const index = buildTogetherIndex(allSlots);
  if (!index.any) return teacherSlots;
  const have = new Set(teacherSlots.map((s) => s?.id));
  const extra = [];
  for (const s of teacherSlots) {
    for (const f of index.followersByLead.get(s?.id) || []) {
      if (have.has(f.id)) continue;
      have.add(f.id);
      extra.push(f);
    }
  }
  return extra.length > 0 ? [...teacherSlots, ...extra] : teacherSlots;
}

/**
 * 講師の予定 (月間・週間・iCal) 用。その日のその講師のコマ (daySlots) に
 * 結び付けを当てる。
 * - 付いていく側だけ実施で、その講師が lead のその日の担当 → 担当を借りた
 *   コピー (「高のみ」)。lead は (休講でも) 一覧から外す (同じ時間に 2 行並べない)
 * - それ以外の日の付いていく側 (講師欄に自分が入っていないもの) は外す
 * - lead だけ実施 → 「中のみ」
 * 結び付けが無ければ同じ配列を返す。
 */
export function applyTogetherForTeacher(daySlots, dateStr, teacher, opts = {}) {
  if (!Array.isArray(daySlots) || !dateStr) return daySlots;
  const allSlots = opts.allSlots || daySlots;
  const index = buildTogetherIndex(allSlots);
  if (!index.any) return daySlots;
  const ctx = opts.ctx || {};
  const lentLeadIds = new Set();
  let changed = false;
  const mapped = [];
  for (const s of daySlots) {
    if (!s) {
      mapped.push(s);
      continue;
    }
    const raw = index.byId.get(s.id) || s;
    const lead = index.leadOf.get(raw.id);
    if (lead) {
      const own = isSlotForTeacher(raw, teacher);
      const state = togetherStateOn(raw, dateStr, { allSlots, ctx });
      if (state?.role === "follower") {
        const lent = lendFollower(s, lead, dateStr, ctx);
        if (splitTeacherField(lent.teacher).includes(teacher)) {
          lentLeadIds.add(lead.id);
          mapped.push(lent);
          changed = true;
          continue;
        }
      }
      if (own) mapped.push(s);
      else changed = true;
      continue;
    }
    const state = index.followersByLead.has(raw.id)
      ? togetherStateOn(raw, dateStr, { allSlots, ctx })
      : null;
    if (state?.role === "lead") {
      mapped.push({ ...s, togetherAlone: "lead" });
      changed = true;
    } else {
      mapped.push(s);
    }
  }
  if (lentLeadIds.size > 0) {
    changed = true;
    return mapped.filter((s) => !s || !lentLeadIds.has(s.id));
  }
  return changed ? mapped : daySlots;
}

/**
 * 片方だけの日に添える短いタグ (「高のみ」「中のみ」)。どちらでもなければ "".
 * 学年の頭の文字で決める (高… → 高のみ、中… → 中のみ、附… → 附中のみ)。
 */
export function togetherAloneLabel(slot) {
  if (!slot?.togetherAlone) return "";
  const g = String(slot.grade || "");
  if (g.startsWith("高")) return "高のみ";
  if (g.startsWith("附")) return "附中のみ";
  if (g.startsWith("中")) return "中のみ";
  return g ? `${g}のみ` : "";
}

/** タグの説明 (title / 読み上げ用) */
export function togetherAloneTitle(slot) {
  if (!slot?.togetherAlone) return "";
  return slot.togetherAlone === "follower"
    ? "いっしょに行うコマのうち、この日はこのコマだけ実施 (担当は結び付けたコマの担当)"
    : "いっしょに行うコマのうち、この日はこのコマだけ実施";
}

/**
 * 相手の居ない結び付け (相手のコマが消えた・自分自身を指す) を外す。
 * 外したものが無ければ同じ配列を返す。
 */
export function stripDanglingTogether(slots) {
  if (!Array.isArray(slots)) return slots;
  const ids = new Set(slots.map((s) => s?.id));
  let changed = false;
  const out = slots.map((s) => {
    if (!s || s.togetherSlotId === undefined) return s;
    const p = togetherPartnerId(s);
    if (p != null && ids.has(p)) return s;
    changed = true;
    const { togetherSlotId: _drop, ...rest } = s;
    return rest;
  });
  return changed ? out : slots;
}

/** 消すコマ (removedIds) を指している結び付けを外す。外したコマの id も返す */
export function unlinkTogetherTo(slots, removedIds) {
  const removed = new Set((removedIds || []).map(Number));
  const unlinkedIds = [];
  if (!Array.isArray(slots) || removed.size === 0) return { slots, unlinkedIds };
  const out = slots.map((s) => {
    const p = togetherPartnerId(s);
    if (p == null || !removed.has(p) || removed.has(s.id)) return s;
    unlinkedIds.push(s.id);
    const { togetherSlotId: _drop, ...rest } = s;
    return rest;
  });
  return { slots: unlinkedIds.length > 0 ? out : slots, unlinkedIds };
}

/**
 * 複製したコマの結び付けを新しい id へ付け替える。idMap = 元の id → 新しい id。
 * 相手が複製されていないコマは結び付けを外す。
 */
export function remapTogetherSlotId(slot, idMap) {
  if (!slot || slot.togetherSlotId === undefined) return slot;
  const p = togetherPartnerId(slot);
  const next = p != null ? idMap.get(p) : undefined;
  if (next != null) return { ...slot, togetherSlotId: next };
  const { togetherSlotId: _drop, ...rest } = slot;
  return rest;
}

// ─── コマの編集画面 (SlotForm) の候補と検証 ───────────────────────────

/** 候補 { same: 同じ時刻, others: 同じ曜日のほかの時刻 } */
export function togetherCandidates(f, slots) {
  const tt = f?.timetableId ?? 1;
  const list = (slots || []).filter(
    (s) =>
      s &&
      s.id !== f?.id &&
      (s.timetableId ?? 1) === tt &&
      s.day === f?.day &&
      togetherPartnerId(s) == null
  );
  const byTime = (a, b) =>
    timeStartToMin(a.time) - timeStartToMin(b.time) ||
    String(a.grade).localeCompare(String(b.grade), "ja") ||
    String(a.cls || "").localeCompare(String(b.cls || ""), "ja") ||
    a.id - b.id;
  const time = (f?.time || "").trim();
  return {
    same: list.filter((s) => (s.time || "").trim() === time).sort(byTime),
    others: list.filter((s) => (s.time || "").trim() !== time).sort(byTime),
  };
}

/** 保存できない結び付けの理由 (無ければ null) */
export function validateTogether(f, slots) {
  const id = togetherPartnerId(f);
  if (id == null) return null;
  const lead = (slots || []).find((s) => s.id === id);
  if (!lead) return "結び付けたコマが見つかりません (外すか選び直してください)";
  if (lead.day !== f.day) return "いっしょに行うコマは同じ曜日のコマから選んでください";
  if ((lead.timetableId ?? 1) !== (f.timetableId ?? 1)) {
    return "いっしょに行うコマは同じ時間割のコマから選んでください";
  }
  if (togetherPartnerId(lead) != null) {
    return "選んだコマはほかのコマに結び付いています (担当を持つ側のコマを選んでください)";
  }
  if (f.id != null && (slots || []).some((s) => s.id !== f.id && togetherPartnerId(s) === f.id)) {
    return "このコマにはほかのコマが結び付いています (担当を持つ側のコマは結び付けられません)";
  }
  return null;
}
