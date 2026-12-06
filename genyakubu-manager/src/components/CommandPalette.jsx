import { useEffect, useMemo, useRef, useState } from "react";
import { subStateMeta, subTargetLabel } from "../utils/substituteState";
import { EVENT_KIND } from "../constants/eventKinds";
import { MASTER_TABS } from "../constants/masterTabs";
import { SUBS_TABS } from "../constants/subsTabs";
import { STAFF_TABS } from "../constants/staffTabs";
import { MINUTES_TAB } from "../constants/minutesTabs";
import { TIMETABLE_SECTIONS } from "../constants/timetableSections";
import { KOSHU_SEASONS } from "../timetable-builder/utils/seasons";
import { SIDEBAR_MENU } from "../constants/sidebarMenu";
import { formatDateRange } from "../utils/dateHelpers";
import { describeExtraLesson } from "../utils/extraLessons";
import { useFocusTrap } from "../hooks/useFocusTrap";
import {
  countSlotsByTeacher,
  formatCount,
  getSlotTeachers,
  splitTeacherField,
} from "../utils/biweekly";
import { parseDateQuery } from "../utils/parseDateQuery";
import { fmtDate, fmtDateWeekday } from "../utils/dateHelpers";
import { shiftDate } from "./views/dashboardHelpers";
import { useToday } from "../hooks/useToday";
import { teacherMatchesQuery } from "../utils/teacherKana";
import { filterNotes, fmtNoteDate, sortNotesDesc } from "../utils/handoverNotes";
import { describeOffsite, formatOffsitePeriod } from "../utils/offsiteLessons";
import { awayStatus, describeAway } from "../utils/teacherAway";

// ─── Cmd+K で起動するグローバル検索パレット ─────────────────────────
// 講師名・科目・教室・メモを横断検索し、選択するとそのビューに遷移する。
export function CommandPalette({
  open,
  onClose,
  slots,
  subs,
  holidays = [],
  examPeriods = [],
  specialEvents = [],
  extraLessons = [],
  // 他校舎の授業 (講師・行き先・メモで引ける)。onOpenOffsite(id) でその 1 件を
  // 開く。onAddOffsite(teacher) は管理者のときだけ渡す (その講師で新規登録)
  offsiteLessons = [],
  onOpenOffsite,
  onAddOffsite,
  // 講師の不在期間 (講師・メモで引ける。終わったものは出さない)。onOpenTeacherAway({id})
  // でその 1 件、onAddTeacherAway(teacher) は管理者のときだけ (その講師で新規登録)
  teacherAways = [],
  onOpenTeacherAway,
  onAddTeacherAway,
  selectedTeacher,
  onSelectTeacher,
  onSelectView,
  onSelectEvent,
  onSelectSubsSubTab,
  onSelectMasterTab,
  // 時間割管理のセクション (コース別終講日 / 授業セット など) を名前で開く
  onSelectTimetableSection,
  // 講師管理のタブ (講師の所属 / 担当教科・よみ など) を名前で開く
  onSelectStaffTab,
  // 授業時間の集計のタブ (バイト出勤表) を名前で開く
  onSelectMinutesTab,
  // 講習時間割作成をその季節 (春期 / 夏期 / 冬期) で開く
  onSelectKoshuSeason,
  onOpenDayReschedule,
  onOpenMultiDayAbsence,
  onOpenTestPrep,
  // 月間予定のまとめて印刷・画像 (閲覧者にも渡す。印刷は書き込みではない)
  onOpenMonthBatch,
  // バイトのカード忘れを記録する (管理者のときだけ渡す)
  onOpenCardForget,
  // データ管理 (バックアップ・読み込み・孤立データの掃除) を開く
  onOpenDataManager,
  // 日付ジャンプ: onSelectDate(dateStr) でその日のダッシュボード、
  // onJumpToAbsenceFlow(dateStr) でその日の欠勤組み換え (管理者のときだけ渡す)
  onSelectDate,
  onJumpToAbsenceFlow,
  views,
  onShowShortcuts,
  /** 引継ぎメモ (管理者だけが読める) を候補に出すか */
  canUseAdminData = false,
  // 引継ぎメモの中身の検索と「✏ 引継ぎメモを書く」(canUseAdminData のときだけ)
  handoverNotes = [],
  onOpenHandoverNote,
  onOpenHandoverAdd,
  // 有給・半休の画面を、入れる欄を開いた状態で開く (管理者だけが読めるデータ)
  onOpenLeaveEntry,
  // 講師検索をよみでも当てる (「ほり」で 堀上)
  teacherKana,
  // 今の時間割のコマ (App の currentSlots。講師の「◯コマ」をサイドバーと同じ
  // 数え方にし、コマの結果を今の期から並べる) と、今 + これから始まる時間割の
  // コマ (rosterSlots)。ほかの期のコマには時間割の名前を添える (P3-7)
  currentSlots = null,
  rosterSlots = null,
  timetables = [],
}) {
  const todayStr = useToday();
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  // useFocusTrap が初期フォーカスを当てるが、ListBox 操作の起点として
  // 検索 input に強制的にフォーカスする (combobox UX)。
  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useFocusTrap(dialogRef, { onClose, enabled: open });

  // 講師ごとのコマ数 (サイドバーと同じ: 今の時間割・隔週は 0.5)
  const teacherCounts = useMemo(
    () => countSlotsByTeacher(currentSlots || slots),
    [currentSlots, slots]
  );
  // コマの並び (今の時間割 → これから始まる時間割 → それ以外) と時間割の名前
  const slotRank = useMemo(() => {
    const current = new Set((currentSlots || []).map((s) => s.id));
    const roster = new Set((rosterSlots || []).map((s) => s.id));
    return (s) => (current.has(s.id) ? 0 : roster.has(s.id) ? 1 : 2);
  }, [currentSlots, rosterSlots]);
  const timetableName = useMemo(() => {
    const byId = new Map((timetables || []).map((t) => [t.id, t.name]));
    return (s) => byId.get(s.timetableId ?? 1) || "";
  }, [timetables]);
  const multiTimetable = Array.isArray(timetables) && timetables.length > 1;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits = [];
    // 空のときは「何ができるか」が分かるように主要なビューと操作を固定の
    // 一覧で出す (使用頻度や履歴で並べ替えはしない)。データ検索は空では
    // 走らせない
    const empty = !q;
    const matchLabel = (label) => empty || label.toLowerCase().includes(q);

    // 日付ジャンプ: 「9/24」「2026-09-24」でその日のダッシュボード /
    // 欠勤組み換えを開く。空のときは今日・明日を出す
    const dateHits = [];
    if (onSelectDate || onJumpToAbsenceFlow) {
      const dates = empty
        ? [
            { d: todayStr, tag: "今日" },
            { d: shiftDate(todayStr, 1), tag: "明日" },
          ]
        : (() => {
            const d = parseDateQuery(query, todayStr);
            return d ? [{ d, tag: null }] : [];
          })();
      for (const { d, tag } of dates) {
        const when = `${tag ? `${tag} ` : ""}${fmtDateWeekday(d)}`;
        if (onSelectDate) {
          dateHits.push({
            type: "date",
            label: `${when} のダッシュボード`,
            detail: "その日の授業を開く",
            action: () => {
              onSelectDate(d);
              onClose();
            },
          });
        }
        if (onJumpToAbsenceFlow) {
          dateHits.push({
            type: "date",
            label: `${when} の欠勤組み換え`,
            detail: "その日の欠勤・代行・振替を登録する",
            action: () => {
              onJumpToAbsenceFlow(d);
              onClose();
            },
          });
        }
      }
    }
    hits.push(...dateHits);

    // 講師検索
    const teacherSet = new Set();
    if (!empty) {
      for (const s of slots) {
        for (const t of getSlotTeachers(s)) {
          if (teacherMatchesQuery(t, q, teacherKana)) teacherSet.add(t);
        }
      }
    }
    for (const t of teacherSet) {
      const cnt = teacherCounts.get(t) || 0;
      hits.push({
        type: "teacher",
        label: t,
        detail: cnt > 0 ? `${formatCount(cnt)}コマ` : "今の時間割にコマなし",
        action: () => onSelectTeacher(t),
      });
    }

    // コマ検索 (科目・教室・備考)。複数講師のコマ ("香川·福江") は講師ごとに
    // 1 件ずつ出す (結合文字列をそのまま講師名として選ばないため)
    // 今の時間割 (と次の期) のコマを先に出す。ほかの期のコマには期の名前を添える
    const matchedSlots = empty
      ? []
      : slots
          .filter(
            (s) =>
              !teacherSet.has(s.teacher) && // 講師ヒットは除く
              (s.subj?.toLowerCase().includes(q) ||
                s.room?.toLowerCase().includes(q) ||
                s.note?.toLowerCase().includes(q) ||
                s.grade?.toLowerCase().includes(q))
          )
          .map((s, i) => ({ s, i, rank: slotRank(s) }))
          .sort((a, b) => a.rank - b.rank || a.i - b.i)
          .map((x) => x.s);
    let slotHits = 0;
    for (const s of matchedSlots) {
      if (slotHits >= 10) break;
      const teachers = getSlotTeachers(s);
      for (const t of teachers.length > 0 ? teachers : [s.teacher]) {
        if (slotHits >= 10) break;
        slotHits++;
        const term = multiTimetable && slotRank(s) > 0 ? timetableName(s) : "";
        hits.push({
          type: "slot",
          label: `${s.day} ${s.time} ${s.grade} ${s.subj}`,
          detail:
            `${teachers.length > 1 ? `${t} (${s.teacher})` : s.teacher} / ${s.room || ""}` +
            (term ? ` / ${term}` : ""),
          grade: s.grade,
          action: () => {
            onSelectTeacher(t);
            onClose();
          },
        });
      }
    }

    // 講師名の欄はよみでも当てる (講師ヒットと同じ teacherMatchesQuery)。
    // 「ほり」で講師の 堀上 が出るのに、その人の代行・追加授業・他校舎の
    // 授業が出ないと、講師ヒットと並べて出す意味が無くなる
    const teacherFieldHit = (field) =>
      !!field && splitTeacherField(field).some((t) => teacherMatchesQuery(t, q, teacherKana));

    // 代行検索 (メモ・講師名)
    const matchedSubs = (empty ? [] : subs || []).filter(
      (s) =>
        s.memo?.toLowerCase().includes(q) ||
        s.originalTeacher?.toLowerCase().includes(q) ||
        s.substitute?.toLowerCase().includes(q) ||
        teacherFieldHit(s.originalTeacher) ||
        teacherFieldHit(s.substitute)
    );
    for (const s of matchedSubs.slice(0, 5)) {
      const st = subStateMeta(s);
      hits.push({
        type: "sub",
        label: `${s.date} ${s.originalTeacher} → ${subTargetLabel(s)}`,
        detail: `${st.label}${s.memo ? " / " + s.memo : ""}`,
        action: () => {
          onSelectView(views.SUBS);
          onClose();
        },
      });
    }

    // イベント検索 (休講・テスト期間・特別イベント)
    if (onSelectEvent && !empty) {
      const matchedHolidays = holidays.filter((h) =>
        (h.label || "").toLowerCase().includes(q)
      );
      for (const h of matchedHolidays.slice(0, 5)) {
        hits.push({
          type: "event",
          label: `休講: ${h.label || "(無題)"}`,
          detail: h.date,
          action: () => {
            onSelectEvent({ kind: EVENT_KIND.HOLIDAY, id: h.id });
            onClose();
          },
        });
      }
      const matchedExams = examPeriods.filter((ep) =>
        (ep.name || "").toLowerCase().includes(q)
      );
      for (const ep of matchedExams.slice(0, 5)) {
        hits.push({
          type: "event",
          label: `テスト期間: ${ep.name}`,
          detail: formatDateRange(ep.startDate, ep.endDate),
          action: () => {
            onSelectEvent({ kind: EVENT_KIND.EXAM, id: ep.id });
            onClose();
          },
        });
      }
      const matchedSpecial = specialEvents.filter(
        (ev) =>
          (ev.name || "").toLowerCase().includes(q) ||
          (ev.memo || "").toLowerCase().includes(q)
      );
      for (const ev of matchedSpecial.slice(0, 5)) {
        hits.push({
          type: "event",
          label: `特別イベント: ${ev.name}`,
          detail: formatDateRange(ev.startDate, ev.endDate),
          action: () => {
            onSelectEvent({ kind: EVENT_KIND.SPECIAL, id: ev.id });
            onClose();
          },
        });
      }
      // 追加授業 (科目・種別ラベル・担当・日付を横断検索)。選択すると
      // ExtraLessonManager の編集フォームへジャンプ (H1b の editTargetId 経路)
      const matchedExtra = extraLessons.filter(
        (l) =>
          [l.subj, l.label, l.teacher, l.note, l.date, "追加授業"]
            .filter(Boolean)
            .some((f) => f.toLowerCase().includes(q)) || teacherFieldHit(l.teacher)
      );
      for (const l of matchedExtra.slice(0, 5)) {
        hits.push({
          type: "event",
          label: `追加授業: ${describeExtraLesson(l)}`,
          detail: `${l.date} ${l.time}${l.teacher ? " / " + l.teacher : ""}`,
          action: () => {
            onSelectEvent({ kind: EVENT_KIND.EXTRA_LESSON, id: l.id });
            onClose();
          },
        });
      }
    }

    // 他校舎の授業 (講師名・行き先・メモ)。講師名で引いたときに「この人は
    // 火木の午後に村上高松」がすぐ分かるように講師ヒットと並べて出す
    if (onOpenOffsite && !empty) {
      const matchedOffsite = offsiteLessons.filter(
        (r) =>
          [r.teacher, r.place, r.memo, "他校舎"]
            .filter(Boolean)
            .some((f) => f.toLowerCase().includes(q)) || teacherFieldHit(r.teacher)
      );
      for (const r of matchedOffsite.slice(0, 5)) {
        hits.push({
          type: "offsite",
          label: describeOffsite(r, { withTeacher: true }),
          detail: `他校舎の授業 / ${formatOffsitePeriod(r)}`,
          action: () => {
            onOpenOffsite(r.id);
            onClose();
          },
        });
      }
    }

    // 講師の不在期間 (講師名・メモ)。講師名で引いたときに「1/4〜1/22 不在」が
    // 並んで分かるように。終わった期間は出さない (画面の「終了」で見る)
    if (onOpenTeacherAway && !empty) {
      const today = fmtDate(new Date());
      const matchedAway = teacherAways.filter(
        (r) =>
          awayStatus(r, today) !== "ended" &&
          ([r.teacher, r.memo, "不在"].filter(Boolean).some((f) => f.toLowerCase().includes(q)) ||
            teacherFieldHit(r.teacher))
      );
      for (const r of matchedAway.slice(0, 5)) {
        hits.push({
          type: "away",
          label: describeAway(r),
          detail: "講師の不在期間",
          action: () => {
            onOpenTeacherAway({ id: r.id });
            onClose();
          },
        });
      }
    }

    // ビュー検索
    const viewNames = [
      { key: views.MENU, label: "メインメニュー (機能の一覧)" },
      { key: views.DASH, label: "ダッシュボード" },
      { key: views.ALL, label: "全講師一覧" },
      { key: views.MINUTES, label: "授業時間の集計 (給与計算・講師ごとの授業時間)" },
      { key: views.TIMETABLE, label: "時間割管理" },
      { key: views.HOLIDAYS, label: "休講・テスト期間・イベント" },
      // 学校の予定表 (Excel) と休講・振替の登録を比べる
      { key: views.YOTEIHYO, label: "予定表チェック (学校の予定表と休講・振替を比べる)" },
      { key: views.EVENTS, label: "イベントカレンダー" },
      { key: views.YEAR_CAL, label: "年間カレンダー (予備校部・現役部の予定)" },
      { key: views.MASTER, label: "コースマスター管理" },
      { key: views.SUBS, label: "授業管理" },
      { key: views.CONFIRMED_SUBS, label: "代行確定一覧" },
      // 旧「バイト管理」。前の名前でも引けるように並べて書く
      { key: views.STAFF, label: "講師管理 (バイト管理・講師の所属・担当教科)" },
      // 欠勤組み換えは管理者専用。onJumpToAbsenceFlow は管理者のときだけ
      // 渡ってくるので、それを目印に閲覧者には出さない (開いても行き止まり)
      ...(onJumpToAbsenceFlow ? [{ key: views.ABSENCE_FLOW, label: "欠勤組み換え" }] : []),
      // 画面名からは辿れない中身 (確認テストの科目・バス時刻) でも引けるように
      { key: views.FUZOKU_PLAN, label: "附属の授業予定 (確認テスト・バス時刻)" },
      { key: views.TEXT_PROGRESS, label: "テキスト進度表 (中学 3学期の回数・確テ)" },
      { key: views.OFFSITE, label: "他校舎の授業 (講師の出講予定)" },
      { key: views.TEACHER_AWAY, label: "講師の不在期間 (研修・病気などで来られない期間)" },
      { key: views.SENIOR_KOSHU, label: "高校・予備校の講習 (担当・講座名・期)" },
      { key: views.REGULAR_BUILDER, label: "通常時間割作成 (次の期の時間割を組む)" },
      { key: views.WORK_NOTES, label: "作業メモ (Claude 用の方針・進行中・作業ログ)" },
    ];
    if (canUseAdminData) {
      viewNames.push({ key: views.HANDOVER, label: "引継ぎメモ (申し送り・毎年のこと)" });
      viewNames.push({ key: views.LEAVE, label: "有給・半休 (休暇・半休・代休)" });
    }
    // サイドバーの画面のうち上に無いもの (足し忘れ) も、メニューの名前で出す。
    // メニューにあるものは Cmd+K でも出る (CommandPalette.test.jsx が SIDEBAR_MENU と
    // 突き合わせる。P3-8)。管理者専用は onJumpToAbsenceFlow (管理者のときだけ
    // 渡る) を目印に、管理者だけのデータは canUseAdminData で絞る (サイドバーと同じ)。
    // 空のときの固定一覧は上の顔ぶれのまま (増やすと他の操作が押し出される)
    if (!empty) {
      const listed = new Set(viewNames.map((v) => v.key));
      for (const item of SIDEBAR_MENU) {
        if (item.action || listed.has(item.key)) continue;
        if (item.adminOnly && !onJumpToAbsenceFlow) continue;
        if (item.adminData && !canUseAdminData) continue;
        viewNames.push({ key: item.key, label: item.label });
      }
    }
    // 週間 / 月間は講師選択中にだけ意味があるビューなので、講師が
    // 選択されているときだけ候補に出す。空のビューに飛ばさないため。
    if (selectedTeacher) {
      viewNames.push(
        { key: views.WEEK, label: `週間 (${selectedTeacher})` },
        { key: views.MONTH, label: `月間 (${selectedTeacher})` }
      );
    }
    for (const v of viewNames) {
      if (matchLabel(v.label)) {
        hits.push({
          type: "view",
          label: v.label,
          detail: "ビューに移動",
          action: () => {
            onSelectView(v.key);
            onClose();
          },
        });
      }
    }

    // 授業管理のサブタブ (時間割調整一覧 / 回数補正一覧 / 代行一覧 など) も
    // 名前で直接呼び出せるようにする。
    if (onSelectSubsSubTab) {
      for (const t of SUBS_TABS) {
        if (matchLabel(t.label)) {
          hits.push({
            type: "view",
            label: t.label,
            detail: "授業管理のサブタブに移動",
            action: () => {
              onSelectSubsSubTab(t.tab);
              onClose();
            },
          });
        }
      }
    }

    // コースマスター管理のタブ (隔週管理 / 時間割表) も名前で直接呼び出せる
    // ようにする。画面名からは辿れないため (サイドバーのタブ項目と同じ狙い)。
    if (onSelectMasterTab) {
      for (const t of MASTER_TABS) {
        if (matchLabel(t.label)) {
          hits.push({
            type: "view",
            label: t.label,
            detail: "コースマスター管理のタブに移動",
            action: () => {
              onSelectMasterTab(t.key);
              onClose();
            },
          });
        }
      }
    }

    // 時間割管理のセクション (表示期間設定 / コース別終講日 / 授業セット など)。
    // ページが長く、画面名からは下の方のカードに辿り着けない (サイドバーの
    // 子項目と同じ狙い)。空のときの固定一覧には並べない (6 件で他の操作が
    // 押し出される)。時刻一括変換は管理者の画面にしか無いので、管理者のときだけ
    // 渡ってくる onJumpToAbsenceFlow を目印に閲覧者には出さない (上のビュー一覧と同じ)
    if (onSelectTimetableSection && !empty) {
      for (const sec of TIMETABLE_SECTIONS) {
        if (sec.adminOnly && !onJumpToAbsenceFlow) continue;
        if (matchLabel(sec.label)) {
          hits.push({
            type: "view",
            label: sec.label,
            detail: "時間割管理のセクションに移動",
            action: () => {
              onSelectTimetableSection(sec.key);
              onClose();
            },
          });
        }
      }
    }

    // 講師管理のタブ (講師の所属 / 担当教科・よみ / 教科マスター)。画面名
    // (講師管理) からは中身に辿り着けないので、タブ名でも引けるようにする
    if (onSelectStaffTab) {
      for (const t of STAFF_TABS) {
        const label = t.key === "affiliation" ? `${t.label} (現役部 常勤・非常勤 / 予備校部)` : t.label;
        if (matchLabel(label)) {
          hits.push({
            type: "view",
            label,
            detail: "講師管理のタブに移動",
            action: () => {
              onSelectStaffTab(t.key);
              onClose();
            },
          });
        }
      }
    }

    // 授業時間の集計の「バイト出勤表」。画面名 (授業時間の集計) からは辿り着け
    // ないので、「バイト」「出勤」「給与」でも引けるようにする。空のときの固定
    // 一覧には並べない (他の操作を押し出さない)
    if (onSelectMinutesTab && !empty) {
      const label = "バイト出勤表 (出勤日数・給与用)";
      if (matchLabel(label)) {
        hits.push({
          type: "view",
          label,
          detail: "授業時間の集計のタブに移動",
          action: () => {
            onSelectMinutesTab(MINUTES_TAB.ATTENDANCE);
            onClose();
          },
        });
      }
    }

    // 講習時間割作成の季節。「講習」「冬期」などで引ける。空のときの固定一覧には
    // 並べない (3 件で他の操作が押し出される)
    if (onSelectKoshuSeason && !empty) {
      for (const s of KOSHU_SEASONS) {
        const label = `講習時間割作成: ${s.label}`;
        if (matchLabel(label)) {
          hits.push({
            type: "view",
            label,
            detail: "講習時間割作成をこの季節で開く",
            action: () => {
              onSelectKoshuSeason(s.key);
              onClose();
            },
          });
        }
      }
    }

    // 引継ぎメモの中身 (見出し・経緯・次の担当者へ・日付の打ち方)。
    // 閲覧者には読めないデータなので canUseAdminData のときだけ
    if (canUseAdminData && onOpenHandoverNote && !empty) {
      for (const n of sortNotesDesc(filterNotes(handoverNotes, { query: q })).slice(0, 5)) {
        hits.push({
          type: "handover",
          label: n.title,
          detail: `${n.pinned ? "いつでも必要なこと" : fmtNoteDate(n.date)} / ${n.category}`,
          action: () => {
            onOpenHandoverNote(n.id);
            onClose();
          },
        });
      }
    }

    // ダイアログを開く操作 (ビュー移動ではないので別立て)。
    if (canUseAdminData && onOpenHandoverAdd && matchLabel("引継ぎメモを書く")) {
      hits.push({
        type: "view",
        label: "引継ぎメモを書く",
        detail: "気付いたことをその場で 1 行メモ (後任への申し送り)",
        action: () => {
          onOpenHandoverAdd();
          onClose();
        },
      });
    }
    if (canUseAdminData && onOpenLeaveEntry && matchLabel("有給・半休を入れる (休暇の記録)")) {
      hits.push({
        type: "view",
        label: "有給・半休を入れる",
        detail: "人と日を選んで有給・半休・代休を記録する",
        action: () => {
          onOpenLeaveEntry();
          onClose();
        },
      });
    }
    // 他校舎の授業の登録 (講師を選んでいればその講師で始める。管理者だけ)
    const offsiteAddLabel = selectedTeacher
      ? `${selectedTeacher} の他校舎の授業を登録`
      : "他校舎の授業を登録";
    if (onAddOffsite && matchLabel(offsiteAddLabel)) {
      hits.push({
        type: "view",
        label: offsiteAddLabel,
        detail: "講師が他の校舎・学校で授業をする曜日と時間",
        action: () => {
          onAddOffsite(selectedTeacher || "");
          onClose();
        },
      });
    }
    // 不在期間の登録 (講師を選んでいればその講師で始める。管理者だけ)
    const awayAddLabel = selectedTeacher
      ? `${selectedTeacher} の不在期間を登録`
      : "講師の不在期間を登録";
    if (onAddTeacherAway && matchLabel(awayAddLabel)) {
      hits.push({
        type: "view",
        label: awayAddLabel,
        detail: "研修・病気などで何日も来られない期間 (講習の自動NG にもなる)",
        action: () => {
          onAddTeacherAway(selectedTeacher || "");
          onClose();
        },
      });
    }
    if (onOpenMultiDayAbsence && matchLabel("複数日の欠勤登録")) {
      hits.push({
        type: "view",
        label: "複数日の欠勤登録",
        detail: "期間 × 先生で欠勤をまとめて登録",
        action: () => {
          onOpenMultiDayAbsence();
          onClose();
        },
      });
    }
    // 「テスト対策」「振替」「追加授業」のどれで探しても出す
    if (
      onOpenTestPrep &&
      (matchLabel("テスト対策の振替・追加授業") || matchLabel("追加授業を登録") || matchLabel("振替を登録"))
    ) {
      hits.push({
        type: "view",
        label: "テスト対策の振替・追加授業",
        detail: "コースを選んで振替 (別の日・時間・教室へ) / 追加授業を登録",
        action: () => {
          onOpenTestPrep();
          onClose();
        },
      });
    }
    // 「まとめて印刷」「画像」「月間予定」のどれで探しても出す
    if (
      onOpenMonthBatch &&
      (matchLabel("月間予定のまとめて印刷・画像") ||
        matchLabel("月間予定の印刷・画像") ||
        matchLabel("画像にする"))
    ) {
      hits.push({
        type: "view",
        label: "月間予定のまとめて印刷・画像",
        detail: "バイト・講師の月間予定を何人分もまとめて印刷 / 1 人 1 枚の画像に",
        action: () => {
          onOpenMonthBatch();
          onClose();
        },
      });
    }
    // データ管理 (サイドバーの「💾 データ管理」と同じダイアログ)。「バックアップ」
    // 「読み込み」「孤立」でも引ける。空のときの固定一覧には並べない
    if (
      onOpenDataManager &&
      !empty &&
      (matchLabel("データ管理 (バックアップ・読み込み・孤立データの掃除)") || matchLabel("エクスポート") || matchLabel("インポート"))
    ) {
      hits.push({
        type: "view",
        label: "データ管理",
        detail: "バックアップの書き出し・読み込み・孤立データの掃除",
        action: () => {
          onOpenDataManager();
          onClose();
        },
      });
    }
    // 「カード忘れ」「打刻」「タイムカード」のどれで探しても出す
    if (
      onOpenCardForget &&
      (matchLabel("カード忘れを記録 (出退勤のカード)") ||
        matchLabel("カード忘れの記録") ||
        matchLabel("打刻") ||
        matchLabel("タイムカード"))
    ) {
      hits.push({
        type: "view",
        label: "カード忘れを記録",
        detail: "バイトが出退勤のカードを通し忘れた日を残す (バイト出勤表・月間に印)",
        action: () => {
          onOpenCardForget();
          onClose();
        },
      });
    }
    if (onOpenDayReschedule && matchLabel("日まるごと振替")) {
      hits.push({
        type: "view",
        label: "日まるごと振替",
        detail: "ある日の授業をまとめて別の日へ",
        action: () => {
          onOpenDayReschedule();
          onClose();
        },
      });
    }

    return hits.slice(0, empty ? 40 : 20);
  }, [
    query,
    todayStr,
    onSelectDate,
    onJumpToAbsenceFlow,
    slots,
    subs,
    holidays,
    examPeriods,
    specialEvents,
    extraLessons,
    offsiteLessons,
    onOpenOffsite,
    onAddOffsite,
    teacherAways,
    onOpenTeacherAway,
    onAddTeacherAway,
    selectedTeacher,
    onSelectTeacher,
    onSelectView,
    onSelectEvent,
    onSelectSubsSubTab,
    onSelectMasterTab,
    onSelectTimetableSection,
    onSelectStaffTab,
    onSelectMinutesTab,
    onSelectKoshuSeason,
    onOpenDayReschedule,
    onOpenMultiDayAbsence,
    onOpenTestPrep,
    onOpenMonthBatch,
    onOpenCardForget,
    onOpenDataManager,
    onClose,
    views,
    canUseAdminData,
    handoverNotes,
    onOpenHandoverNote,
    onOpenHandoverAdd,
    onOpenLeaveEntry,
    teacherKana,
    teacherCounts,
    slotRank,
    timetableName,
    multiTimetable,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [results.length]);

  const handleKeyDown = (e) => {
    // Escape は useFocusTrap が document レベルで処理する
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(i + 1, results.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(i - 1, 0));
    }
    if (e.key === "Enter" && results[selectedIdx]) {
      e.preventDefault();
      results[selectedIdx].action();
      onClose();
    }
  };

  if (!open) return null;

  const typeIcons = { teacher: "👤", slot: "📝", sub: "🔄", view: "📋", event: "📅", date: "📆", handover: "🗒", offsite: "🏫", away: "🧳" };
  const typeLabels = { teacher: "講師", slot: "コマ", sub: "代行", view: "ビュー", event: "イベント", date: "日付", handover: "引継ぎ", offsite: "他校舎", away: "不在" };
  const listboxId = "cmdp-results";
  const optionId = (i) => `cmdp-opt-${i}`;
  const activeOptionId =
    results.length > 0 && selectedIdx < results.length
      ? optionId(selectedIdx)
      : undefined;

  return (
    <div
      /* 開いたまま印刷されると rgba(0,0,0,.5) が紙面全体を覆う
         (サイドバー backdrop と同じ失敗) */
      className="no-print"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.5)",
        zIndex: 10000,
        display: "flex",
        justifyContent: "center",
        paddingTop: 80,
      }}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="コマンドパレット"
        style={{
          background: "#fff",
          borderRadius: 12,
          width: "100%",
          maxWidth: 520,
          maxHeight: "70vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(0,0,0,.25)",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "12px 16px", borderBottom: "1px solid #e0e0e0" }}>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            aria-label="検索"
            placeholder="講師名・科目・教室・メモ・日付 (9/24) で検索…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            style={{
              width: "100%",
              padding: "10px 12px",
              border: "2px solid #1a1a2e",
              borderRadius: 8,
              fontSize: 14,
              outline: "none",
              boxSizing: "border-box",
              fontFamily: "inherit",
            }}
          />
        </div>
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
            clip: "rect(0 0 0 0)",
            whiteSpace: "nowrap",
          }}
        >
          {query
            ? results.length === 0
              ? "結果なし"
              : `${results.length}件の結果`
            : ""}
        </div>
        <div
          id={listboxId}
          role="listbox"
          aria-label="検索結果"
          style={{ flex: 1, overflowY: "auto", padding: "4px 0" }}
        >
          {query && results.length === 0 && (
            <div
              style={{
                textAlign: "center",
                color: "#888",
                padding: 24,
                fontSize: 13,
              }}
            >
              「{query}」に一致する結果がありません
            </div>
          )}
          {results.map((r, i) => (
            <button
              key={`${r.type}-${r.label}-${i}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === selectedIdx}
              type="button"
              onClick={() => {
                r.action();
                onClose();
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                padding: "8px 16px",
                border: "none",
                background: i === selectedIdx ? "#f0f4ff" : "transparent",
                cursor: "pointer",
                textAlign: "left",
                fontSize: 13,
                fontFamily: "inherit",
              }}
            >
              <span
                aria-hidden="true"
                style={{ fontSize: 16, width: 24, textAlign: "center" }}
              >
                {typeIcons[r.type]}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: "#1a1a2e" }}>
                  {r.label}
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: "#888",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {r.detail}
                </div>
              </div>
              <span style={{ fontSize: 10, color: "#aaa" }}>
                {typeLabels[r.type]}
              </span>
            </button>
          ))}
        </div>
        <div
          style={{
            padding: "8px 16px",
            borderTop: "1px solid #e0e0e0",
            fontSize: 10,
            color: "#999",
            display: "flex",
            gap: 12,
          }}
        >
          <span>↑↓ 移動</span>
          <span>Enter 選択</span>
          <span>Esc 閉じる</span>
          {onShowShortcuts && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onShowShortcuts();
              }}
              style={{
                marginLeft: "auto",
                background: "none",
                border: "none",
                color: "#6a6a8e",
                fontSize: 10,
                cursor: "pointer",
                padding: 0,
                textDecoration: "underline",
                textUnderlineOffset: 2,
                fontFamily: "inherit",
              }}
            >
              ? ショートカット一覧
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
