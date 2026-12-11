// 合同の相手の科目 (absenceHelpers.combineSubjectDisplay の値) を出す。
// 隔週の複合教科は、その日にやる科目を太字、やらない方を括弧つきの薄い灰色で
// 添える (B 週「(英/)数」、A 週「英(/数)」)。括弧を付けるのは、白黒の紙面や
// 色の見分けにくい人にも「やらない方」と読めるようにするため。
// 分けない科目 (隔週でないコマ・週が決まらない) はそのまま出す。

export const COMBINE_SUBJECT_DIM_COLOR = "#9a9a9a";

/**
 * @param {{display: {before: string, subject: string, after: string}}} props
 */
export function CombineSubjectText({ display }) {
  if (!display) return null;
  const { before, subject, after } = display;
  if (!before && !after) return <>{subject}</>;
  const dim = { color: COMBINE_SUBJECT_DIM_COLOR, fontWeight: 400 };
  const raw = `${before}${subject}${after}`;
  return (
    <span title={`隔週の ${raw}（この日は ${subject}）`}>
      {before && <span style={dim}>({before})</span>}
      <span style={{ fontWeight: 800 }}>{subject}</span>
      {after && <span style={dim}>({after})</span>}
    </span>
  );
}
