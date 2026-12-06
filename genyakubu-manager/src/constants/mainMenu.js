// ─── メインメニュー (2026-10-15) ─────────────────────────────────────
// 起動時の画面 (VIEWS.MENU) と、ダッシュボードの下の小さいメニューが共有する
// 定義。機能をカテゴリに分け、ボタンでその場所 (ビュー / 画面の中の
// セクション・タブ / ダイアログ) へ飛ぶ。
//
// - **アイコン・名前・権限はサイドバー (constants/sidebarMenu) から引く**
//   (navItem)。画面の中のセクションは EVENT_SECTIONS / TIMETABLE_SECTIONS、
//   コースマスター管理のタブは MASTER_TABS、授業管理のタブは SUBS_TABS から。名前を書き起こさない
//   (サイドバーと食い違わないように)
// - カテゴリの名前・アイコン・並びは constants/menuCategories (サイドバーと共有)
// - 並びは固定。使用頻度・履歴で並べ替えない (CLAUDE.md の A18)
// - 閲覧者には管理者専用の項目を出さない (visibleMainMenu)
//
// 項目の kind:
//   "view"      … view へ移る
//   "modal"     … ダイアログを開く (modal = サイドバーの modal と同じ名前)
//   "section"   … 休講・テスト期間・イベント画面の中のマネージャへ (section = EVENT_KIND)
//   "timetableSection" … 時間割管理の画面の中のカードへ (section = TIMETABLE_SECTION)
//   "masterTab" … コースマスター管理のタブへ (tab = MASTER_TAB)
//   "subsTab"   … 授業管理のタブへ (tab = SUBS_TABS の tab)
//   "staffTab"  … 講師管理のタブへ (tab = STAFF_TAB)
//   "minutesTab" … 授業時間の集計のタブへ (tab = MINUTES_TAB)
//   "koshuSeason" … 講習時間割作成をその季節で開く (season = timetable-builder/utils/seasons)

import { VIEWS } from "./views";
import { SIDEBAR_MENU } from "./sidebarMenu";
import { EVENT_KIND, EVENT_KIND_LABELS, EVENT_SECTIONS } from "./eventKinds";
import { MASTER_TAB, MASTER_TABS } from "./masterTabs";
import { TIMETABLE_SECTION, TIMETABLE_SECTIONS } from "./timetableSections";
import { SUBS_TABS } from "./subsTabs";
import { STAFF_TAB, STAFF_TABS } from "./staffTabs";
import { MINUTES_TAB, MINUTES_TABS } from "./minutesTabs";
import { KOSHU_SEASONS } from "../timetable-builder/utils/seasons";
import { VIEW_CHORD_BY_VIEW } from "./chords";
import { MENU_CATEGORY, menuCategory } from "./menuCategories";

const SIDEBAR_BY_KEY = new Map(SIDEBAR_MENU.map((item) => [item.key, item]));

// サイドバーの項目 (ビュー / ダイアログ) をメニューの項目にする
function navItem(key, desc) {
  const item = SIDEBAR_BY_KEY.get(key);
  if (!item) throw new Error(`mainMenu: サイドバーに無い項目 ${key}`);
  const base = {
    key: `nav:${key}`,
    icon: item.icon,
    label: item.label,
    desc,
    adminOnly: Boolean(item.adminOnly),
    adminData: Boolean(item.adminData),
  };
  if (item.action === "modal") return { ...base, kind: "modal", modal: item.modal };
  return { ...base, kind: "view", view: key };
}

// 休講・テスト期間・イベント画面の中のマネージャ
function eventSection(kind, desc) {
  const sec = EVENT_SECTIONS.find((s) => s.kind === kind);
  return {
    key: `section:${kind}`,
    kind: "section",
    section: kind,
    icon: sec?.icon || "",
    label: EVENT_KIND_LABELS[kind],
    desc,
  };
}

// 時間割管理の画面の中のカード (表示期間設定・コース別終講日など)
function timetableSection(key, desc) {
  const sec = TIMETABLE_SECTIONS.find((s) => s.key === key);
  return {
    key: `timetable:${key}`,
    kind: "timetableSection",
    section: key,
    icon: sec.icon,
    label: sec.label,
    desc,
    adminOnly: Boolean(sec.adminOnly),
  };
}

// コースマスター管理のタブ
function masterTab(tab, desc) {
  const t = MASTER_TABS.find((x) => x.key === tab);
  return { key: `master:${tab}`, kind: "masterTab", tab, icon: t.icon, label: t.label, desc };
}

// 講師管理のタブ
function staffTab(tab, desc) {
  const t = STAFF_TABS.find((x) => x.key === tab);
  return { key: `staff:${tab}`, kind: "staffTab", tab, icon: t.icon, label: t.label, desc };
}

// 授業時間の集計のタブ (バイト出勤表)
function minutesTab(tab, desc) {
  const t = MINUTES_TABS.find((x) => x.key === tab);
  return { key: `minutes:${tab}`, kind: "minutesTab", tab, icon: t.icon, label: t.label, desc };
}

// 講習時間割作成の季節 (春期 / 夏期 / 冬期)。季節ごとに別の時間割なので、
// 「講習時間割作成」1 つではなく季節ごとに並べる
function koshuSeason(season, desc) {
  const s = KOSHU_SEASONS.find((x) => x.key === season);
  return {
    key: `koshu:${season}`,
    kind: "koshuSeason",
    season,
    icon: s.icon,
    label: `${s.label}の時間割`,
    desc,
  };
}

// 授業管理のタブ (アイコンはタブに無いので、ここで付ける)
function subsTab(tab, icon, desc) {
  const t = SUBS_TABS.find((x) => x.tab === tab);
  return { key: `subs:${tab}`, kind: "subsTab", tab, icon, label: t.label, desc };
}

/**
 * カテゴリ → 項目。並びはこのまま画面に出る。
 * @type {{key: string, icon: string, label: string, items: object[]}[]}
 */
export const MAIN_MENU = Object.freeze([
  {
    ...menuCategory(MENU_CATEGORY.TODAY),
    items: [
      navItem(VIEWS.ABSENCE_FLOW, "先生が休む日の代行・合同・移動・振替を、その日の時間割の上で組む"),
      navItem("multi-day-absence", "何日も休むときに、期間 × 先生で欠勤をまとめて登録"),
      navItem("card-forget", "バイトが出退勤のカードを通し忘れた日を残す (バイト出勤表・月間に印)"),
      navItem(VIEWS.SUBS, "代行の一覧・新規代行・月次集計"),
      subsTab("adjustment", "🔀", "合同・コマ移動・振替・コマ休講の一覧"),
      navItem(VIEWS.CONFIRMED_SUBS, "決まった代行を日付順に (印刷・共有用)"),
    ],
  },
  {
    ...menuCategory(MENU_CATEGORY.RESCHEDULE),
    items: [
      navItem("test-prep", "コースを選んで振替 (別の日・時間・教室へ) / 追加授業を登録"),
      navItem("day-reschedule", "ある日の授業をまとめて別の日へ振り替える"),
      eventSection(EVENT_KIND.EXTRA_LESSON, "講習の追加回・補講など、時間割に無い単発の授業"),
      eventSection(EVENT_KIND.DAY_SCHEDULE, "行事の日だけ 50 分授業・1 限カットなど時程を変える"),
    ],
  },
  {
    ...menuCategory(MENU_CATEGORY.CALENDAR),
    items: [
      eventSection(EVENT_KIND.HOLIDAY, "祝日・行事などで授業の無い日 (学年・科目で絞れる)"),
      eventSection(EVENT_KIND.EXAM, "学校のテスト期間 (授業を止める期間と特訓の日程)"),
      eventSection(EVENT_KIND.SPECIAL, "校外行事・式典・告知などの予定"),
      navItem(VIEWS.EVENTS, "休講・テスト期間・イベント・振替を月のカレンダーで"),
      navItem(VIEWS.YEAR_CAL, "予備校部と現役部の予定を 1 枚に (上 = 予備校部、下 = 現役部)"),
      navItem(VIEWS.YOTEIHYO, "学校の予定表 (Excel) と休講・振替の登録を突き合わせる"),
      navItem(VIEWS.FUZOKU_PLAN, "附属コースの月間の時程・確認テスト"),
    ],
  },
  {
    ...menuCategory(MENU_CATEGORY.STAFF),
    items: [
      navItem(VIEWS.ALL, "講師ごとの週のコマ数"),
      navItem(VIEWS.MINUTES, "期間内に講師ごとに教えた時間 (給与計算用)"),
      minutesTab(MINUTES_TAB.ATTENDANCE, "バイトの出勤日数の月の表 (給与用。金額はパスワード付きの Excel だけ)"),
      navItem(VIEWS.STAFF, "バイトの登録・出勤状況、講師の担当教科とよみ、教科マスター"),
      staffTab(STAFF_TAB.AFFILIATION, "講師を現役部 常勤 / 現役部 非常勤 / 予備校部に分ける (年度ごと)"),
      staffTab(
        STAFF_TAB.PROFILES,
        "先生ごとの事情 (メモ・多めに入れてよい・連続出勤の対象外・担当したい / 避けたいクラス)。講習時間割作成が読む"
      ),
      navItem(VIEWS.LEAVE, "現役部 常勤の有給・半休を月の表で入れる / 年度の日数を見る"),
      navItem(
        VIEWS.TEACHER_AWAY,
        "研修・病気などで何日も来られない期間を登録し、期間中の授業を担当変更・欠勤登録へ (講習の自動NG にもなる)"
      ),
      navItem(
        "month-batch",
        "バイト・講師の月間予定を何人分もまとめて印刷 / 1 人 1 枚の画像にして LINE などで送る"
      ),
      navItem(VIEWS.OFFSITE, "講師が他の校舎・学校へ授業に行く曜日と時間"),
    ],
  },
  {
    ...menuCategory(MENU_CATEGORY.TIMETABLE),
    items: [
      navItem(VIEWS.TIMETABLE, "時間割 (期) の一覧と有効期間・期間の全体像"),
      timetableSection(
        TIMETABLE_SECTION.DISPLAY_CUTOFF,
        "学年グループごとの表示期間 (開始日〜終了日) と初回のオリエン"
      ),
      timetableSection(
        TIMETABLE_SECTION.COHORT_CUTOFF,
        "学校別・曜日別のコースの終講日 (未設定のコースは最終授業日の案を出す)"
      ),
      timetableSection(
        TIMETABLE_SECTION.CLASS_SETS,
        "第N回を通算するコマの組 (中3 の火木 / 水金のようなコース分け)"
      ),
      masterTab(MASTER_TAB.LIST, "時間割のコマを追加・編集する"),
      masterTab(MASTER_TAB.BIWEEKLY, "隔週コマの A 週・B 週の基準日"),
      masterTab(MASTER_TAB.EXCEL, "曜日ごとの時間割を表で見る"),
      masterTab(MASTER_TAB.TEACHER_CHANGE, "学期の途中から担当が変わるコマに開始日つきで付ける"),
      navItem(
        VIEWS.TEXT_PROGRESS,
        "中1・中2 の 3学期の授業を 1 日 3 行のマスに「教科 + 回数」で並べた進度表 (印刷・Excel)"
      ),
      navItem(VIEWS.REGULAR_BUILDER, "次の期の時間割を組んで本体へ反映する"),
      koshuSeason("spring", "講習時間割作成: 3 月末〜4 月頭の講習"),
      koshuSeason("summer", "講習時間割作成: 7〜8 月の講習"),
      koshuSeason("winter", "講習時間割作成: 12 月末〜1 月頭の講習"),
      navItem(
        VIEWS.SENIOR_KOSHU,
        "高校部・予備校の講習の担当 (期・時限・講座名)。講師の月間に出て、講習時間割作成が取り込む"
      ),
    ],
  },
  {
    ...menuCategory(MENU_CATEGORY.RECORDS),
    items: [
      navItem(VIEWS.HANDOVER, "責任者の申し送り・毎年のこと"),
      navItem(
        VIEWS.WORK_NOTES,
        "Claude に頼む作業の方針・進行中のこと・作業ログ (全部をテキストで表示してコピーできる)"
      ),
      navItem("data-mgr", "バックアップの書き出し・読み込み"),
    ],
  },
]);

/**
 * 見ている人に出す項目だけのメニュー (項目の無くなったカテゴリは外す)。
 * @param {{isAdmin?: boolean, canUseAdminData?: boolean}} who
 *   canUseAdminData は useAppData.canUseAdminData (管理者 or Firebase 未設定)
 */
export function visibleMainMenu({ isAdmin = false, canUseAdminData = isAdmin } = {}) {
  return MAIN_MENU.map((cat) => ({
    ...cat,
    items: cat.items.filter(
      (item) => (!item.adminOnly || isAdmin) && (!item.adminData || canUseAdminData)
    ),
  })).filter((cat) => cat.items.length > 0);
}

/**
 * 項目のショートカット (g の次のキー)。ビューへ移る項目だけ。画面の中の
 * セクション・タブは g で開くと親の画面 (今のタブ) になるので出さない。
 * @param {object} item MAIN_MENU の項目
 * @returns {string|null}
 */
export function menuItemChord(item) {
  return item?.kind === "view" ? VIEW_CHORD_BY_VIEW.get(item.view) || null : null;
}
