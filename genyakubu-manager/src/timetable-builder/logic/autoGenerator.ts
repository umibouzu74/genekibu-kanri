// 自動生成ロジック（MRV法 + バックトラッキング）
// 純粋関数として抽出。UI依存なし。
//
// v3 スキーマ: config.dates/periods/classes は { id, label } の配列。
// スケジュールキーは ID ベース。ラベルが必要な関数 (NG slot / combined group /
// externalCounts) には label を渡す。
import { makeKey, makeExternalKey, makeNgKey, findCombinedGroup, effectiveConfigForTab } from '../utils/scheduleKey';
import { forEachCountedAssignment } from '../utils/tabUsage';
import { computeAutoNgByTeacher } from '../utils/autoNg';
import { resolveTravelSettings } from '../utils/places';
import { computeTravelCautions, hasReturnCaution } from '../utils/travel';
import { quotasForClass } from '../utils/subjectQuota';
import {
  canTeachSubject,
  isNgSlot,
  isNgClass,
  isTeacherCandidateFor,
  wouldExceedDailyLimit,
  wouldExceedTotalLimit,
  wouldExceedConsecutive,
  resolveTeacherDailyLimit,
  resolveTeacherConsecutive,
} from './constraints/teacherConstraints';
import {
  hasSubjectInSameDayClass,
  hasSubjectInSameDayClassExcept,
  hasTeacherInSamePeriod,
  hasSubjectQuotaRemaining,
} from './constraints/scheduleConstraints';
import {
  DEFAULT_MAX_DAILY_HOURS as CONST_DEFAULT_MAX_DAILY_HOURS,
  DEFAULT_MAX_ITERATIONS as CONST_DEFAULT_MAX_ITERATIONS,
  DEFAULT_NUM_PATTERNS as CONST_DEFAULT_NUM_PATTERNS,
} from '../utils/constants';
import type { CombinedGroup, Entity, Project, Schedule, ScheduleEntry, Teacher } from '../types';
import type { PlanningHints } from '../utils/planningHints';
import { streakLengthWith } from '../utils/planningHints';
import { DEFAULT_ATTENDANCE_GAP_MINUTES, pairShiftTooLongByTime, policyMisfit, regularDaySpans } from '../utils/policyRules';
import type { DaySpan } from '../utils/policyRules';
import { getPeriodTimeRange } from '../utils/timeRange';

/** onProgress で通知する探索の途中経過 (E2f live progress) */
export interface GenerationProgress {
  iterations: number;
  filledCount: number;
  totalSlots: number;
}

/** generateSinglePattern の戻り値 (1 案分) */
export interface GenerationResult {
  solution: Schedule | null;
  bestPartial: Schedule | null;
  filledCount: number;
  totalSlots: number;
  iterations: number;
  hitLimit: boolean;
  stuckSlot: { date: string; period: string; class: string } | null;
}

/** solver が埋める 1 スロット */
interface SolverSlot {
  cIdx: number;
  d: Entity;
  p: Entity;
  c: Entity;
  k: string;
  fixedSubject?: string;
  score?: number;
}

// シード付き疑似乱数生成器 (Mulberry32)
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// シード付きシャッフル（Fisher-Yates）
function seededShuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 科目の試行順: slack (= その科目をまだ置ける残り日数 - 残クォータ) の
// 昇順で試す (E4b の計測に基づく改善、2026-07-03)。
//
// 「同日・同クラスに同じ科目は 1 コマまで」の制約下では、科目 s を置ける
// 上限は「クラス c に空きセルが残っていて、かつ s が未使用の日」の数。
// slack が小さい科目 (= 今後の配置余地が残クォータぎりぎり) を先に消費
// しないと、終盤に「残りコマ数 > 置ける日数」の袋小路へ深部で落ち、
// バックトラックが探索上限を使い切って部分解になる。
// 実測: 168 コマ・不均等クォータ (24 = 5+5+5+5+4) の構成が、単純
// シャッフルでは 200 万 iteration でも部分解 (165/168) 止まりだったのに
// 対し、slack 順は既定の 50 万 iteration 内 (~26 万) で完全解に到達。
// 同点はシャッフル順を保つ (sort は stable) ので、リスタートごとの探索
// 多様性は失われない。1 node あたり O(日数×時限数) のスキャンが乗るため
// iteration 単価は約 2 倍になるが、袋小路の回避で総 iteration が桁で
// 減る方が効く (詳細は logic/solverScaling.test.js と ROADMAP E4b)。
function orderSubjectsBySlack({
  subjects,
  schedule,
  dates,
  periods,
  classId,
  placedCounts,
  quotas,
  rng,
}: {
  subjects: string[];
  schedule: Schedule;
  dates: Entity[];
  periods: Entity[];
  classId: number;
  placedCounts: Record<string, number> | undefined;
  quotas: Record<string, number>;
  rng: () => number;
}): string[] {
  // 日ごとの「使用済み科目」と「空きセル有無」を 1 パスで収集
  const dayInfo: Array<{ used: Set<string>; space: boolean }> = [];
  for (const d of dates) {
    const used = new Set<string>();
    let space = false;
    for (const p of periods) {
      const e = schedule[makeKey(d.id, p.id, classId)];
      if (e?.subject) used.add(e.subject);
      else space = true;
    }
    dayInfo.push({ used, space });
  }
  return seededShuffle(subjects, rng)
    .map(s => {
      const remaining = (quotas[s] ?? 0) - (placedCounts?.[s] || 0);
      let placeable = 0;
      for (const di of dayInfo) {
        if (di.space && !di.used.has(s)) placeable++;
      }
      return { s, slack: placeable - remaining };
    })
    .sort((a, b) => a.slack - b.slack)
    .map(x => x.s);
}

// solver の探索上限のデフォルト。project.maxIterations で上書き可。
const MAX_ITERATIONS = CONST_DEFAULT_MAX_ITERATIONS;

// 講師 1 人あたりの 1 日コマ数上限のデフォルト。
// externalCounts/externalSessions (ツール外: 予備校・高校等) + 他タブの
// 確定割当 (H2 で自動集計) + 当該タブの割当 + 既存セルの合計がこの値を
// 超える講師は候補から外す。project.maxDailyHours で上書き可。
// 注意: 他タブ分は自動集計されるため externalCounts に手入力しないこと
// (二重計上になり、解ける構成でも部分解に劣化する)。
const DEFAULT_MAX_DAILY_HOURS = CONST_DEFAULT_MAX_DAILY_HOURS;

// 講師の名前のうち daily 上限の対象外とするもの (placeholder)。
const DAILY_LIMIT_EXEMPT_TEACHER = '未定';

// 進捗コールバックの間引き間隔 (solve 呼び出し回数)。頻度が高すぎると
// postMessage / setState が溢れるので、この回数ごとに 1 回だけ通知する。
const PROGRESS_INTERVAL = 20000;

// 1 回のリスタートに割り当てる探索回数の下限 (P1)。バックトラック探索の
// 実行時間は heavy-tailed で、探索順の運が悪いと上限まで粘っても解けない
// 一方、別の順序なら数万回で解けることが多い。maxIterations を 1 本の DFS で
// 使い切るより、この間隔でシードを変えて仕切り直す方が完全解率・速度とも良い
// (実測: デフォルトデータの 50 万回一本勝負は 3 案中 2 案が部分解、
//  シード次第では 5 万回程度で完全解が出ていた)。
const RESTART_INTERVAL = 60000;

// maxIterations をおよそ何本の run に分割するか。リスタート間隔を
// max(RESTART_INTERVAL, maxIterations / RESTART_FRACTION) にすることで、
// ユーザが設定 UI で「探索回数の上限」を引き上げたとき 1 本の DFS の深さも
// 比例して伸びる (固定間隔だと上限を上げてもリスタート回数が増えるだけで
// 深さが変わらず、設定の意味が変質してしまう)。
const RESTART_FRACTION = 8;

// 他タブ (他学年) の確定割当を集計する (H2)。
// - busy: 同日・同時限に他タブで授業を持つ講師 (物理的に兼務不可)
// - daily: 講師の日次コマ数 (1 日上限の基準に合算する)
// dates / periods の ID は project 共通プールなのでタブをまたいでそのまま
// 比較できる。「数える / 数えない」の規則 (stale セル除外・合同 dedupe) は
// forEachCountedAssignment (utils/tabUsage.js, F2j) に一元化されており、
// 分析側の computeGlobalUsage と共通。
// なお externalCounts / externalSessions は「このツールの外」(予備校・高校
// 等) の負荷で、ここで数える他タブ分とは別枠。
function collectOtherTabsUsage(
  project: Project,
  activeTabId: number,
  combinedGroups: CombinedGroup[],
  exemptName: string,
): { busy: Set<string>; daily: Record<string, number> } {
  const busy = new Set<string>();   // `${dateId}|${periodId}|${teacher}`
  const daily: Record<string, number> = {};         // makeExternalKey(dateLabel, teacher) → count
  (project.tabs || []).forEach(tab => {
    if (tab.id === activeTabId) return;
    forEachCountedAssignment(project, tab, combinedGroups, exemptName,
      ({ entry, parsed, dateEnt, isCombinedDuplicate }) => {
        busy.add(`${parsed.dateId}|${parsed.periodId}|${entry.teacher}`);
        if (isCombinedDuplicate) return;
        const dayKey = makeExternalKey(dateEnt.label, entry.teacher);
        daily[dayKey] = (daily[dayKey] || 0) + 1;
      });
  });
  return { busy, daily };
}

// 単一パターンを生成する (シード指定可能)。onProgress は探索の途中経過を
// 間引いて通知する (E2f live progress)。省略可。
export function generateSinglePattern({
  project,
  activeTabId,
  seed = 0,
  onProgress,
  restartInterval = null,
  planning = null,
}: {
  project: Project;
  activeTabId: number;
  seed?: number;
  onProgress?: (p: GenerationProgress) => void;
  restartInterval?: number | null;
  /**
   * 組み方の手がかり (B1・B2・B3、utils/planningHints.buildPlanningHints)。
   * 普段の担当を先に・控えめを後に試し、使わない講師は候補にしない。連続出勤日数の
   * 上限はハード制約。通常授業との講師の重なり (regularBusy) は自動NG に合流する。
   * worker は hostData を持たないので呼び出し側が解いて渡す
   */
  planning?: PlanningHints | null;
}): GenerationResult {
  const activeTab = project.tabs.find(t => t.id === activeTabId) || project.tabs[0];
  const currentSchedule = activeTab.schedule;
  // v4(Y)+E-3: dates も periods も『このタブが使う分』に絞る (useProject の
  // currentConfig と同じ)。periods をプール全体にすると、タブが使わない時限
  // まで未充填スロット化され、科目クォータは可視セル数前提なので完全解が
  // 構造的に不可能になる (上限まで探索して部分解 + 不可視セルへのゴミ書込)。
  const currentConfig = effectiveConfigForTab(project, activeTab);
  const commonSubjects = Object.keys(currentConfig.subjectCounts);
  // §N: 科目クォータはクラス別上書きがあり得るので、クラスごとに解決した
  // マップを classes 配列と同じ index (cIdx) で引けるよう pre-compute する。
  const quotasByCIdx = currentConfig.classes.map(c => quotasForClass(currentConfig, c.id));
  const combinedGroups = project.combinedGroups || [];
  const maxDailyHours = project.maxDailyHours ?? DEFAULT_MAX_DAILY_HOURS;
  const maxIterations = project.maxIterations ?? MAX_ITERATIONS;
  // リスタート間隔: 明示指定 (テスト用) が無ければ maxIterations に比例。
  const runInterval = restartInterval ?? Math.max(RESTART_INTERVAL, Math.ceil(maxIterations / RESTART_FRACTION));
  // 連続コマ数上限 (E2c)。0 = 制限なし。
  const maxConsecutive = project.maxConsecutivePeriods ?? 0;

  // 自動NG (他学年セッションと時限の時間重複から派生) を pre-compute。
  // solver の NG 判定でも手動NGと同等に扱う。通常授業との講師の重なり
  // (planning.regularBusy。メイン側で解いたもの) もここで合流する。
  const travel = resolveTravelSettings(project);
  const autoNgByTeacher = computeAutoNgByTeacher(
    project.teachers,
    project.externalSessions || [],
    currentConfig.periods,
    planning?.regularBusy,
    travel,
  );
  // 予備校部の講師が場所の違う授業 (亀井町。他学年セッション・通常授業) のあとに本校のコマへ
  // 戻る組み方は、できるだけ避ける (NG ではないので試す順を後ろへ回すだけ。utils/travel)
  const returnCautions = computeTravelCautions(
    project.teachers,
    project.externalSessions || [],
    currentConfig.periods,
    travel,
    planning?.returnTeachers ? new Set(planning.returnTeachers) : null,
    planning?.regularBusy,
  );
  const avoidReturn = (name: string, ngKey: string) => hasReturnCaution(returnCautions.get(name)?.get(ngKey));

  // H2: 他タブの確定割当 (同時限 busy + 日次コマ数)
  const otherTabs = collectOtherTabsUsage(project, activeTab.id, combinedGroups, DAILY_LIMIT_EXEMPT_TEACHER);

  // E2c 連続コマ判定用 (F5t/F5y)。判定はプール全時限の並びで行う
  // (タブの使う時限だけだと歯抜け [1限,3限] が隣接扱いになり、実際は休憩を
  // 挟むのに連続と誤判定する)。自タブの占有は使う時限のセルのみ
  // (非表示時限の温存セルは実勢ではない)、他タブの確定割当は busy から見る。
  const poolPeriods = project.periods || [];
  const activePeriodIdSet = new Set(currentConfig.periods.map(p => p.id));

  const slots: SolverSlot[] = [];
  const currentCounts: Record<number, Record<string, number>> = {};
  currentConfig.classes.forEach((c, cIdx) => {
    currentCounts[cIdx] = {};
    commonSubjects.forEach(s => currentCounts[cIdx][s] = 0);
  });

  // 既存の科目カウントを集計
  currentConfig.dates.forEach((d) => {
    currentConfig.periods.forEach((p) => {
      currentConfig.classes.forEach((c, cIdx) => {
        const k = makeKey(d.id, p.id, c.id);
        const e = currentSchedule[k];
        if (e?.subject) {
          if (currentCounts[cIdx]) currentCounts[cIdx][e.subject] = (currentCounts[cIdx][e.subject] || 0) + 1;
        }
      });
    });
  });

  // 講師の日別コマ数を pre-seed:
  //   1. project.externalCounts / externalSessions (ツール外: 予備校・高校等)
  //   2. 他タブ (他学年) の確定割当 (otherTabs.daily、H2 で自動集計)
  //   3. 既存スケジュールの確定割当 (合同グループ重複は 1 カウント、未定は除外)
  // ここで作った initialDaily を solve に渡し、上限チェックの基準とする。
  // 1 と 2 は別枠 — 他タブ分を externalCounts に手入力すると二重計上になる。
  const initialDaily: Record<string, number> = {};
  // 詳細セッション (externalSessions) が登録されていれば件数として優先採用、
  // 無ければ legacy externalCounts。分析側 computeGlobalUsage と同じ規則に
  // 揃える (M5: 従来は externalCounts しか見ておらず、セッション詳細だけ
  // 登録する運用だと日次上限がすり抜けて生成直後に違反表示になっていた)。
  const externalCounts = project.externalCounts || {};
  const sessionCounts: Record<string, number> = {};
  (project.externalSessions || []).forEach(s => {
    if (!s?.date || !s?.teacherName) return;
    const k = makeExternalKey(s.date, s.teacherName);
    sessionCounts[k] = (sessionCounts[k] || 0) + 1;
  });
  new Set([...Object.keys(externalCounts), ...Object.keys(sessionCounts)]).forEach(k => {
    const v = sessionCounts[k] !== undefined ? sessionCounts[k] : (externalCounts[k] || 0);
    if (v > 0) initialDaily[k] = v;
  });
  // H2: 他タブ (他学年) の確定割当も日次上限の基準に合算する
  Object.keys(otherTabs.daily).forEach(k => {
    initialDaily[k] = (initialDaily[k] || 0) + otherTabs.daily[k];
  });

  const seenCombinedDay = new Set<string>();
  currentConfig.dates.forEach((d) => {
    currentConfig.periods.forEach((p) => {
      currentConfig.classes.forEach((c) => {
        const k = makeKey(d.id, p.id, c.id);
        const entry = currentSchedule[k];
        if (!entry?.teacher || entry.teacher === DAILY_LIMIT_EXEMPT_TEACHER) return;

        const group = findCombinedGroup(combinedGroups, entry.subject, c.label, d.label);
        if (group) {
          const tk = `${d.id}-${p.id}-${group.id}-${entry.teacher}`;
          if (seenCombinedDay.has(tk)) return;
          seenCombinedDay.add(tk);
        }

        const dayKey = makeExternalKey(d.label, entry.teacher);
        initialDaily[dayKey] = (initialDaily[dayKey] || 0) + 1;
      });
    });
  });

  // L3b: 講師別の通算コマ数 (全タブ + 外部コマ) を pre-seed する。
  // initialDaily キーの分解は date label に "-" を含むと壊れる (K2h) ため、
  // teachers × 日付プールで正引きして合算する。通算上限を持つ講師が
  // 居なければ空のまま (チェックも走らない)。
  const initialTotal: Record<string, number> = {};
  const hasTotalLimits = project.teachers.some(
    t => typeof t.maxTotalHours === 'number' && Number.isFinite(t.maxTotalHours) && t.maxTotalHours > 0);
  if (hasTotalLimits) {
    project.teachers.forEach(t => {
      let sum = 0;
      (project.dates || []).forEach(d => {
        sum += initialDaily[makeExternalKey(d.label, t.name)] || 0;
      });
      if (sum > 0) initialTotal[t.name] = sum;
    });
  }

  // B2: 連続出勤日数の上限。ルールごとに 講師 → 暦日の通し番号 → 入っているコマ数。
  // 既存の割当 (全タブ) で埋めてから、solver の割当・バックトラックで増減する
  const streakRules = (planning?.streaks || [])
    .filter(r => !r.tabIds || r.tabIds.includes(activeTab.id))
    .map(r => ({
      maxDays: r.maxDays,
      teachers: new Set(r.teachers),
      tabIds: r.tabIds ? new Set(r.tabIds) : null,
      periodIds: new Set(r.periodIds),
      dayOf: new Map(r.dayIndexByDateId),
    }));
  const seedStreaks = () => streakRules.map(r => {
    const byTeacher = new Map<string, Map<number, number>>();
    for (const tab of project.tabs || []) {
      if (r.tabIds && !r.tabIds.has(tab.id)) continue;
      const cfg = tab.id === activeTab.id ? currentConfig : effectiveConfigForTab(project, tab);
      const dIds = new Set(cfg.dates.map(x => x.id));
      const pIds = new Set(cfg.periods.map(x => x.id));
      for (const [key, e] of Object.entries(tab.schedule || {})) {
        if (!e?.teacher || !r.teachers.has(e.teacher)) continue;
        const m = key.match(/^d(\d+)-p(\d+)-c\d+$/);
        if (!m) continue;
        const dId = Number(m[1]);
        const pId = Number(m[2]);
        if (!dIds.has(dId) || !pIds.has(pId) || !r.periodIds.has(pId)) continue;
        const day = r.dayOf.get(dId);
        if (day == null) continue;
        if (!byTeacher.has(e.teacher)) byTeacher.set(e.teacher, new Map());
        const bd = byTeacher.get(e.teacher)!;
        bd.set(day, (bd.get(day) || 0) + 1);
      }
    }
    return byTeacher;
  });
  // 方針のチェック (utils/policyRules)。ルールごとに「講師|日付 id → 時限 id → コマ数」を
  // 既存の割当 (全タブ) で埋め、solver の割当・バックトラックで増減する。入れると方針に
  // 外れる講師は後回し (avoid) / 候補にしない (block)
  const activePeriodIds = new Set(currentConfig.periods.map(x => x.id));
  const policyRules = (planning?.policies || [])
    .filter(r => !r.tabIds || r.tabIds.includes(activeTab.id))
    .map(r => ({
      hint: r,
      teachers: new Set(r.teachers),
      tabIds: r.tabIds ? new Set(r.tabIds) : null,
      windowSet: new Set(r.windowPeriodIds),
      order: r.windowPeriodIds.filter(id => activePeriodIds.has(id)),
    }))
    .filter(r => r.order.length > 0);
  const seedPolicyDays = () => policyRules.map(r => {
    const byTeacherDay = new Map<string, Map<number, number>>();
    for (const tab of project.tabs || []) {
      if (r.tabIds && !r.tabIds.has(tab.id)) continue;
      const cfg = tab.id === activeTab.id ? currentConfig : effectiveConfigForTab(project, tab);
      const dIds = new Set(cfg.dates.map(x => x.id));
      const pIds = new Set(cfg.periods.map(x => x.id));
      const seen = new Set<string>();
      for (const [key, e] of Object.entries(tab.schedule || {})) {
        if (!e?.teacher || !r.teachers.has(e.teacher)) continue;
        const m = key.match(/^d(\d+)-p(\d+)-c\d+$/);
        if (!m) continue;
        const dId = Number(m[1]);
        const pId = Number(m[2]);
        if (!dIds.has(dId) || !pIds.has(pId) || !r.windowSet.has(pId)) continue;
        // 合同 (同じ講師・同じ時限の別クラス) は 1 コマ
        const once = `${tab.id}|${e.teacher}|${dId}|${pId}`;
        if (seen.has(once)) continue;
        seen.add(once);
        const tk = `${e.teacher}|${dId}`;
        if (!byTeacherDay.has(tk)) byTeacherDay.set(tk, new Map());
        const bp = byTeacherDay.get(tk)!;
        bp.set(pId, (bp.get(pId) || 0) + 1);
      }
    }
    return byTeacherDay;
  });
  // 「2コマ連続」は時刻で、本体の授業 (通常授業・代行・追加授業) も合わせて 1 回の出勤ごとに
  // 数える (画面の方針のチェックと同じ。時刻の読めない時限があれば時限の並びで)
  const poolPeriodRange = new Map(poolPeriods.map(p => [p.id, getPeriodTimeRange(p)]));
  const dateLabelById = new Map((project.dates || []).map(d => [d.id, d.label]));
  const regularSpanCache = new Map<string, DaySpan[]>();
  const regularSpansOf = (tName: string, dId: number): DaySpan[] => {
    const k = `${tName}|${dId}`;
    let spans = regularSpanCache.get(k);
    if (!spans) {
      spans = regularDaySpans(planning?.regularBusy, tName, dateLabelById.get(dId) || '');
      regularSpanCache.set(k, spans);
    }
    return spans;
  };
  // 入れると方針に外れるか: 'block' (候補にしない) / 'avoid' (後回し) / null
  const policyVerdict = (state: Array<Map<string, Map<number, number>>>, tName: string, dId: number, pId: number): 'block' | 'avoid' | null => {
    let verdict: 'block' | 'avoid' | null = null;
    for (let ri = 0; ri < policyRules.length; ri++) {
      const r = policyRules[ri];
      if (!r.teachers.has(tName) || !r.windowSet.has(pId)) continue;
      const bp = state[ri].get(`${tName}|${dId}`);
      const has = { has: (id: number) => (bp?.get(id) || 0) > 0 };
      let misfit: boolean | null = null;
      if (r.hint.kind === 'pairShift' && !r.hint.threePlus.includes(tName)) {
        const assigned = bp ? [...bp].filter(([, n]) => n > 0).map(([id]) => id) : [];
        misfit = pairShiftTooLongByTime(
          pId,
          assigned,
          id => poolPeriodRange.get(id) ?? null,
          regularSpansOf(tName, dId),
          r.hint.gapMinutes ?? DEFAULT_ATTENDANCE_GAP_MINUTES,
        );
      }
      if (!(misfit ?? policyMisfit(r.hint, tName, pId, r.order, has))) continue;
      if (r.hint.mode === 'block') return 'block';
      verdict = 'avoid';
    }
    return verdict;
  };
  // 使い方 (B3) と普段の担当 (B1)
  const usageOf = (name: string) => planning?.usage?.[name] || 'normal';
  // 本体の講師メモの「多めに入れてよい」: 優先クラスの講師と同じく先に試す
  const generousNames = new Set(planning?.generous || []);
  const usualFor = (classId: number, subject: string) => planning?.usual?.[`${classId}:${subject}`] || [];

  // 未充填スロットを構築
  // slot には d/p/c の entity ({id, label}) と cIdx (tempCnt index) を保持。
  // F5w: 空 + ロック済みセルは「この枠は空けておく」の意思表示なので生成
  // 対象にしない (UI は locked への変更を全経路で拒否しており、solver だけが
  // 書き込めるのは lock の意味論と矛盾していた)。totalSlots にも数えない。
  // 「科目だけ事前指定 + ロック」(fixedSubject) は従来どおり講師を埋める。
  currentConfig.dates.forEach((d) => currentConfig.periods.forEach((p) => currentConfig.classes.forEach((c, cIdx) => {
    const k = makeKey(d.id, p.id, c.id);
    const entry = currentSchedule[k];
    if (entry?.locked && !entry.subject) return;
    if (!entry || !entry.subject || !entry.teacher) {
      slots.push({ cIdx, d, p, c, k, fixedSubject: entry?.subject });
    }
  })));

  const totalSlots = slots.length;

  // MRV: 候補者が少ないコマから優先（シード付きランダムでタイブレーク）
  slots.forEach(slot => {
    let validCandidates = 0;
    const subjectsToCheck = slot.fixedSubject ? [slot.fixedSubject] : commonSubjects;
    subjectsToCheck.forEach(subj => {
      project.teachers.forEach(t => {
        const autoEntries = autoNgByTeacher.get(t.name);
        if (canTeachSubject(t, subj) && !isNgSlot(t, slot.d.label, slot.p.label, autoEntries) && !isNgClass(t, slot.c.label)) {
          validCandidates++;
        }
      });
    });
    slot.score = validCandidates;
  });

  // ここから下はリスタート 1 回分の探索 (P1)。
  // - スロット順の MRV タイブレークと科目/講師のシャッフルはリスタート
  //   ごとの rng で引き直す (= 毎回別の探索順を試す)
  // - solution / bestPartial / 詰まり位置はリスタート横断で集約する
  const seedGen = mulberry32(seed);
  let solution: Schedule | null = null;
  let bestPartial: Schedule | null = null;
  let bestFilledCount = -1;
  let bestStuckSlot: SolverSlot | null = null; // bestFilledCount を出した run の詰まりスロット
  let totalIter = 0;

  const runOnce = (budget: number) => {
    const rng = mulberry32(Math.floor(seedGen() * 0x7fffffff));
    const runSlots = slots
      .map(s => ({ ...s, tieBreaker: rng() }))
      .sort((a, b) => (a.score === b.score ? a.tieBreaker - b.tieBreaker : a.score - b.score));

    let runSolution: Schedule | null = null;
    let runBestPartial: Schedule | null = null;
    let runBestFilled = -1;
    const iter = { c: 0 };
    // run ごとに既存の割当から数え直す (解が見つかった run は途中で抜けるので)
    const streakState = seedStreaks();
    const policyState = seedPolicyDays();

    const solve = (
      idx: number,
      tempSch: Schedule,
      tempCnt: Record<number, Record<string, number>>,
      tempDaily: Record<string, number>,
      tempTotal: Record<string, number>,
    ) => {
      if (iter.c++ > budget || runSolution !== null) return;

      // 部分解の更新（現在の充填度が最高なら保存）
      if (idx > runBestFilled) {
        runBestFilled = idx;
        runBestPartial = JSON.parse(JSON.stringify(tempSch));
      }

      // 探索の途中経過を間引いて通知 (E2f)。リスタート横断の累計を出す。
      if (onProgress && iter.c % PROGRESS_INTERVAL === 0) {
        onProgress({
          iterations: totalIter + iter.c,
          filledCount: Math.max(bestFilledCount, runBestFilled),
          totalSlots,
        });
      }

      if (idx >= runSlots.length) {
        runSolution = JSON.parse(JSON.stringify(tempSch));
        return;
      }

      const { cIdx, d, p, c, k, fixedSubject } = runSlots[idx];

      // 合同グループの伝播により既に充填されている場合はスキップ
      if (tempSch[k]?.subject && tempSch[k]?.teacher) {
        solve(idx + 1, tempSch, tempCnt, tempDaily, tempTotal);
        return;
      }

      const subjectsToTry = fixedSubject
        ? [fixedSubject]
        : orderSubjectsBySlack({
            subjects: commonSubjects,
            schedule: tempSch,
            dates: currentConfig.dates,
            periods: currentConfig.periods,
            classId: c.id,
            placedCounts: tempCnt[cIdx],
            quotas: quotasByCIdx[cIdx],
            rng,
          });

      for (const s of subjectsToTry) {
        if (!fixedSubject && !hasSubjectQuotaRemaining(tempCnt, cIdx, s, quotasByCIdx[cIdx])) continue;
        // 同日・同クラスに同じ科目があるかチェック
        if (!fixedSubject && hasSubjectInSameDayClass(tempSch, currentConfig.periods, d.id, c.id, s)) continue;

        // 合同グループチェック (label ベース)
        const group = findCombinedGroup(combinedGroups, s, c.label, d.label);
        const secondarySlots: Array<{
          cIdx: number;
          key: string;
          className: string;
          hadSubject: boolean;
          original: ScheduleEntry | null;
        }> = [];
        let canUseCombined = true;
        // 合同の別クラスに既に入っている講師 (居れば primary も必ず同じ講師)。
        // これを見ないと「合同授業なのに 2 講師に分裂」した案が生成される (M7)。
        let groupTeacher: string | null = null;

        if (group) {
          for (const otherClassLabel of group.classes) {
            if (otherClassLabel === c.label) continue;
            const otherCIdx = currentConfig.classes.findIndex(cc => cc.label === otherClassLabel);
            if (otherCIdx < 0) continue;
            const otherClassEntity = currentConfig.classes[otherCIdx];
            const otherKey = makeKey(d.id, p.id, otherClassEntity.id);
            const otherEntry = tempSch[otherKey];

            // ロックされていて別の科目が入っている場合は不可
            if (otherEntry?.locked && otherEntry.subject !== s) {
              canUseCombined = false;
              break;
            }
            // 別の科目が既に入っている場合は不可
            if (otherEntry?.subject && otherEntry.subject !== s) {
              canUseCombined = false;
              break;
            }
            // 同じ科目で講師が確定済みのセル: primary もその講師に固定する。
            // 既に別々の講師が入っている (壊れた既存データ) 場合は合同不可。
            if (otherEntry?.subject === s && otherEntry?.teacher && otherEntry.teacher !== DAILY_LIMIT_EXEMPT_TEACHER) {
              if (groupTeacher && groupTeacher !== otherEntry.teacher) {
                canUseCombined = false;
                break;
              }
              groupTeacher = otherEntry.teacher;
            }
            // 科目枠が残っていない場合は不可
            if (!otherEntry?.subject && !hasSubjectQuotaRemaining(tempCnt, otherCIdx, s, quotasByCIdx[otherCIdx])) {
              canUseCombined = false;
              break;
            }
            // 同日・同クラスに同じ科目が既にある場合は不可 (今コマは除外)
            if (!otherEntry?.subject && hasSubjectInSameDayClassExcept(tempSch, currentConfig.periods, d.id, otherClassEntity.id, s, p.id)) {
              canUseCombined = false;
              break;
            }

            // 未充填のセカンダリスロットを収集（元の状態を保存）
            if (!otherEntry?.subject || !otherEntry?.teacher) {
              const hadSubject = !!otherEntry?.subject;
              secondarySlots.push({
                cIdx: otherCIdx,
                key: otherKey,
                className: otherClassLabel,
                hadSubject,
                original: otherEntry ? { ...otherEntry } : null,
              });
            }
          }

          if (!canUseCombined) continue;
        }

        // 有効な講師を検索 (subject 担当・NG slot/class・合同セカンダリ NG class)
        const secondaryClassNames = group ? secondarySlots.map(ss => ss.className) : [];
        const validT = project.teachers.filter(t =>
          // B3: 使わない講師は候補にしない (NG とは別物。日時によらない講師の扱い)
          usageOf(t.name) !== 'never' &&
          isTeacherCandidateFor({
            teacher: t,
            subject: s,
            date: d.label,
            period: p.label,
            className: c.label,
            secondaryClassNames,
            autoNgEntries: autoNgByTeacher.get(t.name),
          })
        );

        // 試す順: 普段の担当 (B1、クラス × 科目) → 優先クラス・多めに入れてよい (講師メモ)
        // → 標準 → 控えめ (B3)
        // → 亀井町から戻り (予備校部、utils/travel) → 未定。控えめは「ほかで埋まらない
        // ときだけ」なので最後に回す (試す順を変えるだけで、解けるかどうかは変えない =
        // ROADMAP L3c の範囲)。戻りも同じく NG ではないので、普段の担当でも後ろへ回すだけ
        const usual = usualFor(c.id, s);
        const ngKey = makeNgKey(d.label, p.label);
        const usualGroup: Teacher[] = [];
        const priorityGroup: Teacher[] = [];
        const neutralGroup: Teacher[] = [];
        const reserveGroup: Teacher[] = [];
        const policyGroup: Teacher[] = [];
        const returnGroup: Teacher[] = [];
        const placeholderGroup: Teacher[] = [];
        validT.forEach(t => {
          const policy = t.name === DAILY_LIMIT_EXEMPT_TEACHER ? null : policyVerdict(policyState, t.name, d.id, p.id);
          if (policy === 'block') return;
          if (t.name === DAILY_LIMIT_EXEMPT_TEACHER) placeholderGroup.push(t);
          else if (avoidReturn(t.name, ngKey)) returnGroup.push(t);
          else if (policy === 'avoid') policyGroup.push(t);
          else if (usual.includes(t.name)) usualGroup.push(t);
          else if (usageOf(t.name) === 'reserve') reserveGroup.push(t);
          else if (t.priorityClasses?.includes(c.label) || generousNames.has(t.name)) priorityGroup.push(t);
          else neutralGroup.push(t);
        });
        usualGroup.sort((a, b) => usual.indexOf(a.name) - usual.indexOf(b.name));

        // 講師の試行順は priority 群 → neutral 群のシャッフルのまま。
        // K5e (日次負荷の軽い順 = load balancing) は 2026-07-03 に実測の上で
        // 不採用: 探索の成否にほぼ影響せず (iteration 数が完全一致)、
        // 並べ替えコストだけ iteration 単価 +30% になった。詳細は
        // ROADMAP K5e の記録を参照
        let shuffledT = [
          ...usualGroup,
          ...seededShuffle(priorityGroup, rng),
          ...seededShuffle(neutralGroup, rng),
          ...seededShuffle(reserveGroup, rng),
          // 方針 (早い時限から・2コマ連続) に外れる講師は後回し
          ...seededShuffle(policyGroup, rng),
          ...seededShuffle(returnGroup, rng),
          ...placeholderGroup,
        ];
        // 合同の別クラスに講師が確定済みなら、その講師以外は候補にしない
        if (groupTeacher) {
          shuffledT = shuffledT.filter(t => t.name === groupTeacher);
        }

        // 合同グループのクラス ID リスト (hasTeacherInSamePeriod の除外用)
        const combinedClassIds = group
          ? group.classes
              .map(gcLabel => currentConfig.classes.find(cc => cc.label === gcLabel)?.id)
              .filter(id => id != null)
          : [];

        for (const tObj of shuffledT) {
          const tName = tObj.name;
          const dayKey = makeExternalKey(d.label, tName);
          const isRealTeacher = tName !== DAILY_LIMIT_EXEMPT_TEACHER;
          // この合同スロットは既存 secondary セル由来で initialDaily に
          // カウント済み (合同は 1 コマ扱い) なので、日次は二重計上しない
          const groupAlreadyCounted = groupTeacher != null && groupTeacher === tName;
          const countsTowardDaily = isRealTeacher && !groupAlreadyCounted;

          // 同日同時限の他クラスに同じ講師がいるかチェック (合同グループ内は
          // 除外)。"未定" は placeholder なので同時限に複数クラス置けてよい
          // (M6: 分析側も未定を conflict 対象外にしている)。
          if (isRealTeacher && hasTeacherInSamePeriod(tempSch, currentConfig.classes, d.id, p.id, c.id, tName, combinedClassIds)) continue;

          // H2: 他タブ (他学年) の同日同時限に既に入っている講師は物理的に
          // 兼務できないので除外 ("未定" は placeholder なので対象外)
          if (isRealTeacher && otherTabs.busy.has(`${d.id}|${p.id}|${tName}`)) continue;

          // 1日あたりのコマ数上限チェック (externalCounts + 既存割当 + 今回のスロット)
          // 合同グループでも 1 コマとしてカウント (下の increment と整合)。
          // カウント済みの合同スロット (groupAlreadyCounted) は +1 しないので
          // 上限チェックも掛けない。
          // L3a: 講師個別の上限があれば全体値より優先する。
          if (countsTowardDaily && wouldExceedDailyLimit({
            teacherName: tName, date: d.label, tempDaily,
            maxDailyHours: resolveTeacherDailyLimit(tObj, maxDailyHours),
            exemptName: DAILY_LIMIT_EXEMPT_TEACHER,
          })) continue;

          // L3b: 通算 (全タブ + 外部コマ) 上限チェック。上限未設定の講師は
          // 常に false ですぐ抜ける。
          if (countsTowardDaily && wouldExceedTotalLimit({
            teacher: tObj, tempTotal, exemptName: DAILY_LIMIT_EXEMPT_TEACHER,
          })) continue;

          // 連続コマ数上限チェック (E2c)。"未定" は対象外。
          // F5y: プール全時限の並びで判定 (歯抜けタブの誤隣接を防ぐ)。
          // F5t: 他タブ (他学年) の確定割当も連続ランに含める (busy /
          // 日次上限は他タブを合算するのに連続だけ見ないと学年横断で
          // 上限超えの連続が生成される)。
          if (isRealTeacher && wouldExceedConsecutive({
            periodsOrder: poolPeriods,
            periodId: p.id,
            isOccupied: (pid) =>
              (activePeriodIdSet.has(pid) && currentConfig.classes.some(
                cc => tempSch[makeKey(d.id, pid, cc.id)]?.teacher === tName,
              ))
              || otherTabs.busy.has(`${d.id}|${pid}|${tName}`),
            // N3a: 講師個別の連続上限があれば優先 (L3a/L3b と同じ規則)
            maxConsecutive: resolveTeacherConsecutive(tObj, maxConsecutive),
          })) continue;

          // B2: 連続出勤日数の上限。その日にまだ入っていなければ、入れたときの
          // 連続が上限を超えないか
          const streakHits: Array<{ bd: Map<number, number>; day: number }> = [];
          let streakBlocked = false;
          if (isRealTeacher) {
            for (let ri = 0; ri < streakRules.length; ri++) {
              const r = streakRules[ri];
              if (!r.teachers.has(tName) || !r.periodIds.has(p.id)) continue;
              const day = r.dayOf.get(d.id);
              if (day == null) continue;
              const st = streakState[ri];
              if (!st.has(tName)) st.set(tName, new Map());
              const bd = st.get(tName)!;
              if (!bd.get(day) && streakLengthWith(new Set([...bd.entries()].filter(([, n]) => n > 0).map(([k]) => k)), day) > r.maxDays) {
                streakBlocked = true;
                break;
              }
              streakHits.push({ bd, day });
            }
          }
          if (streakBlocked) continue;

          // プライマリスロットを割り当て (locked フラグは既存の値を保持する。
          // 「科目だけ事前指定 + ロック」のセルを solver が埋める際に lock が
          // 落ちないようにする)
          const primaryLocked = tempSch[k]?.locked;
          tempSch[k] = { subject: s, teacher: tName, ...(primaryLocked ? { locked: true } : {}) };
          if (!fixedSubject) tempCnt[cIdx][s]++;
          if (countsTowardDaily) {
            if (!tempDaily[dayKey]) tempDaily[dayKey] = 0;
            tempDaily[dayKey]++; // 合同でも1コマとしてカウント
            tempTotal[tName] = (tempTotal[tName] || 0) + 1; // L3b: 通算も同枠で増減
          }

          // セカンダリスロットを割り当て（locked 保持、既存科目は二重カウントしない）
          secondarySlots.forEach(ss => {
            const locked = tempSch[ss.key]?.locked;
            tempSch[ss.key] = { subject: s, teacher: tName, ...(locked ? { locked: true } : {}) };
            if (!ss.hadSubject && tempCnt[ss.cIdx]) {
              tempCnt[ss.cIdx][s] = (tempCnt[ss.cIdx][s] || 0) + 1;
            }
          });

          for (const h of streakHits) h.bd.set(h.day, (h.bd.get(h.day) || 0) + 1);
          // 方針のチェックの状態 (合同は 1 コマ = プライマリだけ数える)
          const policyHits: Array<Map<number, number>> = [];
          if (isRealTeacher) {
            for (let ri = 0; ri < policyRules.length; ri++) {
              const r = policyRules[ri];
              if (!r.teachers.has(tName) || !r.windowSet.has(p.id)) continue;
              const tk = `${tName}|${d.id}`;
              if (!policyState[ri].has(tk)) policyState[ri].set(tk, new Map());
              const bp = policyState[ri].get(tk)!;
              bp.set(p.id, (bp.get(p.id) || 0) + 1);
              policyHits.push(bp);
            }
          }
          solve(idx + 1, tempSch, tempCnt, tempDaily, tempTotal);
          if (runSolution !== null) return;
          for (const h of streakHits) h.bd.set(h.day, (h.bd.get(h.day) || 1) - 1);
          for (const bp of policyHits) bp.set(p.id, (bp.get(p.id) || 1) - 1);

          // バックトラック: プライマリスロット (locked 保持)。
          // 「空 + locked」は F5w で slot 化されなくなったため、locked が
          // 立つのは fixedSubject (科目固定) のケースのみ。
          if (fixedSubject) {
            tempSch[k] = { subject: fixedSubject, teacher: "", ...(primaryLocked ? { locked: true } : {}) };
          } else {
            delete tempSch[k];
            tempCnt[cIdx][s]--;
          }
          if (countsTowardDaily) {
            tempDaily[dayKey]--;
            tempTotal[tName]--;
          }

          // バックトラック: セカンダリスロット（元の状態に復元）
          secondarySlots.forEach(ss => {
            if (ss.original) {
              tempSch[ss.key] = { ...ss.original };
            } else {
              delete tempSch[ss.key];
            }
            if (!ss.hadSubject && tempCnt[ss.cIdx]) {
              tempCnt[ss.cIdx][s]--;
            }
          });
        }
      }
    };

    solve(0, JSON.parse(JSON.stringify(currentSchedule)), JSON.parse(JSON.stringify(currentCounts)), { ...initialDaily }, { ...initialTotal });

    // この run で最初に埋められなかったコマ (= 詰まり位置)。runBestFilled は
    // 到達した最大 idx なので runSlots[runBestFilled] が次に埋めるべきコマ。
    // 範囲外 (= 全埋まり) は null。
    const stuck = runSolution === null && runBestFilled >= 0 && runBestFilled < runSlots.length
      ? runSlots[runBestFilled]
      : null;
    return {
      runSolution,
      runBestPartial,
      runBestFilled,
      iterUsed: iter.c,
      hitBudget: iter.c > budget,
      stuck,
    };
  };

  while (solution === null && totalIter < maxIterations) {
    const budget = Math.min(runInterval, maxIterations - totalIter);
    const r = runOnce(budget);
    totalIter += r.iterUsed;
    if (r.runBestFilled > bestFilledCount) {
      bestFilledCount = r.runBestFilled;
      bestPartial = r.runBestPartial;
      bestStuckSlot = r.stuck;
    }
    if (r.runSolution) {
      solution = r.runSolution;
      break;
    }
    // budget 内で探索空間を使い切った (= 順序を変えても結果は同じ) 場合は
    // リスタートしても無駄なので打ち切る (解なし問題での空回り防止)
    if (!r.hitBudget) break;
  }

  const stuckSlot = solution === null && bestStuckSlot
    ? { date: bestStuckSlot.d.label, period: bestStuckSlot.p.label, class: bestStuckSlot.c.label }
    : null;

  return {
    solution,
    bestPartial,
    filledCount: bestFilledCount,
    totalSlots,
    // E2f: 生成の手応えを UI に出すための統計 (リスタート横断の累計)
    iterations: totalIter,
    hitLimit: solution === null && totalIter > maxIterations,
    stuckSlot,
  };
}

/**
 * 複数パターンを生成する（後方互換のためのラッパー）
 * onProgress コールバックで進捗を通知可能
 */
export function generateSchedule({
  project,
  activeTabId,
  numPatterns = CONST_DEFAULT_NUM_PATTERNS,
}: {
  project: Project;
  activeTabId: number;
  numPatterns?: number;
}): GenerationResult[] {
  const results: GenerationResult[] = [];
  const baseSeed = Date.now();

  for (let i = 0; i < numPatterns; i++) {
    const seed = baseSeed + i * 7919; // 素数でオフセットして多様性を確保
    const result = generateSinglePattern({ project, activeTabId, seed });
    results.push(result);
  }

  return results;
}
