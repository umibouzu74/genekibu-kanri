// ─── View identifiers ──────────────────────────────────────────────
// Central definition of the view keys used in App state. Prevents typos
// and makes it easier to add or rename views.
export const VIEWS = Object.freeze({
  // メインメニュー (起動時の画面。機能をカテゴリごとに並べてボタンで飛ぶ)
  MENU: "menu",
  DASH: "dash",
  WEEK: "week",
  MONTH: "month",
  ALL: "all",
  MASTER: "master",
  HOLIDAYS: "holidays",
  SUBS: "subs",
  CONFIRMED_SUBS: "confirmed-subs",
  STAFF: "staff",
  // 授業時間の集計 (旧「講師比較」。期間内に講師ごとに教えた分)
  MINUTES: "minutes",
  TIMETABLE: "timetable",
  SHARED: "shared",
  ABSENCE_FLOW: "absence-flow",
  EVENTS: "events",
  // 年間カレンダー (1 日の欄を上 = 予備校部 / 下 = 現役部 に分けて並べる)
  YEAR_CAL: "year-cal",
  BUILDER: "builder",
  REGULAR_BUILDER: "regular-builder",
  // 附属コース (水曜) の月間予定: 時程・科目・確認テスト・学校メモ
  FUZOKU_PLAN: "fuzoku-plan",
  // テキスト進度表 (中学 中1・中2 の 3学期。1 日 3 行 × クラスに教科 + 回数)
  TEXT_PROGRESS: "text-progress",
  // 引継ぎメモ (責任者が日々書き溜めて後任に渡す。管理者だけが読める)
  HANDOVER: "handover",
  // 他校舎の授業 (講師が他の校舎・学校で授業をする曜日・時刻・期間)
  OFFSITE: "offsite",
  // 予定表チェック (学校の予定表 Excel とシステムの休講・振替の突き合わせ)
  YOTEIHYO: "yoteihyo",
  // 有給・半休 (現役部 常勤の休暇の記録。管理者だけが読める)
  LEAVE: "leave",
  // 高校部・予備校の講習 (期 × 時限 × 担当。講師の月間に出し、講習時間割作成が取り込む)
  SENIOR_KOSHU: "senior-koshu",
  // 講師の不在期間 (研修・病気などで何日も来られない期間。講習の自動NG・月間の目印)
  TEACHER_AWAY: "teacher-away",
  // 作業メモ (Claude 用)。方針・進行中・作業ログ。Claude が毎回ここから読む
  // (`?view=work-notes` / `#work-notes` で直接開ける。utils/viewUrl)
  WORK_NOTES: "work-notes",
});
