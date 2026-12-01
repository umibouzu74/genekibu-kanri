// 講師のその日の数 (セルの講師プルダウンの「(その日4/6 他2 超過)」の中身)。
//
// 画面のプルダウンの付記と、紙面 (🖨 印刷 / 🖨 まとめて) の講師欄の付記
// (2026-12-01) は同じこの関数で作る。紙面用に別の計算を書き起こさないこと
// (数がプルダウンと食い違う)。
//
//   - その日N/M: その日のコマ数 (全タブ + 他学年セッション。1 件 = 1 コマ) / その講師の日上限
//   - 他K: うち他学年セッション
//   - 超過: この講師が入っていないセルで上限に達している = 入れると超える
//     (入っているセルの講師には付かない。上限を超えて入っていれば N > M で分かる)
//
// 出勤可能調査の ○△? と移動の注意 [移動30分] は画面のプルダウンだけ (紙面には出さない)。
import { makeExternalKey } from './scheduleKey';
import { resolveTeacherDailyLimit } from '../logic/constraints/teacherConstraints';
import type { TeacherDailyCount } from './analysisHelpers';
import type { Teacher } from '../types';

export interface TeacherDayLoad {
  total: number;
  external: number;
  limit: number;
  /** その日の数が上限に達している (プルダウンの警告色) */
  atLimit: boolean;
  /** 入れると上限を超える (この講師が入っていないセルだけ) */
  wouldExceed: boolean;
  /** 「その日4/6 他2 超過」 */
  text: string;
}

const EMPTY_DAILY: TeacherDailyCount = { current: 0, external: 0, total: 0 };

export function teacherDayLoad(
  teacher: Teacher,
  { dateLabel, cellTeacher, teacherDailyCounts, maxDailyHours }: {
    dateLabel: string;
    /** このセルに入っている講師 (超過は入っていない講師だけに付ける) */
    cellTeacher: string | undefined;
    teacherDailyCounts: Record<string, TeacherDailyCount> | undefined;
    maxDailyHours: number;
  },
): TeacherDayLoad {
  const daily = teacherDailyCounts?.[makeExternalKey(dateLabel, teacher.name)] || EMPTY_DAILY;
  const limit = resolveTeacherDailyLimit(teacher, maxDailyHours);
  const total = daily.total || 0;
  const external = daily.external || 0;
  const atLimit = total >= limit;
  const wouldExceed = cellTeacher !== teacher.name && atLimit;
  const text = `その日${total}/${limit}${external > 0 ? ` 他${external}` : ''}${wouldExceed ? ' 超過' : ''}`;
  return { total, external, limit, atLimit, wouldExceed, text };
}
