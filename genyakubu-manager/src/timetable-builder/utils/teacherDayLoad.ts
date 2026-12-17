// 講師のその日の数 (セルの講師プルダウンの「(その日4/6 他2 超過)」の中身)。
//
// 画面のプルダウンの付記と、紙面 (🖨 印刷 / 🖨 まとめて) の講師欄の付記
// (2026-12-01) は同じこの関数で作る。紙面用に別の計算を書き起こさないこと
// (数がプルダウンと食い違う)。
//
//   - その日N/M: その日のコマ数 (全タブ + 他学年セッション。1 件 = 1 コマ) / その講師の日上限
//   - 通常R: その日に本体で教える授業 (通常授業・代行・追加授業、2026-12-17)。N には足さない
//     (上限・超過の判定も変えない)。数は NG:通常 と同じ regularBusy から
//     (autoNg.regularLessonCount = 授業時間の集計・バイト出勤表と同じ数え方)。0 なら出さない
//   - 他K: うち他学年セッション (予備校・高校の講習)。通常とは分ける
//   - 超過: この講師が入っていないセルで上限に達している = 入れると超える
//     (入っているセルの講師には付かない。上限を超えて入っていれば N > M で分かる)
//
// 出勤可能調査の ○△? と移動の注意 [移動30分] は画面のプルダウンだけ (紙面には出さない)。
import { makeExternalKey } from './scheduleKey';
import { regularLessonCount } from './autoNg';
import type { RegularBusy } from './autoNg';
import { resolveTeacherDailyLimit } from '../logic/constraints/teacherConstraints';
import type { TeacherDailyCount } from './analysisHelpers';
import type { Teacher } from '../types';

export interface TeacherDayLoad {
  total: number;
  external: number;
  limit: number;
  /** その日に本体で教える授業の数 (通常授業・代行・追加授業。total には入らない) */
  regular: number;
  /** その日の数が上限に達している (プルダウンの警告色) */
  atLimit: boolean;
  /** 入れると上限を超える (この講師が入っていないセルだけ) */
  wouldExceed: boolean;
  /** 「その日4/6 通常1 他2 超過」 */
  text: string;
}

const EMPTY_DAILY: TeacherDailyCount = { current: 0, external: 0, total: 0 };

export function teacherDayLoad(
  teacher: Teacher,
  { dateLabel, cellTeacher, teacherDailyCounts, maxDailyHours, regularBusy }: {
    dateLabel: string;
    /** このセルに入っている講師 (超過は入っていない講師だけに付ける) */
    cellTeacher: string | undefined;
    teacherDailyCounts: Record<string, TeacherDailyCount> | undefined;
    maxDailyHours: number;
    /** 本体の通常授業 (analysis.regularBusy)。省略なら「通常」を出さない */
    regularBusy?: RegularBusy | null;
  },
): TeacherDayLoad {
  const daily = teacherDailyCounts?.[makeExternalKey(dateLabel, teacher.name)] || EMPTY_DAILY;
  const limit = resolveTeacherDailyLimit(teacher, maxDailyHours);
  const total = daily.total || 0;
  const external = daily.external || 0;
  const regular = regularLessonCount(regularBusy, teacher.name, dateLabel);
  const atLimit = total >= limit;
  const wouldExceed = cellTeacher !== teacher.name && atLimit;
  const text = `その日${total}/${limit}${regular > 0 ? ` 通常${regular}` : ''}${external > 0 ? ` 他${external}` : ''}${wouldExceed ? ' 超過' : ''}`;
  return { total, external, regular, limit, atLimit, wouldExceed, text };
}
