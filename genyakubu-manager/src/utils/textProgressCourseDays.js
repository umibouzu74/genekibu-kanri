// テキスト進度表の「冬期講習 N日目」を、講習時間割作成の冬期の project から出す。
// 数え方は textProgress.winterCourseDayNumbers (純関数)。ここは講習側の関数を
// 渡すだけの橋渡し (textProgress 本体に講習側のモジュールを持ち込まない)。
//
// 作成中 (publishState = draft) のタブは数えない。本体には作成中の講習を出さない
// 決まり (builderLessons.buildKoshuLessons と同じ publishStateForTab / isPublished)。
// 外したタブがあれば draftOnly で知らせる (黙って 1/7 までを空欄にしない)。
import { gradesFromTabName } from "../timetable-builder/utils/courseEventCheck";
import { activeDatesForTab, activePeriodsForTab } from "../timetable-builder/utils/scheduleKey";
import { projectBaseYmd, resolveDateLabelsYmd } from "../timetable-builder/utils/courseDates";
import { isPublished, publishStateForTab } from "../timetable-builder/utils/publishState";
import { TEXT_PROGRESS_GRADES, winterCourseDayNumbers } from "./textProgress";

const deps = (extra) => ({
  gradesFromTabName,
  activeDatesForTab,
  activePeriodsForTab,
  resolveDateLabelsYmd,
  projectBaseYmd,
  grades: TEXT_PROGRESS_GRADES,
  ...extra,
});

/**
 * @param {object | null} project 講習時間割作成の冬期の project
 * @param {string} todayYmd
 * @returns {{days: Map<string, number>, draftOnly: boolean}}
 *   draftOnly = 作成中のタブを外したら 1 日も残らなかった (作成中にすれば出る)
 */
export function textProgressCourseDays(project, todayYmd) {
  if (!project) return { days: new Map(), draftOnly: false };
  const days = winterCourseDayNumbers(
    project,
    deps({ todayYmd, includeTab: (tab) => isPublished(publishStateForTab(project, tab)) })
  );
  if (days.size > 0) return { days, draftOnly: false };
  const withDrafts = winterCourseDayNumbers(project, deps({ todayYmd }));
  return { days, draftOnly: withDrafts.size > 0 };
}
