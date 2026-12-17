// ─── 講習の組み方の手がかり (B1・B2・B3 2026-10-31) ─────────────────────
//   - 普段の担当 (B1): utils/usualTeachersIndex
//   - 講師の使い方 (B3): 標準 / 控えめ / 使わない (Teacher.usage、所属からの既定)
//   - 連続出勤日数の上限 (B2): Project.dayStreakRules (暦日で数える)
// どれも時間割のデータ・人の設定から決まる (使用履歴は使わない、A18)。
// 本体のデータ (所属) は hostData から読み取り専用で受ける。自動作成は Web Worker で
// 走るので、ここで名前の集合まで解いた PlanningHints を渡す (worker は hostData を
// 持たない)。通常授業との講師の重なり (regularBusy) も同じ経路で渡す。
import type { DayStreakRule, Project, Teacher, TeacherUsage } from '../types';
import { hasFlagIn, namesWithFlag, type TeacherFlagMap } from './teacherProfileHints';
import { effectiveConfigForTab } from './scheduleKey';
import { getPeriodTimeRange } from './timeRange';
import { projectBaseYmd, resolveDateLabelsYmd } from './courseDates';
import type { UsualTeachersIndex } from './usualTeachersIndex';
import type { RegularBusy } from './autoNg';

export const YOBIKO_CATEGORY = 'yobiko';

/** 本体の講師の所属 (講習の初日の年度)。無ければ {} */
export function categoriesForSeason(
  categoriesByYear: Record<number, Record<string, string>> | undefined,
  refYmd: string,
): Record<string, string> {
  if (!categoriesByYear || !refYmd) return {};
  const [y, m] = refYmd.split('-').map(Number);
  const fy = m >= 4 ? y : y - 1;
  return categoriesByYear[fy] || {};
}

/** 講師の実際の使い方 (講師ごとの設定 > 所属からの既定 > 標準) */
export function resolveTeacherUsage(
  teacher: Pick<Teacher, 'name' | 'usage'> | null | undefined,
  project: Pick<Project, 'yobikoReserve'>,
  categories: Record<string, string>,
  flags: TeacherFlagMap | null = null,
): TeacherUsage {
  if (!teacher) return 'normal';
  if (teacher.usage === 'reserve' || teacher.usage === 'never' || teacher.usage === 'normal') return teacher.usage;
  // 本体の講師メモの「基本使わない」(講師マスタの個別の設定が無いときの既定)
  if (hasFlagIn(flags, teacher.name, 'unused')) return 'never';
  if (project.yobikoReserve && categories[teacher.name] === YOBIKO_CATEGORY) return 'reserve';
  return 'normal';
}

export const TEACHER_USAGE_LABEL: Record<TeacherUsage, string> = {
  normal: '標準',
  reserve: '控えめ',
  never: '使わない',
};

// ─── 連続出勤日数 (B2) ───────────────────────────────────────────

const hmToMin = (s: string | undefined): number | null => {
  const m = String(s ?? '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** 時限がルールの時間帯にかかるか (時刻の読めない時限は数えない。方針のチェックも使う) */
export function periodInWindow(
  period: { label: string; startTime?: string; endTime?: string },
  rule: Pick<DayStreakRule, 'fromTime' | 'toTime'>,
): boolean {
  const from = hmToMin(rule.fromTime);
  const to = hmToMin(rule.toTime);
  if (from == null && to == null) return true;
  const r = getPeriodTimeRange(period);
  if (!r) return false;
  const start = r.startMin;
  const end = r.endMin ?? r.startMin + 1;
  if (from != null && end <= from) return false;
  if (to != null && start >= to) return false;
  return true;
}

export interface ResolvedStreakRule {
  rule: DayStreakRule;
  teachers: Set<string>;
  /** 数えるタブ (null = 全部) */
  tabIds: Set<number> | null;
  /** 時間帯にかかる時限 id */
  periodIds: Set<number>;
  /** 日付 id → 暦日の通し番号 (隣の日 = +1)。読めない日は無い */
  dayIndexByDateId: Map<number, number>;
}

/** ルールの対象 (講師・タブ・時限・暦日) を解く */
export function resolveStreakRules(
  project: Project,
  categories: Record<string, string>,
  flags: TeacherFlagMap | null = null,
): ResolvedStreakRule[] {
  const rules = (project.dayStreakRules || []).filter(r => r && r.maxDays >= 1);
  if (rules.length === 0) return [];
  const ymd = resolveDateLabelsYmd((project.dates || []).map(d => d.label), projectBaseYmd(project, null) || '2000-01-01');
  const dayIndexByDateId = new Map<number, number>();
  for (const d of project.dates || []) {
    const v = ymd.get(d.label);
    if (!v) continue;
    const [y, m, dd] = v.split('-').map(Number);
    dayIndexByDateId.set(d.id, Math.round(Date.UTC(y, m - 1, dd) / 86400000));
  }
  return rules.map(rule => {
    const teachers = new Set<string>();
    for (const t of project.teachers || []) {
      // 本体の講師メモの「連続出勤の上限の対象外」はどのルールにも入れない
      if (hasFlagIn(flags, t.name, 'streakExempt')) continue;
      if ((rule.teachers || []).includes(t.name)) teachers.add(t.name);
      else if ((rule.categories || []).includes(categories[t.name])) teachers.add(t.name);
    }
    const periodIds = new Set((project.periods || []).filter(p => periodInWindow(p, rule)).map(p => p.id));
    const tabIds = Array.isArray(rule.tabIds) && rule.tabIds.length > 0 ? new Set(rule.tabIds) : null;
    return { rule, teachers, tabIds, periodIds, dayIndexByDateId };
  });
}

/** 暦日の通し番号の集合で、day を入れたときの連続の長さ */
export function streakLengthWith(days: Set<number>, day: number): number {
  let n = 1;
  for (let d = day - 1; days.has(d); d--) n++;
  for (let d = day + 1; days.has(d); d++) n++;
  return n;
}

export interface StreakViolation {
  ruleId: number;
  teacher: string;
  maxDays: number;
  /** 続いた日の日付ラベル (暦日順) */
  dateLabels: string[];
  /** そのうちの 1 つのセル (→ で飛ぶ先) */
  firstCell: { tabId: number; dateId: number; periodId: number; classId: number } | null;
}

/** 講師ごとに、ルールの対象に「入った日」(暦日の通し番号 → 最初のセル) */
function workedDays(project: Project, r: ResolvedStreakRule): Map<string, Map<number, { tabId: number; dateId: number; periodId: number; classId: number }>> {
  const out = new Map<string, Map<number, { tabId: number; dateId: number; periodId: number; classId: number }>>();
  for (const tab of project.tabs || []) {
    if (r.tabIds && !r.tabIds.has(tab.id)) continue;
    const cfg = effectiveConfigForTab(project, tab);
    const dateIds = new Set(cfg.dates.map(d => d.id));
    const periodIds = new Set(cfg.periods.map(p => p.id));
    for (const [key, e] of Object.entries(tab.schedule || {})) {
      const t = e?.teacher;
      if (!t || !r.teachers.has(t)) continue;
      const m = key.match(/^d(\d+)-p(\d+)-c(\d+)$/);
      if (!m) continue;
      const dateId = Number(m[1]);
      const periodId = Number(m[2]);
      if (!dateIds.has(dateId) || !periodIds.has(periodId) || !r.periodIds.has(periodId)) continue;
      const day = r.dayIndexByDateId.get(dateId);
      if (day == null) continue;
      if (!out.has(t)) out.set(t, new Map());
      const byDay = out.get(t)!;
      if (!byDay.has(day)) byDay.set(day, { tabId: tab.id, dateId, periodId, classId: Number(m[3]) });
    }
  }
  return out;
}

/** 連続出勤日数の上限を超えたところ (⚠ の一覧) */
export function computeStreakViolations(
  project: Project,
  categories: Record<string, string>,
  flags: TeacherFlagMap | null = null,
): StreakViolation[] {
  const out: StreakViolation[] = [];
  const labelById = new Map((project.dates || []).map(d => [d.id, d.label]));
  for (const r of resolveStreakRules(project, categories, flags)) {
    const dateIdByDay = new Map<number, number>();
    for (const [id, day] of r.dayIndexByDateId) dateIdByDay.set(day, id);
    for (const [teacher, byDay] of workedDays(project, r)) {
      const days = [...byDay.keys()].sort((a, b) => a - b);
      let run: number[] = [];
      const flush = () => {
        if (run.length > r.rule.maxDays) {
          out.push({
            ruleId: r.rule.id,
            teacher,
            maxDays: r.rule.maxDays,
            dateLabels: run.map(d => labelById.get(dateIdByDay.get(d)!) || ''),
            firstCell: byDay.get(run[0]) || null,
          });
        }
      };
      for (const d of days) {
        if (run.length > 0 && d !== run[run.length - 1] + 1) {
          flush();
          run = [];
        }
        run.push(d);
      }
      flush();
    }
  }
  return out;
}

// ─── 自動作成に渡す手がかり ───────────────────────────────────────

export interface PlanningHints {
  /** `${classId}:${subject}` → 普段の担当 (作るタブの分だけ) */
  usual?: Record<string, string[]>;
  /** 講師名 → 使い方 (標準は持たない) */
  usage?: Record<string, TeacherUsage>;
  /** 連続出勤日数の上限 (名前の集合まで解いたもの。Set は worker に送れないので配列) */
  streaks?: Array<{
    maxDays: number;
    teachers: string[];
    tabIds: number[] | null;
    periodIds: number[];
    dayIndexByDateId: Array<[number, number]>;
  }>;
  /**
   * 通常授業との講師の重なり (utils/regularBusy がメイン側で「講師 → 日付ラベル →
   * その日に教える通常授業」まで解いたもの)。自動作成はこれを自動NG に合流させ、
   * 通常授業と重なる / 接する時限に講師を入れない (ハード制約 = ほかの NG と同じ)
   */
  regularBusy?: RegularBusy;
  /**
   * 「亀井町から戻り」を見る講師 (本体の所属が予備校部。returnCautionTeachers)。自動作成は
   * 場所の違う授業のあとの本校のコマで、この講師を後回しにする (NG にはしない。utils/travel)
   */
  returnTeachers?: string[];
  /** 本体の講師メモの「多めに入れてよい」講師。自動作成で優先クラスと同じく先に試す */
  generous?: string[];
  /** 方針のチェック (utils/policyRules.buildPolicyHints が名前まで解いたもの) */
  policies?: PolicyHint[];
}

/** 自動作成に渡す方針のルール (Set は worker に送れないので配列) */
export interface PolicyHint {
  kind: 'earlyPeriods' | 'pairShift';
  mode: 'avoid' | 'block';
  teachers: string[];
  /** 見るタブ (null = 全部) */
  tabIds: number[] | null;
  /** 時間帯にかかる時限 id (時刻順) */
  windowPeriodIds: number[];
  /** 3 コマ連続を違反にしない講師 (講師メモの「1日3コマ以上OK」) */
  threePlus: string[];
  /**
   * 「2コマ連続」: 1 回の出勤の区切り (分。バイト出勤表の空き時間、既定 60)。本体の授業
   * (regularBusy) も合わせて、この分数以上あいたら別の出勤として数える
   */
  gapMinutes?: number;
}

/**
 * 場所の違う授業 (亀井町) のあとに本校のコマへ戻るとき注意を出す講師: 現役部以外 =
 * 本体の所属が予備校部 (連続出勤日数の上限の「予備校部」と同じ)。現役部の先生は車で
 * 動けるので、間の分数のルールだけを当てる
 */
export function returnCautionTeachers(
  teachers: readonly Pick<Teacher, 'name'>[] | null | undefined,
  categories: Record<string, string>,
): Set<string> {
  const out = new Set<string>();
  for (const t of teachers || []) if (t?.name && categories[t.name] === YOBIKO_CATEGORY) out.add(t.name);
  return out;
}

export function buildPlanningHints(
  project: Project,
  activeTabId: number,
  usualIndex: UsualTeachersIndex | null,
  categories: Record<string, string>,
  regularBusy: RegularBusy | null = null,
  flags: TeacherFlagMap | null = null,
): PlanningHints {
  const hints: PlanningHints = {};
  if (regularBusy && Object.keys(regularBusy).length > 0) hints.regularBusy = regularBusy;
  const back = returnCautionTeachers(project.teachers, categories);
  if (back.size > 0) hints.returnTeachers = [...back];
  const tab = (project.tabs || []).find(t => t.id === activeTabId);
  if (tab && usualIndex?.hasLinks) {
    const usual: Record<string, string[]> = {};
    for (const c of tab.config?.classes || []) {
      for (const s of project.subjects || []) {
        const list = usualIndex.forClass(tab.id, c.id, s);
        if (list.length) usual[`${c.id}:${s}`] = list;
      }
    }
    hints.usual = usual;
  }
  const usage: Record<string, TeacherUsage> = {};
  for (const t of project.teachers || []) {
    const u = resolveTeacherUsage(t, project, categories, flags);
    if (u !== 'normal') usage[t.name] = u;
  }
  if (Object.keys(usage).length) hints.usage = usage;
  const generous = namesWithFlag(flags, project.teachers, 'generous');
  if (generous.length) hints.generous = generous;
  const streaks = resolveStreakRules(project, categories, flags);
  if (streaks.length) {
    hints.streaks = streaks.map(r => ({
      maxDays: r.rule.maxDays,
      teachers: [...r.teachers],
      tabIds: r.tabIds ? [...r.tabIds] : null,
      periodIds: [...r.periodIds],
      dayIndexByDateId: [...r.dayIndexByDateId.entries()],
    }));
  }
  return hints;
}
