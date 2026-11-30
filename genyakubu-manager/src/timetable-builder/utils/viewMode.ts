// 講習時間割作成の表示の切替 (2026-11-30)。
//   grid       … 時間割 (タブごとのグリッド。組む画面)
//   teacherDay … 講師別 (1日)。全タブ + 高校・予備校の講習 + 通常授業を合算した、
//                閲覧・印刷用のタイムライン (本体の components/teacherDay)
// project には持たせない (activeTabId と違って保存・同期しない。切り替えるたびに
// LocalStorage と Firebase へ書かないため。閲覧者も切り替えられる)。リロードでは保ち、
// 新しいタブでは時間割から (sessionStorage)。
export type BuilderViewMode = 'grid' | 'teacherDay';

export const BUILDER_VIEW_MODES: ReadonlyArray<{ key: BuilderViewMode; label: string; title: string }> = Object.freeze([
  { key: 'grid', label: '時間割', title: 'タブごとの時間割 (組む画面)' },
  {
    key: 'teacherDay',
    label: '講師別（1日）',
    title: '1 日ごとに、縦 = 講師・横 = 時間で全タブと高校・予備校の講習・通常授業を合算して見る (閲覧・印刷用)',
  },
]);

export const SS_BUILDER_VIEW_MODE = 'builder.view_mode';
/** 講師別 (1日) の見ている日・全員表示など (季節ごと) */
export const teacherDayStorageKey = (season: string): string => `builder.teacher_day.${season}`;

export function readViewMode(): BuilderViewMode {
  try {
    return sessionStorage.getItem(SS_BUILDER_VIEW_MODE) === 'teacherDay' ? 'teacherDay' : 'grid';
  } catch {
    return 'grid';
  }
}

export function writeViewMode(mode: BuilderViewMode): void {
  try {
    sessionStorage.setItem(SS_BUILDER_VIEW_MODE, mode);
  } catch {
    // 保存できなくても切替そのものは効く
  }
}
