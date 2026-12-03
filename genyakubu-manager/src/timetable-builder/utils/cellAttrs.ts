// 講習の時間割のセルに付ける位置の属性 (2026-12-03)。Claude in Chrome などが
// 「1/14 の 1 限の 3SS」を DOM から探せるように data-date / data-period / data-class /
// data-tab を付ける (components/ScheduleCell)。画面の見た目は変えない
/** セルの data-date: 日付ラベル「1/14(水)」から曜日を外した「1/14」 */
export function cellDateAttr(label: string): string {
  return String(label || '').replace(/[（(].*$/, '').trim();
}

/** セルの data-period: 時限ラベル「1限」「1限 13:00」の数字 (無ければラベルのまま) */
export function cellPeriodAttr(label: string): string {
  const m = String(label || '').match(/(\d+)\s*限/) || String(label || '').match(/^\s*(\d+)/);
  return m ? m[1] : String(label || '');
}
