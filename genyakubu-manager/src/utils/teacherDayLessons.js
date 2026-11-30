// ─── 講師別の 1 日タイムライン: その日のコマ一覧 (2026-11-30) ───────────────
// 「縦 = 講師、横 = 時間」の表 (components/teacherDay) に渡す「日付 → その日のコマ」を
// 集める 1 か所。**実施判定はここに書かない** — 既存の集計にそのまま委ねて、形だけ
// そろえる (二重実装しない):
//
//   | 出どころ                         | 委ねる先                                         |
//   | 通常授業・代行・振替・追加授業   | utils/teachingMinutes.computeTeachingMinutes      |
//   |                                  | (授業時間の集計・講習の自動NG と同じ関数。休講・  |
//   |                                  | テスト期間・表示期間・担当変更・隔週・コマ休講・  |
//   |                                  | 欠勤 / 代行・振替先の日と時刻を反映した後)        |
//   | 講習時間割作成のタブ・手入力の   | utils/builderLessons.buildKoshuLessons            |
//   | 他学年セッション                 | (呼び出し側が作って渡す。講習時間割作成の中では   |
//   |                                  | includeDrafts で作成中のタブも)                   |
//   | 高校・予備校の講習               | utils/seniorKoshu.expandSeniorKoshu               |
//
// 講習時間割作成に手で入れた他学年セッションのうち、本体の「高校・予備校の講習」と同じ
// 講師・日・時刻のものは出さない (月間と同じ seniorKoshu.dropLessonsCoveredBySeniorKoshu)。
//
// 数えるのは通常授業 (own)・代行 (sub)・追加授業 (extra)。特訓シフト (塾に来る仕事だが
// 授業ではない) と他校舎の授業は v1 では出さない。
//
// 場所 (本校 / 亀井町。移動の判定に使う):
//   - 講習時間割作成のタブ = 本校 (places.BUILDER_TAB_PLACE)
//   - 他学年セッション・高校・予備校の講習 = 登録の場所 (無ければ場所なし = 移動を見ない)
//   - 通常授業・追加授業 = 教室が「亀」で始まれば亀井町、ほかは本校
//     (scheduleHelpers.isKameiRoom。ダッシュボードの本校 / 亀井町の分け方と同じ)

import { makeEventHelpers } from "../components/views/dashboardHelpers";
import { BUILDER_TAB_PLACE, KAMEI_CAMPUS, MAIN_CAMPUS } from "../timetable-builder/utils/places";
import { isKameiRoom } from "./scheduleHelpers";
import {
  dropLessonsCoveredBySeniorKoshu,
  seniorKoshuCourse,
  seniorKoshuKind,
} from "./seniorKoshu";
import { computeTeachingMinutes, describeEntryNotes } from "./teachingMinutes";

/** コマの出どころ (凡例・tooltip の言い方) */
export const DAY_LESSON_SOURCE_LABELS = Object.freeze({
  koshu: "講習",
  external: "他学年",
  senior: "高校・予備校の講習",
  regular: "通常授業",
  extra: "追加授業",
});

const REGULAR_KINDS = new Set(["own", "sub", "extra"]);

const placeOfRoom = (room) => (isKameiRoom(room || "") ? KAMEI_CAMPUS : MAIN_CAMPUS);

/**
 * @typedef {Object} DayLesson
 * @property {string} key
 * @property {string} date "YYYY-MM-DD"
 * @property {string} teacher
 * @property {string} time "13:00-13:45" / "13:00" (終了なし) / "" (時刻なし)
 * @property {string} [timeLabel] 時刻の無いコマの代わりの表示 (「1限」)
 * @property {"koshu"|"external"|"senior"|"regular"|"extra"} source
 * @property {string} grade 学年 (講習はタブ名)
 * @property {string} cls
 * @property {string} subj 科目・講座名
 * @property {string} room
 * @property {string} place 本校 / 亀井町 / "" (場所なし)
 * @property {string[]} notes 補足 (代行元・振替元・枠の名前…)
 * @property {boolean} [sub] 代行で入るコマ
 * @property {boolean} [tentative] 仮確定の講習
 * @property {boolean} [draft] 作成中の講習
 * @property {string} [frameName] 講習の枠の名前
 */

function push(map, lesson) {
  if (!lesson.teacher || !lesson.date) return;
  if (!map.has(lesson.date)) map.set(lesson.date, []);
  map.get(lesson.date).push(lesson);
}

/**
 * 期間の「日付 → その日のコマ一覧」。
 *
 * @param {object} args
 * @param {string} args.startDate "YYYY-MM-DD"
 * @param {string} args.endDate "YYYY-MM-DD" (含む)
 * @param {object} [args.lessonData] computeTeachingMinutes の引数 (期間と isOffForGrade 以外:
 *   slots / subs / adjustments / daySchedules / timetables / displayCutoff / biweeklyAnchors /
 *   holidays / examPeriods / extraLessons / specialEvents)。無ければ通常授業は出さない
 * @param {Array} [args.koshuLessons] buildKoshuLessons の結果 (全季節でも 1 季節でも)
 * @param {Array} [args.seniorKoshuItems] expandSeniorKoshu の結果
 * @returns {Map<string, DayLesson[]>}
 */
export function collectDayLessons({
  startDate,
  endDate,
  lessonData = null,
  koshuLessons = [],
  seniorKoshuItems = [],
} = {}) {
  const out = new Map();
  if (!startDate || !endDate || endDate < startDate) return out;
  const inRange = (d) => !!d && d >= startDate && d <= endDate;

  // 通常授業・代行・振替・追加授業 (授業時間の集計と同じ結果から)
  if (lessonData && ((lessonData.slots || []).length > 0 || (lessonData.extraLessons || []).length > 0)) {
    const { holidays = [], examPeriods = [], specialEvents = [] } = lessonData;
    const { isOffForGrade } = makeEventHelpers(holidays, examPeriods, specialEvents);
    const { rows } = computeTeachingMinutes({
      ...lessonData,
      // 講習・特訓はここでは数えない (講習は下で形を保ったまま足す)
      koshuLessons: [],
      examPrepSchedules: [],
      isOffForGrade,
      startDate,
      endDate,
    });
    for (const [teacher, row] of rows) {
      row.entries.forEach((e, i) => {
        if (!REGULAR_KINDS.has(e.kind)) return;
        push(out, {
          key: `${e.kind}:${teacher}:${e.date}:${i}`,
          date: e.date,
          teacher,
          time: e.time || "",
          source: e.kind === "extra" ? "extra" : "regular",
          grade: e.grade || "",
          cls: e.cls || "",
          subj: e.subj || "",
          room: e.room || "",
          place: placeOfRoom(e.room),
          notes: describeEntryNotes(e, { short: true }),
          // 表示用の全文 (学年 + クラス + 科目)
          label: e.label || "",
          ...(e.kind === "sub" ? { sub: true } : {}),
        });
      });
    }
  }

  // 講習時間割作成のタブと、手で入れた他学年セッション
  for (const l of dropLessonsCoveredBySeniorKoshu(koshuLessons || [], seniorKoshuItems || [])) {
    if (!l || !inRange(l.date)) continue;
    const external = l.kind === "external";
    push(out, {
      key: `koshu:${l.key}`,
      date: l.date,
      teacher: l.teacher,
      time: l.time || "",
      timeLabel: l.periodLabel || "",
      source: external ? "external" : "koshu",
      grade: l.grade || "",
      cls: l.cls || "",
      subj: l.subj || "",
      room: l.room || "",
      place: external ? l.place || "" : BUILDER_TAB_PLACE,
      notes: [l.frameName || l.projectName || ""].filter(Boolean),
      label: external ? l.subj || "" : [l.grade, l.cls, l.subj].filter(Boolean).join(" "),
      frameName: l.frameName || "",
      ...(l.tentative ? { tentative: true } : {}),
      ...(l.draft ? { draft: true } : {}),
    });
  }

  // 本体の高校・予備校の講習
  for (const it of seniorKoshuItems || []) {
    if (!it || !inRange(it.date)) continue;
    push(out, {
      key: `senior:${it.key}`,
      date: it.date,
      teacher: it.teacher,
      time: it.time || "",
      timeLabel: it.periodName || "",
      source: "senior",
      grade: it.grade || "",
      cls: "",
      subj: it.course || "",
      room: "",
      place: it.place || "",
      notes: [seniorKoshuKind(it), it.memo || ""].filter(Boolean),
      label: seniorKoshuCourse(it) || seniorKoshuKind(it),
    });
  }
  return out;
}
