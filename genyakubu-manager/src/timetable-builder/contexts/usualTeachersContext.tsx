import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { useProjectContext } from './projectContextValue';
import { useHostData } from './hostDataContext';
import { PlanningContext } from './planningContextValue';
import type { PlanningValue } from './planningContextValue';
import { buildBuilderUsualIndex } from '../utils/usualTeachersIndex';
import {
  categoriesForSeason,
  computeStreakViolations,
  resolveTeacherUsage,
  returnCautionTeachers,
} from '../utils/planningHints';
import { computeTravelCautionList, computeTravelCautions } from '../utils/travel';
import { flagMapFromProfiles, indexHostProfiles } from '../utils/teacherProfileHints';
import { buildPolicyHints, computePolicyFindings, computeSubjectDupItems, resolvePolicyRules } from '../utils/policyRules';
import { readAttendanceGapMinutes } from '../utils/availabilitySummary';

// 講習の組み方の手がかり (planningContextValue) を作業領域で 1 回だけ作る
// (セルの数だけ作らない)
export function UsualTeachersProvider({ children }: { children: ReactNode }) {
  const { project, analysis } = useProjectContext();
  const { regularSlots, regularTimetables, teacherCategoriesByYear, teacherProfiles, partTimeStaffNames } = useHostData();
  // 本体の講師メモ (名前 → 講師メモ・フラグ)
  const profiles = useMemo(() => indexHostProfiles(teacherProfiles), [teacherProfiles]);
  const flags = useMemo(() => flagMapFromProfiles(profiles), [profiles]);
  const tabs = project?.tabs;
  const dates = project?.dates;
  const periods = project?.periods;
  const usual = useMemo(
    () => buildBuilderUsualIndex(project, regularSlots, regularTimetables),
    // project の中で使うのはタブ (クラスの対応・使う日) と日付・時限だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabs, dates, periods, regularSlots, regularTimetables],
  );
  const categories = useMemo(
    () => categoriesForSeason(teacherCategoriesByYear, usual.refYmd),
    [teacherCategoriesByYear, usual.refYmd],
  );
  // 場所の違う授業 (亀井町) との間の注意 (utils/travel)。「戻り」は本体の所属が予備校部の講師
  const teachers = project?.teachers;
  const externalSessions = project?.externalSessions;
  const travel = analysis?.travel;
  const autoNgByTeacher = analysis?.autoNgByTeacher;
  // 本体の通常授業 (亀井町の教室の授業との移動・「2コマ連続」の 1 コマだけの注意)
  const regularBusy = analysis?.regularBusy;
  const travelCautions = useMemo(
    () => (travel
      ? computeTravelCautions(teachers, externalSessions, periods, travel, returnCautionTeachers(teachers, categories), regularBusy)
      : new Map()),
    [teachers, externalSessions, periods, travel, categories, regularBusy],
  );
  const travelCautionList = useMemo(() => {
    if (!project || travelCautions.size === 0) return [];
    const byName = new Map((teachers || []).map(t => [t.name, t]));
    return computeTravelCautionList(project, travelCautions, (name, ngKey) =>
      !!byName.get(name)?.ngSlots?.includes(ngKey) || !!autoNgByTeacher?.get(name)?.has(ngKey));
    // project の中で使うのはタブ・日付・時限・講師 (NG) だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, dates, periods, teachers, travelCautions, autoNgByTeacher]);
  // 方針のチェック (utils/policyRules) と ⚠2回 の一覧
  const policyResolved = useMemo(
    () => (project ? resolvePolicyRules(project, categories, partTimeStaffNames || [], flags) : []),
    [project, categories, partTimeStaffNames, flags],
  );
  // 「2コマ連続」は本体の授業も合わせて、バイト出勤表と同じ空き時間で 1 回の出勤を区切る
  const gapMinutes = readAttendanceGapMinutes();
  const policyFindings = useMemo(
    () => (project ? computePolicyFindings(project, policyResolved, regularBusy, gapMinutes) : []),
    [project, policyResolved, regularBusy, gapMinutes],
  );
  const policyHints = useMemo(() => buildPolicyHints(policyResolved, gapMinutes), [policyResolved, gapMinutes]);
  const subjectDupItems = useMemo(() => (project ? computeSubjectDupItems(project) : []), [project]);
  const value = useMemo<PlanningValue>(() => {
    const byName = new Map((project?.teachers || []).map(t => [t.name, t]));
    return {
      usual,
      categories,
      usageOf: (name) => resolveTeacherUsage(byName.get(name) || { name }, project || {}, categories, flags),
      streakViolations: project ? computeStreakViolations(project, categories, flags) : [],
      travelCautions,
      travelCautionList,
      profiles,
      flags,
      policyFindings,
      subjectDupItems,
      policyHints,
    };
  }, [usual, categories, project, travelCautions, travelCautionList, profiles, flags, policyFindings, subjectDupItems, policyHints]);
  return <PlanningContext.Provider value={value}>{children}</PlanningContext.Provider>;
}
