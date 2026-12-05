import { useCallback, useMemo } from 'react';
import { useProjectContext } from '../contexts/projectContextValue';
import { useHostData } from '../contexts/hostDataContext';
import { usePlanning } from '../contexts/planningContextValue';
import { useUI } from '../contexts/uiContextValue';
import { isSurveyTeacher } from '../utils/availability';
import { projectBaseYmd, resolveDateLabelsYmd, sessionDateLabels } from '../utils/courseDates';
import { resolveTravelSettings } from '../utils/places';
import { YOBIKO_CATEGORY } from '../utils/planningHints';
import { koshuSeasonDef, type KoshuSeason } from '../utils/seasons';
import { teacherDayStorageKey } from '../utils/viewMode';
import { TeacherDayBoard } from '../../components/teacherDay/TeacherDayBoard';
import { buildKoshuLessons } from '../../utils/builderLessons';
import { resolveTeacherSubjectIds } from '../../utils/chainSubstitution';
import { fmtDate } from '../../utils/dateHelpers';
import { DEFAULT_CATEGORY, PART_TIME_CATEGORY, fiscalYearOf } from '../../utils/teacherAffiliations';
import { collectDayLessons } from '../../utils/teacherDayLessons';

// 講習時間割作成の「講師別（1日）」(2026-11-30)。本体の汎用部品
// (components/teacherDay/TeacherDayBoard) に、この講習と本体のデータをつなぐだけ。
//
// その日・その講師の全コマを合算する (集め方は utils/teacherDayLessons.collectDayLessons):
//   - この講習の全タブ + 手で入れた他学年セッション。**編集中の project をそのまま**読み、
//     作成中のタブも出す (組みながら確かめるため。帯に「作」の印)
//   - 本体の高校・予備校の講習 (hostData.seniorKoshuItems)
//   - 通常授業・代行・振替・追加授業 (本体の授業時間の集計と同じ関数。通常授業の動いて
//     いない日は自然に 0 件)
// 移動時間はこの講習の設定 (⚙ 講師不在・NG の「🚗 校舎間の移動」)。
//
// 閲覧・印刷専用で何も書き込まない (見ている日・全員表示などは sessionStorage)。

const todayYmd = (): string => fmtDate(new Date());

interface NamedSubject { id: number; name: string }
interface PartTimeStaff { name: string; subjectIds: number[] }

export default function TeacherDayView({ season }: { season: KoshuSeason }) {
  const { project } = useProjectContext();
  const host = useHostData();
  const { showToast } = useUI();
  const planning = usePlanning();
  const today = todayYmd();

  // この講習のコマ (作成中のタブも)。年は季節ごとに 1 回決める (buildKoshuLessons)
  const koshuLessons = useMemo(
    () => buildKoshuLessons(project, { todayYmd: today, includeDrafts: true }),
    [project, today],
  );

  // 本体の授業データ (授業時間の集計と同じ材料)
  const lessonData = useMemo(
    () => ({
      slots: host.regularSlots || [],
      subs: host.substitutes || [],
      adjustments: host.adjustments || [],
      daySchedules: host.daySchedules || [],
      timetables: host.regularTimetables || [],
      displayCutoff: host.displayCutoff,
      biweeklyAnchors: host.biweeklyAnchors || [],
      holidays: host.holidays || [],
      examPeriods: host.examPeriods || [],
      extraLessons: host.extraLessons || [],
      specialEvents: host.specialEvents || [],
    }),
    [
      host.regularSlots, host.substitutes, host.adjustments, host.daySchedules, host.regularTimetables,
      host.displayCutoff, host.biweeklyAnchors, host.holidays, host.examPeriods, host.extraLessons,
      host.specialEvents,
    ],
  );
  const seniorKoshuItems = host.seniorKoshuItems;
  const lessonsForRange = useCallback(
    (startDate: string, endDate: string) =>
      collectDayLessons({ startDate, endDate, lessonData, koshuLessons, seniorKoshuItems }) as Map<string, unknown[]>,
    [lessonData, koshuLessons, seniorKoshuItems],
  );

  // 講習の日 (どれかのタブが使う日 + 外部授業だけの日) を実日付に
  const dates = project.dates;
  const tabs = project.tabs;
  const periods = project.periods;
  const courseDates = useMemo(() => {
    const resolved = resolveDateLabelsYmd(sessionDateLabels(project), projectBaseYmd(project, today));
    return [...new Set([...resolved.values()].filter((d): d is string => !!d))].sort();
    // project の中で使うのは日付・タブ・時限と年の基準日だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates, tabs, periods, project.updatedAt, project.createdAt, today]);

  // 全員表示で並べる講師: 講習の講師マスタ (「未定」と本体で退職・非表示の人を除く)
  const teachers = project.teachers;
  const retired = host.retiredTeacherNames;
  const rosterNames = useMemo(() => {
    const out = new Set(retired || []);
    return (teachers || []).filter(t => isSurveyTeacher(t) && !out.has(t.name)).map(t => t.name);
  }, [teachers, retired]);

  // 講師の担当教科: 講習の講師マスタの担当科目、マスタに居ない人 (高校・予備校だけの先生) は
  // 本体の決め方 (担当教科の登録 → バイト一覧の教科 → 時間割のコマから推定)
  const subjects = host.subjects as NamedSubject[] | undefined;
  const subjectsOf = useMemo(() => {
    const byName = new Map((teachers || []).map(t => [t.name, t.subjects || []]));
    const partTimeStaff = (host.partTimeStaff || []) as PartTimeStaff[];
    const ctx = {
      teacherSubjects: host.teacherSubjects || {},
      partTimeStaff,
      staffNameSet: new Set(partTimeStaff.map(s => s.name)),
      slots: host.regularSlots || [],
      subjects: subjects || [],
    };
    const nameById = new Map((subjects || []).map(s => [s.id, s.name]));
    return (name: string): string[] => {
      const own = byName.get(name);
      if (own && own.length > 0) return own;
      const ids = resolveTeacherSubjectIds(name, ctx) as number[] | undefined;
      return (ids || []).map(id => nameById.get(id) || '').filter(Boolean);
    };
  }, [teachers, subjects, host.partTimeStaff, host.teacherSubjects, host.regularSlots]);

  // 講師の所属 (その日の年度)。登録の無い人は本体と同じ既定 (バイト一覧の人 = 現役部 非常勤、
  // ほかは予備校部)
  const partTimeNames = useMemo(() => new Set(host.partTimeStaffNames || []), [host.partTimeStaffNames]);
  const categoriesByYear = host.teacherCategoriesByYear;
  const categoryOf = useCallback(
    (name: string, date: string): string =>
      categoriesByYear?.[fiscalYearOf(date)]?.[name] ??
      (partTimeNames.has(name) ? PART_TIME_CATEGORY : DEFAULT_CATEGORY),
    [categoriesByYear, partTimeNames],
  );
  // 「亀井町から戻り」を見る講師 = 本体の所属が予備校部。時間割の注意 (⚠ の内訳) と同じく
  // 講習の初日の年度の所属で見る (planning.categories。planningHints.returnCautionTeachers)
  const seasonCategories = planning.categories;
  const isReturnTeacher = useCallback(
    (name: string): boolean => seasonCategories?.[name] === YOBIKO_CATEGORY,
    [seasonCategories],
  );

  const projectTravel = project.travel;
  const travel = useMemo(() => resolveTravelSettings({ travel: projectTravel }), [projectTravel]);
  const notify = useCallback(
    (message: string, kind?: string) => showToast(message, (kind as 'success' | 'warning') || 'success', 4000),
    [showToast],
  );

  return (
    <TeacherDayBoard
      lessonsForRange={lessonsForRange}
      title={project.name || koshuSeasonDef(season).label}
      todayStr={today}
      courseDates={courseDates}
      subjects={subjects}
      teacherKana={host.teacherKana}
      categoryOf={categoryOf}
      partTimeNames={partTimeNames}
      rosterNames={rosterNames}
      subjectsOf={subjectsOf}
      travel={travel}
      isReturnTeacher={isReturnTeacher}
      teacherAways={host.teacherAways}
      storageKey={teacherDayStorageKey(season)}
      onNotify={notify}
      // 時間軸の行は固定したツールバーの真下に貼り付ける (hooks/useStickyStack が測る)
      stickyTop="var(--koshu-head-top, 0px)"
    />
  );
}
