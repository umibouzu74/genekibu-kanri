import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';
import { findVerticalScrollParent, isDocumentScroller } from '../utils/scrollParent';

// 講習時間割作成の固定バー (2026-12-05)。縦のスクロールはページ (本体の .app-main) の
// 1 本だけにし、学年タブの行 (.koshu-sticky-tabs) とツールバーのボタン群
// (.koshu-sticky-toolbar) を画面の上に position: sticky で固定する。表の見出し
// (ScheduleTable の見出しの写し・講師別の時間軸) はその真下に貼り付く。
//
// 固定バーの高さは画面幅でボタンの折り返しが変わるので決め打ちにせず、ResizeObserver で
// 測って root に CSS 変数で渡す:
//   --koshu-sticky-top   … タブの行の top (スクロール領域の padding-top を打ち消す負の値。
//                          sticky の top: 0 は padding の内側で止まり、上に隙間ができるため)
//   --koshu-toolbar-top  … ツールバーの top (タブの行の真下)
//   --koshu-head-top     … 表の見出しの top (ツールバーの真下)
// タブの行が無い表示 (講師別) は高さ 0 として数える。
//
// あわせてスクロール領域の scroll-padding-top を固定バー + 見出しの高さにする (Tab キーで
// セルへ移ったときや「→ そのセルへ」で、セルが固定バーの裏に隠れないように)。見出しの
// 高さは写しの有無に関わらず目安の HEAD_ALLOWANCE で数える。外したら元の値に戻す
// (.app-main はほかの画面と共有)。
//
// 再計算のきっかけ: タブの行・ツールバー・スクロール領域の大きさ (サイドバーの開閉・
// 画面の高さ / 幅・ボタンの折り返し・生成中の行) と window の resize (padding は
// メディアクエリで変わる)。`key` が変わったら (表示の切替) 測る相手を探し直す。
const HEAD_ALLOWANCE = 48;

export function useStickyStack(rootRef: RefObject<HTMLElement | null>, key: unknown): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const tabs = root.querySelector<HTMLElement>('.koshu-sticky-tabs');
    const toolbar = root.querySelector<HTMLElement>('.koshu-sticky-toolbar');
    const scroller = findVerticalScrollParent(root);
    const prevScrollPadding = scroller.style.scrollPaddingTop;

    const update = () => {
      const pad = isDocumentScroller(scroller) ? 0 : parseFloat(getComputedStyle(scroller).paddingTop) || 0;
      const top = -pad;
      const tabsH = tabs ? tabs.getBoundingClientRect().height : 0;
      const toolbarH = toolbar ? toolbar.getBoundingClientRect().height : 0;
      root.style.setProperty('--koshu-sticky-top', `${top}px`);
      root.style.setProperty('--koshu-toolbar-top', `${top + tabsH}px`);
      root.style.setProperty('--koshu-head-top', `${top + tabsH + toolbarH}px`);
      scroller.style.scrollPaddingTop = `${Math.round(tabsH + toolbarH + HEAD_ALLOWANCE)}px`;
    };
    update();

    window.addEventListener('resize', update);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      for (const el of [tabs, toolbar, scroller]) if (el) ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
      scroller.style.scrollPaddingTop = prevScrollPadding;
    };
  }, [rootRef, key]);
}
