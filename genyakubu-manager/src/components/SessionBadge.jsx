import { formatSessionNumber } from "../utils/sessionCount";
import {
  SESSION_OVERRIDE_COLOR,
  SESSION_OVERRIDE_MARK,
  sessionBadgeTitle,
  sessionOverrideSummary,
} from "../utils/sessionOverrideDisplay";

/**
 * 第N回のバッジ。各画面の見た目 (style) はそのまま受け取り、回数補正のある回
 * だけ 紫 + 「補」の印にする (白黒の紙面でも印で分かる)。補正の説明は title に
 * (要約・メモ・登録日)。
 *
 * - 補正の無い回は従来どおり: title / aria-label は「第N回」
 * - 「カウントしない」補正で表示する番号も無い日は「補」だけのバッジを出す
 *   (何も出さないと補正があることに気付けない)
 *
 * @param {object} props
 * @param {number} props.n 表示する回数 (buildSessionCountMap の値)
 * @param {{override: object, baseNumber: number} | null} [props.info]
 *   buildSessionOverrideInfoMap の値 (補正の無いコマは undefined)
 * @param {object} [props.style] その画面のバッジの見た目
 * @param {string} [props.className]
 */
export function SessionBadge({ n, info, style, className }) {
  const overridden = !!info?.override;
  if (!(n > 0) && !overridden) return null;
  const title = sessionBadgeTitle(n, info);
  return (
    <span
      className={className}
      title={title}
      aria-label={overridden ? sessionOverrideSummary(n, info) : `第${n}回`}
      data-session-override={overridden ? info.override.mode || "set" : undefined}
      style={
        overridden
          ? {
              ...style,
              background: SESSION_OVERRIDE_COLOR,
              color: "#fff",
              // 白黒の紙面でも塗りの違いが分かるように枠を二重に
              boxShadow: `0 0 0 1px #fff, 0 0 0 2px ${SESSION_OVERRIDE_COLOR}`,
              printColorAdjust: "exact",
              WebkitPrintColorAdjust: "exact",
            }
          : style
      }
    >
      {n > 0 ? formatSessionNumber(n) : null}
      {overridden && (
        <span
          aria-hidden="true"
          style={{
            fontSize: "0.75em",
            fontWeight: 800,
            marginLeft: n > 0 ? 1 : 0,
            verticalAlign: "top",
          }}
        >
          {SESSION_OVERRIDE_MARK}
        </span>
      )}
    </span>
  );
}
