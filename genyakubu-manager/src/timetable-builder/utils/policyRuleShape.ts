// 方針のチェック (Project.policyRules、2026-12-03) の形の決まり。依存なし
// (scheduleKey.migrateProject から使うので、scheduleKey を import する policyRules に置くと循環)
import type { PolicyRule, PolicyRuleKind, PolicySolverMode } from '../types';

/** 対象の「本体のバイト一覧」(所属の key と並べて categories に入れる) */
export const PART_TIME_CATEGORY = 'part-time';

export const POLICY_RULE_KINDS: ReadonlyArray<{ key: PolicyRuleKind; label: string; desc: string }> = [
  {
    key: 'earlyPeriods',
    label: '早い時限から',
    desc: '時間帯の中では早い時限から続けて入れる (1 コマなら最初の時限、2 コマなら 1・2 番目)。外れたら警告',
  },
  {
    key: 'pairShift',
    label: '2コマ連続',
    desc: '1 回の出勤で 2 コマ (本体の通常授業・代行・追加授業も合わせて数える。間がバイト出勤表の空き時間 (既定 1 時間) 以上あいたら別の出勤)。1 回の出勤で 3 コマ以上は違反 (講師メモの「1日3コマ以上OK」は除く)、講習 1 コマだけの出勤は注意',
  },
];

export const POLICY_SOLVER_MODES: ReadonlyArray<{ key: PolicySolverMode; label: string }> = [
  { key: 'avoid', label: '後回し' },
  { key: 'block', label: '入れない' },
  { key: 'off', label: '見ない' },
];

const KIND_SET = new Set<string>(POLICY_RULE_KINDS.map(k => k.key));
const MODE_SET = new Set<string>(POLICY_SOLVER_MODES.map(m => m.key));

export function normalizePolicyRules(raw: unknown): PolicyRule[] {
  if (!Array.isArray(raw)) return [];
  const out: PolicyRule[] = [];
  let next = raw.reduce((m: number, r: any) => Math.max(m, Number(r?.id) || 0), 0) + 1;
  const strs = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()))] : [];
  const hm = (v: unknown) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, '0') : '');
  for (const r of raw as any[]) {
    if (!r || typeof r !== 'object' || !KIND_SET.has(r.kind)) continue;
    const categories = strs(r.categories);
    const teachers = strs(r.teachers);
    if (categories.length === 0 && teachers.length === 0) continue;
    const rule: PolicyRule = { id: Number(r.id) > 0 ? Number(r.id) : next++, kind: r.kind };
    if (categories.length) rule.categories = categories;
    if (teachers.length) rule.teachers = teachers;
    const tabIds = Array.isArray(r.tabIds) ? r.tabIds.filter((x: unknown) => typeof x === 'number') : [];
    if (tabIds.length) rule.tabIds = tabIds;
    const fromTime = hm(r.fromTime);
    const toTime = hm(r.toTime);
    if (fromTime) rule.fromTime = fromTime;
    if (toTime) rule.toTime = toTime;
    if (MODE_SET.has(r.solver) && r.solver !== 'avoid') rule.solver = r.solver;
    out.push(rule);
  }
  return out;
}
