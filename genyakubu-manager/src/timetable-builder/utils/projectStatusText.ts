// 講習時間割の状況をテキストにする (2026-12-03)。Claude in Chrome などがページの文字として
// 読めるように、タブごとの空きコマ・違反 (NG・方針・⚠2回)・△ (出勤可能調査で相談) のコマ、
// 連続出勤日数の上限超・注意を 1 つの文章にまとめる (Toolbar の「📋 状況をテキストで」)。
// 判定は既存の一覧 (analysis.ngViolationList / planning の policyFindings など) をそのまま使う
import type { Project } from '../types';
import { effectiveConfigForTab, makeKey } from './scheduleKey';
import { getAvailabilityMark } from './availability';
import { describeNgViolation, shortPeriodLabel, type NgViolationItem } from './ngViolations';
import type { PolicyFinding } from './policyRules';
import type { StreakViolation } from './planningHints';

export interface ProjectStatusInputs {
  ngList?: NgViolationItem[] | null;
  policyFindings?: PolicyFinding[];
  subjectDupItems?: PolicyFinding[];
  streakViolations?: StreakViolation[];
  travelCautions?: NgViolationItem[];
}

const LIST_LIMIT = 40;

function listLines(title: string, lines: string[]): string[] {
  if (lines.length === 0) return [];
  const shown = lines.slice(0, LIST_LIMIT).map(l => `  - ${l}`);
  if (lines.length > LIST_LIMIT) shown.push(`  - …ほか ${lines.length - LIST_LIMIT} 件`);
  return [`- ${title} (${lines.length} 件)`, ...shown];
}

const itemLine = (it: NgViolationItem) =>
  `${describeNgViolation(it, { withTab: false })}${it.reasons.length ? ` — ${it.reasons.join(' / ')}` : ''}`;

export function buildProjectStatusText(
  project: Project,
  inputs: ProjectStatusInputs,
  { generatedAt = '' }: { generatedAt?: string } = {},
): string {
  const out: string[] = [];
  out.push(`# 講習時間割の状況 — ${project.name || '(名前なし)'}${generatedAt ? ` (${generatedAt} 時点)` : ''}`);
  const teacherByName = new Map((project.teachers || []).map(t => [t.name, t]));
  const byTab = <T extends { tabId: number }>(list: T[] | null | undefined, tabId: number) =>
    (list || []).filter(x => x.tabId === tabId);
  let totalEmpty = 0;
  const tabSections: string[][] = [];
  for (const tab of project.tabs || []) {
    const cfg = effectiveConfigForTab(project, tab);
    const empty: string[] = [];
    const maybe: string[] = [];
    let total = 0;
    for (const d of cfg.dates) {
      for (const p of cfg.periods) {
        for (const c of cfg.classes) {
          total++;
          const e = tab.schedule?.[makeKey(d.id, p.id, c.id)];
          const where = `${d.label} ${shortPeriodLabel(p.label)} ${c.label}`;
          if (!e?.teacher) {
            empty.push(e?.subject ? `${where} (${e.subject}、講師なし)` : where);
            continue;
          }
          const t = teacherByName.get(e.teacher);
          if (t && getAvailabilityMark(t, d.label, p.label) === 'maybe') {
            maybe.push(`${where} ${e.subject || ''} ${e.teacher}`.replace(/\s+/g, ' ').trim());
          }
        }
      }
    }
    totalEmpty += empty.length;
    const policy = byTab(inputs.policyFindings, tab.id);
    const sec: string[] = [
      '',
      `## ${tab.name} — 空き ${empty.length} / 全 ${total} コマ`,
      ...listLines('空きコマ (講師の入っていないコマ)', empty),
      ...listLines('NG に当たっている割当', byTab(inputs.ngList, tab.id).map(itemLine)),
      ...listLines('方針の違反', policy.filter(f => f.level === 'violation').map(itemLine)),
      ...listLines('同じクラス・同じ日に同じ科目 (⚠2回)', byTab(inputs.subjectDupItems, tab.id).map(itemLine)),
      ...listLines('方針の警告', policy.filter(f => f.level === 'warning').map(itemLine)),
      ...listLines('方針の注意', policy.filter(f => f.level === 'caution').map(itemLine)),
      ...listLines('移動の注意', byTab(inputs.travelCautions, tab.id).map(itemLine)),
      ...listLines('△ (出勤可能調査で相談) のコマ', maybe),
    ];
    if (sec.length === 2) sec.push('- 問題なし');
    tabSections.push(sec);
  }
  out.push(`タブ ${(project.tabs || []).length} 個 / 空きコマ 計 ${totalEmpty}`);
  const streak = inputs.streakViolations || [];
  if (streak.length) {
    out.push('', '## 連続出勤日数の上限超 (全タブ)');
    for (const v of streak) out.push(`- ${v.teacher}: ${v.dateLabels.join('・')} の ${v.dateLabels.length} 日続けて (上限 ${v.maxDays} 日)`);
  }
  for (const sec of tabSections) out.push(...sec);
  return out.join('\n');
}
