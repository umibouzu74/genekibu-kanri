import { createContext, useContext } from 'react';

// 本体アプリ (App.jsx) から講習時間割作成へ渡す読み取り専用のデータ。
// 講習側は本体のデータに書き込まない (正は本体)。いまは「他校舎の授業」の
// 取り込み (講師不在・NG の画面)、出勤可能調査の「バイトのみ」の絞り込み、
// 退職した講師の扱い、行事予定 (講習) との日程の食い違いの確認、通常授業との講師の
// 重なりと講師の不在期間 (自動NG) に使う。本体の外で単体で描くとき (テストなど) は空のまま。
export interface HostData {
  /** 本体の他校舎の授業 (utils/offsiteLessons の OffsiteLesson[]) */
  offsiteLessons: unknown[];
  /** 本体の休講日 (全体休講日は他校舎も休み) */
  holidays: unknown[];
  /** 本体のバイト管理の名前 (出勤可能調査の「バイトのみ」) */
  partTimeStaffNames: string[];
  /**
   * 本体の講師の所属で「退職・非表示」の講師 (今年度)。出勤可能調査に出さない・
   * 講師マスタで外すよう知らせる・季節や時間割を写すときに入れない
   */
  retiredTeacherNames: string[];
  /** 本体の特別イベント (種別「講習」とタブの使う日の食い違いを知らせる) */
  specialEvents?: unknown[];
  /**
   * 本体の高校・予備校の講習を日付ごとに広げたもの (utils/seniorKoshu.expandSeniorKoshu)。
   * 講師不在・NG の「🎓 本体の高校・予備校の講習を取り込む」に使う
   */
  seniorKoshuItems?: unknown[];
  /**
   * 本体の時間割のコマと時間割 (B1 の「普段の担当」。utils/usualTeachers が講習の初日の
   * 今の時間割から科目ごとの担当を引く)
   */
  regularSlots?: unknown[];
  regularTimetables?: unknown[];
  /**
   * 本体の講師の所属 (B2 の連続出勤の上限・B3 の使い方の既定)。年度 → 名前 → 区分の key
   * ("genyakuFull" / "genyakuPart" / "yobiko" …、utils/teacherAffiliations)
   */
  teacherCategoriesByYear?: Record<number, Record<string, string>>;
  /**
   * 通常授業との講師の重なり (utils/regularBusy → 自動NG) に使う本体のデータ。
   * regularSlots / regularTimetables / holidays と合わせて、本体の授業時間の集計と
   * 同じ関数で「その日に実際に教える人」を出す: テスト期間・隔週の基準・代行 / 欠勤・
   * 時間割調整 (振替・コマ休講・合同・移動)・特別時程・表示期間設定 (終講日)
   */
  examPeriods?: unknown[];
  biweeklyAnchors?: unknown[];
  substitutes?: unknown[];
  adjustments?: unknown[];
  daySchedules?: unknown[];
  displayCutoff?: unknown;
  /**
   * 本体の講師の不在期間 (utils/teacherAway の TeacherAway[]、P2-6)。期間に入る講習の
   * 日の全時限を自動NG にする (utils/regularBusy → autoNg、見え方は「(NG:不在)」)
   */
  teacherAways?: unknown[];
  /**
   * 講師別の 1 日タイムライン (components/TeacherDayView → 本体の components/teacherDay) に
   * 使う本体のデータ: 教科マスタ (科目名 → 英語・数学… の見出し)・講師のよみ (並び順)・
   * 講師の担当教科とバイト一覧 (全員表示で、コマの無い講師をどの教科に出すか)・追加授業。
   * 追加授業は講師プルダウンの「その日0/6 通常2」の数にも入る (utils/regularBusy。NG にはしない)
   */
  subjects?: unknown[];
  teacherKana?: Record<string, string>;
  teacherSubjects?: Record<string, number[]>;
  partTimeStaff?: unknown[];
  extraLessons?: unknown[];
  /**
   * 本体の講師メモ (src/utils/teacherProfiles の TeacherProfile[]、2026-12-03)。講師プルダウンの
   * 目印・出勤可能調査・フラグ (使わないの既定・連続出勤の対象外・3 コマ可・多め可)・
   * 担当したい / 避けたいクラスの取り込みに使う (utils/teacherProfileHints)
   */
  teacherProfiles?: unknown[];
}

const EMPTY: HostData = {
  offsiteLessons: [],
  holidays: [],
  partTimeStaffNames: [],
  retiredTeacherNames: [],
  specialEvents: [],
  seniorKoshuItems: [],
  regularSlots: [],
  regularTimetables: [],
  teacherCategoriesByYear: {},
  examPeriods: [],
  biweeklyAnchors: [],
  substitutes: [],
  adjustments: [],
  daySchedules: [],
  displayCutoff: undefined,
  teacherAways: [],
  subjects: [],
  teacherKana: {},
  teacherSubjects: {},
  partTimeStaff: [],
  extraLessons: [],
  teacherProfiles: [],
};

export const HostDataContext = createContext<HostData>(EMPTY);

export function useHostData(): HostData {
  return useContext(HostDataContext);
}
