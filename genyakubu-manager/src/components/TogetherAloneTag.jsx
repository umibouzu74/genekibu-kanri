import { togetherAloneLabel, togetherAloneTitle } from "../utils/togetherSlots";

// いっしょに行うコマ (utils/togetherSlots) のうち、その日は片方だけ実施の
// コマに添える小さなタグ (「高のみ」「中のみ」)。両方実施の日・結び付けの
// 無いコマには何も出さない。紙面にも出す (その日だけの事情なので)。
export function TogetherAloneTag({ slot, style }) {
  const label = togetherAloneLabel(slot);
  if (!label) return null;
  return (
    <span
      className="together-alone-tag"
      title={togetherAloneTitle(slot)}
      style={{
        display: "inline-block",
        marginLeft: 3,
        padding: "0 3px",
        border: "1px solid #8a8a8a",
        borderRadius: 2,
        color: "#555",
        background: "#fff",
        fontSize: 8,
        fontWeight: 700,
        lineHeight: 1.3,
        whiteSpace: "nowrap",
        verticalAlign: "middle",
        ...style,
      }}
    >
      {label}
    </span>
  );
}
