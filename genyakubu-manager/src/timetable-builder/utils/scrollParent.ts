// 縦にスクロールする一番近い祖先 (本体では .app-main)。見つからなければ文書全体
// (単体で描いたとき)。講習時間割作成の固定バー (useStickyStack) とドラッグ中の
// 自動スクロール (ScheduleTable) が使う。
export function findVerticalScrollParent(el: Element | null): HTMLElement {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    const oy = getComputedStyle(node).overflowY;
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return node;
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** 文書全体のスクロール (単体で描いたとき) か */
export function isDocumentScroller(el: Element): boolean {
  return el === document.scrollingElement || el === document.documentElement || el === document.body;
}
