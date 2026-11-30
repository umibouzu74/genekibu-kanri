import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { collectSnapshots } from "../utils/snapshotPrint";

// 「印刷専用の欄に紙面を 1 枚ずつ足してから window.print()」の進め方
// (CLAUDE.md「印刷システムの二系統」の window.print() 側の派生。popup を使わない)。
// 講習時間割作成の 🖨 まとめて (timetable-builder/hooks/useBatchPrint) と、講師別の
// 1 日タイムラインの期間でまとめて印刷 (components/teacherDay) が使う。
//   1. 紙面を 1 つずつ印刷専用の欄に足す。ループは utils/snapshotPrint の
//      collectSnapshots (進捗 → render (flushSync) → yieldToBrowser → 中断チェック)。
//      DOM は撮らない (capture は数えるだけ) — 同じページの React の描画をそのまま刷る
//   2. 描き終えたら window.print()。欄は afterprint で片付ける (iPad の Safari は
//      print() がすぐ返るので、返った直後には消さない)
// 戻り値の items = 印刷専用の欄に描いている紙面 (null = まとめて印刷していない)。
export function useSheetBatchPrint() {
  const [items, setItems] = useState(null);
  const [progress, setProgress] = useState(null);
  const abortRef = useRef(false);
  const cleanupRef = useRef(null);

  const clear = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setItems(null);
    setProgress(null);
  }, []);

  // 画面を離れたら afterprint を待たずに外す
  useEffect(() => () => { cleanupRef.current?.(); }, []);

  const abort = useCallback(() => {
    abortRef.current = true;
  }, []);

  /** 紙面を描く。描き終えたら印刷ダイアログを開く前に beforePrint を呼ぶ (ダイアログを閉じる等) */
  const run = useCallback(async (all, { label, beforePrint } = {}) => {
    clear();
    if (!all || all.length === 0) return { status: "empty" };
    abortRef.current = false;
    flushSync(() => {
      setItems([]);
      setProgress({ current: 0, total: all.length, name: "" });
    });
    const done = await collectSnapshots({
      items: all,
      progressName: (item) => (label ? label(item) : ""),
      onProgress: (p) => setProgress(p),
      isAborted: () => abortRef.current,
      render: (item) => flushSync(() => setItems((prev) => [...(prev || []), item])),
      capture: () => true,
    });
    if (abortRef.current || done.length < all.length) {
      clear();
      return { status: "aborted" };
    }
    flushSync(() => {
      setProgress(null);
      beforePrint?.();
    });
    const onAfterPrint = () => clear();
    window.addEventListener("afterprint", onAfterPrint, { once: true });
    cleanupRef.current = () => window.removeEventListener("afterprint", onAfterPrint);
    window.print();
    return { status: "printed", count: done.length };
  }, [clear]);

  return { items, progress, run, abort, clear };
}
