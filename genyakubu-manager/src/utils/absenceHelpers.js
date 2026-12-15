// 欠勤組み換えワークフロー用のヘルパ群。
// AbsenceWorkflowView から使われるが、ロジックだけ切り出してテスト可能に。

import {
  biweeklyActiveTeacher,
  getSlotWeekType,
  isBiweekly,
  isSlotForTeacher,
  slotsOnDate,
  splitTeacherField,
} from "./biweekly";
import { dateToDay } from "./dateHelpers";
import { pickSubjectId } from "./subjectMatch";
import { filterSlotsForDate, isSlotBeyondCutoff } from "./timetable";
import { isCancelAdjustment } from "./slotCancel";
import { applyTogetherOnDate } from "./togetherSlots";

// 対象日に欠勤画面へ出すコマを絞る。曜日だけで絞ると、期切替で残してある
// 旧期の時間割 (終了日入り) のコマまで並び、同じクラスが 2 重・3 重に出る
// (2026-08-20 の「わけのわからない画面」)。日付ベースのビュー
// (ダッシュボード / タイムテーブル / 日まるごと振替) と同じ 2 つの窓
//   ① 時間割の適用期間 (startDate/endDate) → filterSlotsForDate
//   ② 表示期間設定・コース別終講日        → isSlotBeyondCutoff
// を必ず併せて見ること。休講 / テスト期間はここでは落とさない —
// 欠勤画面はその日の状態を確かめる場なので、灰色の「休講」カードとして
// 出したままにする (AbsenceSlotCard の cancelLabel)。
//
// opts.together (休講日・テスト期間・特別時程・コマ休講・隔週の材料 = holidays /
// examPeriods / daySchedules / adjustments / biweeklyAnchors / isOffForGrade) を
// 渡すと、いっしょに行うコマ (utils/togetherSlots) も当てる: 高校のプレップだけ
// 実施の日は、中学のプレップのその日の担当を高校側のコマに入れて返す (高校側の
// コマで欠勤・代行を登録できるように)。
export function getAbsenceDaySlots(slots, dateStr, dayName, opts = {}) {
  if (!dateStr || !dayName) return [];
  // その日の担当 (担当の切り替え、A5) を当てたコマで返す。画面はこれを描き、
  // 保存は id で保存済みのコマを引き直す
  const daySlots = slotsOnDate(
    (slots || []).filter((s) => s.day === dayName && isSlotShownOnDate(s, dateStr, opts)),
    dateStr
  );
  if (!opts.together) return daySlots;
  return applyTogetherOnDate(daySlots, dateStr, {
    allSlots: slots,
    ctx: { timetables: opts.timetables, displayCutoff: opts.displayCutoff, ...opts.together },
  });
}

// そのコマがその日に画面 (ダッシュボード / タイムテーブル / 欠勤登録) へ
// 出るか = 上の 2 つの窓の判定を 1 コマ分だけ。曜日は見ない (呼ぶ側で
// 決める)。代行レコードが「その日に出ないコマ」を指していないかの点検
// (代行一覧の警告) にも使う — 旧期の同名コマに登録すると、一覧には載る
// のにスケジュールのどこにも出ない (2026-09-10 の中3C 社会)。
export function isSlotShownOnDate(slot, dateStr, opts = {}) {
  if (!slot || !dateStr) return false;
  const { timetables, displayCutoff } = opts;
  if (filterSlotsForDate([slot], dateStr, timetables).length === 0) return false;
  return !isSlotBeyondCutoff(dateStr, slot, displayCutoff);
}

// 対象日にそのコマを実際に担当する先生名 (隔週の A/B を解決した後)。
//   - 非隔週 → 講師欄をそのまま ("香川·福江" は 2 名)
//   - A 週   → 講師欄 / B 週 → note「隔週(◯◯)」のパートナー
/**
 * 「⚠ この日は期間外」の代行レコードを付け替える先の候補。同じ位置 (曜日・
 * 時刻・学年・クラス・科目) で、その日に有効なコマ。期切替で旧期のコマに
 * 付いてしまった代行を、人が長い select から探し直さなくて済むようにする
 * (2026-09-12)。候補が 1 件ならそのまま付け替え、複数なら選ばせる。
 * @param {object} slot 現在レコードが指すコマ
 * @param {string} dateStr
 * @param {Array} slots 全コマ
 * @param {{timetables?: Array, displayCutoff?: object}} opts
 */
export function findReplacementSlots(slot, dateStr, slots, opts = {}) {
  if (!slot || !dateStr) return [];
  const norm = (v) => (v && v !== "-" ? v : "");
  return (slots || []).filter(
    (c) =>
      c.id !== slot.id &&
      c.day === slot.day &&
      c.time === slot.time &&
      c.grade === slot.grade &&
      norm(c.cls) === norm(slot.cls) &&
      c.subj === slot.subj &&
      isSlotShownOnDate(c, dateStr, opts)
  );
}

// **隔週のパートナーは note にしか出ない**ので、`getSlotTeachers`
// (講師欄しか見ない) で欠勤対象を探すとパートナーを取りこぼし、逆に
// 担当しない週のコマまで拾ってしまう。赤枠 (getAbsentSlotIds) と一括登録
// (collectAbsenceTargets) だけでなく、**代行レコードの originalTeacher を
// 決めるすべての経路** (タイムテーブル代行モード・授業管理の代行登録
// フォーム) がこの 1 つの判定を使うこと (2026-10 の B 週に A 週の主担当で
// 代行が登録された不具合の再発防止)。ctx は { biweeklyAnchors, holidays,
// examPeriods } (holidays / examPeriods は隔週ローテーションの週送り用)。
export function activeTeachersOnDate(slot, dateStr, ctx = {}) {
  return splitTeacherField(
    biweeklyActiveTeacher(
      slot,
      dateStr,
      ctx.biweeklyAnchors || [],
      ctx.holidays,
      ctx.examPeriods
    )
  );
}

// そのコマのその日の担当のうち、欠勤にチェックの入っている人 (順序は
// 講師欄の並び)。タイムテーブル代行モードのセルクリック (ExcelSection) と
// ポップオーバーの担当切替 (ExcelGridView) が同じ判定を使う — 片方だけ
// `getSlotTeachers` に戻すと B 週のコマに A 週の主担当が出る。
// unavailableTeachers は Set (無ければ空扱い)。
export function absentTeachersForSlot(slot, dateStr, ctx = {}, unavailableTeachers) {
  if (!slot || !dateStr || !unavailableTeachers || unavailableTeachers.size === 0) {
    return [];
  }
  return activeTeachersOnDate(slot, dateStr, ctx).filter((t) =>
    unavailableTeachers.has(t)
  );
}

// 対象日に指定先生群が担当するスロット id 集合を返す (赤枠表示用)。
// date が空の場合は空集合。ctx は { biweeklyAnchors, holidays, examPeriods }。
export function getAbsentSlotIds(slots, dateStr, absentTeachers, ctx = {}) {
  const out = new Set();
  if (!dateStr || !Array.isArray(absentTeachers) || absentTeachers.length === 0) {
    return out;
  }
  const absent = new Set(absentTeachers);
  const day = dateToDay(dateStr);
  for (const s of slots) {
    if (day && s.day !== day) continue;
    if (activeTeachersOnDate(s, dateStr, ctx).some((t) => absent.has(t))) {
      out.add(s.id);
    }
  }
  return out;
}

// 合同の照合に使う「その日の科目」。隔週コマの "英/数" は担当週で解く
// (A 週 = 英、B 週 = 数。biweeklyDisplaySubject と同じ定義)。素の科目名を
// 科目マスタに当てると "英/数" は別名「英」で毎週 英語 になり、B 週の数学の
// コマに英語のコマが合同候補として並んでいた (2026-11-25)。
// 週を決められない (隔週の起点が無い) ときは両方の科目を返す (候補を
// 黙って狭めない)。ctx ({ date, biweeklyAnchors, holidays, examPeriods }) の
// 日付が無ければ素の科目名のまま (従来どおり)。
export function combineSubjectsOnDate(slot, ctx = {}) {
  const { raw, parts, index } = resolveCombineSubject(slot, ctx);
  if (!parts) return [raw];
  if (index < 0) return parts;
  return [parts[index]];
}

// combineSubjectsOnDate / combineSubjectDisplay の共通部分 (担当週の決め方を
// 1 か所にする)。parts = 隔週の複合教科を "/" で分けたもの (分けないなら null)、
// index = その日にやる科目の位置 (週が決まらなければ -1)。
function resolveCombineSubject(slot, ctx = {}) {
  const raw = slot?.subj || "";
  if (!ctx?.date || !isBiweekly(slot?.note)) return { raw, parts: null, index: -1 };
  const parts = raw.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return { raw, parts: null, index: -1 };
  const wt = getSlotWeekType(
    ctx.date,
    slot,
    ctx.biweeklyAnchors,
    ctx.holidays,
    ctx.examPeriods
  );
  if (wt == null) return { raw, parts, index: -1 };
  return { raw, parts, index: wt === "A" ? 0 : 1 };
}

// 合同の相手の科目を画面に出す形に分ける (タイムテーブルの「+ 中3S (英/)数」)。
// 隔週の複合教科は、その日にやる科目 (`subject`) と、やらない方 (`before` /
// `after`、区切りの "/" を含む) に分ける。B 週の "英/数" は
// { before: "英/", subject: "数", after: "" }、A 週は { before: "", subject: "英",
// after: "/数" }。分けないとき (隔週でない・週が決まらない・日付が無い) は
// before / after が空で、subject は describeCombineSlot と同じ科目名。
// 決め方は combineSubjectsOnDate と同じ (画面ごとに担当週を解き直さない)。
export function combineSubjectDisplay(slot, ctx = {}) {
  const { parts, index } = resolveCombineSubject(slot, ctx);
  if (!parts || index < 0) {
    return { before: "", subject: combineSubjectsOnDate(slot, ctx).join("/"), after: "" };
  }
  const before = parts.slice(0, index);
  const after = parts.slice(index + 1);
  return {
    before: before.length ? `${before.join("/")}/` : "",
    subject: parts[index],
    after: after.length ? `/${after.join("/")}` : "",
  };
}

// 画面に出す合同の相手の名前 (「中3A 数」)。科目は combineSubjectsOnDate。
export function describeCombineSlot(slot, ctx = {}) {
  if (!slot) return "";
  const cls = slot.cls && slot.cls !== "-" ? slot.cls : "";
  return `${slot.grade}${cls} ${combineSubjectsOnDate(slot, ctx).join("/")}`;
}

// 教科の照合: 科目マスタ経由での subjectId マッチを優先。
// 双方が未マッチなら文字列完全一致で fallback。
function sameSubject(aSubj, bSubj, subjects) {
  const aId = pickSubjectId(aSubj, subjects);
  const bId = pickSubjectId(bSubj, subjects);
  if (aId != null && bId != null) return aId === bId;
  if (aId == null && bId == null) return (aSubj || "") === (bSubj || "");
  return false;
}

// 2 つのコマが「右クリック合同候補」として有効かを判定する。
// 同日・同学年・同教科 (科目IDまたは文字列同一) であれば OK。
// cls の差異は許容 (S/A/B、文系/理系 の合同を許すため)。
// 同一スロット / day 違い / grade 違い はすべて false。
// ctx に日付を渡すと、隔週コマはその日の担当週の科目で比べる
// (combineSubjectsOnDate)。日付のある画面 (欠勤組み換え) は必ず渡すこと。
export function canCombineSlots(a, b, subjects = [], ctx = {}) {
  if (!a || !b) return false;
  if (a.id === b.id) return false;
  if (a.day !== b.day) return false;
  if (a.grade !== b.grade) return false;

  const aSubjs = combineSubjectsOnDate(a, ctx);
  const bSubjs = combineSubjectsOnDate(b, ctx);
  return aSubjs.some((x) => bSubjs.some((y) => sameSubject(x, y, subjects)));
}

// 振替先で合同にできるか (振替で同じ日へ入ってきたコマ同士)。
// 振替元の曜日が違っても同じ日に来ているので曜日は問わない。学年・教科の
// 照合は canCombineSlots と同じ (振替で入るコマの科目は振替元の日で
// 解決済みなので ctx は要らない)。
export function canCombineIncoming(a, b, subjects = []) {
  if (!a || !b) return false;
  return canCombineSlots({ ...a, day: "" }, { ...b, day: "" }, subjects);
}

// 同日のコマ群から、与えられたスロットに対する合同候補を返す。
// 候補は canCombineSlots に通ったコマ全て。既に別の combine adjustment で
// 吸収されているコマは除外する (`absorbedSlotIds`)。ctx は canCombineSlots と同じ。
export function findCombineCandidates(
  slot,
  daySlots,
  subjects = [],
  absorbedSlotIds = new Set(),
  ctx = {}
) {
  return daySlots.filter(
    (o) =>
      o.id !== slot.id &&
      !absorbedSlotIds.has(o.id) &&
      canCombineSlots(slot, o, subjects, ctx)
  );
}

// ─── 「代行未定のまま欠勤にする」対象を集める ──────────────────────
// 欠勤は独立したモデルではなく、**代行者が空の代行レコード**
// (substitute: "" / status: "requested") で表す。代行が決まったら同じ
// レコードに名前が入るだけなので、玉突き代行 (ChainSubstitutionPanel) や
// 一覧・スケジュール表示はそのまま乗る。**新しいモデルを足さないこと。**
//
// 対象は「その日にその先生が実際に担当するコマ」だけ。外したコマは理由を
// 返して画面に出す (黙って減らさない = 日まるごと振替と同じ方針)。
//
// 返すのは **(コマ, 講師) の組**。プレップのように 1 コマを 3 人で担当する
// コマでは、休む人のぶんだけ組が並ぶ (香川と福江は休むが川井は出る)。
//
// @param {object} args
// @param {Array} args.slots          対象日のコマ群 (getAbsenceDaySlots 済み)
// @param {string} args.date          "YYYY-MM-DD"
// @param {string[]} args.teachers    欠勤する先生
// @param {object} [args.ctx]         { biweeklyAnchors, holidays, examPeriods, isOffForGrade }
// @param {object} [args.draft]       useAbsenceDraft の draft (下書きの重複回避)
// @param {Array} [args.existingSubs] 保存済み代行レコード (全日付可)
// @param {Set<number>} [args.removedSubIds] 解除マーク済みの代行 id
// @param {Array} [args.existingAdjustments] 保存済み調整 (振替・合同の除外用)
// @param {Set<number>} [args.removedAdjustmentIds] 解除マーク済みの調整 id
// @returns {{targets: {slotId: number, slot: object, teacher: string}[],
//            skipped: {slot: object, teacher?: string, teachers?: string[],
//                      reason: string}[]}}
export function collectAbsenceTargets({
  slots,
  // 他日から振替で入ってくるコマ (adjustmentDisplay.buildIncomingCards)。
  // 代行レコードは (日付, コマ, 元講師) なので振替で来たコマには立てられない。
  // 担当は振替の「振替先の担当」で変えるので、対象外として理由つきで出す
  incoming = [],
  date,
  teachers,
  ctx = {},
  draft = {},
  existingSubs = [],
  removedSubIds = null,
  existingAdjustments = [],
  removedAdjustmentIds = null,
}) {
  const targets = [];
  const skipped = [];
  if (!date || !Array.isArray(teachers) || teachers.length === 0) {
    return { targets, skipped };
  }
  const absent = new Set(teachers);
  const { isOffForGrade } = ctx;

  // 保存済みの振替・合同 (解除マーク済みは無かったことにする)。下書きだけを
  // 見ていると、前に振替・合同で片付けたコマにもう一度欠勤を作ってしまう。
  const adjustedSlots = new Map(); // slotId -> "振替" | "合同" | "コマ休講"
  for (const adj of existingAdjustments || []) {
    if (adj.date !== date) continue;
    if (removedAdjustmentIds?.has(adj.id)) continue;
    if (isCancelAdjustment(adj)) {
      adjustedSlots.set(adj.slotId, "コマ休講");
    } else if (adj.type === "reschedule" && adj.targetDate) {
      adjustedSlots.set(adj.slotId, "振替");
    } else if (adj.type === "combine") {
      adjustedSlots.set(adj.slotId, "合同");
      for (const id of adj.combineSlotIds || []) adjustedSlots.set(id, "合同");
    }
  }

  for (const slot of slots || []) {
    const active = activeTeachersOnDate(slot, date, ctx);
    const absentHere = active.filter((t) => absent.has(t));
    if (absentHere.length === 0) {
      // 隔週で「今週は担当しない側」のときだけ理由を出す。講師欄にも
      // note にも出てこないコマは関わりが無いので静かに飛ばす。
      if (isBiweekly(slot.note) && [...absent].some((t) => isSlotForTeacher(slot, t))) {
        skipped.push({ slot, reason: "この週は担当しない (隔週)" });
      }
      continue;
    }

    // コマ単位で外れる理由 (その日そのコマが走らない / 別の手で片付いている)。
    const row = draft[slot.id];
    const slotReason =
      isOffForGrade && isOffForGrade(date, slot.grade, slot.subj, slot.id)
        ? "休講・テスト期間"
        : row?.cancel
          ? "コマ休講 (下書き)"
        : row?.absorbedBy != null || row?.combine?.absorbedSlotIds?.length
          ? "合同で対応済み"
          : row?.reschedule?.targetDate
            ? "振替で対応済み"
            : adjustedSlots.get(slot.id)
              ? `${adjustedSlots.get(slot.id)}で対応済み`
              : null;
    if (slotReason) {
      skipped.push({ slot, teachers: absentHere, reason: slotReason });
      continue;
    }

    // ここからは講師ごと。すでに下書き / 登録のある人だけ外す。
    for (const teacher of absentHere) {
      if (row?.subs?.[teacher]) {
        skipped.push({ slot, teacher, reason: "すでに下書きあり" });
        continue;
      }
      const saved = (existingSubs || []).find(
        (x) =>
          x.date === date &&
          x.slotId === slot.id &&
          x.originalTeacher === teacher &&
          !removedSubIds?.has(x.id)
      );
      if (saved) {
        skipped.push({ slot, teacher, reason: "登録済み" });
        continue;
      }
      targets.push({ slotId: slot.id, slot, teacher });
    }
  }
  for (const card of incoming || []) {
    for (const teacher of splitTeacherField(card.teacher)) {
      if (!absent.has(teacher)) continue;
      skipped.push({
        slot: card,
        teacher,
        reason: "振替で入るコマ (振替先の担当を変えてください)",
      });
    }
  }
  return { targets, skipped };
}
