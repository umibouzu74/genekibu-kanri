import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { WEEKDAYS } from "../../constants/schools";
import { useSheetBatchPrint } from "../../hooks/useSheetBatchPrint";
import { fmtDate, fmtMD, isValidDateStr, parseLocalDate } from "../../utils/dateHelpers";
import { awaysOnDate } from "../../utils/teacherAway";
import {
  TIMELINE_PAPERS,
  buildTeacherDayTimeline,
  formatTimelineDate,
  noticeLineCount,
  timelinePrintFit,
} from "../../utils/teacherDayTimeline";
import { datesInRange } from "../../utils/teachingMinutes";
import { TeacherDayTimeline } from "./TeacherDayTimeline";
import { TEACHER_DAY_CSS, TEACHER_DAY_PAGE_RULE } from "./teacherDayStyle";

// 講師別の 1 日タイムライン + 操作欄 (日付の前後・日付選択・全員表示・紙の大きさ・
// 教科ごとに改ページ・印刷・期間でまとめて印刷)。閲覧・印刷専用で、何も書き込まない
// (閲覧者も使える)。
//
// **入力は「期間 → 日付ごとのコマ一覧」の関数 (lessonsForRange)** と、講師の並べ方に
// 使う読み取り専用のデータだけ。どの画面からも呼べる (講習時間割作成の「講師別 (1日)」
// が最初の呼び出し元 = timetable-builder/components/TeacherDayView)。コマの集め方は
// utils/teacherDayLessons.collectDayLessons。
//
// 印刷は PrintButton (window.print) 系統 (CLAUDE.md「印刷システムの二系統」)。紙の向きは
// 横、紙の大きさは @page に書かず「紙の大きさ」の切替で段の高さを見積もる (年間カレンダーと
// 同じ。用紙は印刷ダイアログで選ぶ)。期間でまとめて印刷は、印刷専用の欄に日ごとの紙面を
// 並べてから window.print() (hooks/useSheetBatchPrint。popup を開かない)。
//
// 見ている日・全員表示・紙の大きさ・改ページは sessionStorage (storageKey。人が選んだ
// 表示の好み。使用統計は取らない)。

const MAX_BATCH_DAYS = 92;
const PAPER_OPTIONS = [
  { key: "a4", label: "A4", title: "A4 横に 1 日 1 枚" },
  {
    key: "large",
    label: "B4・A3",
    title: "B4・A3 横を前提に段を高く・字を大きくする。用紙は印刷ダイアログで選ぶ",
  },
];

function readStored(storageKey) {
  if (!storageKey) return {};
  try {
    const raw = sessionStorage.getItem(storageKey);
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

const shiftDate = (date, days) => {
  const d = parseLocalDate(date);
  if (!d) return date;
  d.setDate(d.getDate() + days);
  return fmtDate(d);
};

const mdw = (date) => {
  const d = parseLocalDate(date);
  return d ? `${fmtMD(date)}(${WEEKDAYS[d.getDay()]})` : date;
};

// まとめて印刷の 1 日ぶん。描き終えた日は描き直さない
const BatchDay = memo(function BatchDay({ item, optionsFor, title, paper, splitBySubject }) {
  const model = useMemo(
    () => buildTeacherDayTimeline({ date: item.date, lessons: item.lessons, ...optionsFor(item.date) }),
    [item, optionsFor]
  );
  return <TeacherDayTimeline model={model} title={title} paper={paper} splitBySubject={splitBySubject} />;
});

/**
 * @param {object} props
 * @param {(startDate: string, endDate: string) => Map<string, Array>} props.lessonsForRange
 *   期間の「日付 → その日のコマ一覧」(utils/teacherDayLessons.collectDayLessons)
 * @param {string} [props.title] 紙面の見出しに添える名前 (「2026 冬期講習」)
 * @param {string} props.todayStr 今日 "YYYY-MM-DD"
 * @param {string[]} [props.courseDates] 講習の日 (昇順)。最初に開く日・日付の候補・
 *   まとめて印刷の既定の期間に使う
 * @param {Array} [props.subjects] 本体の教科マスタ
 * @param {Record<string,string>} [props.teacherKana]
 * @param {(name: string, date: string) => string} [props.categoryOf] 講師の所属
 * @param {Set<string>} [props.partTimeNames]
 * @param {string[]} [props.rosterNames] 全員表示で並べる講師
 * @param {(name: string) => string[]} [props.subjectsOf] 講師の担当教科
 * @param {object} [props.travel] 移動時間の設定
 * @param {(name: string, date: string) => boolean} [props.isReturnTeacher]
 * @param {Array} [props.teacherAways] 講師の不在期間
 * @param {string} [props.storageKey] sessionStorage のキー
 * @param {(msg: string, kind?: string) => void} [props.onNotify] 通知 (まとめて印刷の結果)
 * @param {string} [props.stickyTop] 時間軸の行をページのスクロールに付いて来させるときの
 *   top (CSS の長さ。講習時間割作成は固定したツールバーの真下)。空なら貼り付けない
 */
export function TeacherDayBoard({
  lessonsForRange,
  title = "",
  todayStr,
  courseDates = [],
  subjects,
  teacherKana,
  categoryOf,
  partTimeNames,
  rosterNames,
  subjectsOf,
  travel,
  isReturnTeacher,
  teacherAways,
  storageKey = "",
  onNotify,
  stickyTop = "",
}) {
  const stored = useMemo(() => readStored(storageKey), [storageKey]);
  // 最初に開く日: 前に見ていた日 → 今日以降で最初の講習の日 → 講習の最初の日 → 今日
  const initialDate = () => {
    if (isValidDateStr(stored.date)) return stored.date;
    const next = courseDates.find((d) => d >= todayStr);
    return next || courseDates[0] || todayStr;
  };
  const [date, setDate] = useState(initialDate);
  const [showAll, setShowAll] = useState(!!stored.showAll);
  const [paper, setPaper] = useState(stored.paper === "large" ? "large" : "a4");
  const [splitBySubject, setSplitBySubject] = useState(!!stored.split);
  useEffect(() => {
    if (!storageKey) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ date, showAll, paper, split: splitBySubject }));
    } catch {
      // 保存できなくても表示は変わらない
    }
  }, [storageKey, date, showAll, paper, splitBySubject]);

  // 並べ方の材料 (日付で変わるのは所属の年度・不在期間・「戻り」の講師)
  const optionsFor = useCallback(
    (d) => ({
      subjects,
      teacherKana,
      categoryOf: categoryOf ? (name) => categoryOf(name, d) : undefined,
      partTimeNames,
      rosterNames,
      subjectsOf,
      showAll,
      travel,
      isReturnTeacher: isReturnTeacher ? (name) => isReturnTeacher(name, d) : undefined,
      aways: awaysOnDate(teacherAways, d),
    }),
    [subjects, teacherKana, categoryOf, partTimeNames, rosterNames, subjectsOf, showAll, travel, isReturnTeacher, teacherAways]
  );

  const lessons = useMemo(() => lessonsForRange(date, date).get(date) || [], [lessonsForRange, date]);
  const model = useMemo(
    () => buildTeacherDayTimeline({ date, lessons, ...optionsFor(date) }),
    [date, lessons, optionsFor]
  );

  // ── 紙面に収まるかの目安 ──
  const fitText = useMemo(() => {
    const { counts, groups, notices } = model;
    if (groups.length === 0) return null;
    const paperLabel = TIMELINE_PAPERS[paper].label;
    if (splitBySubject) {
      const worst = groups.reduce(
        (w, g) => {
          const f = timelinePrintFit({ lanes: g.lanes, groupCount: 1, paper });
          return f.laneMm < w.laneMm ? f : w;
        },
        { laneMm: Infinity, fontPt: 10, fits: true, small: false }
      );
      return {
        warn: !worst.fits || worst.small,
        text: `${counts.lanes} 行・教科ごとに ${groups.length} 枚 (${paperLabel} 横)。字の目安 約 ${worst.fontPt}pt`,
      };
    }
    const fit = timelinePrintFit({
      lanes: counts.lanes,
      groupCount: groups.length,
      noticeLines: noticeLineCount(notices),
      paper,
    });
    if (!fit.fits) {
      return {
        warn: true,
        text: `${counts.lanes} 行あり、${paperLabel} 横 1 枚に収まらない見込みです (2 枚目に続きます)。「教科ごとに改ページ」${paper === "a4" ? "か「B4・A3」" : ""}を選んでください`,
      };
    }
    if (fit.small) {
      return {
        warn: true,
        text: `${counts.lanes} 行。${paperLabel} 横 1 枚に収まりますが字が小さくなります (約 ${fit.fontPt}pt)。${paper === "a4" ? "「B4・A3」か" : ""}「教科ごとに改ページ」も選べます`,
      };
    }
    return { warn: false, text: `${counts.lanes} 行。${paperLabel} 横 1 枚に収まります (字の目安 約 ${fit.fontPt}pt)` };
  }, [model, paper, splitBySubject]);

  // ── 期間でまとめて印刷 ──
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchFrom, setBatchFrom] = useState(() => courseDates[0] || date);
  const [batchTo, setBatchTo] = useState(() => courseDates[courseDates.length - 1] || date);
  const [onlyWithLessons, setOnlyWithLessons] = useState(true);
  const { items: batchItems, progress, run, abort } = useSheetBatchPrint();
  const batchRange = useMemo(() => datesInRange(batchFrom, batchTo, MAX_BATCH_DAYS), [batchFrom, batchTo]);
  const batchError =
    !isValidDateStr(batchFrom) || !isValidDateStr(batchTo)
      ? "開始日と終了日を入れてください"
      : batchTo < batchFrom
        ? "終了日が開始日より前です"
        : batchRange.truncated
          ? `一度に刷れるのは ${MAX_BATCH_DAYS} 日までです`
          : "";
  const startBatch = async () => {
    if (batchError) return;
    const byDate = lessonsForRange(batchFrom, batchTo);
    const items = batchRange.dates
      .map((d) => ({ date: d, lessons: byDate.get(d) || [] }))
      .filter((it) => !onlyWithLessons || it.lessons.length > 0);
    if (items.length === 0) {
      onNotify?.("この期間にコマのある日がありません", "warning");
      return;
    }
    const result = await run(items, {
      label: (it) => mdw(it.date),
      beforePrint: () => setBatchOpen(false),
    });
    if (result.status === "aborted") onNotify?.("まとめて印刷を中断しました", "warning");
    else if (result.status === "printed") {
      onNotify?.(`まとめて印刷: ${result.count} 日分を印刷ダイアログに送りました`, "success");
    }
  };

  return (
    <div
      className={`tdl-board${batchItems ? " tdl-board--batching" : ""}`}
      // トップバーの 🖨 (popup) で刷ったときの印刷ジョブ名
      data-print-title={`講師別タイムライン ${formatTimelineDate(date)}`}
    >
      <style>{TEACHER_DAY_CSS}</style>
      <style>{TEACHER_DAY_PAGE_RULE}</style>

      <div className="tdl-controls no-print" role="toolbar" aria-label="講師別タイムラインの操作">
        <span className="tdl-controls-group">
          <button type="button" className="tdl-btn" onClick={() => setDate((d) => shiftDate(d, -1))} aria-label="前の日">
            ◀
          </button>
          <input
            type="date"
            className="tdl-input"
            value={date}
            onChange={(e) => isValidDateStr(e.target.value) && setDate(e.target.value)}
            aria-label="表示する日"
          />
          <button type="button" className="tdl-btn" onClick={() => setDate((d) => shiftDate(d, 1))} aria-label="次の日">
            ▶
          </button>
          <button type="button" className="tdl-btn" onClick={() => setDate(todayStr)} disabled={date === todayStr}>
            今日
          </button>
          {courseDates.length > 0 && (
            <select
              className="tdl-input"
              value={courseDates.includes(date) ? date : ""}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              aria-label="講習の日から選ぶ"
            >
              <option value="">講習の日から選ぶ</option>
              {courseDates.map((d) => (
                <option key={d} value={d}>
                  {mdw(d)}
                </option>
              ))}
            </select>
          )}
        </span>
        <label className="tdl-check" title="その日にコマの無い講師も、担当教科のところに出します">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          全員表示
        </label>
        <span className="tdl-controls-group" role="group" aria-label="紙の大きさ">
          紙の大きさ
          {PAPER_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="tdl-btn"
              aria-pressed={paper === p.key}
              title={p.title}
              onClick={() => setPaper(p.key)}
            >
              {p.label}
            </button>
          ))}
        </span>
        <label className="tdl-check" title="紙面で教科 (英語・数学…) ごとにページを分けます">
          <input
            type="checkbox"
            checked={splitBySubject}
            onChange={(e) => setSplitBySubject(e.target.checked)}
          />
          教科ごとに改ページ
        </label>
        <span className="tdl-controls-group">
          <button
            type="button"
            className="tdl-btn tdl-btn--primary"
            onClick={() => window.print()}
            title="表示中の 1 日を印刷 (横向き)"
          >
            🖨 印刷
          </button>
          <button
            type="button"
            className="tdl-btn"
            aria-expanded={batchOpen}
            onClick={() => setBatchOpen((v) => !v)}
            title="期間を指定して、1 日 1 枚でまとめて印刷"
          >
            🖨 期間でまとめて
          </button>
        </span>
      </div>

      {batchOpen && (
        <div className="tdl-panel no-print" role="group" aria-label="期間でまとめて印刷">
          <div className="tdl-panel-row">
            <label className="tdl-check">
              開始日
              <input
                type="date"
                className="tdl-input"
                value={batchFrom}
                onChange={(e) => setBatchFrom(e.target.value)}
                disabled={!!progress}
              />
            </label>
            <label className="tdl-check">
              終了日
              <input
                type="date"
                className="tdl-input"
                value={batchTo}
                onChange={(e) => setBatchTo(e.target.value)}
                disabled={!!progress}
              />
            </label>
            <label className="tdl-check">
              <input
                type="checkbox"
                checked={onlyWithLessons}
                onChange={(e) => setOnlyWithLessons(e.target.checked)}
                disabled={!!progress}
              />
              コマのある日だけ
            </label>
          </div>
          <div className="tdl-panel-row">
            {progress ? (
              <>
                <span role="status">
                  紙面を作っています… {progress.current} / {progress.total} {progress.name}
                </span>
                <button type="button" className="tdl-btn" onClick={abort}>
                  中断
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="tdl-btn tdl-btn--primary"
                  onClick={startBatch}
                  disabled={!!batchError}
                >
                  🖨 この期間を印刷
                </button>
                <span>
                  {batchError ||
                    `1 日 1 枚 (全員表示・紙の大きさ・教科ごとに改ページは上の設定のまま)。${batchRange.dates.length} 日間`}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {fitText && (
        <p className={`tdl-hint no-print${fitText.warn ? " tdl-hint--warn" : ""}`} role="status">
          🖨 {fitText.text}
        </p>
      )}

      <div className="tdl-main">
        <TeacherDayTimeline
          model={model}
          title={title}
          paper={paper}
          splitBySubject={splitBySubject}
          stickyTop={stickyTop}
        />
      </div>

      {/* 期間でまとめて印刷の紙面 (印刷専用の欄。印刷が終わると消える) */}
      {batchItems && (
        <div className="tdl-batch" aria-hidden="true">
          {batchItems.map((item) => (
            <BatchDay
              key={item.date}
              item={item}
              optionsFor={optionsFor}
              title={title}
              paper={paper}
              splitBySubject={splitBySubject}
            />
          ))}
        </div>
      )}
    </div>
  );
}
