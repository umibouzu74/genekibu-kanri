import { useSheetBatchPrint } from '../../hooks/useSheetBatchPrint';
import type { BatchPrintItem } from '../utils/batchPrint';

// まとめて印刷 (L2h) の進め方。CLAUDE.md「印刷システムの二系統」の window.print()
// 側の派生で、popup を使わない。中身は本体の hooks/useSheetBatchPrint (講師別の 1 日
// タイムラインの期間でまとめて印刷と共有):
//   1. 組を 1 つずつ印刷専用の欄 (BatchPrintSheets) に足す (utils/snapshotPrint の
//      collectSnapshots)。DOM は撮らない — 紙面は同じページの React の描画をそのまま
//      刷るので、select の選択値が消える・CSS が popup に入らない、の問題が起きない
//   2. 描き終えたら window.print()。欄は afterprint で片付ける
// タブも強調も切り替えないので、終わった後に元へ戻す処理は無い。
export type BatchPrintProgress = { current: number; total: number; name: string };

export type BatchPrintResult = { status: 'printed'; count: number } | { status: 'aborted' } | { status: 'empty' };

// 本体のフックは JS なので、ここで使う形の型を付ける
type BatchPrintApi = {
  /** 印刷専用の欄に描いている組 (null = まとめて印刷していない) */
  items: BatchPrintItem[] | null;
  progress: BatchPrintProgress | null;
  /** 組を描く。描き終えたら印刷ダイアログを開く前に beforePrint を呼ぶ (ダイアログを閉じる等) */
  run: (
    all: BatchPrintItem[],
    opts: { label: (item: BatchPrintItem) => string; beforePrint?: () => void },
  ) => Promise<BatchPrintResult>;
  abort: () => void;
  clear: () => void;
};

export function useBatchPrint(): BatchPrintApi {
  return useSheetBatchPrint() as BatchPrintApi;
}
