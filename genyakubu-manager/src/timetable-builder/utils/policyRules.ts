// 方針のチェック (2026-12-03)。講習の組み方の決めごとを ⚠ の内訳に出し、自動作成で避ける。
//   - earlyPeriods「早い時限から」: 予備校部の先生は中1・2 の夜を早い時限から (1 コマ → 最初の
//     時限、2 コマ → 1・2 番目)。外れたら警告 (違反には数えない)
//   - pairShift「2コマ連続」: バイトは 1 回の出勤で 2 コマ。1 回の出勤で 3 コマ以上 = 違反 (講師メモの
//     「1日3コマ以上OK」は除く)、講習の 1 コマだけの出勤 = 注意。**本体の授業 (通常授業・代行・
//     追加授業) も合わせて数える** (2026-12-17)。1 回の出勤はバイト出勤表と同じ決まり (間が
//     空き時間 = 既定 60 分 以上あいたら別の出勤 = 給与は 2 回分)。通常授業 1 コマ + 講習 1 コマが
//     続いている日はよい。時刻の読めない時限があるときだけ、従来どおり時限の並びで数える
// 対象・タブ・時間帯の決め方は連続出勤日数の上限 (planningHints) と同じ。対象には本体のバイト
// 一覧 (PART_TIME_CATEGORY) も選べる。並び (時限の順) は時刻、時刻の読めない時限は時間帯を
// 指定したルールでは数えない。早い時限からの「並び」はその日にどれかの対象のタブが使う、時間帯の
// 時限の並び (間に使わない時限があっても隣とみなす)。
// 同じクラス・同じ日の同じ科目 (⚠2回) の一覧 (computeSubjectDupItems) もここに置く。
import type { PolicyRule, Project, ScheduleEntry } from '../types';
import { effectiveConfigForTab } from './scheduleKey';
import { formatHHmm, getPeriodTimeRange, parseTimeRange, type TimeRange } from './timeRange';
import type { RegularBusy } from './autoNg';
import { periodInWindow, type PolicyHint } from './planningHints';
import { PART_TIME_CATEGORY } from './policyRuleShape';
import { hasFlagIn, type TeacherFlagMap } from './teacherProfileHints';
import { shortPeriodLabel, type NgViolationItem } from './ngViolations';

export type PolicyLevel = 'violation' | 'warning' | 'caution';

export interface PolicyFinding extends NgViolationItem {
  ruleId: number;
  kind: PolicyRule['kind'] | 'subjectDup';
  level: PolicyLevel;
}

export interface ResolvedPolicyRule {
  rule: PolicyRule;
  teachers: Set<string>;
  tabIds: Set<number> | null;
  /** 時間帯にかかる時限 id (時刻順) */
  windowPeriodIds: number[];
  /** 3 コマ連続を違反にしない講師 */
  threePlus: Set<string>;
}

/** 時限を時刻順に (時刻の読めない時限はプールの順のまま後ろへ) */
function periodsByTime(project: Project): Array<{ id: number; label: string; startTime?: string; endTime?: string }> {
  const list = (project.periods || []).map((p, i) => ({ p, i, r: getPeriodTimeRange(p) }));
  list.sort((a, b) => {
    const sa = a.r?.startMin;
    const sb = b.r?.startMin;
    if (sa != null && sb != null && sa !== sb) return sa - sb;
    if (sa != null && sb == null) return -1;
    if (sa == null && sb != null) return 1;
    return a.i - b.i;
  });
  return list.map(x => x.p);
}

export function resolvePolicyRules(
  project: Project,
  categories: Record<string, string>,
  partTimeNames: ReadonlySet<string> | readonly string[],
  flags: TeacherFlagMap | null = null,
): ResolvedPolicyRule[] {
  const rules = project.policyRules || [];
  if (rules.length === 0) return [];
  const partTime = partTimeNames instanceof Set ? partTimeNames : new Set(partTimeNames as readonly string[]);
  const ordered = periodsByTime(project);
  return rules.map(rule => {
    const teachers = new Set<string>();
    const cats = rule.categories || [];
    for (const t of project.teachers || []) {
      if (t.name === '未定') continue;
      if ((rule.teachers || []).includes(t.name)) teachers.add(t.name);
      else if (cats.includes(categories[t.name])) teachers.add(t.name);
      else if (cats.includes(PART_TIME_CATEGORY) && partTime.has(t.name)) teachers.add(t.name);
    }
    const tabIds = Array.isArray(rule.tabIds) && rule.tabIds.length > 0 ? new Set(rule.tabIds) : null;
    const windowPeriodIds = ordered.filter(p => periodInWindow(p, rule)).map(p => p.id);
    const threePlus = new Set([...teachers].filter(n => hasFlagIn(flags, n, 'threePlus')));
    return { rule, teachers, tabIds, windowPeriodIds, threePlus };
  });
}

interface AssignedCell {
  tabId: number;
  tabName: string;
  key: string;
  classLabels: string[];
  subject: string;
}

/** ルールの範囲の割当: 講師 → 日付 id → 時限 id → 最初のセル。日付 id → その日に使う時間帯の時限 */
function collectAssignments(project: Project, r: ResolvedPolicyRule) {
  const byTeacher = new Map<string, Map<number, Map<number, AssignedCell>>>();
  const dayPeriods = new Map<number, Set<number>>();
  const window = new Set(r.windowPeriodIds);
  for (const tab of project.tabs || []) {
    if (r.tabIds && !r.tabIds.has(tab.id)) continue;
    const cfg = effectiveConfigForTab(project, tab);
    const pIds = new Set(cfg.periods.map(p => p.id).filter(id => window.has(id)));
    if (pIds.size === 0) continue;
    const dIds = new Set(cfg.dates.map(d => d.id));
    const classLabel = new Map(cfg.classes.map(c => [c.id, c.label]));
    for (const d of dIds) {
      if (!dayPeriods.has(d)) dayPeriods.set(d, new Set());
      for (const p of pIds) dayPeriods.get(d)!.add(p);
    }
    for (const [key, e] of Object.entries(tab.schedule || {}) as Array<[string, ScheduleEntry]>) {
      if (!e?.teacher || !r.teachers.has(e.teacher)) continue;
      const m = key.match(/^d(\d+)-p(\d+)-c(\d+)$/);
      if (!m) continue;
      const dId = Number(m[1]);
      const pId = Number(m[2]);
      const cId = Number(m[3]);
      if (!dIds.has(dId) || !pIds.has(pId) || !classLabel.has(cId)) continue;
      if (!byTeacher.has(e.teacher)) byTeacher.set(e.teacher, new Map());
      const byDate = byTeacher.get(e.teacher)!;
      if (!byDate.has(dId)) byDate.set(dId, new Map());
      const byPeriod = byDate.get(dId)!;
      const cur = byPeriod.get(pId);
      if (cur && cur.tabId === tab.id && cur.subject === (e.subject || '')) {
        cur.classLabels.push(classLabel.get(cId)!);
      } else if (!cur) {
        byPeriod.set(pId, { tabId: tab.id, tabName: tab.name, key, classLabels: [classLabel.get(cId)!], subject: e.subject || '' });
      }
    }
  }
  return { byTeacher, dayPeriods };
}

/** 隣り合う時限のかたまり (order = その日の時間帯の時限の並び) */
function runsOf(assigned: number[], order: number[]): number[][] {
  const idx = (p: number) => order.indexOf(p);
  const sorted = [...assigned].sort((a, b) => idx(a) - idx(b));
  const runs: number[][] = [];
  for (const p of sorted) {
    const last = runs[runs.length - 1];
    if (last && idx(p) === idx(last[last.length - 1]) + 1) last.push(p);
    else runs.push([p]);
  }
  return runs;
}

/** バイト出勤表の空き時間の既定 (これ以上空いたら別の出勤。utils/partTimeAttendance と同じ) */
export const DEFAULT_ATTENDANCE_GAP_MINUTES = 60;

/**
 * 1 日の授業 1 つ (「2コマ連続」を時刻で数えるとき)。講習の時限は periodId を持つ。
 * 本体の授業 (通常授業・代行・追加授業) は持たず、label に短い表記 (「通常19:50」)
 */
export interface DaySpan {
  start: number;
  end: number;
  periodId?: number;
  label?: string;
}

/** その講師のその日の本体の授業 (通常授業・代行・追加授業)。不在・時刻の読めない授業は除く */
export function regularDaySpans(
  regularBusy: RegularBusy | null | undefined,
  teacher: string,
  dateLabel: string,
): DaySpan[] {
  const out: DaySpan[] = [];
  for (const item of regularBusy?.[teacher]?.[dateLabel] || []) {
    if (!item || item.absence) continue;
    const r = parseTimeRange(item.time);
    if (!r) continue;
    out.push({ start: r.startMin, end: r.endMin ?? r.startMin, label: `通常${formatHHmm(r.startMin)}` });
  }
  return out;
}

/** 講習の時限の時刻。どれか 1 つでも読めなければ null (時限の並びで数える) */
export function periodDaySpans(
  periodIds: Iterable<number>,
  periodRange: (id: number) => TimeRange | null | undefined,
): DaySpan[] | null {
  const out: DaySpan[] = [];
  for (const id of new Set(periodIds)) {
    const r = periodRange(id);
    if (!r) return null;
    out.push({ start: r.startMin, end: r.endMin ?? r.startMin, periodId: id });
  }
  return out;
}

/**
 * 1 回の出勤ごとにまとめる。バイト出勤表 (utils/partTimeAttendance.countDayAttendance) と同じ
 * 決まり: 時刻順に並べ、前の授業の終わりから次の授業の始まりまでが gapMinutes 以上あいたら
 * 別の出勤。重なる・接するのは同じ出勤
 */
export function attendanceBlocks(spans: readonly DaySpan[], gapMinutes: number): DaySpan[][] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  const blocks: DaySpan[][] = [];
  let maxEnd = -Infinity;
  for (const sp of sorted) {
    const cur = blocks[blocks.length - 1];
    if (cur && sp.start - maxEnd < gapMinutes) {
      cur.push(sp);
      maxEnd = Math.max(maxEnd, sp.end);
    } else {
      blocks.push([sp]);
      maxEnd = sp.end;
    }
  }
  return blocks;
}

/** 1 回の出勤のコマ数 (同じ時刻の授業は 1 コマ。1 人で 2 教室を回すときなど) */
function komaCount(block: readonly DaySpan[]): number {
  return new Set(block.map(sp => `${sp.start}-${sp.end}`)).size;
}

/**
 * 自動作成: 「2コマ連続」で、この時限に入れると、その時限を含む 1 回の出勤 (本体の授業も
 * 数える) が 3 コマ以上になるか。時刻の読めない時限があれば null (時限の並びで判定する
 * policyMisfit に任せる)。assignedPeriodIds = その講師のその日にもう入っている時限
 */
export function pairShiftTooLongByTime(
  periodId: number,
  assignedPeriodIds: Iterable<number>,
  periodRange: (id: number) => TimeRange | null | undefined,
  regular: readonly DaySpan[],
  gapMinutes: number = DEFAULT_ATTENDANCE_GAP_MINUTES,
): boolean | null {
  const koshu = periodDaySpans([...assignedPeriodIds, periodId], periodRange);
  if (!koshu) return null;
  const block = attendanceBlocks([...koshu, ...regular], gapMinutes).find(b => b.some(sp => sp.periodId === periodId));
  return !!block && komaCount(block) >= 3;
}

/**
 * 方針のチェックに当たった割当 (全タブ)。regularBusy = 本体の通常授業 (analysis.regularBusy)、
 * gapMinutes = バイト出勤表の空き時間 (「2コマ連続」は本体の授業も合わせて 1 回の出勤ごとに数える)
 */
export function computePolicyFindings(
  project: Project,
  resolved: readonly ResolvedPolicyRule[],
  regularBusy: RegularBusy | null = null,
  gapMinutes: number = DEFAULT_ATTENDANCE_GAP_MINUTES,
): PolicyFinding[] {
  const out: PolicyFinding[] = [];
  if (resolved.length === 0) return out;
  const dateLabel = new Map((project.dates || []).map(d => [d.id, d.label]));
  const periodLabel = new Map((project.periods || []).map(p => [p.id, p.label]));
  const periodById = new Map((project.periods || []).map(p => [p.id, p]));
  const labels = (ids: number[]) => ids.map(id => shortPeriodLabel(periodLabel.get(id) || '')).join('・');
  for (const r of resolved) {
    if (r.teachers.size === 0 || r.windowPeriodIds.length === 0) continue;
    const { byTeacher, dayPeriods } = collectAssignments(project, r);
    for (const [teacher, byDate] of byTeacher) {
      for (const [dId, byPeriod] of byDate) {
        const order = r.windowPeriodIds.filter(p => dayPeriods.get(dId)?.has(p));
        const assigned = [...byPeriod.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        const push = (pId: number, level: PolicyLevel, reason: string) => {
          const cell = byPeriod.get(pId)!;
          out.push({
            ruleId: r.rule.id,
            kind: r.rule.kind,
            level,
            tabId: cell.tabId,
            tabName: cell.tabName,
            key: cell.key,
            dateLabel: dateLabel.get(dId) || '',
            periodLabel: periodLabel.get(pId) || '',
            classLabels: cell.classLabels,
            subject: cell.subject,
            teacher,
            reasons: [reason],
          });
        };
        if (r.rule.kind === 'earlyPeriods') {
          const expected = order.slice(0, assigned.length);
          const late = assigned.find(p => !expected.includes(p));
          if (late != null) {
            push(late, 'warning', `早い時限から: ${assigned.length}コマなら ${labels(expected)} (いまは ${labels(assigned)})`);
          }
        } else if (r.rule.kind === 'pairShift') {
          const koshu = periodDaySpans(assigned, id => getPeriodTimeRange(periodById.get(id)));
          if (!koshu) {
            // 時刻の読めない時限がある: 時限の並びで数える (本体の授業は並べられない)
            if (assigned.length === 1) {
              push(assigned[0], 'caution', 'その日 1 コマだけ (2コマ連続の方針)');
              continue;
            }
            if (r.threePlus.has(teacher)) continue;
            for (const run of runsOf(assigned, order)) {
              if (run.length >= 3) push(run[2], 'violation', `${run.length}コマ連続 (${labels(run)})。2コマ連続の方針`);
            }
            continue;
          }
          const blocks = attendanceBlocks([...koshu, ...regularDaySpans(regularBusy, teacher, dateLabel.get(dId) || '')], gapMinutes);
          const spanLabel = (sp: DaySpan) => (sp.periodId != null ? shortPeriodLabel(periodLabel.get(sp.periodId) || '') : sp.label || '');
          for (const block of blocks) {
            const mine = block.filter(sp => sp.periodId != null);
            if (mine.length === 0) continue;
            const n = komaCount(block);
            if (n === 1) {
              push(
                mine[0].periodId!,
                'caution',
                blocks.length > 1
                  ? `1 コマだけの出勤 (ほかの授業と ${gapMinutes} 分以上あき、その日 ${blocks.length} 回の出勤)`
                  : 'その日 1 コマだけ (2コマ連続の方針)',
              );
            } else if (n >= 3 && !r.threePlus.has(teacher)) {
              const target = block.slice(2).find(sp => sp.periodId != null) || mine[mine.length - 1];
              push(target.periodId!, 'violation', `${n}コマ連続 (${block.map(spanLabel).join('・')})。2コマ連続の方針`);
            }
          }
        }
      }
    }
  }
  return out;
}

/** 同じクラス・同じ日に同じ科目が 2 回以上 (⚠2回) のセル (2 回目以降。全タブ) */
export function computeSubjectDupItems(project: Project): PolicyFinding[] {
  const out: PolicyFinding[] = [];
  const periodOrder = new Map(periodsByTime(project).map((p, i) => [p.id, i]));
  for (const tab of project.tabs || []) {
    const cfg = effectiveConfigForTab(project, tab);
    const dIds = new Set(cfg.dates.map(d => d.id));
    const pIds = new Set(cfg.periods.map(p => p.id));
    const classLabel = new Map(cfg.classes.map(c => [c.id, c.label]));
    const dateLabel = new Map(cfg.dates.map(d => [d.id, d.label]));
    const periodLabel = new Map(cfg.periods.map(p => [p.id, p.label]));
    const groups = new Map<string, Array<{ key: string; dId: number; pId: number; cId: number; e: ScheduleEntry }>>();
    for (const [key, e] of Object.entries(tab.schedule || {}) as Array<[string, ScheduleEntry]>) {
      if (!e?.subject) continue;
      const m = key.match(/^d(\d+)-p(\d+)-c(\d+)$/);
      if (!m) continue;
      const dId = Number(m[1]);
      const pId = Number(m[2]);
      const cId = Number(m[3]);
      if (!dIds.has(dId) || !pIds.has(pId) || !classLabel.has(cId)) continue;
      const g = `${cId}|${dId}|${e.subject}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push({ key, dId, pId, cId, e });
    }
    for (const cells of groups.values()) {
      if (cells.length < 2) continue;
      cells.sort((a, b) => (periodOrder.get(a.pId) ?? 0) - (periodOrder.get(b.pId) ?? 0));
      const all = cells.map(c => shortPeriodLabel(periodLabel.get(c.pId) || '')).join('・');
      for (const c of cells.slice(1)) {
        out.push({
          ruleId: 0,
          kind: 'subjectDup',
          level: 'warning',
          tabId: tab.id,
          tabName: tab.name,
          key: c.key,
          dateLabel: dateLabel.get(c.dId) || '',
          periodLabel: periodLabel.get(c.pId) || '',
          classLabels: [classLabel.get(c.cId)!],
          subject: c.e.subject || '',
          teacher: c.e.teacher || '',
          reasons: [`同じ日に ${cells.length} 回 (${all})`],
        });
      }
    }
  }
  return out;
}

/** 自動作成に渡す方針 (「見ない」のルールと対象のいないルールは渡さない) */
export function buildPolicyHints(resolved: readonly ResolvedPolicyRule[], gapMinutes?: number): PolicyHint[] {
  return resolved
    .filter(r => (r.rule.solver || 'avoid') !== 'off' && r.teachers.size > 0 && r.windowPeriodIds.length > 0)
    .map(r => ({
      kind: r.rule.kind,
      mode: r.rule.solver === 'block' ? 'block' : 'avoid',
      teachers: [...r.teachers],
      tabIds: r.tabIds ? [...r.tabIds] : null,
      windowPeriodIds: [...r.windowPeriodIds],
      threePlus: [...r.threePlus],
      // 「2コマ連続」の 1 回の出勤の区切り (バイト出勤表の空き時間。worker は端末の設定を読めない)
      ...(r.rule.kind === 'pairShift' && gapMinutes != null ? { gapMinutes } : {}),
    }));
}

/**
 * 自動作成の中で「このコマにこの講師を入れると方針に外れるか」(utils の純関数。
 * dayPeriods = その講師のその日の、時間帯の時限に入っているコマの時限 id)。
 *   - pairShift: 入れると 3 コマ連続になる
 *   - earlyPeriods: 時間帯の最初の時限ではなく、すぐ前の時限にまだ入っていない
 * order = このタブの時間帯の時限の並び
 */
export function policyMisfit(
  hint: Pick<PolicyHint, 'kind' | 'threePlus'>,
  teacher: string,
  periodId: number,
  order: readonly number[],
  dayPeriods: { has(id: number): boolean } | undefined,
): boolean {
  const i = order.indexOf(periodId);
  if (i < 0) return false;
  const has = (j: number) => j >= 0 && j < order.length && !!dayPeriods?.has(order[j]);
  if (hint.kind === 'pairShift') {
    if (hint.threePlus.includes(teacher)) return false;
    let left = 0;
    for (let j = i - 1; has(j); j--) left++;
    let right = 0;
    for (let j = i + 1; has(j); j++) right++;
    return left + right + 1 >= 3;
  }
  // earlyPeriods
  if (i === 0) return false;
  return !has(i - 1);
}
