// 場所の違う授業の間の移動時間 (2026-11-25)。
//
// 講習時間割作成のタブ (中学の講習) は本校 (places.BUILDER_TAB_PLACE)。同じ講師・同じ日に
// 場所の違う他学年セッション (亀井町の高校①〜③) があるとき、前の授業の終わりから次の授業の
// 始まりまでの間の分数で決める:
//
//   | 間の分数                         | 扱い                                             |
//   | 移動時間 (既定 30 分) 未満       | NG (時間が重なるのと同じ。autoNg の travel)       |
//   | 移動時間以上・注意 (既定 60 分) 未満 | 入れてよいが注意 (「移動30分」。違反に数えない)   |
//   | それ以上                         | 何もしない                                       |
//
// 予備校部の講師 (本体の所属が yobiko) が、場所の違う授業の **あと** に本校のコマに入るときは、
// 間の分数に関係なく注意 (「亀井町から戻り」)。車の無い先生がいるので、自動作成でもできるだけ
// 避ける (NG にはしない。試す順を後ろへ)。
//
// - 同じ場所どうし (本校の予備校1〜4限) は移動を見ない (時間の重なりだけ = autoNg の sessions)
// - 時間が重なるものは他学年セッションの自動NG (sessions) が拾うので、ここでは数えない
// - 終了時刻の無いセッションは、その前のコマへの移動だけ見る (後ろは間が分からない)
// - 場所の無いセッション・移動時間の表に無い組は、間の分数のルールを当てない
// - 本体の通常授業 (とその代行) で教室が亀井町のもの (RegularBusyItem.place、2026-12-17) も
//   他学年セッションと同じに見る (間 30 分未満 = NG・60 分未満 = 注意・予備校部の「戻り」)。
//   時間が重なる / 接するものは通常授業の自動NG (autoNg の regular) が拾うので、ここでは数えない。
//   追加授業は通常授業の自動NG と同じく対象外 (NG にするかは未決)
//
// NG への合流は autoNg.computeAutoNgByTeacher の 1 か所 (候補の「(NG:移動)」・違反の内訳・
// 自動作成・Excel の ⚠NG が同じ判定を使う)。注意は computeTravelCautions で、画面
// (contexts/usualTeachersContext) と自動作成 (logic/autoGenerator) が同じ関数を使う。

import { effectiveConfigForTab, makeKey, makeNgKey } from './scheduleKey';
import { formatHHmm, getPeriodTimeRange, getSessionTimeRange, parseTimeRange, timeRangesOverlap } from './timeRange';
import type { TimeRange } from './timeRange';
import { BUILDER_TAB_PLACE, sessionPlace, travelMinutesBetween } from './places';
import type { Entity, ExternalSession, Project, Teacher, TravelSettings } from '../types';
// 型だけ (autoNg は travel を import するので、実行時の import は循環になる)
import type { RegularBusy, RegularBusyItem } from './autoNg';

/** 講習のコマと、場所の違う授業 (他学年セッション / 本体の通常授業) 1 件の関係 */
export interface TravelHit {
  /** 他学年セッション (通常授業の関係では無い) */
  session?: ExternalSession;
  /** 本体の通常授業・代行 (教室が亀井町のもの、2026-12-17。セッションの関係では無い) */
  regular?: RegularBusyItem;
  /** 相手の授業の場所 (「亀井町」) */
  place: string;
  /**
   * toSession = 講習のコマのあとに相手の授業 (本校 → 亀井町) /
   * fromSession = 相手の授業のあとに講習のコマ (亀井町 → 本校)
   */
  direction: 'toSession' | 'fromSession';
  /** 前の授業の終わりから次の授業の始まりまで (分、0 以上) */
  gap: number;
  /** 必要な移動時間 (分)。移動時間の表に無い組は null (間の分数のルールを当てない) */
  minutes: number | null;
}

/** 間の分数の扱い: ng = 移動が間に合わない / caution = 入れてよいが注意 / ok = 何もしない */
export type TravelLevel = 'ng' | 'caution' | 'ok';

/**
 * 間の分数の決まり (上の表) の 1 か所。移動時間の表に無い組 (minutes = null) は null
 * (= 間の分数のルールを当てない)。講習の自動NG・注意と、本体の講師別の 1 日タイムライン
 * (utils/teacherDayTimeline) が同じ関数を使う
 */
export function travelGapLevel(gap: number, minutes: number | null, cautionMinutes: number): TravelLevel | null {
  if (minutes == null) return null;
  if (gap < minutes) return 'ng';
  return gap < cautionMinutes ? 'caution' : 'ok';
}

/** 移動が間に合わない (NG) か */
export function isTravelNg(hit: TravelHit): boolean {
  return travelGapLevel(hit.gap, hit.minutes, 0) === 'ng';
}

/**
 * 2 つの授業の時間帯の間 (前の授業の終わりから次の授業の始まりまで)。first = 先の授業。
 * 重なる・間が分からない (先の授業に終了時刻が無い) ときは null。端が接するのは間 0 分
 */
export function gapBetweenRanges(a: TimeRange, b: TimeRange): { first: 'a' | 'b'; gap: number } | null {
  if (timeRangesOverlap(a, b)) return null;
  if (b.endMin != null && b.endMin <= a.startMin) return { first: 'b', gap: a.startMin - b.endMin };
  if (a.endMin != null && a.endMin <= b.startMin) return { first: 'a', gap: b.startMin - a.endMin };
  return null;
}

// 講習のコマ (時刻 p) とセッション (時刻 s) の間。重なる・間が分からないときは null
function gapBetween(p: TimeRange, s: TimeRange): { direction: TravelHit['direction']; gap: number } | null {
  const g = gapBetweenRanges(p, s);
  return g ? { direction: g.first === 'b' ? 'fromSession' : 'toSession', gap: g.gap } : null;
}

/** 場所の違う 2 つの授業の間の移動 (講師別の 1 日タイムラインの「移動」) */
export interface TravelLink {
  /** 先の授業の場所 → 次の授業の場所 */
  from: string;
  to: string;
  /** 先の授業の終わりから次の授業の始まりまで (分、0 以上) */
  gap: number;
  /** 必要な移動時間 (分)。表に無い組は null */
  minutes: number | null;
  /** 間の分数の扱い。表に無い組は null (移動があることだけ出す) */
  level: TravelLevel | null;
}

/**
 * 時刻順に並んだ 2 つの授業 (prev が先) の間の移動。同じ場所・どちらかに場所が無い・
 * 時間が重なる・prev の終わりが分からないときは null。判定の基準は講習の自動NG・注意と同じ
 */
export function travelLinkBetween(
  prev: { range: TimeRange; place: string },
  next: { range: TimeRange; place: string },
  travel: TravelSettings,
): TravelLink | null {
  if (!prev.place || !next.place || prev.place === next.place) return null;
  const g = gapBetweenRanges(prev.range, next.range);
  if (!g || g.first !== 'a') return null;
  const minutes = travelMinutesBetween(travel, prev.place, next.place);
  return { from: prev.place, to: next.place, gap: g.gap, minutes, level: travelGapLevel(g.gap, minutes, travel.cautionMinutes) };
}

/**
 * 移動を見る通常授業か: 場所が本校以外 (亀井町) の通常授業・代行。不在期間・追加授業
 * (通常授業の自動NG と同じく対象外) は見ない
 */
export function isRegularTravelSource(item: RegularBusyItem | null | undefined): item is RegularBusyItem & { place: string } {
  return !!item && !item.absence && !item.extra && !!item.place && item.place !== BUILDER_TAB_PLACE;
}

/** その講師に、移動を見る通常授業があるか */
function hasRegularTravelSource(byDate: Record<string, RegularBusyItem[]> | null | undefined): boolean {
  if (!byDate) return false;
  return Object.values(byDate).some(items => (items || []).some(isRegularTravelSource));
}

/**
 * 1 講師の、場所の違う授業 × 時限の関係 (makeNgKey(日付, 時限) → TravelHit[])。
 * sessions はその講師のものでなくてもよい (講師名で絞る)。regularByDate はその講師の
 * 通常授業 (RegularBusy[講師名]、日付ラベル → その日の授業)
 */
export function computeTravelHits(
  teacherName: string,
  sessions: readonly ExternalSession[] | null | undefined,
  periods: readonly Entity[] | null | undefined,
  travel: TravelSettings,
  regularByDate?: Record<string, RegularBusyItem[]> | null,
): Map<string, TravelHit[]> {
  const out = new Map<string, TravelHit[]>();
  if (!teacherName || !Array.isArray(periods) || periods.length === 0) return out;
  let periodRanges: Array<{ period: Entity; range: TimeRange | null }> | null = null;
  const ranges = () => (periodRanges ||= periods.map(p => ({ period: p, range: getPeriodTimeRange(p) })));
  const push = (key: string, hit: TravelHit) => {
    const list = out.get(key);
    if (list) list.push(hit);
    else out.set(key, [hit]);
  };
  for (const session of Array.isArray(sessions) ? sessions : []) {
    if (!session || session.teacherName !== teacherName) continue;
    const place = sessionPlace(session);
    if (!place || place === BUILDER_TAB_PLACE) continue;
    const sRange = getSessionTimeRange(session);
    if (!sRange) continue;
    const minutes = travelMinutesBetween(travel, BUILDER_TAB_PLACE, place);
    for (const { period, range } of ranges()) {
      if (!range) continue;
      const g = gapBetween(range, sRange);
      if (!g) continue;
      push(makeNgKey(session.date, period.label), { session, place, direction: g.direction, gap: g.gap, minutes });
    }
  }
  for (const [dateLabel, items] of Object.entries(regularByDate || {})) {
    for (const item of items || []) {
      if (!isRegularTravelSource(item)) continue;
      const rRange = parseTimeRange(item.time);
      if (!rRange) continue;
      const minutes = travelMinutesBetween(travel, BUILDER_TAB_PLACE, item.place);
      for (const { period, range } of ranges()) {
        if (!range) continue;
        const g = gapBetween(range, rRange);
        // 端が接する (間 0 分) のは通常授業の自動NG (重なる / 接する) が拾う
        if (!g || g.gap === 0) continue;
        push(makeNgKey(dateLabel, period.label), { regular: item, place: item.place, direction: g.direction, gap: g.gap, minutes });
      }
    }
  }
  return out;
}

// ─── 注意 (NG ではない) ─────────────────────────────────────────

/** gap = 間が移動時間以上・注意の分数未満 / return = 予備校部の講師が場所の違う授業のあとに本校へ戻る */
export type TravelCautionKind = 'gap' | 'return';

export interface TravelCaution {
  kind: TravelCautionKind;
  hit: TravelHit;
}

/** makeNgKey(日付, 時限) → その時限の注意 */
export type TravelCautionEntries = Map<string, TravelCaution[]>;

/** 講師名 → 注意 */
export type TravelCautionsByTeacher = Map<string, TravelCautionEntries>;

export const EMPTY_TRAVEL_CAUTIONS: TravelCautionsByTeacher = new Map();

/**
 * 講師ごとの注意。returnTeachers = 「戻り」を見る講師 (本体の所属が予備校部。
 * planningHints.returnCautionTeachers)。移動が間に合わない (NG) 時限には注意を付けない
 * (NG として autoNg が出す)。regularBusy = 本体の通常授業 (analysis.regularBusy。
 * 亀井町の通常授業との間も見る)
 */
export function computeTravelCautions(
  teachers: readonly Pick<Teacher, 'name'>[] | null | undefined,
  sessions: readonly ExternalSession[] | null | undefined,
  periods: readonly Entity[] | null | undefined,
  travel: TravelSettings,
  returnTeachers: ReadonlySet<string> | null | undefined,
  regularBusy?: RegularBusy | null,
): TravelCautionsByTeacher {
  const out: TravelCautionsByTeacher = new Map();
  if (!Array.isArray(teachers)) return out;
  const withSessions = new Set((Array.isArray(sessions) ? sessions : []).map(s => s?.teacherName));
  for (const t of teachers) {
    if (!t?.name) continue;
    const regularByDate = regularBusy?.[t.name];
    const withRegular = hasRegularTravelSource(regularByDate);
    if (!withSessions.has(t.name) && !withRegular) continue;
    const hits = computeTravelHits(t.name, sessions, periods, travel, withRegular ? regularByDate : null);
    if (hits.size === 0) continue;
    const back = !!returnTeachers?.has(t.name);
    const entries: TravelCautionEntries = new Map();
    for (const [key, list] of hits) {
      if (list.some(isTravelNg)) continue;
      const cautions: TravelCaution[] = [];
      for (const hit of list) {
        if (travelGapLevel(hit.gap, hit.minutes, travel.cautionMinutes) === 'caution') cautions.push({ kind: 'gap', hit });
        if (back && hit.direction === 'fromSession') cautions.push({ kind: 'return', hit });
      }
      if (cautions.length > 0) entries.set(key, cautions);
    }
    if (entries.size > 0) out.set(t.name, entries);
  }
  return out;
}

/** 「戻り」の注意があるか (自動作成で後回しにする) */
export function hasReturnCaution(cautions: readonly TravelCaution[] | null | undefined): boolean {
  return !!cautions?.some(c => c.kind === 'return');
}

/** 短い表記 (候補・セル): 「移動30分」「亀井町から戻り」 */
export function travelCautionLabels(cautions: readonly TravelCaution[] | null | undefined): string[] {
  if (!cautions || cautions.length === 0) return [];
  const out: string[] = [];
  const gaps = cautions.filter(c => c.kind === 'gap').map(c => c.hit.gap);
  if (gaps.length > 0) out.push(`移動${Math.min(...gaps)}分`);
  for (const c of cautions) {
    if (c.kind !== 'return') continue;
    const label = `${c.hit.place}から戻り`;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

// セッションの短い説明 (メモ + 時刻)
function sessionBrief(s: ExternalSession): string {
  const range = getSessionTimeRange(s);
  const time = range
    ? `${formatHHmm(range.startMin)}〜${range.endMin != null ? formatHHmm(range.endMin) : ''}`
    : (s.label || '');
  return [(s.memo || '').trim(), time].filter(Boolean).join(' ') || '他学年セッション';
}

// 通常授業の短い説明 (「通常授業 高2 数学 18:00〜19:30」、代行なら「(代行)」)
function regularBrief(item: RegularBusyItem): string {
  const range = parseTimeRange(item.time);
  const time = range ? `${formatHHmm(range.startMin)}〜${range.endMin != null ? formatHHmm(range.endMin) : ''}` : item.time;
  return ['通常授業', item.label, time, item.sub ? '(代行)' : ''].filter(Boolean).join(' ');
}

// 相手の授業の短い説明
function hitBrief(hit: TravelHit): string {
  if (hit.regular) return regularBrief(hit.regular);
  return hit.session ? sessionBrief(hit.session) : '';
}

const relation = (hit: TravelHit) => (hit.direction === 'fromSession' ? `のあと ${hit.gap}分` : `の ${hit.gap}分前`);

/** 移動が間に合わない (NG) の理由: 「移動が間に合わない: 高1・高2 Ⅱ期 高校① 16:40〜18:10 (亀井町) のあと 20分 (移動に30分)」 */
export function describeTravelHit(hit: TravelHit): string {
  return `移動が間に合わない: ${hitBrief(hit)} (${hit.place}) ${relation(hit)}${hit.minutes != null ? ` (移動に${hit.minutes}分)` : ''}`;
}

/** 注意の理由 (一覧の行) */
export function describeTravelCaution(c: TravelCaution): string {
  if (c.kind === 'return') {
    return `${c.hit.place}から${BUILDER_TAB_PLACE}に戻る (予備校部): ${hitBrief(c.hit)} ${relation(c.hit)}`;
  }
  return `移動${c.hit.gap}分: ${hitBrief(c.hit)} (${c.hit.place}) ${relation(c.hit)}`;
}

// ─── 注意のある割当の一覧 (⚠ の内訳の「注意」) ─────────────────────

export interface TravelCautionItem {
  tabId: number;
  tabName: string;
  /** 最初のクラスのセルの schedule key (飛び先) */
  key: string;
  dateLabel: string;
  periodLabel: string;
  classLabels: string[];
  subject: string;
  teacher: string;
  /** 短い表記 (「移動30分」「亀井町から戻り」) */
  labels: string[];
  /** 理由 (行に書く) */
  reasons: string[];
}

/**
 * 全タブの、注意のある割当 (違反には数えない)。タブの使う日・使う時限の外は数えない。
 * 合同のように同じ日・時限・講師・科目で複数クラスに入っている割当は 1 件。
 * isNg(講師, NG キー) = その時限が NG (手動・自動) なら注意に出さない (NG の一覧に出る)
 */
export function computeTravelCautionList(
  project: Pick<Project, 'tabs' | 'dates' | 'periods'>,
  cautionsByTeacher: TravelCautionsByTeacher,
  isNg: (teacher: string, ngKey: string) => boolean,
): TravelCautionItem[] {
  const out: TravelCautionItem[] = [];
  if (!cautionsByTeacher || cautionsByTeacher.size === 0) return out;
  for (const tab of project.tabs || []) {
    const cfg = effectiveConfigForTab(project, tab);
    const byAssignment = new Map<string, TravelCautionItem>();
    for (const d of cfg.dates) {
      for (const p of cfg.periods) {
        const ngKey = makeNgKey(d.label, p.label);
        for (const c of cfg.classes) {
          const key = makeKey(d.id, p.id, c.id);
          const entry = tab.schedule?.[key];
          const teacher = entry?.teacher;
          if (!teacher || teacher === '未定') continue;
          const cautions = cautionsByTeacher.get(teacher)?.get(ngKey);
          if (!cautions || cautions.length === 0 || isNg(teacher, ngKey)) continue;
          const subject = entry?.subject || '';
          const groupKey = JSON.stringify([d.id, p.id, teacher, subject]);
          const existing = byAssignment.get(groupKey);
          if (existing) {
            existing.classLabels.push(c.label);
            continue;
          }
          const reasons: string[] = [];
          for (const cc of cautions) {
            const text = describeTravelCaution(cc);
            if (!reasons.includes(text)) reasons.push(text);
          }
          const item: TravelCautionItem = {
            tabId: tab.id,
            tabName: tab.name,
            key,
            dateLabel: d.label,
            periodLabel: p.label,
            classLabels: [c.label],
            subject,
            teacher,
            labels: travelCautionLabels(cautions),
            reasons,
          };
          byAssignment.set(groupKey, item);
          out.push(item);
        }
      }
    }
  }
  return out;
}
