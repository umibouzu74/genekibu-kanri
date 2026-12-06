import { useMemo, useState } from "react";
import { useToday } from "../../hooks/useToday";
import { useSessionCtx } from "../../hooks/useSessionCtx";
import { useToasts } from "../../hooks/useToasts";
import { Modal } from "../Modal";
import { PrintButton } from "../PrintButton";
import { S, colors } from "../../styles/common";
import {
  buildTextProgress,
  defaultTextProgressTerm,
  formatMDWeekday,
  termHeadingLabel,
  textProgressTermCandidates,
} from "../../utils/textProgress";
import { textProgressCourseDays } from "../../utils/textProgressCourseDays";
import { TEXT_PROGRESS_NOTE_MAX, setTextProgressNote } from "../../utils/textProgressNotes";
import { TEST_ROTATION, rotationSubjects, sortByRotation } from "../../utils/testRotation";
import { setFuzokuTestEntry } from "../../utils/fuzokuPlan";

// ─── テキスト進度表 (中学 中1・中2) ──────────────────────────────────
// 3学期の時間割から、1 日 3 行 × クラスのマスに「教科 1 文字 + 回数」を並べた
// 進度表を出す (以前は Excel に手入力)。組み立ては utils/textProgress (回数・
// 休講・振替・確テのローテーションは既存の計算をそのまま使う)。
//
// 印刷系統: PrintButton (window.print)。紙面は 1 月｜2 月 を左右に、3 月をその
// 下のページに (見本の 26_テキスト進度表.xlsx の「1-3」シートと同じ)。紙の大きさは
// @page に書かない (年間カレンダーと同じ。見本は B4 縦)。凡例 (曜日別の時間割) は
// 見本でも印刷範囲の外なので紙面に出さない。
//
// 管理者は 確テ (本科) の科目を手で決められる (保存は附属と同じ fuzokuPlan.tests、
// 学年 中1 / 中2) のと、日付ごとの注記を書ける。閲覧者 (経理など) は見る・印刷・
// Excel だけ。

export const SS_TERM_KEY = "genyakubu:textProgressTerm";

function loadTermId() {
  try {
    const v = Number(sessionStorage.getItem(SS_TERM_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function saveTermId(id) {
  try {
    sessionStorage.setItem(SS_TERM_KEY, String(id));
  } catch {
    /* quota / private mode */
  }
}

const LINE = "1px solid #8a8a94";
const STRONG = "2px solid #333";
const DOUBLE = "3px double #333";
const GRAY = "#bfbfbf";
const ROW_PX = 18;
// 行をまたぐマスの高さ (中身が全部ほかの行から伸びている行が潰れないように)
const spanProps = (rows) =>
  rows > 1 ? { className: "tp-span", style: { "--tp-rows": rows, height: rows * ROW_PX } } : { className: undefined, style: {} };

const PRINT_CSS = `
.tp-print-only { display: none; }
@media print {
  @page { size: portrait; margin: 8mm 6mm; }
  .tp-print-only { display: block; }
  .tp-page { break-after: page; page-break-after: always; gap: 3mm !important; }
  .tp-page:last-of-type { break-after: auto; page-break-after: auto; }
  .tp-month { flex: 0 0 calc(50% - 1.5mm) !important; min-width: 0 !important; }
  .tp-table { width: 100% !important; }
  .tp-table th, .tp-table td { font-size: 6.5pt !important; padding: 0 1px !important; }
  .tp-table tr, .tp-table td { height: 3.3mm !important; }
  .tp-table td.tp-span { height: calc(3.3mm * var(--tp-rows)) !important; }
  .tp-table .tp-big, .tp-table .tp-label { font-size: 8pt !important; }
  .tp-table .tp-small { font-size: 6pt !important; }
  .tp-table th.tp-head { height: 3.3mm !important; }
  .tp-table button { all: unset; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

// 列の左の罫線: 学年 (本科) とプレップの始まり = 二重線、附中の始まり = 太線
function columnBorders(groups, columnCount) {
  const out = new Array(columnCount).fill(LINE);
  for (const g of groups) out[g.c0] = g.kind === "fuzoku" ? STRONG : DOUBLE;
  return out;
}

// 1 日ぶんのマス: rows × cols。開始のマスに item、覆われたマスは "covered"
function dayGrid(day, columnCount) {
  const grid = Array.from({ length: day.rows }, () => new Array(columnCount).fill(null));
  for (const it of day.items) {
    let free = true;
    for (let r = it.r0; r <= it.r1 && free; r++) {
      for (let c = it.c0; c <= it.c1; c++) if (!grid[r] || grid[r][c] !== null) free = false;
    }
    if (!free) continue; // 重なり (起きない想定)。先に置いた方を残す
    for (let r = it.r0; r <= it.r1; r++) for (let c = it.c0; c <= it.c1; c++) grid[r][c] = "covered";
    grid[it.r0][it.c0] = it;
  }
  return grid;
}

function itemStyle(item) {
  switch (item.kind) {
    case "note":
      return { color: "#d00", textAlign: "left", fontSize: 11, whiteSpace: "normal", lineHeight: 1.2 };
    case "big":
      return { fontSize: 14, fontWeight: 700, letterSpacing: 1 };
    case "label":
      return { fontSize: 14, fontWeight: 700, letterSpacing: 2 };
    case "labelSmall":
    case "off":
      return { fontSize: 11 };
    case "orientation":
      return { fontSize: 10 };
    default:
      return { fontSize: 12 };
  }
}

const itemClass = (item) =>
  item.kind === "big" ? "tp-big" : item.kind === "label" ? "tp-label" : ["note", "off", "labelSmall", "orientation"].includes(item.kind) ? "tp-small" : undefined;

function ItemContent({ item, canEditTest, onEditTest }) {
  const body =
    item.kind === "big" && item.notes?.length > 0 ? (
      <>
        <div>{item.text}</div>
        {item.notes.map((n, i) => (
          <div key={i} style={{ color: "#d00", fontSize: 11, fontWeight: 400, letterSpacing: 0 }}>
            {n}
          </div>
        ))}
      </>
    ) : (
      item.text
    );
  if (item.kind === "test" && canEditTest && item.edit) {
    const label = item.text || "なし";
    return (
      <button
        type="button"
        onClick={() => onEditTest(item.edit)}
        aria-label={`${formatMDWeekday(item.edit.date)} ${item.edit.grade} の確テ: ${label}`}
        title={item.edit.res?.kind === "manual" ? "手で決めた科目 (クリックで変更)" : "クリックで科目を決める"}
        style={{
          background: "none",
          border: "none",
          padding: 0,
          font: "inherit",
          cursor: "pointer",
          width: "100%",
          fontWeight: item.edit.res?.kind === "manual" ? 800 : 400,
          color: item.text ? "inherit" : colors.inkSubtle,
        }}
      >
        {item.text || <span className="no-print">なし</span>}
      </button>
    );
  }
  return body;
}

function MonthTable({ month, groups, columns, isAdmin, onEditTest, onEditNote }) {
  const borders = columnBorders(groups, columns.length);
  const totalRows = month.days.reduce((n, d) => n + d.rows, 0);
  const th = (extra) => ({
    border: LINE,
    background: "#f3f3f6",
    fontWeight: 700,
    fontSize: 12,
    padding: "1px 2px",
    textAlign: "center",
    whiteSpace: "nowrap",
    ...extra,
  });
  const gradeGroups = [];
  for (const g of groups) {
    if (g.kind === "prep") continue;
    const last = gradeGroups[gradeGroups.length - 1];
    if (last && last.grade === g.grade) last.c1 = g.c1;
    else gradeGroups.push({ grade: g.grade, c0: g.c0, c1: g.c1 });
  }
  const prep = groups.find((g) => g.kind === "prep");
  const fullWidth = (s) => String(s).replace(/[0-9A-Za-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

  return (
    <div className="tp-month" style={{ flex: "0 0 auto", minWidth: 0 }}>
      <table
        className="tp-table"
        aria-label={`${month.year}年${month.month}月のテキスト進度表`}
        style={{ borderCollapse: "collapse", tableLayout: "fixed", width: (columns.length + 3) * 40, border: STRONG }}
      >
        <colgroup>
          <col style={{ width: 28 }} />
          <col style={{ width: 30 }} />
          <col style={{ width: 28 }} />
          {columns.map((c) => (
            <col key={c.key} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className="tp-head" colSpan={3} style={th()}>
              {"学\u3000年"}
            </th>
            {gradeGroups.map((g) => (
              <th key={g.grade} className="tp-head" colSpan={g.c1 - g.c0 + 1} style={th({ borderLeft: borders[g.c0] })}>
                {fullWidth(g.grade).replace(/^中/, "中　")}
              </th>
            ))}
            {prep && (
              <th
                className="tp-head"
                rowSpan={3}
                style={th({ borderLeft: borders[prep.c0], fontSize: 10, whiteSpace: "normal", lineHeight: 1.1 })}
              >
                プレップ
              </th>
            )}
          </tr>
          <tr>
            <th className="tp-head" colSpan={3} style={th()}>
              {"コ\u3000ー\u3000ス"}
            </th>
            {groups
              .filter((g) => g.kind !== "prep")
              .map((g) => (
                <th key={g.key} className="tp-head" colSpan={g.c1 - g.c0 + 1} style={th({ borderLeft: borders[g.c0] })}>
                  {g.kind === "fuzoku" ? "附中" : "本科"}
                </th>
              ))}
          </tr>
          <tr>
            <th className="tp-head" colSpan={3} style={th()}>
              {"ク\u3000ラ\u3000ス"}
            </th>
            {columns.map((c, ci) =>
              prep && ci === prep.c0 ? null : (
                <th key={c.key} className="tp-head" style={th({ borderLeft: borders[ci] })}>
                  {c.label}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {month.days.flatMap((day, di) => {
            const grid = dayGrid(day, columns.length);
            const bg = day.gray ? GRAY : undefined;
            return grid.map((row, r) => {
              const top = r === 0 ? LINE : "none";
              return (
                <tr key={`${day.date}-${r}`} style={{ height: ROW_PX }}>
                  {di === 0 && r === 0 && (
                    <td
                      rowSpan={totalRows}
                      className="tp-span"
                      style={{
                        "--tp-rows": totalRows,
                        border: LINE,
                        textAlign: "center",
                        verticalAlign: "middle",
                        writingMode: "vertical-rl",
                        fontSize: 14,
                        fontWeight: 700,
                        letterSpacing: 24,
                      }}
                    >
                      {fullWidth(month.month)}月
                    </td>
                  )}
                  {r === 0 && (
                    <>
                      <td
                        rowSpan={day.rows}
                        className={spanProps(day.rows).className}
                        style={{ ...spanProps(day.rows).style, border: LINE, borderTop: LINE, textAlign: "center", background: bg, fontSize: 12 }}
                      >
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => onEditNote(day)}
                            aria-label={`${formatMDWeekday(day.date)} の注記${day.note ? `: ${day.note}` : "を書く"}`}
                            title="この日の注記を書く"
                            style={{ background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer", width: "100%" }}
                          >
                            {day.day}
                          </button>
                        ) : (
                          day.day
                        )}
                      </td>
                      <td
                        rowSpan={day.rows}
                        className={spanProps(day.rows).className}
                        style={{
                          ...spanProps(day.rows).style,
                          border: LINE,
                          borderTop: LINE,
                          borderRight: DOUBLE,
                          textAlign: "center",
                          background: bg,
                          fontSize: 12,
                        }}
                      >
                        {day.weekday}
                      </td>
                    </>
                  )}
                  {row.map((cell, c) => {
                    if (cell === "covered") return null;
                    const base = {
                      borderLeft: borders[c],
                      borderTop: top,
                      borderBottom: r === day.rows - 1 ? LINE : "none",
                      background: bg,
                      textAlign: "center",
                      verticalAlign: "middle",
                      height: ROW_PX,
                      padding: "0 2px",
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                    };
                    if (!cell) return <td key={c} style={base} />;
                    const rows = cell.r1 - cell.r0 + 1;
                    const sp = spanProps(rows);
                    return (
                      <td
                        key={c}
                        rowSpan={rows}
                        colSpan={cell.c1 - cell.c0 + 1}
                        className={[itemClass(cell), sp.className].filter(Boolean).join(" ") || undefined}
                        style={{
                          ...base,
                          ...sp.style,
                          borderBottom: cell.r1 === day.rows - 1 ? LINE : "none",
                          ...itemStyle(cell),
                        }}
                      >
                        <ItemContent item={cell} canEditTest={isAdmin} onEditTest={onEditTest} />
                      </td>
                    );
                  })}
                </tr>
              );
            });
          })}
        </tbody>
      </table>
      {month.footnotes.length > 0 && (
        <div style={{ fontSize: 11, color: "#d00", marginTop: 4 }}>
          {month.footnotes.map((f, i) => (
            <div key={i}>
              ※ {formatMDWeekday(f.date)} {f.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 曜日別の時間割 (凡例)。見本でも印刷範囲の外なので紙面には出さない
function Legend({ legend, groups }) {
  const byWeekday = [];
  for (const e of legend) {
    let w = byWeekday.find((x) => x.weekday === e.weekday);
    if (!w) byWeekday.push((w = { weekday: e.weekday, entries: [] }));
    w.entries.push(e);
  }
  if (byWeekday.length === 0) return null;
  const width = Math.max(...groups.filter((g) => g.kind === "main").map((g) => g.classes.length), 1);
  return (
    <aside className="no-print" aria-label="曜日別の時間割" style={{ fontSize: 12 }}>
      <div style={{ fontWeight: 800, marginBottom: 4 }}>曜日別の時間割</div>
      <table style={{ borderCollapse: "collapse" }}>
        <tbody>
          {byWeekday.flatMap((w) =>
            w.entries.flatMap((e, ei) => [
              <tr key={`${w.weekday}-${e.grade}-h`}>
                {ei === 0 && (
                  <th
                    rowSpan={w.entries.reduce((n, x) => n + x.rows.length + 1, 0)}
                    style={{ border: LINE, padding: "2px 6px", background: "#f3f3f6" }}
                  >
                    {w.weekday}
                  </th>
                )}
                <th colSpan={width} style={{ border: LINE, padding: "1px 4px", textAlign: "left", background: "#fafafa" }}>
                  {e.grade}
                  <span style={{ fontWeight: 400, color: colors.inkMuted, marginLeft: 6 }}>{e.classes.join("・")}</span>
                </th>
              </tr>,
              ...e.rows.map((cells, ri) => (
                <tr key={`${w.weekday}-${e.grade}-${ri}`}>
                  {Array.from({ length: width }, (_, i) => {
                    const cell = cells.find((x) => x.c0 === i);
                    if (cells.some((x) => x.c0 < i && x.c1 >= i)) return null;
                    if (!cell) return <td key={i} style={{ border: LINE, minWidth: 28 }} />;
                    return (
                      <td
                        key={i}
                        colSpan={cell.c1 - cell.c0 + 1}
                        style={{
                          border: LINE,
                          minWidth: 28,
                          textAlign: "center",
                          padding: "1px 4px",
                          background: cell.text.length > 1 ? "#ffcc99" : undefined,
                        }}
                      >
                        {cell.text}
                      </td>
                    );
                  })}
                </tr>
              )),
            ])
          )}
        </tbody>
      </table>
    </aside>
  );
}

function TestEditor({ edit, onSave, onClose }) {
  const res = edit.res || {};
  const selected = res.kind === "manual" || res.kind === "auto" ? res.subjects : [];
  const toggle = (subj) => {
    const next = selected.includes(subj) ? selected.filter((s) => s !== subj) : [...selected, subj];
    onSave(next.length > 0 ? { subjects: sortByRotation(next, res.posBefore) } : null);
  };
  const rotation = res.posBefore != null ? rotationSubjects(res.posBefore, 1).join(" ") : null;
  return (
    <Modal title={`${formatMDWeekday(edit.date)} ${edit.grade} の確テ`} onClose={onClose} width={420}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {TEST_ROTATION.map((subj) => (
          <button
            key={subj}
            type="button"
            aria-pressed={selected.includes(subj)}
            onClick={() => toggle(subj)}
            style={{ ...S.btn(selected.includes(subj)), padding: "4px 12px" }}
          >
            {subj}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={res.kind === "none"}
          onClick={() => onSave({ none: true })}
          style={{ ...S.btn(res.kind === "none"), padding: "4px 12px" }}
        >
          なし
        </button>
        {(res.kind === "manual" || res.kind === "none") && (
          <button type="button" onClick={() => onSave(null)} style={{ ...S.btn(false), padding: "4px 12px" }}>
            自動に戻す
          </button>
        )}
      </div>
      <p style={{ fontSize: 12, color: colors.inkMuted, margin: "10px 0 0" }}>
        {rotation ? `ローテーションでは「${rotation}」。` : ""}
        手で決めた回の次は、その最後の科目の次から 英→数→国→理→社 と回ります (附属の授業予定と同じ保存先)。
      </p>
    </Modal>
  );
}

function NoteEditor({ day, onSave, onClose }) {
  const [text, setText] = useState(day.note || "");
  return (
    <Modal title={`${formatMDWeekday(day.date)} の注記`} onClose={onClose} width={460}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(text);
        }}
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={TEXT_PROGRESS_NOTE_MAX}
          rows={3}
          placeholder="例: ※１限目テキスト回数の関係で時間割変更。"
          aria-label="注記"
          style={{ ...S.input, width: "100%", boxSizing: "border-box", fontSize: 13 }}
        />
        <div style={{ fontSize: 12, color: colors.inkMuted }}>
          進度表のその日の空いた欄に赤字で入ります (入らなければ月の下の「※」に)。
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {day.note && (
            <button type="button" onClick={() => onSave("")} style={{ ...S.btn(false), marginRight: "auto" }}>
              消す
            </button>
          )}
          <button type="button" onClick={onClose} style={S.btn(false)}>
            やめる
          </button>
          <button type="submit" style={S.btn(true)}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TextProgressView({
  slots = [],
  holidays = [],
  examPeriods = [],
  specialEvents = [],
  timetables = [],
  displayCutoff = null,
  daySchedules = [],
  adjustments = [],
  classSets = [],
  biweeklyAnchors = [],
  sessionOverrides = [],
  fuzokuPlan,
  onSaveFuzokuPlan,
  textProgressNotes,
  onSaveTextProgressNotes,
  // 講習時間割作成の冬期の project (1/7 までの「冬期講習 N日目」)
  winterProject = null,
  isAdmin = false,
}) {
  const toasts = useToasts();
  const todayStr = useToday();
  const candidates = useMemo(() => textProgressTermCandidates(timetables, slots), [timetables, slots]);
  const [termId, setTermId] = useState(loadTermId);
  const term = candidates.find((t) => t.id === termId) || defaultTextProgressTerm(candidates, todayStr);
  const [editing, setEditing] = useState(null); // {kind: "test", edit} | {kind: "note", day}
  const [exporting, setExporting] = useState(false);

  const { sessionCtx } = useSessionCtx({
    classSets,
    slots,
    displayCutoff,
    timetables,
    holidays,
    examPeriods,
    specialEvents,
    biweeklyAnchors,
    sessionOverrides,
    daySchedules,
    adjustments,
  });
  const course = useMemo(() => textProgressCourseDays(winterProject, todayStr), [winterProject, todayStr]);
  const tp = useMemo(
    () =>
      term
        ? buildTextProgress({
            term,
            slots,
            ctx: sessionCtx,
            specialEvents,
            fuzokuPlan,
            notes: textProgressNotes || {},
            courseDays: course.days,
          })
        : null,
    [term, slots, sessionCtx, specialEvents, fuzokuPlan, textProgressNotes, course]
  );

  const title = term ? `中１・２\u3000テキスト進度表（${termHeadingLabel(term.name)}）` : "テキスト進度表";
  const pages = useMemo(() => {
    const out = [];
    for (let i = 0; i < (tp?.months.length || 0); i += 2) out.push(tp.months.slice(i, i + 2));
    return out;
  }, [tp]);
  const warnings = [...(tp?.warnings || [])];
  if (course.draftOnly) {
    warnings.push(
      "冬期講習の時間割が作成中のため、1 月初めの「冬期講習 N日目」を出していません (講習時間割作成で仮確定・確定にすると出ます)"
    );
  }

  const handleTest = (edit, entry) => {
    if (!onSaveFuzokuPlan) return;
    onSaveFuzokuPlan((prev) => setFuzokuTestEntry(prev, edit.date, edit.grade, entry));
    setEditing(null);
  };
  const handleNote = (day, text) => {
    if (!onSaveTextProgressNotes) return;
    onSaveTextProgressNotes((prev) => setTextProgressNote(prev, day.date, text));
    setEditing(null);
  };
  const handleExcel = async () => {
    if (!tp || exporting) return;
    setExporting(true);
    try {
      const { downloadTextProgressExcel } = await import("../../utils/textProgressExport");
      await downloadTextProgressExcel(tp, { title });
    } catch (err) {
      console.error(err);
      toasts.error("Excel の書き出しに失敗しました");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <style>{PRINT_CSS}</style>
      <div className="no-print" style={{ ...S.panel, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>📘 テキスト進度表 (中学)</h2>
        {candidates.length > 1 && (
          <label style={{ fontSize: 13, display: "inline-flex", gap: 6, alignItems: "center" }}>
            時間割
            <select
              value={term?.id ?? ""}
              onChange={(e) => {
                const id = Number(e.target.value);
                setTermId(id);
                saveTermId(id);
              }}
              style={{ ...S.input, padding: "4px 8px", fontSize: 13 }}
            >
              {candidates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.startDate}〜{t.endDate})
                </option>
              ))}
            </select>
          </label>
        )}
        {candidates.length === 1 && term && (
          <span style={{ fontSize: 13, color: colors.inkMuted }}>
            {term.name} ({term.startDate}〜{term.endDate})
          </span>
        )}
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6 }}>
          <PrintButton />
          <button
            type="button"
            onClick={handleExcel}
            disabled={!tp || exporting}
            style={{ ...S.btn(false), fontSize: 12, padding: "4px 12px" }}
          >
            📊 {exporting ? "書き出し中…" : "Excel"}
          </button>
        </span>
        <div style={{ flexBasis: "100%", fontSize: 12, color: colors.inkMuted }}>
          回数は時間割・休講・テスト期間・振替・回数補正から自動で出ます (直すときはそれぞれの画面で)。
          {isAdmin
            ? " 確テ (本科) のマスを押すと科目を、日付を押すとその日の注記を書けます。"
            : ""}
          印刷は B4 縦 (A4 なら印刷の設定で「用紙に合わせる」)。
        </div>
      </div>

      {!term && (
        <div style={{ ...S.panel, color: colors.inkMuted }}>
          中1・中2 の本科のコマがある時間割がありません。時間割管理で 3学期の時間割を作ってください。
        </div>
      )}

      {warnings.length > 0 && (
        <div
          className="no-print"
          role="status"
          style={{ ...S.panel, background: "#fff8e6", border: "1px solid #f0d28a", fontSize: 12 }}
        >
          {warnings.map((w, i) => (
            <div key={i}>⚠ {w}</div>
          ))}
        </div>
      )}

      {tp &&
        pages.map((months, pi) => (
          <section key={months[0].key} className="tp-page" style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 auto", minWidth: 0 }}>
              <div className="tp-print-only" style={{ textAlign: "center", fontSize: "10pt", fontWeight: 700 }}>
                {title}
              </div>
              <div style={{ display: "flex", gap: 16, alignItems: "flex-start", overflowX: "auto" }}>
                {months.map((m) => (
                  <MonthTable
                    key={m.key}
                    month={m}
                    groups={tp.groups}
                    columns={tp.columns}
                    isAdmin={isAdmin}
                    onEditTest={(edit) => setEditing({ kind: "test", edit })}
                    onEditNote={(day) => setEditing({ kind: "note", day })}
                  />
                ))}
              </div>
            </div>
            {pi === 0 && <Legend legend={tp.legend} groups={tp.groups} />}
          </section>
        ))}

      {editing?.kind === "test" && (
        <TestEditor edit={editing.edit} onSave={(entry) => handleTest(editing.edit, entry)} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === "note" && (
        <NoteEditor day={editing.day} onSave={(text) => handleNote(editing.day, text)} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
