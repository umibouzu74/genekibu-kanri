// 他学年セッションと時限の時間帯が重なることで自動的に派生するNGスロットを
// 計算する。NG は項目を講師に「保存」せず、計算によって導出する方針:
//   - セッションを追加/削除すれば自動でNG表示が更新される
//   - 既存の手動NG (teacher.ngSlots) との merge は呼び出し側で行う
//   - 由来 (どのセッションが原因か) も同時に返し、ツールチップに使う
//
// この module は React 非依存で、純粋関数として扱える。

import { makeNgKey } from './scheduleKey';
import {
  getPeriodTimeRange,
  getSessionTimeRange,
  parseTimeRange,
  timeRangesOverlap,
  timeRangesOverlapOrTouch,
} from './timeRange';
import { availabilityNgKeys, isSurveyTeacher } from './availability';
import { DEFAULT_TRAVEL } from './places';
import { computeTravelHits, isTravelNg } from './travel';
import type { TravelHit } from './travel';
import type { Entity, ExternalSession, Teacher, TravelSettings } from '../types';

/**
 * 本体の通常授業で、その日その講師が塾で教えている 1 コマ (utils/regularBusy が
 * 本体の判定から解いたもの)。講習の時限と時刻が重なる / 接すると自動NG になる。
 */
export interface RegularBusyItem {
  /**
   * 実効時刻 "19:55-20:55" (コマ移動・特別時程・振替先の時刻を反映した後)。不在は ""。
   * 時刻の読めないコマ (時限表記だけ) もそのまま載る — 重なりは決められないので NG には
   * ならず、講師プルダウンの「通常n」の数にだけ入る
   */
  time: string;
  /** 「附中1 数学」(学年 + クラス + 科目)。不在は「1/4〜1/22 (研修)」(期間とメモ) */
  label: string;
  /** 代行で入るコマ (元の担当ではない) */
  sub?: boolean;
  /**
   * 授業の場所 (2026-12-17)。本校以外 (教室が「亀」で始まる = 亀井町) のときだけ持つ。
   * 講習のタブ (本校) との間の移動時間を他学年セッションと同じに見る (utils/travel)
   */
  place?: string;
  /**
   * 本体の追加授業 (2026-12-17)。講師プルダウンの「通常n」の数には入れるが、
   * **NG にはしない** (通常授業との重なりの NG は通常授業とその代行だけ、の 2026-11-13 の
   * 決まりのまま。mergeRegularBusy が飛ばす)
   */
  extra?: boolean;
  /**
   * 本体の「講師の不在期間」(utils/teacherAway、P2-6)。時刻に関係なくその日の
   * **全時限**が NG。通常授業と同じく本体のデータから毎回導出する (保存しない)
   */
  absence?: boolean;
}

/**
 * 講師名 → 講習の日付ラベル → その日に教える通常授業 (と、その日に掛かる不在期間)。
 * **保存しない** (本体の時間割・代行・振替・休講・不在期間から毎回導出する)。Web Worker (自動作成) にそのまま送れるよう
 * Map ではなく素のオブジェクト。
 */
export type RegularBusy = Record<string, Record<string, RegularBusyItem[]>>;

/** 本体のデータが無い (単体で描く・通常授業の無い期間) ときの空。同じ参照を使い回す */
export const EMPTY_REGULAR_BUSY: RegularBusy = Object.freeze({}) as RegularBusy;

/**
 * 1 つの自動NG エントリ。sessions は由来となった他学年セッション群。
 * availability=true は出勤可能調査の × 由来 (sessions が空でもこれだけで NG)。
 * regular は本体の通常授業との重なり由来 (その時限に重なる / 接するコマ)。
 */
export interface AutoNgEntry {
  sessions: ExternalSession[];
  availability?: boolean;
  regular?: RegularBusyItem[];
  /**
   * 場所の違う他学年セッション (亀井町の高校①〜③) との間が移動時間に足りない
   * (utils/travel、2026-11-25)。時間は重なっていない (重なれば sessions)
   */
  travel?: TravelHit[];
}

// 自動NG の由来の短い表示 ("他学年" / "不在" / "通常" / "調査" / "他学年・通常・調査")。
// プルダウンの「(NG:…)」・NG マトリクスの tooltip で使う。
export function autoNgSourceLabel(entry: AutoNgEntry | null | undefined): string {
  if (!entry) return '';
  const parts: string[] = [];
  if (entry.sessions.length > 0) parts.push('他学年');
  if (entry.travel?.length) parts.push('移動');
  if (entry.regular?.some(r => r.absence)) parts.push('不在');
  if (entry.regular?.some(r => !r.absence)) parts.push('通常');
  if (entry.availability) parts.push('調査');
  return parts.join('・');
}

/**
 * その日その講師が本体で教える授業の数 (講師プルダウンの「その日0/6 通常2」の「通常2」、
 * 2026-12-17)。NG:通常 と同じ regularBusy から数える (= 授業時間の集計・バイト出勤表と
 * 同じ computeTeachingMinutes の結果: 休講・テスト期間・代行・担当変更・振替・終講日を
 * 反映した後、その日に実際にある通常授業・代行・追加授業)。不在期間の項目は数えない。
 * 時刻の読めないコマも 1 コマと数える (NG にはならない)
 */
export function regularLessonCount(
  regularBusy: RegularBusy | null | undefined,
  teacherName: string,
  dateLabel: string,
): number {
  const items = regularBusy?.[teacherName]?.[dateLabel];
  if (!items) return 0;
  let n = 0;
  for (const item of items) if (item && !item.absence) n++;
  return n;
}

// 通常授業 1 コマの説明 (「通常授業 附中1 数学 19:55-20:55」、代行なら「(代行)」)。
// ⚠ の内訳・NG の表の tooltip が同じ文を使う
// 不在期間は「不在 1/4〜1/22 (研修)」
export function describeRegularBusy(item: RegularBusyItem): string {
  if (item.absence) return ['不在', item.label].filter(Boolean).join(' ');
  return [item.extra ? '追加授業' : '通常授業', item.label, item.time, item.sub ? '(代行)' : ''].filter(Boolean).join(' ');
}

/** makeNgKey(dateLabel, periodLabel) → AutoNgEntry */
export type AutoNgEntries = Map<string, AutoNgEntry>;

// 1 講師について、external session × 時限 の overlap から派生する NG キーの
// Map を返す。
//   key: makeNgKey(date.label, period.label)
//   value: { sessions: ExternalSession[] }  ← 由来となったセッション群
// 同じ NG キーが複数セッション由来でも 1 entry に集約 (sessions 配列で保持)。
export function computeAutoNgEntries(
  teacherName: string,
  externalSessions: ExternalSession[] | null | undefined,
  periods: Entity[] | null | undefined,
): AutoNgEntries {
  const out: AutoNgEntries = new Map();
  if (!teacherName || !Array.isArray(externalSessions) || !Array.isArray(periods)) {
    return out;
  }
  // 時限ごとの時間帯 cache (毎セッションでパースし直さないため)
  const periodRanges = periods.map(p => ({ period: p, range: getPeriodTimeRange(p) }));

  for (const session of externalSessions) {
    if (!session || session.teacherName !== teacherName) continue;
    const sRange = getSessionTimeRange(session);
    if (!sRange) continue; // 時間情報が無いセッションは自動NGを生成しない

    for (const { period, range: pRange } of periodRanges) {
      if (!pRange) continue;
      if (!timeRangesOverlap(sRange, pRange)) continue;
      const key = makeNgKey(session.date, period.label);
      const existing = out.get(key);
      if (existing) {
        existing.sessions.push(session);
      } else {
        out.set(key, { sessions: [session] });
      }
    }
  }
  return out;
}

// 1 講師について、本体の通常授業 (その日に実際に教えるコマ) × 時限 の重なりを
// entries に足す。**重なる / 端が接する**時限が NG (timeRangesOverlapOrTouch)。
// 時刻の読めないコマ・時限は NG を作らない。不在期間 (item.absence) はその日の
// 全時限 (時刻の無い時限も) が NG。追加授業 (item.extra) は数を出すためだけに載って
// いるので NG にしない (2026-11-13 の決まり: 追加授業・特訓は対象外)。
function mergeRegularBusy(
  entries: AutoNgEntries,
  byDate: Record<string, RegularBusyItem[]> | undefined,
  periods: Entity[] | null | undefined,
): void {
  if (!byDate || !Array.isArray(periods) || periods.length === 0) return;
  const periodRanges = periods.map(p => ({ period: p, range: getPeriodTimeRange(p) }));
  const push = (dateLabel: string, period: Entity, item: RegularBusyItem) => {
    const key = makeNgKey(dateLabel, period.label);
    const existing = entries.get(key);
    if (!existing) entries.set(key, { sessions: [], regular: [item] });
    else if (existing.regular) existing.regular.push(item);
    else existing.regular = [item];
  };
  for (const dateLabel of Object.keys(byDate)) {
    for (const item of byDate[dateLabel] || []) {
      if (item?.absence) {
        for (const { period } of periodRanges) push(dateLabel, period, item);
        continue;
      }
      if (item?.extra) continue;
      const range = parseTimeRange(item?.time);
      if (!range) continue;
      for (const { period, range: pRange } of periodRanges) {
        if (!pRange || !timeRangesOverlapOrTouch(range, pRange)) continue;
        push(dateLabel, period, item);
      }
    }
  }
}

// 1 講師について、場所の違う他学年セッション・通常授業 (亀井町の教室) との間が移動時間に
// 足りない時限を entries に足す (utils/travel)。時間の重なるものは computeAutoNgEntries /
// mergeRegularBusy が拾う。
function mergeTravelNg(
  entries: AutoNgEntries,
  teacherName: string,
  externalSessions: ExternalSession[] | null | undefined,
  periods: Entity[] | null | undefined,
  travel: TravelSettings,
  regularByDate?: Record<string, RegularBusyItem[]>,
): void {
  for (const [key, hits] of computeTravelHits(teacherName, externalSessions, periods, travel, regularByDate)) {
    const ng = hits.filter(isTravelNg);
    if (ng.length === 0) continue;
    const existing = entries.get(key);
    if (!existing) entries.set(key, { sessions: [], travel: ng });
    else existing.travel = [...(existing.travel || []), ...ng];
  }
}

// 講師名 → 自動NG entries (上記 Map) の二段 Map をプロジェクト全体で構築。
// NgSettings / ScheduleCell など複数箇所で使うため、O(teachers × sessions × periods) を一度に。
//   key: teacherName, value: Map<ngKey, { sessions: [...], availability? }>
// 出勤可能調査の × (teacher.availability) もここで合流させる。自動作成・違反
// チェック・Excel・修正提案はすべてこの関数の結果を見るので、× を NG として
// 扱う経路をここ 1 か所に保つ (呼び出し側で調査を見忘れる事故を防ぐ)。
// placeholder の「未定」は調査の対象外 (画面で回答を直せない) なので、改名や
// 読込で回答が付いていても NG にしない。
// 本体の通常授業との重なり (regularBusy、2026-11-13) と講師の不在期間 (同じ
// regularBusy に absence の項目として載る、2026-11-19) も同じくここで合流させる。
// **呼び出し側ごとに通常授業を見に行かない** — regularBusy は utils/regularBusy が
// 本体の判定から解いたものを、作業領域 (ProjectProvider → analysis.regularBusy) が
// 1 回だけ作って渡す。省略 (単体のテスト・本体のデータ無し) なら従来どおり。
// 場所の違う他学年セッション (亀井町) との間が移動時間に足りない時限 (2026-11-25) も
// ここで合流させる (亀井町の教室の通常授業との間も、2026-12-17)。travel はプロジェクトの設定 (places.resolveTravelSettings(project))
// を渡す。省略なら既定 (本校⇄亀井町 30 分)。
export function computeAutoNgByTeacher(
  teachers: Teacher[] | null | undefined,
  externalSessions: ExternalSession[] | null | undefined,
  periods: Entity[] | null | undefined,
  regularBusy?: RegularBusy | null,
  travel: TravelSettings = DEFAULT_TRAVEL,
): Map<string, AutoNgEntries> {
  const result = new Map<string, AutoNgEntries>();
  if (!Array.isArray(teachers)) return result;
  const withSessions = new Set((externalSessions || []).map(s => s?.teacherName));
  for (const t of teachers) {
    const entries = computeAutoNgEntries(t.name, externalSessions, periods);
    const regularByDate = regularBusy && isSurveyTeacher(t) ? regularBusy[t.name] : undefined;
    if (withSessions.has(t.name) || regularByDate) mergeTravelNg(entries, t.name, externalSessions, periods, travel, regularByDate);
    if (regularByDate) mergeRegularBusy(entries, regularByDate, periods);
    for (const key of isSurveyTeacher(t) ? availabilityNgKeys(t) : []) {
      const existing = entries.get(key);
      if (existing) existing.availability = true;
      else entries.set(key, { sessions: [], availability: true });
    }
    result.set(t.name, entries);
  }
  return result;
}

// 指定の (teacher, date, period.label) が手動 or 自動どちらかでNGか判定。
// 制約ソルバ用 (autoGenerator など)。autoNgEntries はその teacher の Map。
export function isEffectivelyNg(
  teacher: Teacher | null | undefined,
  autoNgEntries: AutoNgEntries | null | undefined,
  dateLabel: string,
  periodLabel: string,
): boolean {
  const k = makeNgKey(dateLabel, periodLabel);
  if (teacher?.ngSlots?.includes(k)) return true;
  if (autoNgEntries?.has(k)) return true;
  return false;
}
