// ─── 日まるごと振替 (ある日の授業を別の日へまとめて移す) ─────────
// 「12/7 (月) の授業を 12/4 (金) にまとめて振り替える」のように、日単位で
// 授業を移すための純粋関数群。作るのは既存の ScheduleAdjustment
// (type: "reschedule") の集まりなので、表示・印刷・一覧・解除はすべて
// 既存の振替の経路にそのまま乗る (新しいモデルを足さない)。
//
// 決めごと:
//   - 対象は「振替元日に実施されるコマ」だけ。休講・テスト期間・隔週の
//     B 週・時間割の有効期間外・表示期間外のコマは最初から外し、外した
//     理由を skipped に載せる (黙って減らさない)
//   - 時刻は変えない (「まるごと移す」操作なので)。1 コマだけ時刻を
//     ずらしたい場合は欠勤組み換え画面の振替から
//   - 第N回は振替元の日付で数えたまま (sessionCount は振替を見ない)。
//     授業の総回数は変わらないので、カウントの日付は付け替えない
//   - 振替先が振替元より前の日付でもよい (休みの日へ前倒しで寄せる運用)
//   - 振替元日に担当のいないコマ (講師欄が空。マークテストなど) は候補には
//     並べるが、既定では選ばない (unstaffedSlotIds / resolveDayRescheduleSelection)。
//     「授業」として移すものではないことが多く、まるごと選ぶと黙って一緒に
//     振り替わっていた (2026-10-16 の指摘)。人がチェックを入れれば移せる

import { dateToDay, timeStartToMin, timeToMin } from "./dateHelpers";
import { biweeklyActiveTeacher, splitTeacherField } from "./biweekly";
import { slotCancelReason } from "./slotCancel";
import { isSlotHeldOnDate } from "./sessionCount";
import { isSlotBeyondCutoff, isTimetableActiveForDate } from "./timetable";
import { applyTogetherOnDate } from "./togetherSlots";
import { IRREGULAR_OFF_LABEL, isSlotScheduledOnDate } from "./slotDates";
import {
  buildAdjustmentIndex,
  buildIncomingItems,
  rescheduleRoom,
  rescheduleTargetTeachers,
} from "./adjustmentDisplay";
import { nextNumericId } from "./schema";
import { collectTeacherAssignments } from "./teacherConflicts";
import {
  describeOffsiteBusy,
  isOffsiteClash,
  offsiteClashOf,
  offsiteLessonsOnDate,
} from "./offsiteLessons";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// "19:00-20:20" → {start, end} (分)。終了時刻が読めないときは start と
// 同じにして「点」として扱う (重なり判定では同じ開始時刻だけが当たる)。
export function timeRange(time) {
  const parts = String(time || "").split("-");
  const start = timeStartToMin(parts[0]);
  let end = start;
  if (parts[1]) {
    const e = timeToMin(parts[1].trim());
    if (Number.isFinite(e)) end = e;
  }
  return { start, end: end > start ? end : start };
}

export function rangesOverlap(a, b) {
  if (a.end === a.start || b.end === b.start) return a.start === b.start;
  return a.start < b.end && b.start < a.end;
}

// 指定日にそのコマを実際に担当する講師名 (隔週の A/B 週を解決した後)。
function activeTeachers(slot, dateStr, ctx) {
  return splitTeacherField(
    biweeklyActiveTeacher(
      slot,
      dateStr,
      ctx?.biweeklyAnchors || [],
      ctx?.holidays,
      ctx?.examPeriods,
    ),
  );
}

/**
 * 振替元日にそのコマを担当する講師がいないか (講師欄が空。隔週は A/B を
 * 解いた後)。日まるごと振替では既定の選択から外す。
 * @param {object} slot
 * @param {string} dateStr
 * @param {object} ctx sessionCtx (biweeklyAnchors / holidays / examPeriods)
 * @returns {boolean}
 */
export function isUnstaffedOnDate(slot, dateStr, ctx) {
  return activeTeachers(slot, dateStr, ctx).length === 0;
}

/**
 * 画面のチェック状態から、振替するコマの id を候補の並び順で決める。
 * overrides は人がチェックを触ったコマだけ (id → true / false)。触って
 * いないコマは既定 = 担当のいるコマだけ選ぶ (plan.unstaffedSlotIds は外す)。
 *
 * @param {{candidates?: Array, unstaffedSlotIds?: Array}} plan buildDayReschedulePlan の結果
 * @param {Map<number, boolean>} [overrides]
 * @returns {number[]}
 */
export function resolveDayRescheduleSelection(plan, overrides) {
  const unstaffed = new Set(plan?.unstaffedSlotIds || []);
  return (plan?.candidates || [])
    .filter((s) => {
      const o = overrides?.get(s.id);
      return o == null ? !unstaffed.has(s.id) : o;
    })
    .map((s) => s.id);
}

/** コマの時間割がその日に有効でない (前の期・次の期のコマ) ときの理由の文言 */
export const OUT_OF_TIMETABLE_REASON = "時間割の期間外";

// 対象日にそのコマが実施されない理由を 1 つだけ返す (表示用)。
// 判定の順序は「期間 → 休講 → その他」。isSlotHeldOnDate が false を返した
// ときの説明なので、ここで新しいルールを足さないこと。
// テスト対策の振替 (testPrepLessons) も同じ文言を使う。
export function skipReason(slot, dateStr, ctx) {
  const tts = ctx?.timetables;
  if (Array.isArray(tts) && tts.length > 0) {
    const tt = tts.find((t) => t.id === (slot.timetableId ?? 1));
    if (!isTimetableActiveForDate(tt, dateStr, slot.grade)) {
      return OUT_OF_TIMETABLE_REASON;
    }
  }
  if (!isSlotScheduledOnDate(slot, dateStr)) return IRREGULAR_OFF_LABEL;
  if (isSlotBeyondCutoff(dateStr, slot, ctx?.displayCutoff)) return "表示期間外";
  if (ctx?.isOffForGrade && ctx.isOffForGrade(dateStr, slot.grade, slot.subj, slot.id)) {
    return "休講・テスト期間";
  }
  const cancel = slotCancelReason(slot, dateStr, ctx);
  if (cancel?.kind === "daySchedule") return "特別時程で休講";
  if (cancel?.kind === "cancel") {
    return cancel.adj.memo ? `コマ休講 (${cancel.adj.memo})` : "コマ休講";
  }
  return "実施なし (隔週など)";
}

// 時刻 → id の順に並べる。timeOf / idOf で並べ替えキーの取り出し方だけ差し替える。
function sortByTime(list, timeOf, idOf) {
  return [...list].sort((a, b) => {
    const d = timeStartToMin(timeOf(a)) - timeStartToMin(timeOf(b));
    return d || idOf(a) - idOf(b);
  });
}

/**
 * 振替元日に実施されるコマ (振替の候補) を集める。
 * 実施されないコマは skipped に理由つきで載せる。
 *
 * @param {{slots: Array, dateStr: string, ctx: object}} args
 *   ctx は useSessionCtx が返す sessionCtx (timetables / displayCutoff /
 *   daySchedules / isOffForGrade / biweeklyAnchors …)。
 * @returns {{candidates: Array, skipped: {slot: object, reason: string}[]}}
 */
export function collectDayRescheduleCandidates({ slots, dateStr, ctx }) {
  const day = dateToDay(dateStr);
  if (!day) return { candidates: [], skipped: [] };
  const candidates = [];
  const skipped = [];
  for (const slot of slots || []) {
    if (!slot || slot.day !== day) continue;
    const held =
      isSlotHeldOnDate(slot, dateStr, ctx || {}) &&
      !isSlotBeyondCutoff(dateStr, slot, ctx?.displayCutoff);
    if (held) candidates.push(slot);
    else skipped.push({ slot, reason: skipReason(slot, dateStr, ctx || {}) });
  }
  return {
    candidates: sortByTime(candidates, (s) => s.time, (s) => s.id),
    skipped: sortByTime(skipped, (x) => x.slot.time, (x) => x.slot.id),
  };
}

// コマ 1 つぶんの短い表示ラベル ("19:00-20:20 中3S 数学")。
// 重なりの説明文はここだけで作る (画面ごとに書き起こさない)。
function occupancyLabel(time, grade, cls, subj, suffix) {
  const clsPart = cls && cls !== "-" ? cls : "";
  return `${time} ${grade}${clsPart} ${subj}${suffix ? ` (${suffix})` : ""}`;
}

/**
 * 指定日に「その時間その先生・その教室が塞がっている」ものを集める。
 * 見るのは 4 種類:
 *   - その日の通常コマ (コマ移動・特別時程の時刻読み替えを反映)。担当は
 *     代行・欠勤を入れた後 (`teacherConflicts.collectTeacherAssignments`。
 *     代行者が塞がり、休む人は空く)
 *   - 他日からこの日へ振り替えられてくるコマ
 *   - その日の追加授業 (日付つきの単発コマ)
 *   - その日の他校舎の授業 (講師だけを塞ぐ。重なりは移動時間込みで
 *     `offsiteClashOf` が見る)
 * 合同で吸収されたコマ (振替先での合同も) と、この日から他日へ出ていくコマは
 * 塞がっていない扱い。
 *
 * @returns {{key: string, kind: "normal"|"incoming"|"extra"|"offsite",
 *            slot: object|null, lesson: object|null, adj: object|null,
 *            offsite?: object, time: string,
 *            teachers: string[], room: string, label: string}[]}
 */
export function buildDayOccupancy({
  slots,
  dateStr,
  adjustments = [],
  extraLessons = [],
  subs = [],
  offsiteLessons = [],
  ctx,
}) {
  const day = dateToDay(dateStr);
  if (!dateStr) return [];
  const index = buildAdjustmentIndex(adjustments, dateStr, {
    slots: (slots || []).filter((s) => s.day === day),
    daySchedules: ctx?.daySchedules || [],
  });
  const out = [];
  const seen = new Set();
  const push = (entry) => {
    if (seen.has(entry.key)) return;
    seen.add(entry.key);
    out.push(entry);
  };
  const pushSlot = (slot, time, kind, adj = null) => {
    if (!slot) return;
    push({
      // 振替で入るコマは振替の id で数える。同じ曜日の振替 (10/16 金 → 10/9 金)
      // では同じコマが振替先の日の通常のコマとしても居て、同じコマの 9/7 と
      // 9/14 を同じ日へ振り替えると 2 件になるので、コマ id ではまとめない
      key: adj ? `rs:${adj.id}` : `slot:${slot.id}`,
      kind,
      slot,
      lesson: null,
      adj,
      time,
      // 振替で入ってくるコマは振替先の担当 (振替元の日の A/B で解決) と
      // 振替先の教室 (targetRoom) で塞ぐ。通常のコマは代行・欠勤を入れた後の担当
      teachers: adj
        ? rescheduleTargetTeachers(adj, slot, ctx || {})
        : teachersBySlot.get(slot.id) || activeTeachers(slot, dateStr, ctx),
      room: adj ? rescheduleRoom(adj, slot) : (slot.room || "").trim(),
      label: occupancyLabel(
        time, slot.grade, slot.cls, slot.subj, kind === "incoming" ? "振替" : null
      ),
    });
  };
  // いっしょに行うコマ (土曜のプレップ) は、高校側だけ実施の日に中学側の
  // 担当で塞ぐ (utils/togetherSlots)
  const normalSlots = applyTogetherOnDate(
    (slots || []).filter(
      (slot) =>
        slot &&
        slot.day === day &&
        isSlotHeldOnDate(slot, dateStr, ctx || {}) &&
        !isSlotBeyondCutoff(dateStr, slot, ctx?.displayCutoff) &&
        !index.combineAbsorbedBySlot.has(slot.id) && // 合同に吸収済み
        !index.rescheduleOutBySlot.has(slot.id) // 他日へ出ていく
    ),
    dateStr,
    { allSlots: slots, ctx: ctx || {} }
  );
  // その日に実際に教える人 (代行・欠勤を入れた後)。画面ごとに書き起こさず
  // 講師の重なりと同じ関数を通す (CLAUDE.md「講師の同時刻の重なり」)
  const subsBySlot = new Map();
  for (const sub of subs || []) {
    if (sub?.date !== dateStr) continue;
    if (!subsBySlot.has(sub.slotId)) subsBySlot.set(sub.slotId, []);
    subsBySlot.get(sub.slotId).push(sub);
  }
  // 全員が欠勤のコマは空 (誰も塞がない)。時刻が読めず collectTeacherAssignments
  // が飛ばしたコマは、代行・欠勤が無ければ元の担当で塞ぐ (下の pushSlot)
  const teachersBySlot = new Map();
  for (const slot of normalSlots) {
    if (subsBySlot.has(slot.id)) teachersBySlot.set(slot.id, []);
  }
  for (const a of collectTeacherAssignments(normalSlots, dateStr, {
    subsBySlot,
    timeBySlot: index.moveBySlot,
    biweeklyAnchors: ctx?.biweeklyAnchors || [],
    holidays: ctx?.holidays,
    examPeriods: ctx?.examPeriods,
  })) {
    if (!teachersBySlot.has(a.slot.id)) teachersBySlot.set(a.slot.id, []);
    const list = teachersBySlot.get(a.slot.id);
    if (!list.includes(a.teacher)) list.push(a.teacher);
  }
  for (const slot of normalSlots) {
    pushSlot(slot, index.moveBySlot.get(slot.id) || slot.time, "normal");
  }
  // 他日からこの日へ入ってくる振替コマ (曜日が違うので上のループには出ない)
  // 振替先で合同にされた側は塞いでいない (受け入れる側の 1 コマだけ)
  const byId = new Map((slots || []).map((s) => [s.id, s]));
  for (const { adj, slot } of buildIncomingItems(index.rescheduleIn, byId)) {
    pushSlot(slot, adj.targetTime || slot.time, "incoming", adj);
  }
  // 追加授業 (日付つきの単発コマ)。コマ id とは別の名前空間で数える。
  for (const lesson of extraLessons || []) {
    if (!lesson || lesson.date !== dateStr) continue;
    push({
      key: `extra:${lesson.id}`,
      kind: "extra",
      slot: null,
      lesson,
      adj: null,
      time: lesson.time || "",
      teachers: splitTeacherField(lesson.teacher),
      room: (lesson.room || "").trim(),
      label: occupancyLabel(
        lesson.time, lesson.grade, lesson.cls, lesson.subj, "追加授業"
      ),
    });
  }
  // 他校舎の授業 (講師だけが塞がる。教室は塾の教室ではない)
  for (const rec of offsiteLessonsOnDate(offsiteLessons, dateStr, {
    holidays: ctx?.holidays,
  })) {
    push({
      key: `offsite:${rec.id}`,
      kind: "offsite",
      slot: null,
      lesson: null,
      adj: null,
      offsite: rec,
      time: rec.time || "",
      teachers: rec.teacher ? [rec.teacher] : [],
      room: "",
      label: describeOffsiteBusy(rec),
    });
  }
  return sortByTime(
    out,
    (x) => x.time,
    (x) => (x.slot?.id ?? x.lesson?.id ?? x.offsite?.id ?? 0)
  );
}

/**
 * 予定 1 つ (時間・担当・教室) が、その日の塞がり (buildDayOccupancy) の
 * どれと重なるか。講師と教室を見る。日まるごと振替とテスト対策の振替・
 * 追加授業 (testPrepLessons) で共有する。
 *
 * @param {Array} occupancy buildDayOccupancy の結果 (除外したいものは呼び出し側で除く)
 * @param {{time: string, teachers: string[], room?: string}} item
 * @returns {{kind: "teacher"|"room", label: string}[]}
 */
export function findOccupancyConflicts(occupancy, { time, teachers = [], room = "" }) {
  const range = timeRange(time);
  const r = String(room || "").trim();
  const conflicts = [];
  for (const o of occupancy || []) {
    if (o.kind === "offsite") {
      // 他校舎は移動時間込みで「確かに居られない」ときだけ (終了時刻未定の
      // 予定の後は数えない。teacherConflicts と同じ扱い)
      if (!isOffsiteClash(offsiteClashOf(o.offsite, time))) continue;
      for (const t of teachers.filter((name) => o.teachers.includes(name))) {
        conflicts.push({ kind: "teacher", label: `${t} / ${o.label}` });
      }
      continue;
    }
    if (!rangesOverlap(range, timeRange(o.time))) continue;
    for (const t of teachers.filter((name) => o.teachers.includes(name))) {
      conflicts.push({ kind: "teacher", label: `${t} / ${o.label}` });
    }
    if (r && r !== "-" && r === o.room) {
      conflicts.push({ kind: "room", label: `${r} / ${o.label}` });
    }
  }
  return conflicts;
}

/**
 * 日まるごと振替のプランを組む (保存はしない)。プレビューと適用の両方から
 * 同じものを使う。
 *
 * @param {object} args
 * @param {Array} args.slots 全スロット
 * @param {Array} [args.adjustments] 既存の時間割調整
 * @param {Array} [args.extraLessons] 追加授業 (振替先の埋まりに数える)
 * @param {Array} [args.subs] 代行レコード (振替元日ぶんの注意書きに使う)
 * @param {string} args.sourceDate 振替元日 "YYYY-MM-DD"
 * @param {string} args.targetDate 振替先日 "YYYY-MM-DD"
 * @param {Array<number>|null} [args.selectedSlotIds] 対象を絞る場合の slot id
 *   (null / 未指定 = 候補すべて。画面の既定の選択は
 *   resolveDayRescheduleSelection で作って渡す)
 * @param {object} args.ctx sessionCtx
 * @returns {{
 *   sourceDate: string, targetDate: string,
 *   sourceDay: string|null, targetDay: string|null,
 *   candidates: Array, skipped: Array,
 *   unstaffedSlotIds: number[],   // 候補のうち振替元日に担当のいないコマ
 *   entries: {slot: object, teachers: string[], existing: object|null,
 *             conflicts: {kind: string, label: string}[]}[],
 *   errors: string[], notes: string[],
 * }}
 */
export function buildDayReschedulePlan({
  slots,
  adjustments = [],
  extraLessons = [],
  subs = [],
  offsiteLessons = [],
  sourceDate,
  targetDate,
  selectedSlotIds = null,
  ctx,
}) {
  const errors = [];
  const notes = [];
  const sourceDay = dateToDay(sourceDate);
  const targetDay = dateToDay(targetDate);
  const collected = collectDayRescheduleCandidates({
    slots,
    dateStr: sourceDate,
    ctx,
  });
  const { skipped } = collected;
  // いっしょに行うコマ (土曜のプレップ) は、高校側だけ実施の日に中学側の担当で
  // 並べる (講師欄が空なので「担当なし」として既定で外れないように)
  const candidates = applyTogetherOnDate(collected.candidates, sourceDate, {
    allSlots: slots,
    ctx,
  });

  if (!ISO_DATE_RE.test(sourceDate || "")) errors.push("振替元日を選んでください");
  if (!ISO_DATE_RE.test(targetDate || "")) errors.push("振替先日を選んでください");
  if (sourceDate && targetDate && sourceDate === targetDate) {
    errors.push("振替元と振替先が同じ日です");
  }

  const idFilter =
    selectedSlotIds == null ? null : new Set(selectedSlotIds.map(Number));
  const selected = candidates.filter((s) => !idFilter || idFilter.has(s.id));
  // 担当のいないコマ (マークテストなど)。日付のエラーがあっても一覧の既定の
  // チェックに使うので先に出す
  const unstaffedSlotIds = candidates
    .filter((s) => isUnstaffedOnDate(s, sourceDate, ctx))
    .map((s) => s.id);

  const empty = {
    sourceDate,
    targetDate,
    sourceDay,
    targetDay,
    candidates,
    skipped,
    unstaffedSlotIds,
    entries: [],
    errors,
    notes,
  };
  if (errors.length > 0) return empty;
  if (candidates.length === 0) {
    errors.push("振替元日に実施されるコマがありません");
    return empty;
  }
  if (selected.length === 0) {
    errors.push("振替するコマを 1 つ以上選んでください");
    return empty;
  }

  // 振替先の埋まり具合。「同じ振替元日から同じコマが既に振り替えられて
  // いる」ぶんだけは除く (今から上書きする自分自身の登録なので)。
  // 振替先が同じ曜日の別の週 (12/7 月 → 12/14 月) のときは、振替先にその
  // コマの通常授業があるので二重になる。これは除かずに重なりとして出す。
  const movingIds = new Set(selected.map((s) => s.id));
  const occupancy = buildDayOccupancy({
    slots,
    dateStr: targetDate,
    adjustments,
    extraLessons,
    subs,
    offsiteLessons,
    ctx,
  }).filter(
    (o) =>
      !(
        o.kind === "incoming" &&
        o.adj?.date === sourceDate &&
        movingIds.has(o.slot.id)
      ),
  );

  const existingBySlot = new Map();
  for (const adj of adjustments || []) {
    if (adj?.type === "reschedule" && adj.date === sourceDate) {
      existingBySlot.set(adj.slotId, adj);
    }
  }

  const entries = selected.map((slot) => {
    const teachers = activeTeachers(slot, sourceDate, ctx);
    const conflicts = findOccupancyConflicts(occupancy, {
      time: slot.time,
      teachers,
      room: slot.room,
    });
    return {
      slot,
      teachers,
      existing: existingBySlot.get(slot.id) || null,
      conflicts,
    };
  });

  // ── 注意書き (エラーではない。人が見て判断する材料) ──
  // 並びは「振替先で困る順」: 重なり → 振替先の埋まり → 上書き →
  // 引き継がれないもの → 期間まわり → 対象外。
  const conflictCount = entries.filter((e) => e.conflicts.length > 0).length;
  if (conflictCount > 0) {
    notes.push(`講師・教室の重なりが ${conflictCount} コマで見つかりました`);
  }
  const normalOnTarget = occupancy.filter((o) => o.kind === "normal");
  if (normalOnTarget.length > 0) {
    notes.push(
      `振替先には通常の授業が ${normalOnTarget.length} コマあります (重ならないか確認してください)`,
    );
  }
  const extraOnTarget = occupancy.filter((o) => o.kind === "extra");
  if (extraOnTarget.length > 0) {
    notes.push(`振替先には追加授業が ${extraOnTarget.length} コマあります`);
  }
  const replaced = entries.filter((e) => e.existing);
  if (replaced.length > 0) {
    notes.push(
      `${replaced.length} コマはすでに振替登録済みです (振替先を上書きします)`,
    );
    // 日まるごと振替は時刻・教室・担当を持たない (まるごと移す操作)。テスト対策
    // などで個別に決めた時間・教室・担当は上書きで外れるので、黙って消さない
    const custom = replaced.filter(
      (e) => e.existing.targetTime || e.existing.targetRoom || e.existing.targetTeacher,
    );
    if (custom.length > 0) {
      notes.push(
        `そのうち ${custom.length} コマは振替先の時間・教室・担当を個別に決めてあります (上書きすると元のコマの時間・教室・担当に戻ります)`,
      );
    }
  }
  // 合同・コマ移動・代行はどれも (コマ, 日付) に紐づくので、日付が変わると
  // 付いてこない。「その日だけ組んだ合同」の日をまるごと動かすと外れる。
  const dayAdjOnSource = (adjustments || []).filter((a) => {
    if (a?.date !== sourceDate) return false;
    if (a.type !== "combine" && a.type !== "move") return false;
    const ids = [a.slotId, ...(a.combineSlotIds || [])];
    return ids.some((id) => movingIds.has(id));
  });
  if (dayAdjOnSource.length > 0) {
    notes.push(
      `振替元日には合同・コマ移動が ${dayAdjOnSource.length} 件あります (振替先には引き継がれません。振替先でも合同にするなら、欠勤組み換えで振替先の日を開き「振替で入るコマ」から設定してください)`,
    );
  }
  const subsOnSource = (subs || []).filter(
    (sub) => sub?.date === sourceDate && movingIds.has(sub.slotId),
  );
  if (subsOnSource.length > 0) {
    notes.push(
      `振替元日には代行が ${subsOnSource.length} 件登録されています (振替先には引き継がれません)`,
    );
  }
  // 振替先が休講日 (= 授業が無いから寄せられる) なのは想定どおりなので、
  // 警告ではなく「振替のコマは休講日でも出る」という確認として出す。
  if (ctx?.isOffForGrade) {
    const offCount = entries.filter((e) =>
      ctx.isOffForGrade(targetDate, e.slot.grade, e.slot.subj, e.slot.id),
    ).length;
    if (offCount > 0) {
      notes.push(
        `振替先が休講・テスト期間の学年があります (${offCount} コマ)。振替のコマは休講日でも表示されます`,
      );
    }
  }
  const beyond = entries.filter((e) =>
    isSlotBeyondCutoff(targetDate, e.slot, ctx?.displayCutoff),
  );
  if (beyond.length > 0) {
    notes.push(
      `${beyond.length} コマは振替先が表示期間の外です (表示期間設定を確認してください)`,
    );
  }
  if (targetDate < sourceDate) {
    notes.push("振替先は振替元より前の日付です (前倒しの振替)");
  }
  if (skipped.length > 0) {
    notes.push(`振替元日に実施されないコマ ${skipped.length} 件は対象外です`);
  }
  const unstaffedLeft = unstaffedSlotIds.filter((id) => !movingIds.has(id)).length;
  if (unstaffedLeft > 0) {
    notes.push(
      `講師のいないコマ ${unstaffedLeft} 件 (マークテストなど) は振り替えません (移すならチェックを入れてください)`,
    );
  }

  return {
    sourceDate,
    targetDate,
    sourceDay,
    targetDay,
    candidates,
    skipped,
    unstaffedSlotIds,
    entries,
    errors,
    notes,
  };
}

/**
 * プランを adjustments 配列へ適用した結果を返す (保存はしない)。
 * 同じコマに対する振替元日つきの既存 reschedule は置き換える。
 * 日付はプランが持っているものを使う (プレビューと違う日付で保存できない)。
 *
 * @param {{adjustments: Array, plan: object, memo?: string}} args
 * @returns {{next: Array, added: number, replaced: number}}
 */
export function applyDayReschedule({ adjustments = [], plan, memo = "" }) {
  const entries = plan?.entries || [];
  const sourceDate = plan?.sourceDate;
  const targetDate = plan?.targetDate;
  if (entries.length === 0 || (plan?.errors || []).length > 0) {
    return { next: adjustments, added: 0, replaced: 0 };
  }
  const replacedIds = new Set(
    entries.filter((e) => e.existing).map((e) => e.existing.id),
  );
  const kept = adjustments.filter((a) => !replacedIds.has(a.id));
  const ts = new Date().toISOString();
  let id = nextNumericId(kept);
  const added = entries.map((e) => {
    const adj = {
      id: id++,
      date: sourceDate,
      type: "reschedule",
      slotId: e.slot.id,
      targetDate,
      createdAt: ts,
    };
    if (memo) adj.memo = memo;
    // 同じ振替先へ登録し直すなら、振替先での合同 (combineWith) は引き継ぐ
    if (e.existing?.combineWith && e.existing.targetDate === targetDate) {
      adj.combineWith = e.existing.combineWith;
    }
    return adj;
  });
  return {
    next: [...kept, ...added],
    added: added.length,
    replaced: replacedIds.size,
  };
}

/**
 * 振替元日 (必要なら振替先日も) で既存の振替調整を引く。まとめて解除する
 * ボタン用。
 * @returns {Array} 該当する adjustment の配列 (時刻順)
 */
export function findDayRescheduleAdjustments(
  adjustments = [],
  sourceDate,
  targetDate = null,
) {
  if (!sourceDate) return [];
  return (adjustments || []).filter(
    (a) =>
      a?.type === "reschedule" &&
      a.date === sourceDate &&
      (!targetDate || a.targetDate === targetDate),
  );
}
