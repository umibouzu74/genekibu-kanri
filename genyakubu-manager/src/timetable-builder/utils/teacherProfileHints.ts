// 本体の講師メモ (src/utils/teacherProfiles、2026-12-03) を講習時間割作成で読む所。
// 講師メモは本体の講師管理の「📝 講師メモ」で直し、講習側は読み取り専用で受け取る
// (hostData.teacherProfiles)。使い道:
//   - 講師プルダウンの目印 (📝) と説明 (フラグ + メモの 1 行目)・出勤可能調査の回答の画面
//   - フラグ: 「基本使わない」= 講師の使い方「使わない」の既定 (講師マスタの個別の設定が優先)、
//     「連続出勤の上限の対象外」= 連続出勤日数の上限の違反に数えない、
//     「1日3コマ以上OK」= 方針のチェック「バイトは2コマ連続」の 3 コマ連続を違反にしない、
//     「多めに入れてよい」= 自動作成で先に試す
//   - 担当したい / 避けたいクラス: 新しく季節を作るとき・「講師メモを取り込む」で講師マスタの
//     優先クラス / 担当不可クラスへ写す (押したときだけ。講師マスタが正)
import {
  flagSummary,
  hasTeacherFlag,
  memoFirstLine,
  migrateTeacherProfiles,
  profileHint,
} from '../../utils/teacherProfiles';
import type { Project, Teacher } from '../types';

export interface HostTeacherProfile {
  name: string;
  memo?: string;
  flags?: string[];
  priorityClasses?: string[];
  ngClasses?: string[];
}

/** 名前 → フラグの key の配列 (worker に送れる素のオブジェクト) */
export type TeacherFlagMap = Record<string, string[]>;

export const EMPTY_FLAG_MAP: TeacherFlagMap = Object.freeze({}) as TeacherFlagMap;

/** hostData.teacherProfiles (unknown[]) → 名前 → 講師メモ */
export function indexHostProfiles(list: readonly unknown[] | null | undefined): Map<string, HostTeacherProfile> {
  const map = new Map<string, HostTeacherProfile>();
  for (const p of migrateTeacherProfiles(list || []) as HostTeacherProfile[]) map.set(p.name, p);
  return map;
}

export function flagMapFromProfiles(index: Map<string, HostTeacherProfile>): TeacherFlagMap {
  const out: TeacherFlagMap = {};
  for (const [name, p] of index) if (p.flags?.length) out[name] = [...p.flags];
  return out;
}

export const hasFlagIn = (flags: TeacherFlagMap | null | undefined, name: string, key: string): boolean =>
  !!flags?.[name]?.includes(key);

/** フラグの付いた講師の名前 (講習の講師マスタにいる人だけ) */
export function namesWithFlag(
  flags: TeacherFlagMap | null | undefined,
  teachers: readonly Pick<Teacher, 'name'>[] | null | undefined,
  key: string,
): string[] {
  return (teachers || []).map(t => t.name).filter(n => hasFlagIn(flags, n, key));
}

export const profileHintText = (p: HostTeacherProfile | null | undefined): string => (p ? profileHint(p) : '');
export const profileMemoLine = (p: HostTeacherProfile | null | undefined): string => (p ? memoFirstLine(p) : '');
export const profileFlagText = (p: HostTeacherProfile | null | undefined): string => (p ? flagSummary(p) : '');
export const profileHasFlag = (p: HostTeacherProfile | null | undefined, key: string): boolean =>
  hasTeacherFlag(p, key);

export interface ProfileClassChange {
  teacher: string;
  addedPriority: string[];
  addedNg: string[];
}

/**
 * 講師メモの担当したい / 避けたいクラスを講師マスタへ写した project。足すだけで、講師マスタに
 * ある優先 / 担当不可は消さない。同じクラスが両方に入るときは避けたい (担当不可) を優先する
 * (講習側の切替と同じく 1 つのクラスは どちらか 1 つ)。講習の講師マスタにいない名前は写さない
 */
export function applyProfileClasses(
  project: Project,
  index: Map<string, HostTeacherProfile>,
): { project: Project; changes: ProfileClassChange[] } {
  const changes: ProfileClassChange[] = [];
  if (index.size === 0) return { project, changes };
  const teachers = (project.teachers || []).map(t => {
    const p = index.get(t.name);
    if (!p || (!p.priorityClasses?.length && !p.ngClasses?.length)) return t;
    const ng = [...(t.ngClasses || [])];
    const addedNg: string[] = [];
    for (const c of p.ngClasses || []) {
      if (!ng.includes(c)) {
        ng.push(c);
        addedNg.push(c);
      }
    }
    const pri = (t.priorityClasses || []).filter(c => !ng.includes(c));
    const addedPriority: string[] = [];
    for (const c of p.priorityClasses || []) {
      if (!pri.includes(c) && !ng.includes(c)) {
        pri.push(c);
        addedPriority.push(c);
      }
    }
    const droppedPri = (t.priorityClasses || []).filter(c => ng.includes(c));
    if (addedNg.length === 0 && addedPriority.length === 0 && droppedPri.length === 0) return t;
    changes.push({ teacher: t.name, addedPriority, addedNg });
    return { ...t, ngClasses: ng, priorityClasses: pri };
  });
  if (changes.length === 0) return { project, changes };
  return { project: { ...project, teachers }, changes };
}
