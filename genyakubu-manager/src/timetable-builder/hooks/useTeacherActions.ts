import { useMemo } from 'react';
import type { Dispatch } from 'react';
import type { ProjectAction } from './projectReducer';
import type { AvailabilityMark, DayStreakRule, PolicyRule, ExternalSessionDraft, ExternalSessionPreset, TeacherUsage, TravelSettings } from '../types';

// 講師管理アクションを dispatch でラップする。
// dispatch は useReducer から得られる安定参照なので、返り値の関数群も
// re-render で identity が変わらない。
export function useTeacherActions(dispatch: Dispatch<ProjectAction>) {
  return useMemo(() => ({
    addTeacher: (name: string) => dispatch({ type: 'teacher/add', payload: { name } }),
    importTeachers: (teachers: Array<{ name: string; subjects?: string[] }>, mode?: 'append' | 'replace') =>
      dispatch({ type: 'teacher/import', payload: { teachers, mode } }),
    removeTeacher: (idx: number) => dispatch({ type: 'teacher/remove', payload: { idx } }),
    removeTeachersByName: (names: string[]) => dispatch({ type: 'teacher/removeByNames', payload: { names } }),
    renameTeacher: (idx: number, newName: string) =>
      dispatch({ type: 'teacher/rename', payload: { idx, newName } }),
    toggleTeacherSubject: (idx: number, subject: string) =>
      dispatch({ type: 'teacher/toggleSubject', payload: { idx, subject } }),
    setTeacherLimit: (idx: number, key: 'maxDailyHours' | 'maxTotalHours' | 'maxConsecutivePeriods', value: unknown) =>
      dispatch({ type: 'teacher/setLimit', payload: { idx, key, value } }),
    // B3: 講習での使い方 (null = 未設定)
    setTeacherUsage: (name: string, usage: TeacherUsage | null) =>
      dispatch({ type: 'teacher/setUsage', payload: { name, usage } }),
    // 本体の講師メモの担当したい / 避けたいクラスを講師マスタへ写す
    applyTeacherProfileClasses: (profiles: readonly unknown[]) =>
      dispatch({ type: 'teacher/applyProfileClasses', payload: { profiles } }),
    setYobikoReserve: (value: boolean) => dispatch({ type: 'project/setYobikoReserve', payload: { value } }),
    // B2: 連続出勤日数の上限
    setDayStreakRules: (rules: DayStreakRule[]) => dispatch({ type: 'project/setDayStreakRules', payload: { rules } }),
    // 方針のチェック (utils/policyRules)
    setPolicyRules: (rules: PolicyRule[]) => dispatch({ type: 'project/setPolicyRules', payload: { rules } }),
    // 場所の間の移動時間 (null = 既定に戻す)
    setTravel: (travel: TravelSettings | null) => dispatch({ type: 'project/setTravel', payload: { travel } }),
    toggleTeacherNg: (idx: number, date: string, period: string) =>
      dispatch({ type: 'teacher/toggleNg', payload: { idx, date, period } }),
    setNgBatch: (idxs: number[], dateLabels: string[], periodLabels: string[], value: boolean) =>
      dispatch({ type: 'teacher/setNgBatch', payload: { idxs, dateLabels, periodLabels, value } }),
    importNgSlots: (entries: Array<{ name: string; date: string; period: string }>) =>
      dispatch({ type: 'teacher/importNg', payload: { entries } }),
    clearAllManualNg: () => dispatch({ type: 'teacher/clearAllManualNg' }),
    clearAllNg: () => dispatch({ type: 'teacher/clearAllNg' }),
    // 出勤可能調査: cells (日付・時限ラベル) の記号をまとめて mark に。null で未記入へ
    setTeacherAvailability: (name: string, cells: Array<{ date: string; period: string }>, mark: AvailabilityMark | null) =>
      dispatch({ type: 'teacher/setAvailability', payload: { name, cells, mark } }),
    // 出勤可能調査の回答とメモをまとめて消す (未回答に戻す)
    clearTeacherAvailability: (name: string) =>
      dispatch({ type: 'teacher/clearAvailability', payload: { name } }),
    setTeacherAvailabilityMemo: (name: string, memo: string) =>
      dispatch({ type: 'teacher/setAvailabilityMemo', payload: { name, memo } }),
    toggleTeacherClassPriority: (idx: number, className: string) =>
      dispatch({ type: 'teacher/toggleClassPriority', payload: { idx, className } }),
    handleExternalCountChange: (date: string, teacherName: string, value: unknown) =>
      dispatch({ type: 'teacher/setExternalCount', payload: { date, teacherName, value } }),
    addExternalSession: (date: string, teacherName: string, label?: string, memo?: string, startTime?: string, endTime?: string) =>
      dispatch({
        type: 'teacher/addExternalSession',
        payload: { date, teacherName, label, memo, startTime, endTime },
      }),
    addExternalSessions: (items: Array<{ date: string; teacherName: string; label?: string; memo?: string; course?: string; startTime?: string; endTime?: string }>) =>
      dispatch({ type: 'teacher/addExternalSessions', payload: { items } }),
    removeExternalSession: (id: number) =>
      dispatch({ type: 'teacher/removeExternalSession', payload: { id } }),
    // 本体の高校・予備校の講習の取り込み: 消すものと足すものを 1 アクションで
    replaceExternalSessions: (removeIds: number[], items: ExternalSessionDraft[]) =>
      dispatch({ type: 'teacher/replaceExternalSessions', payload: { removeIds, items } }),
    // 登録済みセッションのメモ・講座名を直す
    updateExternalSession: (id: number, updates: { memo?: string; course?: string }) =>
      dispatch({ type: 'teacher/updateExternalSession', payload: { id, updates } }),
    // メモ未設定のセッションに時刻一致プリセットの名前を一括適用 (後付け)
    applyPresetMemosToSessions: () =>
      dispatch({ type: 'teacher/applyPresetMemos' }),
    // メモに入れていた「プリセットの名前 + 講座名」を、メモと講座名に分ける
    splitSessionCourses: () =>
      dispatch({ type: 'teacher/splitSessionCourses' }),
    // 他学年セッション登録プリセット (時刻 / 期間 / メモ の頻出パターン)
    addExternalSessionPreset: (preset: { name: string; startTime?: string; endTime?: string; startDateLabel?: string; endDateLabel?: string; memo?: string; teachers?: string[] }) =>
      dispatch({ type: 'preset/add', payload: preset }),
    // syncSessionMemos=true で、名称/メモの変更を「そのプリセット由来
    // (変更前ラベル + 時刻一致)」の登録済みセッションのメモへも同期する
    updateExternalSessionPreset: (id: number, updates: Partial<Omit<ExternalSessionPreset, 'id'>>, syncSessionMemos = false) =>
      dispatch({ type: 'preset/update', payload: { id, updates, syncSessionMemos } }),
    removeExternalSessionPreset: (id: number) =>
      dispatch({ type: 'preset/remove', payload: { id } }),
  }), [dispatch]);
}
