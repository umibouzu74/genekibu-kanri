// ─── 授業回数 (セッション番号) 計算 ──────────────────────────────
// 各スロットが、所属するセット内で対象日までに何回目の授業かを算出する。
// 同一セット内でも教科 (slot.subj) ごとに独立したカウンタで数える。
// 「英/数」のような複合教科の隔週スロットは A 週 = 先頭教科 / B 週 = 次教科
// としてそれぞれ独立にカウントする。
// 休講日 / テスト期間 / 単独教科隔週の B 週はカウントしない。
// 対象日で対象スロットがその教科を実施していない場合は 0 を返す。
// 所属時間割の有効期間外の日もカウントしない (前期/後期のように期を
// またいで同種のコマが並存しても二重カウントしない)。カウント起点は
// 学年グループ開始日と所属時間割 startDate の遅い方 (getSlotCountStartDate)
// なので、期の切替では「第N回」が 1 から数え直しになる。
//
// 数え方のオプション (2026-10-16):
//   - 授業セットの countByDay (日数カウント) … 同じ日の同じ教科・クラスの
//     コマは 1 回と数える (土曜のプレップのように 1 日に 2 コマ続く授業)
//   - コマの separateWeekdayCount … そのコマは同じ曜日のコマとだけ通算する
//     (月・土のように会場違いで同じ内容のコマを別の回数で数える)
//   - コマの sessionStartNumber … その期の最初の回を第N回から数える
//     (2 学期は⑨から、のように期をまたいで続く番号)
//
// SessionOverride (回数手動補正) の扱い:
//   - mode:"set"  → そのコマの回数を value に強制し、以降の同バケット
//                    スロットは value を基準に連番で続く。value は以降
//                    の通常カウントで二重使用されないよう予約扱い。
//   - mode:"skip" → そのコマを「実施していない」扱いとし、回数カウンタを
//                    進めない。displayAs を指定するとその値を表示し、
//                    かつその値を予約扱いとするため、以降の通常カウント
//                    が displayAs に到達すると自動で飛び越す。

import { gradeToDept, WEEKDAYS } from "../data";
// time 文字列 ("19:00-20:20") → 開始時刻の分数 (ソートキー)。
// 実装は dateHelpers.timeStartToMin に一元化し、このファイル内の従来名で使う。
import { timeStartToMin as timeToMinutes } from "./dateHelpers";
import { buildCancelIndex, isSlotCancelledOnDate } from "./slotCancel";
import { getSlotWeekType, isBiweekly } from "./biweekly";
import { slotGroupKey } from "./parallelSlots";
import { buildSlotCohortIndex } from "./cohorts";
import { buildClassSetIndex, buildClassSetOwnerIndex, isDayCountSet } from "./classSets";
import {
  findGroupForGrade,
  findGroupForSlot,
  isFirstTermTimetable,
  isTimetableActiveForDate,
} from "./timetable";
import { isSlotScheduledOnDate } from "./slotDates";

// "YYYY-MM-DD" → Date (ローカル)
function parseDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fmtDate(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// slot.grade から、displayCutoff.groups 内の該当 group の startDate を引く。
// 未設定 or 対象 group 未発見の場合は null。
// グループの照合は表示フィルタ (isSlotBeyondCutoff) と同じ findGroupForGrade を
// 使う。完全一致で引くと「中1-3」(土曜プレップ等) のような複合学年が
// どのグループにも当たらず、表示は中1・2 の期間で効いているのに回数だけ
// 出ない、という食い違いが起きる (2026-08-18 修正)。
export function getGradeStartDate(grade, displayCutoff) {
  if (!displayCutoff || !Array.isArray(displayCutoff.groups)) return null;
  const group = findGroupForGrade(grade, displayCutoff.groups);
  return (group && group.startDate) || null;
}

// 学年グループ (表示期間設定) の「開講日 1 限をオリエン扱いにする」設定を引く。
// displayCutoff.groups[].orientationFirstDay:
//   - true / false  → その設定に従う (画面から明示的に切り替えた状態)
//   - 未設定 (undefined/null) → 年度の最初の期 (1学期) の中学部だけ有効
//     (2026-11-19。それまでは期を問わず中学部で有効だった。オリエンは 1学期の
//     話なので、2学期・3学期は既定でオフ)。opts.firstTerm に「その期が年度の
//     最初の期か」(timetable.isFirstTermTimetable) を渡す。渡さなければ最初の期。
// 2 学期以降に明示的にオンにしたいときは、表示期間設定でオンにする。
export function isOrientationEnabledForGrade(grade, displayCutoff, opts = {}) {
  if (!grade) return false;
  return orientationEnabledFor(
    findGroupForGrade(grade, displayCutoff?.groups),
    grade,
    opts.firstTerm !== false
  );
}

function orientationEnabledFor(group, grade, firstTerm) {
  if (group && typeof group.orientationFirstDay === "boolean") {
    return group.orientationFirstDay;
  }
  return firstTerm && gradeToDept(grade) === "中学部";
}

/**
 * オリエンの対象になる本科のコマか (2026-11-19)。学年グループの学年そのもの
 * (中1 / 中2 / 中3 …) のコマだけ。学年をまたぐコマ (土曜プレップ「中1-3」) と
 * 附属 (学年「附中…」) は対象外 — プレップ・附属は授業の前に簡単に済ませるので
 * 回数から外さない。コマの編集で「オリエンの対象外」にしたコマ
 * (Slot.noOrientation、内申対策など) も外す。
 * @param {object} slot
 * @param {object | null} group コマに効く学年グループ (timetable.findGroupForSlot)
 * @returns {boolean}
 */
export function isOrientationTargetSlot(slot, group) {
  if (!slot || !slot.grade || !group) return false;
  if (slot.noOrientation === true) return false;
  if (String(slot.grade).startsWith("附中")) return false;
  return (group.grades || []).includes(slot.grade);
}

// コマの学年グループ (コマの時間割に効くもの、timetable.findGroupForSlot)。
// 回数の起点とオリエンはこちらで引く。学年だけで引くと、前の期のコマに
// 今の期の開始日・オリエンの設定が当たる (2026-11-19 の P1-1)
function slotGroupOf(slot, displayCutoff) {
  if (!displayCutoff || !Array.isArray(displayCutoff.groups)) return null;
  return findGroupForSlot(slot, displayCutoff.groups);
}

/**
 * コマの学年グループの開始日 (コマの時間割に効くグループ)。未設定 / グループ
 * なしは null。
 * @param {object} slot
 * @param {object} displayCutoff
 * @returns {string | null}
 */
export function getSlotGroupStartDate(slot, displayCutoff) {
  return slotGroupOf(slot, displayCutoff)?.startDate || null;
}

/**
 * コマの開講日 1 限をオリエン扱いにするか。本科のコマ (isOrientationTargetSlot)
 * で、コマの時間割に効く学年グループの設定がオン (未設定は、コマの時間割が
 * 年度の最初の期のときだけ中学部でオン)。timetables を渡さなければ最初の期とみなす。
 * @param {object} slot
 * @param {object} displayCutoff
 * @param {object[]} [timetables]
 * @returns {boolean}
 */
export function isOrientationEnabledForSlot(slot, displayCutoff, timetables) {
  if (!slot || !slot.grade) return false;
  const group = slotGroupOf(slot, displayCutoff);
  if (!isOrientationTargetSlot(slot, group)) return false;
  let firstTerm = true;
  if (Array.isArray(timetables) && timetables.length > 0) {
    const tt = timetables.find((t) => t.id === (slot.timetableId ?? 1));
    if (tt) firstTerm = isFirstTermTimetable(tt, timetables);
  }
  return orientationEnabledFor(group, slot.grade, firstTerm);
}

// slot の所属時間割がその日に有効か。ctx.timetables 未指定 (単一時間割
// 運用) は常に有効扱い。時間割が見つからないコマは表示系
// (filterSlotsForDate) と同様に無効へ倒す。
function isSlotTimetableActive(slot, dateStr, ctx) {
  const tts = ctx.timetables;
  if (!Array.isArray(tts) || tts.length === 0) return true;
  const tt = tts.find((t) => t.id === (slot.timetableId ?? 1));
  return isTimetableActiveForDate(tt, dateStr, slot.grade);
}

// slot の回数カウント起点。学年グループの開始日 (表示期間設定) と
// 所属時間割の startDate の遅い方。後期など期を切り替えた時間割では
// 時間割の開始日が起点になり、「第N回」は期ごとに 1 から数え直しになる。
export function getSlotCountStartDate(slot, ctx) {
  const gradeStart = getSlotGroupStartDate(slot, ctx.displayCutoff);
  let ttStart = null;
  if (Array.isArray(ctx.timetables)) {
    const tt = ctx.timetables.find((t) => t.id === (slot.timetableId ?? 1));
    ttStart = (tt && tt.startDate) || null;
  }
  if (gradeStart && ttStart) return ttStart > gradeStart ? ttStart : gradeStart;
  return ttStart || gradeStart;
}

// スロットが属するセット (slotIds 配列) を返す。
// 優先順位: ① 明示的に登録された ClassSet → ② コース (コホート) 単位の
// フォールバック束ね (cohortIndex) → ③ 自身のみ (単体扱い)。
// ② により、ClassSet 未登録でも 高1・2 英数 (週2) や中学コースの回数が
// 「コース」単位で通算される (終講日コホートと同じ定義)。
//
// classSetIndex (utils/classSets の buildClassSetIndex) を渡すと、
// units 形式 (学年 × 曜日) のセットも解決できる。省略時は旧 slotIds
// 形式のみを見る (テスト・単発呼び出し用のフォールバック)。
export function resolveSetSlotIds(slot, classSets, cohortIndex, classSetIndex) {
  if (classSetIndex) {
    const ids = classSetIndex.get(slot.id);
    if (ids && ids.length) return ids;
  } else if (Array.isArray(classSets)) {
    for (const cs of classSets) {
      if (cs.slotIds && cs.slotIds.includes(slot.id)) return cs.slotIds;
    }
  }
  if (cohortIndex) {
    const ids = cohortIndex.get(slot.id);
    if (ids && ids.length) return ids;
  }
  return [slot.id];
}

// ctx に索引 (コホート / 授業セット) を用意する。呼び出しごとに作り直すと
// 重いので、一度作った ctx を使い回す (computeSessionNumber /
// buildSessionCountMap の入口で 1 回だけ)。
function withIndexes(ctx) {
  if (
    ctx._cohortIndex &&
    ctx._classSetIndex &&
    ctx._classSetOwnerIndex &&
    ctx._slotById &&
    ctx._cancelIndex
  ) {
    return ctx;
  }
  return {
    ...ctx,
    // slotId → 授業セット (数え方のオプション countByDay を引く)
    _classSetOwnerIndex:
      ctx._classSetOwnerIndex || buildClassSetOwnerIndex(ctx.classSets, ctx.allSlots),
    // (日付, コマ) → コマ休講 (adjustments の cancel)。日付ループの中から
    // 引くので線形走査にしない
    _cancelIndex: ctx._cancelIndex || buildCancelIndex(ctx.adjustments),
    _cohortIndex: ctx._cohortIndex || buildSlotCohortIndex(ctx.allSlots),
    _classSetIndex:
      ctx._classSetIndex || buildClassSetIndex(ctx.classSets, ctx.allSlots),
    // id → slot。月次カレンダーは日数ぶん buildSessionCountMap を呼ぶので、
    // 呼び出しごとに全コマを走査して Map を作り直さない (useSessionCtx が
    // 1 度だけ作って渡す。無ければここで作る)
    _slotById: ctx._slotById || buildSlotById(ctx.allSlots),
  };
}

// 回数を通算するコマ (resolveSetSlotIds の結果に、曜日ごとに数えるコマの
// 切り分けを重ねたもの)。separateWeekdayCount のコマは同じ曜日のコマとだけ
// 通算し、それ以外のコマの通算からも外れる (片側だけ外すと、土曜の回数に
// 月曜が混ざったまま残る)。
function resolveCountingSlotIds(slot, ctx) {
  const ids = resolveSetSlotIds(
    slot, ctx.classSets, ctx._cohortIndex, ctx._classSetIndex
  );
  const slotById = ctx._slotById;
  const own = slot.separateWeekdayCount === true;
  const anySeparate = ids.some((id) => slotById.get(id)?.separateWeekdayCount === true);
  if (!own && !anySeparate) return ids;
  return ids.filter((id) => {
    const s = slotById.get(id);
    if (!s) return false;
    if (s.day === slot.day) return true;
    return !own && s.separateWeekdayCount !== true;
  });
}

// そのコマの回数を日数で数えるか (授業セットの countByDay)。
// コース (コホート) の既定束ねには数え方のオプションが無いので、セットを
// 登録したときだけ効く。
function isCountByDay(slot, ctx) {
  return isDayCountSet(ctx._classSetOwnerIndex?.get(slot.id));
}

// コマの「数え始め」(第N回から数える)。1 以上の整数のときだけ有効。
function startNumberOf(slot) {
  const n = slot?.sessionStartNumber;
  return typeof n === "number" && Number.isInteger(n) && n > 1 ? n : 1;
}

export function buildSlotById(slots) {
  const m = new Map();
  for (const s of slots || []) m.set(s.id, s);
  return m;
}

// 略称を正式名に正規化 (複合教科 "英/数" の分割時に使用)。
// 組み込み主要教科のみ対応; 未登録の文字列はそのまま返す。
const SUBJECT_ALIASES = {
  "英": "英語",
  "数": "数学",
  "国": "国語",
  "社": "社会",
  "理": "理科",
};
function normalizeSubjectName(s) {
  if (!s) return s;
  const t = s.trim();
  return SUBJECT_ALIASES[t] || t;
}

// "英/数" → ["英語", "数学"], "英語" → ["英語"]
function parseSubjects(subjStr) {
  if (!subjStr) return [];
  return subjStr
    .split("/")
    .map((s) => normalizeSubjectName(s))
    .filter(Boolean);
}

// startDate 以降で、pool 内のいずれかの slot が実施される初の日付を返す。
// 休講日 (isOffForGrade) はスキップ。隔週は判定対象に含めない (B 週でも候補)。
// 該当なしまたは startDate 未指定の場合は null。
function findPoolFirstDate(pool, startDate, ctx) {
  if (!startDate || !pool || pool.length === 0) return null;
  const days = new Set(pool.map((s) => s.day));
  const cur = parseDate(startDate);
  for (let i = 0; i < 31; i++) {
    const dStr = fmtDate(cur);
    const dt = parseDate(dStr);
    const dayKey = WEEKDAYS[dt.getDay()];
    if (days.has(dayKey)) {
      for (const s of pool) {
        if (s.day !== dayKey) continue;
        if (!isSlotTimetableActive(s, dStr, ctx)) continue;
        if (!isSlotScheduledOnDate(s, dStr)) continue;
        if (ctx.isOffForGrade && ctx.isOffForGrade(dStr, s.grade, s.subj, s.id)) continue;
        if (isSlotCancelledOnDate(s, dStr, ctx)) continue;
        return dStr;
      }
    }
    cur.setDate(cur.getDate() + 1);
  }
  return null;
}

// 開講日の 1 限目がオリエンテーションに置き換わる学年グループでは、その
// コマを授業としてカウントしない。
//   - ctx.orientationOnFirstDay = true (呼び出し側でオプトイン)
//   - 学年グループ (表示期間設定) の orientationFirstDay が有効
//     (未設定なら従来どおり中学部のみ有効。2 学期以降のようにオリエンが
//      入らない期は画面からオフにする)
//   - 対象日 == そのスロットが属するセットの「初開講日」
//        セット未登録のスロットは同学年単位にフォールバック
//   - 同セット (または同学年) 同曜日のなかで最早時刻
// 例: 中2 月木セット (startDate 4/7 火) → 月は 4/13 だが木が 4/9 で早い
//     ので 4/9 (木) が初開講日。その日の同セット内最早時刻が 1 限。
function isOrientationSlot(slot, dateStr, ctx) {
  if (!ctx.orientationOnFirstDay) return false;
  if (!isOrientationEnabledForSlot(slot, ctx.displayCutoff, ctx.timetables)) return false;
  const startDate = getSlotGroupStartDate(slot, ctx.displayCutoff);
  if (!startDate) return false;

  // pool: 「1 限目」判定の対象スロット群。
  //   - セット登録済み (size>1) → セット内 slots
  //   - 未登録 → 同学年の全 slots (cohort 推定不能のため学年単位で代替)
  // どちらも本科のコマだけ (オリエンの対象外のコマ (内申対策など) が開講日の
  // 1 限を取って、本科のオリエンが消えないように)
  const setSlotIds = resolveSetSlotIds(
    slot, ctx.classSets, ctx._cohortIndex, ctx._classSetIndex
  );
  // isSlotHeldOnDate 経由 (withIndexes を通らない呼び出し) にも耐える
  const slotById = ctx._slotById || buildSlotById(ctx.allSlots);
  const setSlots = setSlotIds.map((id) => slotById.get(id)).filter(Boolean);
  const pool = (
    setSlots.length > 1
      ? setSlots
      : (ctx.allSlots || []).filter((s) => s.grade === slot.grade)
  ).filter((s) => isOrientationTargetSlot(s, slotGroupOf(s, ctx.displayCutoff)));

  const firstDate = findPoolFirstDate(pool, startDate, ctx);
  if (!firstDate || dateStr !== firstDate) return false;

  const dt = parseDate(dateStr);
  const dayKey = WEEKDAYS[dt.getDay()];
  let earliestMin = Infinity;
  for (const s of pool) {
    if (s.day !== dayKey) continue;
    // 別の期のコマ (例: 後期の 18:00 開始) が開講日の 1 限判定を奪わないように
    if (!isSlotTimetableActive(s, dateStr, ctx)) continue;
    const m = timeToMinutes(s.time);
    if (m < earliestMin) earliestMin = m;
  }
  if (earliestMin === Infinity) return false;
  return timeToMinutes(slot.time) === earliestMin;
}

// 対象日にスロットがどの教科を実施しているかを返す。
// 実施なし (曜日違い / 休講 / 単独教科隔週の B 週 / 開講日 1 限の
// オリエンテーション) の場合は null。
// 複合教科の隔週スロット ("英/数" + 隔週) は毎週実施され、A 週は先頭教科、
// B 週は次の教科を返す (それぞれ独立した進度としてカウントされる)。
// アンカー未設定の隔週スロットは常時実施 (先頭教科) にフォールバック。
function effectiveSubjectOnDay(slot, dateStr, ctx) {
  const dt = parseDate(dateStr);
  if (WEEKDAYS[dt.getDay()] !== slot.day) return null;

  // 所属時間割の有効期間外は実施なし (期をまたぐ二重カウント防止)。
  if (!isSlotTimetableActive(slot, dateStr, ctx)) return null;

  // 不定期のコマ (utils/slotDates) は実施日の一覧に無い日は実施なし。
  if (!isSlotScheduledOnDate(slot, dateStr)) return null;

  // 休講 / テスト期間 (exam) 判定は生の slot.subj で評価 (既存挙動維持)。
  // 第 4 引数のコマ id は休講日の例外 (Holiday.excludeSlotIds) の照合用
  if (ctx.isOffForGrade && ctx.isOffForGrade(dateStr, slot.grade, slot.subj, slot.id)) {
    return null;
  }

  // 特別時程の部分休講 (例: 附属の 1 限カット) とコマ休講 (adjustments の
  // cancel)。その日は実施なしとしてカウントを進めない。時刻読み替え
  // (timeMap) は同日実施なので影響しない。判定は utils/slotCancel の 1 か所。
  if (isSlotCancelledOnDate(slot, dateStr, ctx)) {
    return null;
  }

  // 中学部開講日の 1 限目はオリエン (授業実施なし)。
  if (isOrientationSlot(slot, dateStr, ctx)) return null;

  const parts = parseSubjects(slot.subj);
  const bi = isBiweekly(slot.note);

  if (bi) {
    const w = getSlotWeekType(
      dateStr, slot, ctx.biweeklyAnchors || [], ctx.holidays, ctx.examPeriods
    );
    if (parts.length > 1) {
      // 複合教科の隔週: 毎週実施、教科が A/B で入れ替わる。
      if (!w) return parts[0];
      const idx = w === "A" ? 0 : 1;
      return parts[idx] || parts[parts.length - 1];
    }
    // 単独教科の隔週: B 週は実施なし (アンカーなしなら常時実施)。
    if (w && w !== "A") return null;
  }

  return parts[0] || slot.subj || null;
}

/**
 * 対象日にそのコマが実施されるか (曜日・時間割の有効期間・不定期のコマの
 * 実施日・休講・テスト期間・特別時程の部分休講・単独教科隔週の B 週・
 * 開講日 1 限のオリエンを考慮)。
 * 回数の起点 (開始日) には依存しないので、開始日が未設定でも判定できる。
 * @param {object} slot
 * @param {string} dateStr "YYYY-MM-DD"
 * @param {object} ctx computeSessionNumber と同じ ctx
 * @returns {boolean}
 */
export function isSlotHeldOnDate(slot, dateStr, ctx) {
  if (!slot || !dateStr || !ctx) return false;
  ctx = withIndexes(ctx);
  return effectiveSubjectOnDay(slot, dateStr, ctx) != null;
}

// セット内スロット群の単一日における「対象教科 × 対象 cohort を実施する」
// スロットを、安定した順序 (time, slotId) で返す。回数カウントの順番付け。
// targetSubj が与えられた場合は同教科のみ。
// targetCls が与えられた場合は同 cls (cohort) のみ。
// 学年×曜日ペアでセットを括っても、cohort と教科で進度カウンタを独立させる。
function activeSlotsOnDay(setSlots, dateStr, ctx, targetSubj, targetCls) {
  const out = [];
  for (const s of setSlots) {
    const eff = effectiveSubjectOnDay(s, dateStr, ctx);
    if (eff == null) continue;
    if (targetSubj != null && eff !== targetSubj) continue;
    if (targetCls != null && (s.cls || "") !== targetCls) continue;
    out.push(s);
  }
  out.sort((a, b) => {
    const ta = timeToMinutes(a.time);
    const tb = timeToMinutes(b.time);
    if (ta !== tb) return ta - tb;
    return a.id - b.id;
  });
  // 並列スロット (同一 day|time|grade|cls|subj で担任のみ違う) は 1 コマとして
  // カウントする。例: 中3 火 21:35 確認テスト 藤田 + 大屋敷 → +1 回
  const seen = new Set();
  const deduped = [];
  for (const s of out) {
    const key = slotGroupKey(s);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(s);
  }
  return deduped;
}

// (slotId × date) → SessionOverride のインデックスを作る。
// ctx.sessionOverrides 未指定時は空 Map を返す。
function buildOverrideIndex(sessionOverrides) {
  const idx = new Map();
  if (!Array.isArray(sessionOverrides)) return idx;
  for (const o of sessionOverrides) {
    if (!o || typeof o !== "object") continue;
    idx.set(`${o.slotId}|${o.date}`, o);
  }
  return idx;
}

const skipDisplayOf = (ov) =>
  typeof ov.displayAs === "number" && Number.isFinite(ov.displayAs) && ov.displayAs > 0
    ? ov.displayAs
    : 0;

const isSetOverride = (ov) =>
  !!ov && ov.mode === "set" && typeof ov.value === "number" && Number.isFinite(ov.value);

// 1 つの (setKey) バケットに属する setSlots について、対象教科 × cohort で
// 開始日〜対象日 (含む) の各日・各スロットの回数を算出した Map を返す。
//   key:   `${slotId}|${dateStr}`
//   value: 1-indexed の回数 (skip + displayAs 未指定時は 0)
// 走査中に override を見つけたらそれに従い、通常カウント時は reserved
// (既に override で消費された値の集合) をスキップしながら +1 する。
// opts.countByDay: その日に実施する (同じ教科・cohort の) コマはまとめて 1 回。
// 最初に数えるコマに sessionStartNumber があれば、そこから数え始める。
function computeBucketCounts(
  setSlots,
  startDateStr,
  targetDateStr,
  targetSubj,
  targetCls,
  ctx,
  overrideIndex,
  opts = {},
) {
  const result = new Map();
  if (!startDateStr || targetDateStr < startDateStr) return result;

  const start = parseDate(startDateStr);
  const end = parseDate(targetDateStr);
  const cur = new Date(start);
  let running = 0;
  // まだ 1 回も数えていない (数え始めの番号を当てる前)
  let started = false;
  const reserved = new Set();
  const nextNumber = (s) => {
    if (!started) {
      running = Math.max(running, startNumberOf(s) - 1);
      started = true;
    }
    running += 1;
    while (reserved.has(running)) running += 1;
    return running;
  };
  while (cur <= end) {
    const dStr = fmtDate(cur);
    const active = activeSlotsOnDay(setSlots, dStr, ctx, targetSubj, targetCls);
    if (opts.countByDay && active.length > 1) {
      // 日数カウント: その日のコマは同じ回。skip のコマは displayAs を出すだけ、
      // set があればその値、無ければ通常どおり +1 を 1 回だけ
      const counted = [];
      let setOv = null;
      for (const s of active) {
        const ov = overrideIndex.get(`${s.id}|${dStr}`);
        if (ov && ov.mode === "skip") {
          const disp = skipDisplayOf(ov);
          if (disp > 0) reserved.add(disp);
          result.set(`${s.id}|${dStr}`, disp);
          continue;
        }
        if (!setOv && isSetOverride(ov)) setOv = ov;
        counted.push(s);
      }
      if (counted.length > 0) {
        let n;
        if (setOv) {
          running = setOv.value;
          started = true;
          reserved.add(running);
          n = running;
        } else {
          n = nextNumber(counted[0]);
        }
        for (const s of counted) result.set(`${s.id}|${dStr}`, n);
      }
      cur.setDate(cur.getDate() + 1);
      continue;
    }
    for (const s of active) {
      const ov = overrideIndex.get(`${s.id}|${dStr}`);
      if (ov && ov.mode === "skip") {
        const disp = skipDisplayOf(ov);
        if (disp > 0) reserved.add(disp);
        result.set(`${s.id}|${dStr}`, disp);
        continue;
      }
      if (isSetOverride(ov)) {
        running = ov.value;
        started = true;
        reserved.add(running);
        result.set(`${s.id}|${dStr}`, running);
        continue;
      }
      result.set(`${s.id}|${dStr}`, nextNumber(s));
    }
    cur.setDate(cur.getDate() + 1);
  }
  return result;
}

/**
 * 対象スロットの、対象日付における授業回数 (1-indexed) を返す。
 * 開始日 未設定、対象日 < 開始日、または対象日で対象スロットが実施されない
 * 場合は 0 を返す (表示しない想定)。
 *
 * @param {object} slot 対象スロット
 * @param {string} targetDateStr "YYYY-MM-DD"
 * @param {object} ctx {classSets, allSlots, displayCutoff, timetables?, isOffForGrade, biweeklyAnchors, sessionOverrides?}
 * @returns {number} 回数 または 0
 */
export function computeSessionNumber(slot, targetDateStr, ctx) {
  if (!slot || !targetDateStr) return 0;
  ctx = withIndexes(ctx);

  const startDate = getSlotCountStartDate(slot, ctx);
  if (!startDate) return 0;
  if (targetDateStr < startDate) return 0;

  const setSlotIds = resolveCountingSlotIds(slot, ctx);
  const slotById = ctx._slotById;
  const setSlots = setSlotIds.map((id) => slotById.get(id)).filter(Boolean);
  if (setSlots.length === 0) return 0;

  // 対象日当日に対象スロットが実施している教科を特定 (隔週複合教科は週ごとに変わる)
  const targetSubj = effectiveSubjectOnDay(slot, targetDateStr, ctx);
  if (targetSubj == null) return 0;
  const targetCls = slot.cls || "";

  const overrideIndex = buildOverrideIndex(ctx.sessionOverrides);
  const bucket = computeBucketCounts(
    setSlots,
    startDate,
    targetDateStr,
    targetSubj,
    targetCls,
    ctx,
    overrideIndex,
    { countByDay: isCountByDay(slot, ctx) },
  );
  return bucket.get(`${slot.id}|${targetDateStr}`) || 0;
}

/**
 * 対象日付における全スロットのセッション番号を一括計算して Map<slotId, number>
 * を返す。ExcelGridView で useMemo と組み合わせて使う。
 *
 * @param {Array} slots 計算対象のスロット群 (表示中の日のものだけで良い)
 * @param {string} targetDateStr "YYYY-MM-DD"
 * @param {object} ctx {classSets, allSlots, displayCutoff, timetables?, isOffForGrade, biweeklyAnchors, sessionOverrides?}
 * @returns {Map<number, number>}
 */
export function buildSessionCountMap(slots, targetDateStr, ctx) {
  const out = new Map();
  if (!slots || slots.length === 0 || !targetDateStr) return out;
  ctx = withIndexes(ctx);

  const overrideIndex = buildOverrideIndex(ctx.sessionOverrides);

  // 同じ (セット × 教科 × cohort) に属するスロットは 1 回の走査で済ませる
  const setCache = new Map(); // setKey → Map<`${slotId}|${dateStr}`, count>

  const slotById = ctx._slotById;

  for (const slot of slots) {
    const startDate = getSlotCountStartDate(slot, ctx);
    if (!startDate || targetDateStr < startDate) {
      out.set(slot.id, 0);
      continue;
    }

    // 対象日における当該スロットの実施教科 (複合教科の隔週は週で変わる)
    const targetSubj = effectiveSubjectOnDay(slot, targetDateStr, ctx);
    if (targetSubj == null) {
      out.set(slot.id, 0);
      continue;
    }
    const targetCls = slot.cls || "";

    const setSlotIds = resolveCountingSlotIds(slot, ctx);
    const countByDay = isCountByDay(slot, ctx);
    // キャッシュキーは (セット × 実施教科 × cohort × 開始日 × 数え方) 単位で分離。
    // 区切りには非可視文字 (US: \u001f) を使い、ユーザー入力 (cls 等) に
    // 通常含まれない文字で衝突を防ぐ。
    const SEP = "\u001f";
    const setKey =
      [...setSlotIds].sort((a, b) => a - b).join(",") +
      SEP + targetSubj +
      SEP + targetCls +
      SEP + startDate +
      SEP + (countByDay ? "day" : "slot");
    const setSlots = setSlotIds.map((id) => slotById.get(id)).filter(Boolean);
    if (setSlots.length === 0) {
      out.set(slot.id, 0);
      continue;
    }

    let bucket = setCache.get(setKey);
    if (!bucket) {
      bucket = computeBucketCounts(
        setSlots,
        startDate,
        targetDateStr,
        targetSubj,
        targetCls,
        ctx,
        overrideIndex,
        { countByDay },
      );
      setCache.set(setKey, bucket);
    }

    out.set(slot.id, bucket.get(`${slot.id}|${targetDateStr}`) || 0);
  }
  return out;
}

/**
 * 対象日にそのコマが実施している教科 ("英語" / "数学" …。実施なしは null)。
 * 回数計算と同じ判定 (曜日・時間割の有効期間・不定期のコマ・休講・テスト期間・
 * 特別時程の部分休講・コマ休講・開講日 1 限のオリエン・隔週)。「英/数」の
 * 隔週は A 週 = 先頭の教科、B 週 = 次の教科。テキスト進度表のマスの教科に使う
 * (画面側で隔週の A/B を解き直さない)。
 * @param {object} slot
 * @param {string} dateStr "YYYY-MM-DD"
 * @param {object} ctx computeSessionNumber と同じ ctx
 * @returns {string | null}
 */
export function heldSubjectOnDate(slot, dateStr, ctx) {
  if (!slot || !dateStr || !ctx) return null;
  ctx = withIndexes(ctx);
  return effectiveSubjectOnDay(slot, dateStr, ctx);
}

/**
 * 期間ぶんの回数をまとめて数える。`computeSessionNumber(slot, d, ctx)` を
 * 終わりの日までの各日に呼ぶのと同じ値を、バケットの走査 1 回で返す
 * (テキスト進度表のように 1 学期ぶんを並べる画面用)。
 * @param {Array} slots 回数を知りたいコマ
 * @param {string} endDateStr 数える終わりの日 (含む)
 * @param {object} ctx computeSessionNumber と同じ ctx
 * @returns {Map<string, number>} `${slotId}|${dateStr}` → 回数 (実施しない日は持たない)
 */
export function buildSessionCountsUntil(slots, endDateStr, ctx) {
  const out = new Map();
  if (!slots || slots.length === 0 || !endDateStr) return out;
  ctx = withIndexes(ctx);
  const overrideIndex = buildOverrideIndex(ctx.sessionOverrides);
  const slotById = ctx._slotById;
  const SEP = "\u001f";
  const cache = new Map();
  for (const slot of slots) {
    const startDate = getSlotCountStartDate(slot, ctx);
    if (!startDate || endDateStr < startDate) continue;
    const setSlotIds = resolveCountingSlotIds(slot, ctx);
    const setSlots = setSlotIds.map((id) => slotById.get(id)).filter(Boolean);
    if (setSlots.length === 0) continue;
    const countByDay = isCountByDay(slot, ctx);
    const targetCls = slot.cls || "";
    // 「英/数」の隔週は教科ごとにカウンタが分かれるので、どちらのバケットも作る
    const parts = parseSubjects(slot.subj);
    const subjects = parts.length > 0 ? parts : slot.subj ? [slot.subj] : [];
    const prefix = `${slot.id}|`;
    for (const targetSubj of subjects) {
      const setKey =
        [...setSlotIds].sort((a, b) => a - b).join(",") +
        SEP + targetSubj +
        SEP + targetCls +
        SEP + startDate +
        SEP + (countByDay ? "day" : "slot");
      let bucket = cache.get(setKey);
      if (!bucket) {
        bucket = computeBucketCounts(
          setSlots,
          startDate,
          endDateStr,
          targetSubj,
          targetCls,
          ctx,
          overrideIndex,
          { countByDay },
        );
        cache.set(setKey, bucket);
      }
      for (const [key, n] of bucket) {
        if (n > 0 && key.startsWith(prefix)) out.set(key, n);
      }
    }
  }
  return out;
}

/**
 * 共通の ctx (hooks/useSessionCtx) の adjustments / sessionOverrides だけを
 * 差し替えた ctx を返す (欠勤組み換えの下書きを足すとき)。
 * ctx の `_cancelIndex` は保存済みの adjustments から作った索引で、withIndexes は
 * 索引が「無いときだけ」作り直す。adjustments を差し替えたら索引も作り直さないと、
 * 下書きのコマ休講が回数に反映されない。**ほかの材料 (holidays / examPeriods /
 * daySchedules …) は ctx のまま使う** (手で組み直さない)。
 * @param {object} ctx
 * @param {{adjustments?: object[], sessionOverrides?: object[]}} inputs
 * @returns {object}
 */
export function withSessionInputs(ctx, inputs = {}) {
  const out = { ...ctx };
  if (inputs.adjustments) {
    out.adjustments = inputs.adjustments;
    out._cancelIndex = buildCancelIndex(inputs.adjustments);
  }
  if (inputs.sessionOverrides) out.sessionOverrides = inputs.sessionOverrides;
  return out;
}

/**
 * そのコマ・その日の回数補正 (sessionOverrides) を返す。無ければ null。
 * 同じ (コマ, 日) が複数あれば後ろのもの (回数計算と同じ)。
 * @param {object[]} sessionOverrides
 * @param {number} slotId
 * @param {string} dateStr
 * @returns {object | null}
 */
export function findSessionOverride(sessionOverrides, slotId, dateStr) {
  if (!Array.isArray(sessionOverrides)) return null;
  let hit = null;
  for (const o of sessionOverrides) {
    if (!o || typeof o !== "object") continue;
    if (String(o.slotId) === String(slotId) && o.date === dateStr) hit = o;
  }
  return hit;
}

/**
 * そのコマ・その日の回数補正だけを除いて数えた回数 (補正なしなら第何回か)。
 * ほかのコマ・ほかの日の補正はそのまま効かせる。ctx はほかの画面と同じもの
 * (useSessionCtx。欠勤組み換えは withSessionInputs で下書きを足したもの) を渡す。
 * 補正が無ければ computeSessionNumber と同じ値。
 * @param {object} slot
 * @param {string} targetDateStr
 * @param {object} ctx
 * @returns {number}
 */
export function computeSessionNumberWithoutOverride(slot, targetDateStr, ctx) {
  if (!slot || !targetDateStr || !ctx) return 0;
  const list = ctx.sessionOverrides;
  if (!findSessionOverride(list, slot.id, targetDateStr)) {
    return computeSessionNumber(slot, targetDateStr, ctx);
  }
  const rest = list.filter(
    (o) => !(o && String(o.slotId) === String(slot.id) && o.date === targetDateStr)
  );
  return computeSessionNumber(slot, targetDateStr, { ...ctx, sessionOverrides: rest });
}

/**
 * その日のコマのうち回数補正のあるものについて、補正と「補正なしなら第何回か」を
 * まとめた Map<slotId, {override, baseNumber}>。補正の無いコマは入らない
 * (バッジの見た目を変えるかの判定と、説明の文に使う。components/SessionBadge)。
 * 補正のある (コマ, 日) だけ数え直すので、補正が無ければ走査しない。
 * @param {object[]} slots
 * @param {string} dateStr
 * @param {object} ctx buildSessionCountMap と同じもの
 * @returns {Map<number, {override: object, baseNumber: number}>}
 */
export function buildSessionOverrideInfoMap(slots, dateStr, ctx) {
  const out = new Map();
  const list = ctx?.sessionOverrides;
  if (!dateStr || !Array.isArray(list) || list.length === 0) return out;
  const ids = new Set();
  for (const o of list) {
    if (o && typeof o === "object" && o.date === dateStr) ids.add(String(o.slotId));
  }
  if (ids.size === 0) return out;
  for (const slot of slots || []) {
    if (!slot || !ids.has(String(slot.id)) || out.has(slot.id)) continue;
    const override = findSessionOverride(list, slot.id, dateStr);
    if (!override) continue;
    out.set(slot.id, {
      override,
      baseNumber: computeSessionNumberWithoutOverride(slot, dateStr, ctx),
    });
  }
  return out;
}

// 見た目用の整形ヘルパ (①②... と 2 桁以上は第○回 表記)。
// 0 の場合は空文字を返すので、呼び出し側で分岐せずそのまま埋められる。
export function formatSessionNumber(n) {
  if (!n || n < 1) return "";
  if (n <= 20) {
    // Unicode circled digits ① (9312) … ⑳ (9331)
    return String.fromCharCode(9311 + n);
  }
  return `第${n}回`;
}
