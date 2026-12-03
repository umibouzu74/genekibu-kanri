import { useState } from 'react';
import { useProjectContext } from '../../contexts/projectContextValue';
import { usePlanning } from '../../contexts/planningContextValue';
import { PART_TIME_CATEGORY, POLICY_RULE_KINDS, POLICY_SOLVER_MODES } from '../../utils/policyRuleShape';
import type { PolicyRule, PolicyRuleKind, PolicySolverMode } from '../../types';

// 方針のチェック (2026-12-03、utils/policyRules)。「予備校部の先生は中1・2 の夜を早い時限から」
// 「バイトは 2 コマ連続」を 1 行のルールで書く。⚠ の内訳に出し (→ でセルへ)、自動作成では
// 外れる講師を後回し / 候補にしない。対象・タブ・時間帯の決め方は連続出勤日数の上限と同じ
const CATEGORY_LABEL: Record<string, string> = {
  'genyaku-fulltime': '現役部 常勤',
  'genyaku-parttime': '現役部 非常勤',
  yobiko: '予備校部',
  [PART_TIME_CATEGORY]: 'バイト',
};

const DEFAULTS: Record<PolicyRuleKind, Omit<PolicyRule, 'id' | 'kind'>> = {
  earlyPeriods: { categories: ['yobiko'], tabIds: null, fromTime: '18:30' },
  pairShift: { categories: [PART_TIME_CATEGORY], tabIds: null },
};

export default function PolicyRulesEditor() {
  const { project, setPolicyRules } = useProjectContext();
  const { policyFindings } = usePlanning();
  const rules = project.policyRules || [];
  const [open, setOpen] = useState(rules.length > 0);
  const save = (next: PolicyRule[]) => setPolicyRules(next);
  const update = (id: number, patch: Partial<PolicyRule>) =>
    save(rules.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const add = (kind: PolicyRuleKind) => {
    const id = rules.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    save([...rules, { id, kind, ...DEFAULTS[kind] }]);
    setOpen(true);
  };
  const countBy = (ruleId: number, level: string) =>
    policyFindings.filter(f => f.ruleId === ruleId && f.level === level).length;
  const inputCls = 'border border-builder-border rounded px-1 py-0.5 text-xs bg-builder-surface';
  return (
    <section aria-label="方針のチェック" className="text-xs border border-builder-border rounded p-2 mb-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="font-bold">
          {open ? '▼' : '▶'} 📏 方針のチェック ({rules.length})
        </button>
        {POLICY_RULE_KINDS.map(k => (
          <button
            key={k.key}
            type="button"
            onClick={() => add(k.key)}
            title={k.desc}
            className="px-2 py-0.5 border border-builder-border rounded hover:bg-builder-info-soft"
          >
            ＋ {k.label}
          </button>
        ))}
      </div>
      {open && (
        <>
          <p className="text-builder-ink-muted">
            ⚠ の内訳に「方針の違反 / 警告 / 注意」として出ます (→ でセルへ)。自動作成は、入れると外れる講師を
            後回しにします (「入れない」にすると候補にしません)。講師メモの「1日3コマ以上OK」の講師は 3 コマ連続を違反にしません。
          </p>
          {rules.map(r => {
            const kind = POLICY_RULE_KINDS.find(k => k.key === r.kind);
            const v = countBy(r.id, 'violation');
            const w = countBy(r.id, 'warning');
            const c = countBy(r.id, 'caution');
            return (
              <div key={r.id} role="group" aria-label={`方針: ${kind?.label}`} className="flex flex-wrap items-center gap-1 border-t border-builder-border pt-1">
                <span className="font-bold" title={kind?.desc}>{kind?.label}</span>
                <span>対象</span>
                {Object.entries(CATEGORY_LABEL).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-0.5">
                    <input
                      type="checkbox"
                      checked={(r.categories || []).includes(key)}
                      onChange={(e) =>
                        update(r.id, {
                          categories: e.target.checked
                            ? [...(r.categories || []), key]
                            : (r.categories || []).filter(x => x !== key),
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
                <input
                  aria-label="対象の講師 (名前を「・」で)"
                  placeholder="講師名 (・区切り)"
                  defaultValue={(r.teachers || []).join('・')}
                  onBlur={(e) =>
                    update(r.id, { teachers: e.target.value.split(/[・,、\s]+/).map(x => x.trim()).filter(Boolean) })
                  }
                  className={`${inputCls} w-28`}
                />
                <span>タブ</span>
                <select
                  aria-label="見るタブ"
                  value={r.tabIds && r.tabIds.length === 1 ? String(r.tabIds[0]) : ''}
                  onChange={(e) => update(r.id, { tabIds: e.target.value ? [Number(e.target.value)] : null })}
                  className={inputCls}
                >
                  <option value="">全部</option>
                  {project.tabs.map(t => (
                    <option key={t.id} value={String(t.id)}>{t.name}</option>
                  ))}
                </select>
                <span>時間帯</span>
                <input
                  aria-label="この時刻から"
                  defaultValue={r.fromTime || ''}
                  placeholder="(始めから)"
                  onBlur={(e) => update(r.id, { fromTime: e.target.value.trim() })}
                  className={`${inputCls} w-16`}
                />
                〜
                <input
                  aria-label="この時刻まで"
                  defaultValue={r.toTime || ''}
                  placeholder="(終わりまで)"
                  onBlur={(e) => update(r.id, { toTime: e.target.value.trim() })}
                  className={`${inputCls} w-16`}
                />
                <span>自動作成</span>
                <select
                  aria-label="自動作成での扱い"
                  value={r.solver || 'avoid'}
                  onChange={(e) => update(r.id, { solver: e.target.value as PolicySolverMode })}
                  className={inputCls}
                >
                  {POLICY_SOLVER_MODES.map(m => (
                    <option key={m.key} value={m.key}>{m.label}</option>
                  ))}
                </select>
                {(v > 0 || w > 0 || c > 0) && (
                  <span className="font-bold">
                    {v > 0 && <span className="text-builder-red">違反 {v} </span>}
                    {w > 0 && <span className="text-builder-orange">警告 {w} </span>}
                    {c > 0 && <span className="text-builder-orange">注意 {c}</span>}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => save(rules.filter(x => x.id !== r.id))}
                  aria-label="このルールを消す"
                  className="ml-auto text-builder-ink-muted hover:text-builder-red"
                >×</button>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
