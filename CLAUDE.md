# genekibu-kanri プロジェクト向けメモ

Claude Code セッション間で共有したい規約や「やらないこと」を記録する。

## 却下された提案 (再提案しないこと)

以下は検討の上で不要と判断された機能・改善案。同じ趣旨の提案は再提示しない。

- **A9: 最近見た講師 / ビュー履歴を Cmd+K フィルタ上位に出す**
  - 却下日: 2026-04-24
  - 理由: 不要との判断

- **H1c: 追加授業 (extraLessons) を授業回数カウント (第N回) に通算する**
  - 却下日: 2026-07-03
  - 理由: 不要との判断。追加授業は回数に数えない仕様で確定
    (既存コマへの slotId 紐付けや sessionCount の日付ゲート拡張も不要)

- **A18 系: 使用頻度・履歴ベースの自動学習機能全般**
  - 却下日: 2026-04-24
  - 理由: 不要との判断
  - 対象の具体例（これらに類する提案は今後一切しない）:
    - "最近使った g-chord を学習して順序を並べ替える"
    - "よく選ぶ講師をサジェスト上位に固定する"
    - "アクセス頻度に応じてサイドバー項目を並べ替える"
    - "直近の入力履歴から補完候補を生成する"
  - 一般ルール: **ユーザ行動の統計を LocalStorage 等に保存して UI を自動変形する系は提案禁止**

- **RB26: 通常時間割作成の自動生成 (ソルバ)**
  - 却下日: 2026-08-04
  - 理由: 使わないとの判断。通常時間割は手動設計で完結する
    (講師NG・上限・集計・スナップショット等の設計補助は実装済み)。
    講習ソルバの移植・生成 UI・生成パラメータ設定は今後提案しない

- **ダッシュボード時間割モードの横スクロール解消 (部門を縦に積む等)**
  - 却下日: 2026-09-26
  - 理由: 今のところ困っていないとの判断。中学部 / 高校部を左右に並べ、
    各部の表を枠内で横スクロールさせる現行レイアウトのままでよい

- **「いま授業中」の強調 (現在時刻の時間帯ハイライト / 次の授業まで)**
  - 却下日: 2026-09-26
  - 理由: 不要との判断。ダッシュボード等に現在時刻ベースの強調は入れない

## 削除 UX のルール (重要)

リソース削除には 2 つのフックを使い分ける。**新しい削除導線を増やす際は
必ずこのルールに従うこと。**

- **`removeWithUndo` / `useRemoveWithUndo`** を使う条件
  - 連鎖更新（cascade）が **無い** 単純削除のみ。
  - 即削除して 6 秒間 toast に「元に戻す」を出す。
  - 該当例: 代行記録、時間割調整、回数補正、休講日、授業セット。
  - 複数件をまとめて消すときは同じ条件で **`useRemoveManyWithUndo`**
    （`useAdjustmentsCrud.delMany` が実装例。日まるごと振替の一括解除）。

- **`confirmedRemove`** を使う条件
  - **cascade を伴う**削除。
  - 該当例: バイト削除（→ 特訓シフト）、時間割削除（→ コマも削除 / デフォルトへ
    移すを選ぶ）、コマ削除（→ 関連 sub）、テスト期間削除（→ 特訓スケジュール）、
    同じ内容のコマの整理（→ 付いている代行・調整）。
  - どうするかを人が選ぶ削除は `confirmedRemove` の **`choices`** (確認ダイアログの
    ラジオ。選んだ値が cascade の第 2 引数に来る。`defaultChoice` を渡さなければ選ぶ
    まで OK を押せない)。選択の画面を別に作って確認を二重にしない
  - 理由: Undo で連鎖更新まで戻すロジックが複雑かつバグの温床になる。
    確認ダイアログで誤削除を防ぐ方が安全。

判断に迷う場合は cascade ありとして `confirmedRemove` を使うこと。

## 複数講師の区切り文字 (重要)

Slot / ExtraLesson の `teacher` フィールドで複数講師を表す区切りは
**"·" (U+00B7) が正史**。ただし日本語 IME の素の入力は "・" (U+30FB) に
なるため、以下を必ず守ること (2026-07-03 の H1f バグの再発防止):

- **分解 (読み取り) は必ず `utils/biweekly.splitTeacherField` を使う**。
  `teacher.split("·")` の手書きは禁止 ("・"/"･" 入力を取りこぼす)
- **teacher を保存する入力フォームは、保存時に
  `splitTeacherField(value).join("·")` で正規化する**
  (SlotForm / ExtraLessonManager が実装例)
- 講師名そのものに中黒は使わない (区切りと区別できないため)

## 隔週コマの担当週 A/B (重要)

隔週コマ (note の「隔週(◯◯)」) の担当週は全システム共通で

- **A 週 = 講師欄 (`teacher`) の主担当**
- **B 週 = note「隔週(◯◯)」のパートナー**

(`biweekly.isTeacherActiveOnDate` / `biweeklyDisplaySubject`、通常時間割
作成の 📊 集計・👁 週間ミニビュー・Excel の「隔週A/隔週B」がこの定義)。

**「関わる講師」を週を問わない名前の集合として扱ってはいけない。**
主担当とパートナーが左右で入れ替わる組 (AB 列 `堀上/河野` ↔ C 列
`河野/堀上`) は、どの週も同じ人が 2 か所に居ないので重複ではない
(2026-08-12 の誤検出の再発防止)。

- 重なりの判定 (`regular-builder/conflicts.js` の講師重複・校舎移動・
  「(重複)」予告) は **担当週が交わるときだけ**。隔週 ↔ 通常コマは通常側が
  毎週なので必ずどちらかの週で当たる = 警告する (これが本来の狙い)
- 逆に**週で絞ってはいけない**もの: 講師 NG (曜日単位なのでどちらの週でも
  出勤日)、教室重複 (隔週でもその時間その部屋は塞がる)、📊 集計の 0.5 重み
- note が「隔週」だけでパートナーを読めない場合は週を絞れないので
  両方の週に居る扱い (保守的に広く検出)
- **欠勤組み換えの合同の候補も担当週の科目で照合する** (2026-11-25、
  `absenceHelpers.combineSubjectsOnDate`。「英/数」は A 週 = 英、B 週 = 数)。
  `canCombineSlots` / `findCombineCandidates` には日付の ctx を渡す。素の科目名を
  科目マスタに当てると「英/数」は別名「英」で毎週 英語 になる。週が決まらなければ
  両方の科目で候補に残す
- **パートナーの読み取りは `biweekly.biweeklyPartner` だけ** (2026-10-03)。
  日本語 IME の素の入力は全角の「隔週（河野）」になるので半角・全角どちらの
  括弧も受ける。`/隔週\(([^)]+)\)/` を各所に書き起こさない (全角括弧の
  隔週がどの画面でもパートナー無しになり、B 週も主担当として数えられていた)

## 講師の並び順は「よみ」だけが頼り (2026-08-14、2026-08-17 に本体へ拡大)

**本体アプリと通常時間割作成の両方**で、講師名の並びはよみ (かな) 順。
正規化 (NFKC → カタカナをひらがなへ → 空白除去) と照合 (`Intl.Collator("ja")`,
sensitivity: base) は **`utils/teacherKana.js` に集約**されており、
`regular-builder/teacherOrder.js` もそこを参照する。**片方だけ書き換えない**
(同じよみで両画面の並びがずれる)。

- 本体側のよみは **`teacherKana` (名前 → よみのマップ、`LS.teacherKana`)**。
  `partTimeStaff` の項目に**しない** — 常勤講師 (時間割のコマにしか出て
  こない人) にもよみが要るため。`teacherSubjects` と同型で、
  エクスポート / インポート / 初期化にも配線済み
- **新しく講師名を並べる箇所を足すときは `sortTeacherNames` /
  `compareTeacherNames` を使う**。`sortJa` / `compareJa` は講師名に使わない
  (時間帯・学年・教室・科目・タグなど、講師以外には従来どおり使ってよい)
- 関連度で並べているところ (代行候補の教科一致順、月次集計の件数降順、
  特訓シフトの教科順) は**主たる並びを変えず、同点のときだけ**よみで割る

通常時間割作成の講師プルダウンは**担当科目ごとの optgroup + よみの
アイウエオ順** (`regular-builder/teacherOrder.js`)。以下を守ること:

- **漢字の名前を読み順に並べる方法は無い**。`localeCompare("ja")` /
  `Intl.Collator("ja")` は漢字を**部首・画数順**に並べるので「堀上・河野」を
  "ほりかみ / こうの" 順にはできない。並べ替えキーは講師マスタの `kana`
  (よみ) のみ。**姓の読みを推測する辞書を同梱する案は採らない**
  (河野 = こうの/かわの のような多読みを黙って間違える)
- **よみ未設定の講師は勝手に別の順序にせず、マスタ順のまま末尾**に置く。
  画面 (⚙ → 👤 講師 の「よみ未設定 N 名」) で気付けることを優先する
- 担当科目 (`teacher.subjects`) の語彙は**プロジェクトの科目マスタ**。
  誰も担当科目を持たない間は optgroup を出さず従来の平らな一覧のまま
  (機能を使わない人の見た目を変えない)
- 「📚 担当科目を推定」は**一度きりの入力補助**であって自動分類ではない
  (行動統計で UI を自動変形しない、の原則は維持)

## 印刷システムの二系統 (重要)

印刷機構は意図的に 2 系統あり、統合しない。**新しい印刷導線を増やす際は
どちらに寄せるかを必ず判断すること。**

- **`PrintButton` (`src/components/PrintButton.jsx`)** — メインドキュメントを
  そのまま `window.print()` する単純方式
  - 適用先: Dashboard / WeekView / EventCalendarView / ConfirmedSubsView /
    MasterView / FuzokuPlanView (附属の授業予定) / YearCalendarView (年間カレンダー) /
    TextProgressView (テキスト進度表)
  - 仕上げは App.jsx 末尾のグローバル `@media print` と各ビュー自前の
    印刷 CSS だけで完結。**popup を使わない。**
  - **講習時間割作成の 🖨 印刷 / 🖨 まとめて もこちら** (2026-11-07、ROADMAP L2g / L2h)。
    紙面の CSS は `timetable-builder/utils/builderPrintStyle.ts` (A3 縦)、見出し・凡例は
    `components/PrintSheetHeading` (個別とまとめての両方が使う)。決めごと:
    - 講習側の見た目は Tailwind (builder-* トークン) で作っているので、popup
      (`writePrintDocument` は渡した styles しか入らない) に移すと無装飾になる。
      **講習の印刷を popup 系統へ寄せない**
    - 紙面のセルの科目欄・講師欄は印刷専用の文字 (`.builder-print-subject` /
      `.builder-print-teacher`) を出し、`<select>` は `print:hidden`。
      select は付記 (「(その日2/6)」) ごと出て名前が切れ、outerHTML では選択値も消える
    - 講師欄は「★ + 講師名」の後ろに、プルダウンで選ばれている項目と同じ「(その日4/6 他2)」を
      一回り小さい別の要素 (`.builder-print-teacher-load`、inline-block = 入らなければ名前の下へ)
      で出す (2026-12-01)。**文字はプルダウンと同じ `utils/teacherDayLoad` で作る** (紙面用に
      別の計算を書き起こさない)。紙面に出すのは「その日N/M」「通常n」「他K」「超過」だけ (出勤可能調査の
      ○△? と移動の注意は出さない)。「超過」は入れると超える講師の印なので、入っている講師には
      付かない (上限を超えて入っていれば N > M で分かる。プルダウンと同じ)。NG に当たっている
      講師・「未定」・講師マスタに居ない名前には何も付けない (プルダウンにも数が無い)
    - 強調 (教科 / 講師) の紙面は ring (box-shadow) に頼らず `td[data-highlight]` に
      outline を style まで書く (画面の見た目は変えない)
    - **まとめて印刷はタブを切り替えない**。`activeTabId` は project の一部で、切り替える
      たびに LocalStorage と Firebase へ書き込みが走り、元へ戻す後始末も要るため。
      各 (タブ, 強調) を `utils/tabViewContext.buildTabViewContext` (そのタブを開いたときと
      同じ currentConfig / schedule / タブで決まる analysis。`tabViewContext.test.jsx` が
      本物の値と突き合わせる) で差し替えたコンテキストの中で同じ `ScheduleTable` を描き、
      印刷専用の欄 (`BatchPrintSheets`、`hidden print:block`) に並べて `window.print()`。
      その間は画面の時間割と見出し (`.builder-main-sheet`) を紙面から外し、各組は
      `.builder-batch-sheet + .builder-batch-sheet` で改ページ。欄は `afterprint` で片付ける
      (iPad の Safari は print() がすぐ返るので、返った直後には消さない)
    - 組を描くループは `snapshotPrint.collectSnapshots` (render = flushSync で 1 組足す、
      capture は数えるだけ。DOM は撮らない)。popup を開かないので、進捗と中断は元の
      タブのダイアログに出してよい (popup 系統の「進捗は popup 側」の決まりは当たらない)
    - 紙面用のセル (`ScheduleTable` / `ScheduleCell` の `printOnly`) は紙面で隠れる
      プルダウンを描かず id も付けない。730 コマ × 25 組で約 8.5 秒 (プルダウン込みだと
      1 組 0.6〜1 秒・DOM 約 2 万要素)。**紙面に出るものを printOnly で別に描き起こさない**
      (プルダウンを省くだけ。紙面は通常の描画を印刷したものと同じ)
    - 講習の通知 (UIContext の toast) は `no-print` (fixed なので全ページに載っていた)

- **`handlePrint` (App.jsx, トップバー右の 🖨 ボタン)** — 新ウィンドウを
  開いて `#main-content.innerHTML` をコピーし、ビュー別の印刷スタイルと
  ヘッダ HTML を動的に注入してから印刷する方式
  - 適用先: 月次カレンダー (MonthView) / タイムテーブル (ExcelGridView)
  - 「ページタイトル h2」「印刷日」「フィルタ状態」「凡例」など、
    DOM に常設しづらい要素を紙面に載せる必要がある場合はこちら
  - CSS / HTML ビルダは `src/utils/printStyles.js` に切り出し、
    `printStyles.test.js` で純粋関数としてテストしている。popup の開閉
    (`openPrintWindow` / `writePrintDocument`) は `src/utils/printWindow.js`
  - 紙面のタイトル (印刷ジョブ名) は既定では画面の日付入力から
    「◯日の授業予定」を作る。**期間の日付入力を持つ画面 (授業時間の集計) は
    `data-print-title` を付けた要素で自分のタイトルを渡す** (開始日を
    「授業予定」の日付と取り違えないように)。操作部は `no-print`

  この popup 系統には、単発の `handlePrint` の他に**「対象を差し替えながら
  DOM をスナップショットして 1 ジョブに連結する」派生**が 2 つある。どちらも
  `flushSync` で描画を確定 → `yieldToBrowser` で 1 タスク譲る → `outerHTML`
  を取る、という同じ手順:
  - **月次の 📋 まとめて印刷** (`handleBatchPrint`): 講師 × 月を差し替え
  - **タイムテーブルの 🖨 全曜日** (`ExcelGridView` の `handlePrintAllDays`):
    曜日 (月〜土) を差し替え、`.excel-print-day` ブロックに包んで曜日ごとに
    改ページ。ボタンが App.jsx ではなく曜日タブの隣にあるのは、グリッドを
    出しているか / どの曜日かが ExcelGridView の内部状態だから。代行モード中
    (表示が代行日の 1 日に固定される) は無効化する

  **描画の待ちに `requestAnimationFrame` を使ってはいけない** (2026-09-12)。
  popup をクリック直下で先に開くと新しいタブへフォーカスが移り、元のタブは
  background になる。background のタブでは rAF が呼ばれないので 1 枚目で
  永久に止まる (まとめて印刷が白紙のまま出なかった原因)。1 枚ごとの待ちは
  `printWindow.yieldToBrowser` (MessageChannel。setTimeout も background では
  1 秒に 1 回へ絞られる) を使い、DOM の確定は `flushSync` に任せる。

  **進捗と中断の導線は popup 側に置く** (同日)。popup を開いた瞬間に
  ブラウザはそのタブへ切り替わるので、元のタブのダイアログに出す進捗バーや
  中断ボタンはユーザーの目に入らない。popup を開いたら
  `printWindow.writePendingDocument` で「準備中」画面を書き、1 枚ごとに
  `updatePendingProgress`、終わったら `writePrintDocument` で丸ごと置き換える
  (close 済みドキュメントへの `document.write` は暗黙に open し直して空に
  なる)。中断は「popup のタブを閉じる」= 毎周期 `w.closed` を見て止める。
  **この 3 段はループごと `utils/snapshotPrint.runSnapshotPrint` に集約して
  ある** (準備中画面 → 進捗 → `render` → `yieldToBrowser` → 中断チェック →
  `capture` → 最終書き込み。戻り値の status で呼び出し側が toast を出す)。
  **新しくスナップショット連結の印刷を足すときはループを書き起こさず、
  `render` (flushSync で描く) と `capture` (DOM を撮る) だけを渡すこと。**

  月次のまとめて印刷は**講師ごとにタグフィルタを導出する**のが既定
  (`teacherTags.visibilityForTeacher`。サイドバーで講師を選んだときの
  `App.selectTeacher` と同じ関数)。`setSelected` を差し替えるだけでは
  最初の講師のタグで全員を刷る。印刷中は `usePrintJobs.batchVisibility` を
  MonthView に渡し、localStorage の `eventVisibility` は書き換えない。
  ダイアログのラジオ「現在の表示設定のまま」(`tagMode: "current"`) を選んだ
  ときだけ今の設定を全員に使う。講師の並び (バイトの教科グループ) は
  `sortTeacherNames(teacherKana)`、印刷順はダイアログに出ている順
  (チェックを入れた順ではない)。

  紙面の中身は**画面に出るものをそのまま写す**のが原則 (曜日ごとの描画
  ロジックを別に書き起こさない)。スナップショットの単位はセクション欄
  (`.excel-print-day-body`) + 日付固有のバナー (`.excel-print-day-note`) で、
  講師パネルや曜日タブは紙面に載せない。

  **セクション見出し (「中学の時間割 — 日付」) はカラムの「中」の先頭に
  差し込む** (`printStyles.injectTimetableHeaders`、2026-09-15)。カラム
  (`.excel-print-col-ms` / `-hs`) には break-inside: avoid が付いているので、
  見出しをカラムの前に置くと表だけが次ページへ送られて見出しが前ページ末尾に
  取り残される。**見出しの差し込み先をカラムの外へ戻さないこと。**

  **ダッシュボードの要対応カード (`SubSummaryCards` / `EventSummaryCards`)
  は `no-print`** (同日)。画面で次の操作へ飛ぶ道具であって、紙面に要るのは
  日付と具体的なコマ (時間割 / 日別の本文) だけ。日付固有のバナー
  (コマ休講・振替・休講・特別時程) は「黙って減らさない」の対象なので
  紙面に残す。

  **月次の 🖼 画像にする** (2026-10-15、まとめて印刷ダイアログ内のボタン。
  `usePrintJobs.handleBatchImages`) は印刷ではなく 1 人 1 枚 (× 月) の PNG を
  作る派生。バイトに LINE で送るとき、印刷を PDF にして別アプリで画像に
  変えていた手間を省くためのもの。決めごと:
  - 紙面の DOM はまとめて印刷と同じループ (`snapshotPrint.collectSnapshots`。
    `runSnapshotPrint` もこれを使う) と同じ `render` / `capture` で撮る。
    **popup は開かない** (元のタブのまま)
  - PNG 化は `utils/htmlImage.renderHtmlToPng` (外部ライブラリなし。SVG の
    foreignObject → `<img>` → canvas)。高さの計測は隠し iframe で行い、
    **アプリ本体の CSS (appShell.css の `.month-past` など画面専用の規則) を
    画像に持ち込まない**。紙面の見た目は `printStyles.monthPaperCss` を印刷
    (@media print の中) と画像 (`buildMonthImageStyles`、素のまま) で共有する
    — **片方だけに規則を足さないこと**。幅は `MONTH_IMAGE_WIDTH` (1120px、
    A4 横の紙面相当) 固定 × 2 倍。端末の画面幅に左右されない
  - 共有は端末の共有シート (`navigator.share`、iPad から LINE へ直接)。
    クリック直下でしか呼べないので、生成と共有を分け、生成済みの File を
    ダイアログ (`BatchImageResults`) のボタンから同期的に渡す。共有シートの
    無いブラウザは「保存」(ダウンロード) だけ。行ごとの共有 (個別トーク用) と
    まとめて共有 (グループ用) の両方を置く
  - 画像のメタ行は「◯日 作成」(`buildMonthHeaderHtml` の `stampLabel`)

  **月間予定の印刷・画像はメインメニュー・サイドバー・Cmd+K からも開く**
  (2026-10-15、サイドバー「🖼 月間予定の印刷・画像」= `action: "modal"` の
  `monthBatch`、閲覧者にも出す)。開くのは App の **`openMonthBatch` の 1 か所**:
  - まとめて印刷・画像は `setView(VIEWS.MONTH)` で月間を描き替えて撮るので、
    その間いまの画面は**アンマウントされ、終わると作り直し**になる。画面の中に
    覚えておくものが無い画面 (メインメニュー・ダッシュボード (表示日は
    sessionStorage)・講師の月間) だけその場で開き、**それ以外はメインメニューへ
    移ってから開く** (`selectView` = navigateGuarded を通すので、欠勤組み換えの
    下書きは確認が出る)。**`setBatchPrintOpen(true)` を新しい導線から直に
    呼ばないこと** — 欠勤組み換えの下書きや入力途中のフォームを、印刷のついでに
    黙って捨てる
  - 対象月の既定は、講師の月間から開いたときは表示中の月、それ以外は今月
    (`batchBaseMonth`。`monthOff` は月間を離れても残るので、そのまま使うと前に
    見ていた月が既定になる)
  - **MonthView は遅延読み込み (React.lazy)**。モジュールを `import()` 済みでも、
    lazy は最初の描画で Suspense の「読み込み中...」を出し、中身はその後の
    再描画で出る。月間を 1 度も描いていない状態から始めると flushSync だけでは
    紙面が無いまま撮る (全員分が空になる)。ループの前に `primeMonthView` で
    1 枚目を描き、`printWindow.waitForSelector(".month-print-root")` で紙面が
    出るまで待つ (待ちは yieldToBrowser。rAF は使わない)

**両者を統合する案 (E-2: 全部 window.print() 方式に寄せる) は
2026-05-05 に検討の上で却下。** 月次の印刷ヘッダ (タイトル・印刷日・
フィルタ状態・凡例) を `window.print()` で出すには各コンポーネントに
print-only DOM (`@media screen { display:none }` / `@media print { display:block }`)
を仕込む必要があり、コンポーネントが汚れる割に得るものが薄い。
popup 方式は popup ブロック対応が必要だが、`handlePrint` 内で
`toasts.error` 表示まで実装済みなので運用コストは小さい。

## Excel 出力の印刷デフォルト (講習時間割作成の講師別 Excel)

- 講師別 Excel は **B4 縦 + 先頭行 (タイトル/ヘッダ) のページ繰り返し**を
  pageSetup に埋め込み済み (`timetable-builder/utils/excelExport.ts` の
  `applyTeacherPrintDefaults`、P1)。各講師シートの先頭行は
  「講師名 — プロジェクト名 / 期間 / 出力日」のタイトル。

## Excel 出力の印刷デフォルト (通常時間割作成)

- 曜日グリッド (`regular-builder/excelExport.js`) は **曜日別シート =
  B4 横・1 ページ丸ごと収め (fitToPage 1×1)**、その後ろに**全曜日を
  まとめた「全曜日」シート = A3 横・3 曜日ずつ横に並べた 2 段組
  (月火水 / 木金土。帯の切れ目で手動改ページ)**。
- **紙面は「画面の曜日ビューをそのまま写す」のが要件** (2026-08-12 確定)。
  セクションバーの部色 + コマ数・学年色の見出し・「ラベル + 教室(小)」の
  クラス見出し・「科目(太) / 講師(青) / 教室・備考(小灰)」の 3 段セル
  (exceljs の richText)・合同コマのセル結合・学年境の太罫まで画面に
  合わせる。**画面と食い違う独自レイアウトを Excel 側に足さないこと。**
  - 合同コマの**行内の配置は `mergedColumns.computeRowCells` を画面
    (RegularGrid) と共有**している。片方だけ書き換えない
  - セクションの配色は `regular-builder/sectionTone.js` (画面と共有)
  - **既定の教室はセルに出さない** (クラス見出しに出ているため)。セルに
    出るのはセル上書きの教室と、列見出しを持たない合同セルだけ
  - 行の高さは中身から見積もる (`estimateRowHeight` /
    `estimateClassHeadHeight`)。**見出し列 (時限・クラス) も見積りに
    入れること** — wrapText + 固定行高は溢れた行を表示しないため、
    本文セルだけで高さを決めると長いラベルの行で時刻や教室が切れる
  - 行送りは `LINE_HEIGHT_RATIO = 1.7`。**Excel の行の高さはフォントで
    決まり**、日本語環境の既定 (游ゴシック) は 11pt → 18.75pt = 1.7 倍
    と広い。足りないと折り返した行が黙って消えるので、**広い側に倒す**
    のが正 (行間の詰まったフォントでは少し余るだけ)
- **Excel は fitToPage を有効にすると手動改ページを無視する**ため、
  「全曜日」シートだけは fitToPage を使わず `estimatePrintScale` で
  見積もった固定倍率を入れる。倍率は全曜日共通 (紙面の字の大きさが揃う)。
  **この 2 つを両立させようとして fitToPage に寄せる案は成立しない。**
- 「全曜日」だけ A3 なのは固定倍率方式だから (紙が大きいほど字が大きく
  刷れる)。曜日別は Excel が実測で収めるので B4 のままでよい。
  **2 つの紙を揃える提案はしないこと** (要件が違う)。

### 「全曜日」の詰め方 (2026-08-14 確定)

- **曜日を横に 3 つ並べた帯 × 2 段** (A3 横 2 枚)。並べ方は画面の
  **◫ 曜日を並べるビューと同じ** — 曜日ごとにセクションを縦に積み、
  セクションの開始行を曜日間でそろえる (`stackSectionStarts`)。並び順は
  曜日非依存のキー `regular-builder/sectionOrder.js` (画面と共有。
  中学部 → 高校部 / タブ定義順 / 本校 → 亀井町)。**曜日ごとの検出順で
  並べると月曜は亀井町が先・木曜は本校が先、のように行の対応がずれる。**
- **Excel の行の高さはシート全体で共有**。曜日を横に並べると 1 行に複数の
  曜日が乗るので、行高は `makeRowHeights` で**その行に載る全ブロックの
  最大**を採ってから流す。書くたびに `ws.getRow().height` を上書きすると、
  先に書いた曜日の折り返した行が黙って消える (wrapText は溢れを描かない)。
- 何曜日ずつ並べるかは `ALL_DAYS_PER_BAND`。**縛るのは幅**なので増やすほど
  倍率が下がる。実データでの実測 (A3 横):

  | 詰め方 | 枚数 | 倍率 | 科目 10pt の実寸 |
  | --- | --- | --- | --- |
  | 1 日 = 1 ページ (旧) | 6 | 69% | 6.9pt |
  | **3 日 × 2 段 (現行)** | **2** | **51%** | 5.1pt |
  | 2 日 × 3 段 | 3 | 58% | 5.8pt |

- **狭いセクションを同じ曜日の右の空きに逃がす「日内詰め」は採らない**
  (2026-08-14)。土曜 30 行 → 23 行と効くが、画面にない並べ方になり
  「紙面は画面をそのまま写す」から外れる。必要になったら画面 (◫ ビュー)
  ごと変える話として要件定義から。

## 紙面の可読性まわりの確定事項 (2026-08-11)

印刷を「見る道具」として使えるようにするための決定。**これらを崩す変更は
しないこと。**

- **科目カラーは「教科」単位**。`regular-builder/subjectColor.js` の
  `makeSubjectColorResolver(subjects)` が教科マスタ (`pickSubjectId` =
  完全一致 → 名前を含む → 別名を含む) で正規化してから
  `getSubjectColor` を引く。**素の `getSubjectColor(cell.subj)` を
  直に呼ばないこと** — 「理科A」と「理科B」が別色になる。
  画面 / ブラウザ印刷 / Excel の 3 経路すべてこの resolver を通す。
- **🖨 白黒 (`regb-mono`)** は紙面だけの切替 (画面の色は変えない)。
  下書きチェックはトナーを使わない白黒、配布は色付き、という運用。
- **紙面のセルは画面より 1px 大きい** (`printStyle.js`)。字を大きくすると
  折り返しが減って紙はむしろ減る (週表示 13 → 12 ページで実測)。
  コンパクト表示 (`regb-compact`) だけは据え置き。
- **この画面の升目は罫線ではなくセルの塗り分けで見せている**。Tailwind の
  preflight を読み込んでいない (親アプリへの波及を避けるため) ので
  `border-*` ユーティリティは幅だけ付いて `border-style` が無く、
  **何も描かれない**。罫線が要る場面 (白黒印刷など) は
  `border: 1px solid ...` と style まで書くこと。

## 配布用 Excel は「完成版レイアウト」(2026-07-16 確定)

- 講習時間割の「🎒 配布用」出力は例年の掲示紙面 (2025 年夏期の完成版 xls)
  を再現する専用ビルダー `timetable-builder/utils/distributionExport.ts`
  (詳細は ROADMAP §R1)。**旧 L5c の「注記なし学年グリッド」形式
  (buildScheduleWorkbook の clean オプション) は廃止済み — 再導入しない。**
- モデルに無い情報 (確認テストの出題範囲・イベント日の説明文・欄外のお知らせ) は
  空欄 / 結合済み空セルとして紙面に確保し、出力後に Excel 上で手書きする運用。
  これらのデータ管理機能を勝手に足さないこと (必要になったら要件定義から)。
  **教室番号だけは 2026-10-27 に要望でクラスの教室 (`ClassEntity.room`) を足した** —
  入れてあれば教室の行に出し、無ければ従来どおり空欄 (下の「講習のクラスと教室」)。
- **両面 (長辺綴じ) は xlsx に保存できない** — OOXML の pageSetup に duplex
  属性が無く、プリンタドライバ固有の DEVMODE バイナリ
  (`xl/printerSettings/*.bin`) にしか載らないため。exceljs 非対応かつ、
  埋め込んでも開く端末・プリンタが変わると効かない。両面はプリンタ側の
  既定設定で運用する。**DEVMODE バイナリを後付け注入する案は再提案しない。**

## 講習時間割作成の出勤可能調査 (2026-10-09 実装)

講習期間にバイト等へ配る「どの日のどの時間に出られるか」の調査票と回答
(⚙ 設定 →「🙋 出勤可能調査」、`timetable-builder/components/ConfigModal/AvailabilityPanel.tsx`)。

- **回答は `Teacher.availability` (日付ラベル → 時限ラベル → `ok`/`maybe`/`ng`)**。
  NG キー (`${date}-${period}`) の文字列連結にしない (ラベルの "-" で分解が曖昧に
  なる)。形の操作 (書き換え・ラベル追従・検証) は**無依存の
  `timetable-builder/utils/availabilityShape.ts`** — scheduleKey / dateLabelUnify
  から使うので、ここに scheduleKey 等の import を足さない (循環)
- **× は `autoNg.computeAutoNgByTeacher` で自動NG に合流させる** (由来は
  `AutoNgEntry.availability`)。自動作成・違反チェック・Excel の ⚠NG・修正提案は
  全部この関数を見るので、**画面ごとに調査の × を見に行かない**。手動NG
  (`ngSlots`) には書かない (NG の一括解除で回答が消えないように)。placeholder の
  「未定」は調査の対象外 (回答が付いていても NG にしない)
- ○ / △ は表示だけ (セルの講師プルダウンの「(○ 計2)」・目印)。**△ をソルバの
  重みに使うのは ROADMAP L3c (ソフト希望) の範囲** — 入れるなら充足可能性と
  区別すること
- 調査の対象マスは**どれかのタブがその日に使う時限** (`computeSurveyDays`)。
  調査票の Excel (`availabilitySurveyExport.ts`) と入力画面は
  `buildSurveyLayout` (週 × 曜日 × 時間帯のまとまり) を共有する。**紙と画面の
  並びを別々に書き起こさない** (戻ってきた紙と同じ位置を押せることが要件)
- 日付・時限の改名 / プールからの削除 / 日付ラベル統一 / 読込時の正規化に
  追従させてある。**日付・時限ラベルを参照する新しい cascade を足すときは
  `availability` も同じ箇所で追従させる** (ngSlots と並べて書く)
- **回答はその季節の日付に対するものなので持ち越さない**。テンプレート・
  「💾 現在の設定を初期値にする」は `availabilityShape.stripAvailability` で
  回答とメモを外して保存する。**プロジェクトをまるごと写す新しい経路を足す
  ときも外す**
- **「回答済み」は今の調査の対象マスに記号が 1 つでもあること**
  (`availability.answeredTeacherNames`)。前の季節の日付 (プールに残った日) の
  回答だけの講師は未回答 — 回答が何か残っているか (`hasAvailability`) で判定
  すると、未回答の人に「未記入を × に」が押せて全部 × になり、プルダウンにも
  「?」が並ぶ。`hasAvailability` は「回答を消す」を押せるかにだけ使う
- 回答の「未記入」は制約にしない (調査していない常勤と同じ = 入れる扱い)。
  ○ だけ書かれた紙は「未記入を × に」で人が明示的に埋める。**未回答・未記入を
  自動で × 扱いにする案は採らない** (調査票が戻っていないだけの人が全部 NG になる)

### 出勤可能まとめ (印刷・Excel、2026-12-01)

「👀 誰が入れるか」の 🖨 印刷 / 📊 Excel と、📊 Excel出力の「🙋 出勤可能まとめ」。表の中身は
**`utils/availabilitySummary` の 1 か所** (`buildProjectAvailabilitySummary`)。紙面 =
`ConfigModal/AvailabilitySummaryOutput` + `utils/availabilitySummaryPrintStyle`、Excel =
`utils/availabilitySummaryExport` (dynamic import)。

- ○△× は `Teacher.availability` をそのまま読む (印刷用のデータを作らない)。列は
  `computeSurveyDays` (画面・調査票と同じ)、時限の見出しは「1限 13:00〜」(`summaryPeriodHeading`)
- **入れたコマ**は全タブのセルから (`collectAssignedLessons`。タブの使う日・時限の外は数えない、
  同じタブの同じ日・時限・講師・科目 = 合同は 1 コマ、丸ごと合同は「3A・3B」)。× なのに入っている /
  未記入なのに入っている (**回答のある講師だけ**。未回答の講師は行に「未回答」) マスは赤の太枠
- 講師の絞り方は画面の「バイトのみ」「回答のない講師も表示」と同じ (`selectSummaryTeachers`)。
  ただし**回答のない講師でも時間割に入っていれば出す** (未回答なのに入れた人を黙って隠さない)。
  「バイトのみ」は初めから入っている (画面のチェックの初期値を true にした。バイト一覧が空なら絞らない)。
  ○ の人数は画面と同じ講師 (バイトのみの後の全員) で数える
- **出勤日数はバイト出勤表と同じ `partTimeAttendance.countDayAttendance`** (時刻は時限のラベル、
  空き時間はこの端末のバイト出勤表の値 `readAttendanceGapMinutes`、既定 60 分)。○の日数 = ○ が
  1 つでもある日、△の日数 = ○ は無く △ がある日
- 印刷は window.print 系統。設定のモーダルは no-print なので、紙面は **body 直下の portal**
  (`.avs-print-root`) に描き、印刷の間だけ body に `.avs-printing` を付けてアプリ全体を紙面から
  外す。afterprint で片付ける。紙は横 (`@page { size: landscape }`、紙の大きさは書かない)。
  1 枚の列数の目安 (`PRINT_MAX_COLUMNS` = 30) を超えたら週 (月〜土、`buildSurveyLayout` の週) の
  切れ目で改ページ (`paginateSummaryDays`)、最後のページに講師ごとの集計と備考。枠のある
  講習は「印刷する範囲」で枠を選べる (`summaryRangeOptions` / `surveyDaysForRange`。回答済みかは
  全期間の調査で決める)
- Excel は全期間 1 シート (範囲の選択は印刷だけ)。見出しの行 (1〜4) と講師名の列を固定、右端に
  集計、下に ○ / △ の人数と備考、× / 未記入なのに入っているマスは赤の太枠 + メモ

## 講習の日付は季節をまたいで扱う (2026-10-09)

講習時間割作成は夏期で使い始めたが、冬期 (12 月 → 1 月の年またぎ)・春期でも
使う。日付ラベル ("12/25(金)") は年を持たないので:

- **プールの並びは `dateGenerate.seasonStartMonth`** (月の円環で、使われていない
  月が最も長く続く区間の直後を季節の始まりにする)。「10〜12 月と 1〜3 月が混在
  したら 1〜3 月を翌年」のような**月の固定値で年またぎを判定しない** (前の冬の
  日付が残った春期で 4 月が 12 月より前に並んだ)
- **ラベル → 実日付は `courseDates` の 1 か所** (本体の `builderLessons` が
  再エクスポート)。出勤可能調査の調査票・他校舎の授業の取り込みと、本体の月間・
  授業時間の集計が同じ日付に置く。**講習の日付をまとめて置くときは
  `resolveDateLabelsYmd` (年を季節ごとに 1 回だけ決める)**。ラベルごとに
  `resolveDateLabelYmd` で決めると、講習の半年後の編集で曜日を信じる範囲の
  境目をまたぎ、1 つの講習が 2 つの年に割れる。曜日は過半数が合い、季節が
  基準日の 180 日前〜270 日後にかかる年なら優先 (それより古い曜日は前年の
  ラベルの残り、先の曜日は打ち間違いとみなして信じない)
- **日付プールには前の季節の日付が残る** (プールは自動では減らず、初期値・
  テンプレートもプールごと写す。季節の始め方の「写す」と「次の◯期講習用に作り直す」
  だけはプールを空にする = 下の「講習時間割作成は季節ごと」)。実日付に置く・外部の予定を拾う・期間を出すときは
  **`courseDates.usedDateLabels` (どれかのタブが使う日) で絞る**。プール全体を
  使うと、前の夏の予備校が翌年 7 月の予定として出る / 講師別 Excel の期間が
  「7/29〜1/7」になる
- 本体は春期・夏期・冬期の 3 つの project を全部読む (下の「講習時間割作成は季節
  ごと」)。同じ季節の project を翌年用に作り直すと、前の年のその季節の「講」は本体から
  消える (授業時間の集計は作り直す前に締める)

## 講習時間割作成は季節ごと (春期 / 夏期 / 冬期、2026-10-23)

講習は毎年 春期・夏期・冬期 の 3 回あるので、project を**季節ごとに 1 つずつ**持つ
(以前は 1 つだけで、夏期の project を冬期に作り替えていた)。季節の project は翌年の
同じ季節に作り直して使う。

- **季節の定義・保存先は `timetable-builder/utils/seasons.ts` の 1 か所** (import するのは
  依存なしの `tabPresence` だけ。本体のサイドバー定義からも import する)。LocalStorage は
  `builder.schedule_project.<季節>`、RTDB は `appData/builder/schedule_project_<季節>`
  (JSON 文字列、`database.rules.json` に列挙済み)。**3 季節を 1 つの JSON にまとめない**
  (編集のたびに 3 季節ぶん送ることになり、旧クライアントの stale-client 検出
  (version + tabs) も壊れる)
- builder は季節ごとに `ProjectProvider` を作り直す (`BuilderApp` の `SeasonWorkspace`、
  key = 季節)。`useHistoryStack({ storage, initialProject })` は**生存中は最初の保存先を
  使い続ける**。全リセットはその季節のキーだけ、別タブの競合警告も同じ季節だけ
  (`seasonStorage.presenceChannel`)
- **季節ごとの状態は `utils/builderSeasons.resolveSeasonProjects` の 1 か所**
  (ready / legacy / missing / loading)。本体の `hooks/useBuilderProjects` がクラウドと
  LocalStorage を読んで渡し、講習時間割作成の画面 (開く / 始め方 / 待つ) と講師の月間の
  「講」(`builderLessons.buildKoshuLessonsForSeasons`、全季節) が同じ決定を使う
  - **クラウドを読めるまでは loading** (未作成と決めない。先に決めると、クラウドにある
    季節を「まだありません」と出したり、古い端末のキャッシュを移したりする)
- **季節に分ける前の単一 project (旧 `builder.schedule_project` /
  `appData/builder/schedule_project`) は、日付から推定した季節へ移す**
  (`seasonProject.inferProjectSeason`: タブが使う日の月の多数決 → 名前の春/夏/冬 →
  最終編集日)。クラウドが使える端末ではクラウドの旧ノードが正 (読めるまで待つ)。
  移すのはその季節を開いたとき (`initialProject` で始めてすぐ保存 → 空のノードへ seed)。
  **旧ノードは消さない・書かない** (古い版を開いたままの端末が書くかもしれない)。
  この端末の旧キーは移した後に消す (同じ project を 2 つ持って保存領域を食わないように)。
  ほかの端末で移行が済んでいたら (旧ノードの project の季節のノードに値がある) 本体の
  購読がこの端末の旧キーを消す。**消すのは移した / クラウドの project より新しくない控えだけ**
  (`seasonProject.removeStaleLegacyCopies`、updatedAt で比べる)。新しい控えはクラウドに
  届かなかった編集 (オフライン・管理者でないときの編集) を含みうるので残す。
  **クラウドに季節が 1 つでもあれば、この端末の旧キーは自動では使わない** (旧ノードが
  後から空になったとき、古い控えを生き返らせない)。旧ノードが空 / 読めないときは、
  季節のノードを全部読めるまで決めない (読めた順で、季節のある端末で旧キーを legacy に
  してしまう)。使われなかった旧キー (その季節のもの) は始め方に「この端末に残っている
  時間割」として出し、人が選んだときだけ開く (`localFallback`)
- **季節を開くときは、どの状態でも先にこの端末の季節のキーを見る** (`SeasonWorkspace`)。
  本体の購読は他タブの書き込みを `storage` イベントで読み直すが、それより前に古い
  「legacy / missing」のまま開くと、別のタブで移した / 作った季節を上書きする。始め方を
  選んだ瞬間にも確かめる
- **オフラインで開いた季節は loading のまま自動では決めない**。10 秒読めなければ案内を出し、
  この端末に旧キー (その季節のもの) があれば人が選んだときだけそれで始める
  (`localFallback`)。黙って手元の控えを移すと、クラウドの新しい内容より古いものが季節の
  ノードに seed される。人が選んだ場合も、直した内容はつながったときに季節のノードを
  上書きする (後勝ち) ので、案内にそう書いてある
- **講習側の `UIProvider` も季節ごとに作り直す** (key = 季節、`SeasonWorkspace` を包む)。
  開いたままの確認ダイアログが季節を切り替えた後に前の季節の操作 (リセット・作り直し) を
  実行しないように。**切替バー (`SeasonBar`) は key の外に置く** — 作り直すと押した
  ボタンからフォーカスが外れる。切替バーは 3 つから 1 つを選ぶものなので `aria-current`
  (押して外すトグルではないので `aria-pressed` にしない)。始め方を出している間に別のタブ・
  ほかの端末で季節ができて開いたときは知らせる
- **まだ無い季節を開いても既定の project を勝手に作らない**。始め方
  (`components/SeasonStartPanel`) を出し、人が選んだときだけ作る: ほかの季節の講習 /
  テンプレートから設定を写す (`utils/seasonStart.buildFreshSeasonProject`) ・ JSON を開く ・
  初期値から (「◯期講習のデータをリセット」した後と同じ中身。日付も初期値のまま)
- **設定を写す / 翌年の同じ季節用に作り直す (⚙ 設定 ＞ 基本設定の「🔄 次の◯期講習用に
  作り直す」) は `buildFreshSeasonProject` の 1 か所**。残すのは講師・学年タブ (クラス・
  コマ数・使う時限)・科目と色・時限・全日程の合同・プリセット・生成の設定。日付の
  後始末は `projectReducer.removeDatesFromPool` (日付プールからの削除と同じ cascade) を
  通し、NG・出勤可能調査の回答・他学年セッション・スナップショットも外す。**日付
  ラベルを参照するデータを足したら、ここで消えるかを確かめる**。写す前に
  `SeasonCopyDialog` でプリセット (時刻を直す)・写さない講師を選ぶ。作り直すときだけ
  今の時間割を控え (`previousTimetable`) に残す (下の「作業の手間を減らす道具」)
- 開いたときの季節は**日付で決める** (`defaultKoshuSeason` = 次に来る講習: 1/10 まで冬期・
  4/10 まで春期・8/31 まで夏期・それ以降冬期)。選んだ季節は App が sessionStorage
  (`SS.koshuSeason`) に持つ (リロードでは保つ、新しいタブでは日付から)。使用頻度・履歴では
  決めない (A18)
- 導線: 講習時間割作成の上の季節の切替バー (`components/SeasonBar`)・サイドバーの子項目
  (`sections: KOSHU_SEASONS`)・メインメニュー (季節ごとの `koshuSeason` 項目)・Cmd+K
  (「冬期」などで引ける)。**季節を指定して開く導線は `selectView(VIEWS.BUILDER, () =>
  setKoshuSeason(...))` を通す**

## 講習時間割作成の作業の手間を減らす道具 (2026-10-27)

2026 冬期講習 (中123) を作った際の「手間だったところ」の改善。

- **他学年セッションの表での一括登録** (講師不在・NG の「📥 他学年セッションを表で
  一括登録」、`utils/sessionCsvImport` + `ConfigModal/SessionCsvImport`)。見出しは
  `講師,日付,開始,終了,メモ` (列の順は自由・英語の見出しも可・Excel からのタブ区切りも可)。
  講師は「・」で何人でも、日付は「12/25・26・28」「12/25〜12/28」「2026-12-25」。
  **日付はプールのラベルに月日で合わせる** (プールに無い日は登録せず知らせる = 日付の
  作成が先)。講師マスタに無い名前も登録せず知らせる。登録は `addExternalSessions`
  (内容が同じものは飛ばす) の 1 回。NG 日時 CSV (時限指定) とは別物
- **まとめて登録の「期間の中の日」** (講師不在・NG)。期間の日をチップで外せる。
  理科基礎のように期の一部の日だけ担当する人を、プリセットで期間を入れてから外す。
  **期間を変えたら外した日は戻す** (前の期間の除外が別の期間で黙って効かないように)
- **NG に当たっている割当の一覧** (`utils/ngViolations.computeNgViolationList`、
  `components/NgViolationList`)。全タブから、手動NG / 他学年セッション (メモと時刻) /
  出勤可能調査の × を理由つきで並べ、「→」でそのセルへ (別のタブなら切り替えて) 飛ぶ
  (`hooks/useJumpToCell` + `scrollToCell.scrollToCellWhenReady`)。⚠ の内訳と講師不在・NG
  の画面の先頭に出す。判定は `computeActiveAnalysis` と同じ (タブの使う日・時限の外は
  数えない、合同は 1 件)。**理由は行に書く** (tooltip だけにしない)
- **季節を写すときの確認** (`components/SeasonCopyDialog`)。始め方の「ほかの講習・
  テンプレートから写す」と「🔄 次の◯期講習用に作り直す」の両方で、名前・他学年
  セッションのプリセット (写すか・時刻を直す) ・本体で退職・非表示の講師 (既定で写さない)
  を選んでから作る。夏期の予備校の時刻 (10:25〜) のまま冬期に写して気付かない事故を防ぐ。
  中身は `buildFreshSeasonProject` の `presets` / `dropTeachers` (プリセットの対象講師
  からも外す)
- **前の講習の時間割を写す** (⚙ 設定 > 基本設定の「📋 前の講習の時間割を写す」、
  `utils/timetableCopy` + `components/TimetableCopyDialog`)
  - 写す元は**作り直す前の時間割の控え** (`project.previousTimetable` = `CarriedTimetable`。
    作り直すとき `carryTimetable: true` で残す。作り直した直後にもう一度作り直しても
    前の控えは消さない) か、💾 で保存した JSON。ほかの季節・テンプレートから写すときは
    控えを持ち越さない。**テンプレートには載せない** (`buildTemplatePayload`)
  - 控えの日付・時限・クラスは**添字** (`cells` の d / p / c)。日付は新しい季節で作り
    直すのでラベルで合わせない。**日付は「N 日目 → N 日目」**、時限は同じラベル → 短い
    名前 (「1限」) → N 番目、クラスは同じラベル → 前方一致 (教室番号の付け外し)。
    どれも人が付け替えられる。日数が違うときは写す元の日を外して詰める (下の
    「前の講習の時間割を写すときの日の対応」)
  - **入れない講師は講師を空にして科目だけ写す**。既定で外すのはバイト・退職・講師マスタに
    いない人。既定は空いているセルだけに写し、ロックしたセルには写さない
  - 書き込みは `schedule/importCells` の 1 アクション (Undo 1 回で戻る)
  - 控えの形の確認は**無依存の `utils/carriedTimetable`** (scheduleKey.migrateProject から
    使うので、scheduleKey を import する timetableCopy に置くと循環になる)
- **本体の行事予定 (講習) との食い違い** (`utils/courseEventCheck` +
  `components/CourseEventNotice`、時間割の上)。特別イベントの種別「📚 講習」と
  タブの使う日を比べ、タブが行事予定の期間の外の日を使う (2026 冬期の中３ の 1/7) /
  行事予定の期間なのにその学年のどのタブも使わない日 (日曜・塾の全体休講日は除く) を
  知らせる。学年はタブ名から読む (「中1・中2」「中123」)。**行事予定は本体のデータ
  なので講習側からは書き換えない**
- 本体から講習へ渡す読み取り専用のデータ (`contexts/hostDataContext`) に
  `retiredTeacherNames` (今年度の退職・非表示) と `specialEvents` を足した。始め方の
  画面 (`SeasonStartPanel`) も `HostDataContext` で包む (季節を写す確認が退職の講師を見る)

### 講習のクラスと教室 (2026-10-27)

- 教室は**クラス名と別に持つ** (`ClassEntity.room`、任意。⚙ 設定 > 基本設定の
  「🏫 クラスと教室」、`config/setClassRoom`)。クラス名は合同・担当不可/優先クラスが
  名前で指すので、年ごとの教室変更でクラス名を変えなくて済むように
- 同じ欄でクラス名も直せる。改名は `schedule/renameHeader` (コマ・合同・担当不可/
  優先クラスを引き継ぐ。教室も残る)。**クラスのテキスト欄 (カンマ区切り) で名前を
  変えると別のクラスになりコマが消える**ので、改名はこちらか右クリックで
- 表示の形は `utils/classRoom` (`classRoomOf` / `classLabelWithRoom` =「3S (401)」)。
  出る場所: 時間割の見出し・Excel (全体の見出し・講師別のクラス欄・科目別の明細・
  クラス別回数)・配布用の教室の行 (無ければ空欄)・本体の講師の月間の「講」のカード
  (`KoshuLesson.room`、合同は「401/403」、カードに「@401」)
- 読込で文字列でない・空白だけの教室は落とす (`migrateProject`)

## 講習の公開状態・枠・外部授業 (2026-10-27、実際に操作して出た問題の改善)

Claude in Chrome で講習時間割作成を操作して出た問題と、作成中の時間割が月間に出る
問題への対応。

### 本体の月間への反映 (作成中 / 仮確定 / 確定)

- **`Project.publishState` / `Frame.publishState`** (`'draft' | 'tentative' | 'final'`、
  決まりは無依存の `utils/publishState`)。ヘッダの `PublishControl` で切り替える
- **未設定は確定**として扱う (この項目ができる前の project を本体の月間・授業時間の集計から
  黙って消さない)。**新しく作る季節 (始め方・作り直し・初期値・リセット・JSON の始め方) は
  作成中から**。読み込んだ JSON に状態が無ければ今の状態を保つ。テンプレートには載せない
- 本体側の絞り込みは **`builderLessons.buildKoshuLessons` の 1 か所** (作成中のタブは
  KoshuLesson にしない、仮確定は `tentative: true` で月間のカードに「仮」・点線の枠・
  紙面の凡例)。他学年セッションは `frames.publishStateForSessionDate` (その日を使う枠の
  うち最も公開されたもの) で決める。授業時間の集計も同じ KoshuLesson を見るので、作成中は
  集計からも外れる。**画面ごとに状態を見に行かない**
- **月間への反映が変わる操作は `utils/publishChange` で確かめる** (2026-10-28 の校正)。状態を直接
  選ぶ (ヘッダ・枠の「月間の予定」) ときは、済んだ日のあるタブを作成中にするときだけ。タブを
  枠に入れる / 外す・枠を消す (状態を選んだ覚えが無いのに変わる操作) は、変わるタブを並べて
  必ず確かめる。**状態を変える導線を足すときもここを通す**
- 全部のタブを入れた最後の枠を消したら、枠の状態を project に移す (`frame/remove`)
- テンプレートを当てても状態は今のまま (`publishState.withCurrentPublishStates`。枠は同じ id・
  名前の今の枠の状態、今に無い枠は作成中)。季節を JSON から始めるときは JSON の状態によらず
  project・枠とも作成中

### 季節の中の枠 (`Frame`)

- 冬期講習・直前ポイント演習・弱点補強演習のように 1 つの季節の中の別の講習。
  `Project.frames` + `TabConfig.frameId`。決まりは `utils/frames`、形の確認は無依存の
  `utils/frameShape` (migrateProject から使う)
- **枠の時限は季節の時限プールの部分集合** (NG のキーがラベルなので、ラベルは季節で
  一意のまま)。枠に入ったタブは `activePeriodIds` を明示で持ち、枠の時限の中から選ぶ。
  日付プール・講師・NG・他学年セッションは季節で共通 (枠をまたいだ重なりを見逃さない)
- 公開状態は枠ごと。枠の状態が未設定なら project の状態。新しい枠は入るタブの中で
  最も公開されていない状態を引き継ぐ (作成中のタブを枠に入れた瞬間に月間へ出さない)
- **枠の時限を直しても、枠に入っていないタブの行は変えない** (`frame/setPeriods`)。「全時限」の
  枠なしのタブは今のプールの時限を明示してから足し、ほかの枠・枠なしのタブも使う時限は
  プールの並びを動かさない。時限が 1 つも重ならないタブを枠に入れたら、タブの時限を枠に
  足す (枠の時限に置き換えると、タブのコマが見えなくなる)
- 外部授業だけの日がどの枠か (`frames.frameIdForDate`) は、枠に入っていないタブもひとまとまり
  (null) として近さを比べる。同じ日を使う枠がいくつもあれば、いちばん出している枠
  (`publishStateForSessionDate` と同じ答えの名前を出す)
- 本体の月間の「講」と講師別 Excel には **枠の名前** (`displayNameForTabs`、`KoshuLesson.frameName`)。
  講師別 Excel は枠ごとにも出せる (`downloadTeacherExcel(project, {frameId})`)
- 枠を使わない project は従来どおり (`frames` を持たない)

### 外部授業だけの日・講座名

- **外部授業だけの日** = `DateEntity.externalOnly`。どのタブの時間割にも出さない
  (`activeDatesForTab` が外す) が、他学年セッションの登録・本体の月間・講師別 Excel の対象。
  **他学年セッションを出す日は `courseDates.sessionDateLabels`** (使う日 + 外部授業だけの日)、
  **授業の日は `usedDateLabels`** のまま (出勤可能調査 (`computeSurveyDays` も外す)・行事予定の
  確認・期間の表示)。タブが使い始めたら印は外れる。「未使用の日を一括削除」では消さない。
  まとめて登録の NG は外部授業だけの日に付けない (NG の表が出ないので見えない)
- **タブの使う日・時限を変える操作の後で、どのタブも使わなくなった日に他学年セッションが
  残っていれば印を付け直す** (`projectReducer` の `keepExternalSessionDates`、2026-10-28)。
  印が外れたままだと、その日の予定が月間・講師別 Excel から消え、一括削除で予定ごと消える
- 他学年セッションの **`course` (講座名)** はメモ (= プリセットの名前) と別に持つ。表示は
  `externalSessionShape.sessionDisplayLabel` (メモ + 講座名)、同じ内容の判定は
  `externalSessionContentKey` の 1 か所 (講座名も含む)。プリセットの改名の同期はメモだけを見る。
  メモに両方を入れていた古いセッションは `computeCourseSplit` で分ける (人が押したときだけ)

### 行事予定 (講習) とタブの結び付け

- `TabConfig.courseEventNames` (比べる行事予定の名前) と `Project.ignoredCourseEvents`
  (この講習の対象外)。名前の比べ方は無依存の **`utils/eventName.normalizeEventName`**
  (reducer から使うので、本体のモジュールを import する courseEventCheck に置かない)
- 結び付けたタブはその行事予定とだけ比べる。結び付けの無いタブは、どのタブにも結び付けて
  いない行事予定のうち、学年の合うものと比べる。対象外の行事予定はどのタブとも比べない
- **見つからない名前への結び付けは無かったことにして比べ、画面に出して外せるようにする**
  (`checkCourseEvents` の `staleLinks`)。名前の打ち間違い・ほかの季節から写した結び付けで、
  タブが黙って何とも比べられなくならないように。結び付けの表示は日・時限の無いタブも含めて
  設定から読む。タブを足すときは結び付けを写さない
- 「使っていない日」で比べる曜日は**タブごとに**決めて合わせる (`expectedWeekdays`)。週ごとの
  コースとみなすのは、期間が 1 週間以上・使う曜日 (日曜除く) が 3 つ以下・使う日が期間の日の
  半分以下のタブだけ (毎日の講習の入れ忘れを見逃さない)
- 名前の近いタブは提案するだけ (「名前から結び付ける」を押したときだけ結び付ける)

### 前の講習の時間割を写すときの日の対応

- 写す元の日を外せる (`timetableCopy` の `skippedDates`。外した日を飛ばして N 日目を詰める、
  `sequentialDateMapping`)。曜日の食い違いは印だけ (`weekdayMismatches`)
- 写した後に**クラスごとの科目のコマ数の過不足** (`subjectCountDiffsAfterCopy`) を結果の
  画面に出す。コマ数 0 (未設定) の科目は比べない (違反チェックの subjectOver と同じ)
- 対応の表で日を付け替えたら「外す日」もそろえる (写さない = 外した日)。手で付け替えた後に
  外す日を変えると詰め直すので、そのときは知らせる

### 高校・予備校の講習 (本体の `seniorKoshu`)

高校部 (高1・高2 / 高3) と予備校の講習の担当を**本体に 1 か所で**登録する (サイドバー
「🎓 高校・予備校の講習」(時間割)、`components/views/SeniorKoshuView.jsx` +
`utils/seniorKoshu.js`)。以前は講習時間割作成の他学年セッションに、中学の講師一覧に
いる先生の分だけ手で入れていたので、高校・予備校だけの先生の講習はどこにも出ず、
同じ内容を二度打っていた。

- 形は **期 (名前 + YYYY-MM-DD の並び) × 時限 (名前 + 時刻) × 担当 (講師 1 人・学年・
  講座名・担当しない日 `skipDates`・メモ)** (`LS.seniorKoshu`、appData、schema v28)。
  期・時限を別に持つのは、パンフレットの担当表の形で、日程・時刻を直したときに担当を
  全部直さずに済むように。**Slot にしない** (塾の通常授業ではないので第N回・表示期間・
  休講日には関与しない)
- 入れ方は「📋 表でまとめて登録」(TSV / CSV、列は `SENIOR_KOSHU_COLUMNS`。期・時限は名前で
  合わせ、無ければ「日付」「時刻」の列から作る。講師は「・」で 1 人 1 件) と、期・時限・
  担当の個別の欄。書き込みは管理者だけ。担当の削除は removeWithUndo、**期・時限の削除は
  担当ごと消える (cascade) ので確認ダイアログ**。消した後の「元に戻す」は、その間に期・時限を
  消していたら戻さない。新しい id は画面を開いてから見た最大の id より後 (YearCalendarView と同じ)
- 日付の並び (`parseDateListYmd`): 期間「〜」は日曜を除く。年は年度から補い、**年を書いて
  いない日付が前の日付より前なら次の年** (春期の「3/26〜4/3」)。外す日は期の日の年に
  そろえる (`alignDatesToTerm`)。読めなかった行では期・時限を作らない
- 表の見出しの当て方 (`specialEventImport.parseTsvTable`、ほかのまとめて登録と共有) は
  **完全に一致する名前が先、無ければ長い名前の前方一致** (「担当しない日」を「担当」= 講師に
  しない)。CSV は引用符の中のカンマで区切らない (`csvLineToTsv`)
- 本体の月間: `expandSeniorKoshu` (日付ごとに広げる) を MonthView の `seniorKoshuLessons` に
  渡し、「講」+ 学年 + 講座名のカード (`pushCards`)。押すとこの画面。サイドバーの講師一覧は
  `useTeacherGroups` の `extraTeachers` (先月以降の担当) で、時間割にもバイト一覧にも
  いない先生を「高校・予備校の講習」のグループに並べる
- **講習時間割作成への取り込み**は講師不在・NG の「🎓 本体の『高校・予備校の講習』を
  取り込む」(`ConfigModal/SeniorKoshuImport`、計画は `utils/seniorKoshuImport.planSeniorKoshuImport`、
  本体のデータは hostData の `seniorKoshuItems`)。押したときだけ。取り込んだ他学年セッションには
  **`source: 'seniorKoshu'` + `sourceKey`** (本体の予定のキー) を付け、前に取り込んだもので
  本体から無くなった・変わったものは消して入れ直す。手で入れた同じ講師・日・時刻のものは
  既定で置き換える。書き込みは `teacher/replaceExternalSessions` の 1 アクション (Undo 1 回)。
  対象はこの講習の日 (`sessionDateLabels`)。講習の前後 14 日以内でプールに無い日の予定には
  「外部授業だけの日として足す」を出す。本体の登録が無くなっても、取り込んだものが残って
  いれば欄を出す (消せるように)
- **二重に出さない**: 取り込んだセッションは `buildKoshuLessons` が月間に出さない。手で入れた
  他学年セッションも、本体の登録と同じ講師・日・時刻なら月間に出さない
  (App の `dropLessonsCoveredBySeniorKoshu`)。**同じ予定かは講師・日・開始時刻** (終わりは
  片方に無ければ比べない。手で入れた「12:25」と本体の「12:25-13:35」)。取り込んだものは
  プリセットの改名の同期・「メモと講座名に分ける」の対象外・一覧で講座名を直せない (本体が正)
- 打ち間違いの注意 (「時間割・講師管理に出てこない講師」) は、講習の登録から並べた名前
  (サイドバーの「高校・予備校の講習」のグループ) を知っている名前に数えない (App の
  `knownTeacherNames`)
- **未取り込みの知らせ** (2026-12-01、`components/SeniorKoshuSyncNotice`、時間割の上): 本体に
  講習を足した・直したのに取り込んでいないと「本体の高校・予備校の講習に未取り込み N 件」
  (本体から無くなったのに残っている他学年セッションも)。数え方は取り込みの画面と同じ
  `planSeniorKoshuImport` (toAdd = 新しく + 入れ直し、staleIds)。ボタンで設定の講師不在・NG を
  取り込み欄 (`SENIOR_KOSHU_IMPORT_ANCHOR`) までスクロールして開く (`ConfigModal` の
  `initialTab` / `focusSectionId`)。ここからは取り込まない (中身を見てから画面で取り込む)
- **時間割の重なり判定に本体の講習を直接読ませる案は採らなかった** (2026-12-01 検討)。講師別
  (1日) は本体の講習を直接合算するが、時間割の自動NG は取り込んだ他学年セッションだけを見る。
  直接読むと、手で入れた同じ予定との置き換え・プールに無い日 (外部授業だけの日として足す)・
  講習の講師に居ない名前、という取り込みの画面で人が決めていることを黙って決めることになり、
  取り込んだ後は二重に数える。自動作成の worker にも本体のデータを渡し直す必要がある。
  通常授業 (`regularBusy`) は毎回導出だが、こちらは「押したときだけ取り込む」で確定済みなので、
  未取り込みを知らせるだけにした
- 授業時間の集計にはまだ数えていない (要件が出たら `teachingMinutes` に種別を足す)

## 講習の組み方の手がかり (普段の担当・使い方・連続出勤日数、2026-10-31)

どれも時間割のデータと人の設定から決める (使用履歴は使わない、A18)。本体のデータは
hostData から読み取り専用 (`regularSlots` / `regularTimetables` /
`teacherCategoriesByYear`)。作業領域で 1 回だけ作る (`contexts/usualTeachersContext` の
Provider、読むのは `planningContextValue.usePlanning`)。自動作成は worker が hostData を
持たないので、`utils/planningHints.buildPlanningHints` で名前の集合まで解いて渡す。

- **普段の担当 (B1)**: 講習のクラスに通常授業の学年・クラス (`ClassEntity.regular =
  {grade, classes}`、classes 空 = その学年の全部) を結び付け (⚙ 基本設定の「🏫 クラスと
  教室」、「📚 普段のクラスを推定」は一度きりの入力補助)、本体の時間割から科目ごとの担当を
  引く (本体の `utils/usualTeachers`。講習の初日の「今の時間割」+ その日の担当 (担当の
  切り替えも)。合同 "S/AB"・"SS〜C"・隔週の相手と "英/数" の組の科目も)。使い道: 講師
  プルダウンの ★ と並び・「普段の担当と違うセル」の一覧 (`UsualTeacherCheck`、基本設定と
  前の講習の時間割を写した後)・写すときの「講師は普段の担当で入れ直す」(NG の人は飛ばし、
  いなければ講師を空に)・自動作成で最初に試す
- **使い方 (B3)**: `Teacher.usage` = 標準 / 控えめ / 使わない (講師マスタの「使い方」)。
  `Project.yobikoReserve` で「本体の所属が予備校部の講師は既定で控えめ」。講師ごとの設定が
  優先 (`resolveTeacherUsage`)。控えめはプルダウンの最後の「控えめ」のまとまり・自動作成で
  後回し (試す順を変えるだけ = ROADMAP L3c の範囲で、解けるかは変えない)。使わないは
  候補に出さない (入っているセルでは出す)。**NG とは別物**。「未定」は自動作成で最後に試す
- **連続出勤日数の上限 (B2)**: `Project.dayStreakRules` (対象 = 所属 / 講師名・タブ・
  時間帯・上限の日数、講師マスタの画面の「📅 連続出勤日数の上限」)。暦日で数える
  (`resolveDateLabelsYmd` で年ごと解く。日曜など授業の無い日をはさむと途切れる)。違反は
  ⚠ の内訳に (`computeStreakViolations`、→ で最初の日のセルへ)、自動作成ではハード制約

## 講習の方針のチェック (2026-12-03)

連続出勤日数の上限 (B2) と同じ決め方 (対象 = 所属 / バイト / 講師名・タブ・時間帯) で選ぶ
運用の方針 (`Project.policyRules`、形は無依存の `utils/policyRuleShape`、判定は
`utils/policyRules`、画面は講師マスタの「📏 方針のチェック」= `PolicyRulesEditor`)。

- 種類 (`POLICY_RULE_KINDS`):
  - **早い時限から** (earlyPeriods): 時間帯の中で 1 コマなら最初の時限、2 コマなら 1・2 番目。
    外れたら**警告** (予備校部の先生の中1・2 の夜)
  - **2コマ連続** (pairShift、バイト): **1 回の出勤**で 3 コマ以上なら**違反** (講師メモの
    「1日3コマ以上OK」は除く)、講習 1 コマだけの出勤なら**注意**
    - **本体の授業 (通常授業・代行・追加授業) も合わせて数える** (2026-12-17 決定)。
      通常授業 1 コマ + 講習 1 コマが続いている日はよい (注意を出さない)。講習 1 コマ + 通常授業
      2 コマは 3 コマ (違反)
    - 1 回の出勤の区切りは**バイト出勤表と同じ** (`policyRules.attendanceBlocks` =
      `partTimeAttendance.countDayAttendance` の決まり: 前の授業の終わりから次の授業の始まりまでが
      空き時間 (端末のバイト出勤表の値 `readAttendanceGapMinutes`、既定 60 分) **以上**あいたら別の
      出勤 = 給与は 2 回分。**ちょうど 1 時間あいた日も 2 回** (2026-12-17 確認))。講習だけの日も同じ (1限 16:30 と 2限 18:40 は別の出勤)。理由の文に
      「その日 2 回の出勤」と書く。**時限の並び (隣の時限か) では数えない**
    - 時刻の読めない時限があるときだけ従来どおり時限の並びで数える (本体の授業は並べない)
    - 自動作成も同じ数え方 (`pairShiftTooLongByTime`。本体の授業は `planning.regularBusy`、
      空き時間は `PolicyHint.gapMinutes`)。「1 コマだけ」は自動作成では見ない (従来どおり)
- 段階は 違反 / 警告 / 注意 (`PolicyFinding.level`)。**違反だけ ⚠ の件数に足す**。警告・注意は
  ⚠ の内訳の別の項目と「注意」の件数 (移動の注意と同じ扱い)
- **同じクラス・同じ日に同じ科目** (`computeSubjectDupItems`) は ⚠ の内訳の「⚠2回」の一覧
  (時刻順の時限を理由に書く)。セルの ⚠2回 と同じ判定の一覧版
- 一覧は `NgViolationItem` と同じ形なので `NgViolationList` + `useJumpToCell` の → で飛ぶ。
  作るのは作業領域で 1 回 (PlanningContext の `policyFindings` / `subjectDupItems`)
- 自動作成はルールごとに **後回し (既定) / 入れない / 見ない** (`solver`)。後回しは試す順を
  変えるだけ (控えめと同じ考え方で、解けるかは変えない)、入れないはハード制約。worker へは
  `buildPolicyHints` で名前・時限 id まで解いて渡す
- 移動 (本校 ⇄ 亀井町) の 30 分未満 = NG・60 分未満 = 注意は従来どおり `travel.ts` (方針の
  チェックには入れない)
- **早い時限からは講習のコマだけ** (2026-12-17 に通常授業を足すか検討して、足さないと決めた。
  時間帯の講習の時限の並びの話なので)

## 講習時間割作成を Claude が読むための手がかり (2026-12-03)

- セルの `<td>` に `data-date="1/14"` (曜日を外した日付)・`data-period="1"` (時限の数字)・
  `data-class` (クラス名)・`data-tab` (タブ id) (`utils/cellAttrs`)。紙面用のセル
  (`printOnly`) には付けない。講師の select の読み上げ名は「1/14(水) 1限 3SS の講師」のまま
- ツールバーの「📋 状況をテキストで」(`ProjectStatusDialog` + `utils/projectStatusText`):
  タブごとの空きコマ・NG・方針の違反・⚠2回・方針の警告 / 注意・移動の注意・△ のコマと、
  連続出勤日数の上限超を 1 つの文章に (`<pre id="koshu-status-text">`、コピーのボタン)。
  **判定は書き起こさず、⚠ の内訳と同じ一覧** (analysis.ngViolationList・PlanningContext) を読む。
  1 つの一覧は 40 件まで (残りは件数)
- スナップショットの名前の既定は「12/3 9:05 中3」(日付・時刻・タブ名)
- 出勤可能調査の回答の画面に「曜日 × 時限でまとめて付ける」(`utils/availabilityBulk`):
  曜日・時限を選んで ○ / △ / × を付け、ほかのマスは そのまま / 未記入だけ × / 全部 ×。
  **「未記入を自動で × にしない」の決まりは変えない** (人が押したときだけ)

## 講習と通常授業の講師の重なり (2026-11-13)

冬期講習の枠「直前ポイント演習」「弱点補強演習」(1/9〜3/6) のように、通常授業 (3学期の
時間割) が動いている期間の講習では、講師が通常授業を教えている時間に講習のコマを入れては
いけない。以前は重なりとして見ていたのが「同じ講習の中のコマ同士」と「他学年セッション →
自動NG」だけだった (2026 冬期講習で講師入りセル 387 のうち 64 が通常授業と重なり、⚠ は 1 件)。

- **保存しない・取り込みボタンにしない** (seniorKoshu / offsite とは違う)。通常授業は担当変更・
  振替・休講で動くので、本体のデータから毎回導出する: `timetable-builder/utils/regularBusy.
  buildRegularBusy` →「講師 → 講習の日付ラベル → その日に教える通常授業」(`RegularBusy`、
  素のオブジェクト)
- **「その日に実際に教える人」は本体の `utils/teachingMinutes.computeTeachingMinutes` に委ねる**
  (授業時間の集計と同じ関数。種別 own / sub だけ使う)。時間割の有効期間と対象学年・曜日・
  休講日 (例外も)・テスト期間・表示期間 / 終講日・不定期のコマ・隔週の A/B・担当の切り替え・
  コマ休講・特別時程の時刻・代行 (代行者は NG、休む人は外れる)・振替 (振替先の日・時刻)・
  合同で吸収された側、を本体と同じに読む。**講習側で曜日・時刻の突き合わせを書き起こさない**
- **NG への合流は `autoNg.computeAutoNgByTeacher` の 1 か所** (第 4 引数 `regularBusy`、由来は
  `AutoNgEntry.regular`、短い表示は「通常」)。自動作成・違反チェック・Excel の ⚠NG・修正提案・
  プルダウンの「(NG:通常)」は全部この関数を見るので、**画面ごとに通常授業を見に行かない**
- 作るのは作業領域で 1 回 (`hooks/useRegularBusy`、ProjectProvider が呼ぶ → `analysis.regularBusy`)。
  memo の鍵は使う日・講師名・年の基準日 (`regularBusyInputKey`) と本体のデータだけ
  (セルを変えるたびに作り直さない)。**project から自動NG を作り直す所 (全体 Excel・未充填の
  診断・セルの表の貼り付け確認・自動作成) には `analysis.regularBusy` を渡す** — 渡し忘れると
  そこだけ通常授業を見ない。新しく `computeAutoNgByTeacher` を呼ぶ所を足すときも同じ
- **自動作成の worker は hostData を持たない**。`planningHints.buildPlanningHints` の
  `regularBusy` に載せて渡す (worker から `utils/regularBusy` を import しない = 本体の
  モジュールを worker に持ち込まない。型と空の値は autoNg 側)。ほかの NG と同じハード制約
- **HostDataContext は ProjectProvider より外** (`SeasonWorkspace`)。ProjectProvider が本体の
  データを読むので、順を戻すと通常授業の NG が黙って 0 件になる
- **重なる / 端が接する (19:00 終了と 19:00 開始) 時限が NG** (`timeRange.timeRangesOverlapOrTouch`、
  2026-11-13 確定: 間が 0 分だと教室の移動が間に合わない)。**他学年セッションの自動NG は
  従来どおり端点接触を重なりにしない** (`timeRangesOverlap`)。2 つを揃えない
- NG にするのは通常授業とその代行だけ。**特訓シフト・他校舎の授業は入れない**
  (同日確定。他校舎の授業は「🏫 本体の他校舎の授業を取り込む」の経路)。対象はどれかのタブが
  使う日 (`usedDateLabels`)、講習の講師マスタに居ない名前と「未定」は入れない (名前は完全一致)
- **`RegularBusy` には NG にしない授業も載る** (2026-12-17): 追加授業 (`extra: true`) と時刻の
  読めない授業。どちらもプルダウンの「通常n」には数え、NG にはしない (`mergeRegularBusy` が
  飛ばす)。追加授業を NG にするかは未決 (11/13 の確定は「入れない」のまま)
- 見せ方は既存の自動NG と同じ (赤枠・⚠ の内訳と講師不在・NG の一覧に「通常授業 附中1 数学
  19:55-20:55」(代行なら「(代行)」、文は `autoNg.describeRegularBusy`)・NG の表は「自」)。
  講師不在・NG の画面を開いたとき、通常授業だけの日は展開しない (1〜3 月はほぼ全日になる)。
  NG の一括解除では消えない (導出なので)
- **本体でその日に出ない授業は NG にならない**。3学期の時間割・表示期間設定 (学年グループの
  開始日・終了日) を入れる前に講習を組むと 0 件のまま — 講習を組む前に本体の次の期を入れる
- 本体の月間には何も足さない (通常授業は既に出ている。`builderLessons` は触らない)
- **講師のプルダウンの「(その日0/6 通常2)」** (2026-12-17): その日にその講師の通常授業
  (代行・追加授業も) があれば「通常n」を足す (`autoNg.regularLessonCount`、数えるのは
  `RegularBusy` の不在以外の項目 = NG:通常 と同じデータ)。0 なら出さない。「他」(他学年
  セッション) とは別。**N/M・「超過」・日上限の違反には足さない** (1 日のコマ数の上限は講習の
  コマだけ)
- **1 日のコマ数を使うチェックに通常授業を含めるか** (2026-12-17 決定):
  - 含める: 方針の「2コマ連続」(バイト。1 回の出勤ごとに本体の授業も数える = 上の「講習の方針の
    チェック」) と、本校 ⇄ 亀井町の移動 (亀井町の教室の通常授業・代行 = 下の「移動時間」)
  - 含めない (講習のコマだけ): 1 日の上限 (その日N/M・超過・自動作成)・通算上限・連続出勤日数の
    上限・方針の「早い時限から」・連続コマ数の上限 (自動作成)・出勤可能まとめの入れた出勤日数・
    講師別のコマ数。通常授業はプルダウンの「通常n」で見える + 時間の重なりは NG:通常

## 講習の本校 ⇄ 亀井町の移動時間 (2026-11-25)

高1・高2 の講習 (本体の「高校・予備校の講習」の高校①〜③) は亀井町、中学の講習 (講習時間割作成の
タブ) と高3 の予備校コマ (予備校1〜4限) は本校。車で約 20 分かかるので、同じ講師・同じ日に場所の
違う授業があるとき、前の授業の終わりから次の授業の始まりまでの間で決める。

- **場所の決まりは無依存の `timetable-builder/utils/places.ts`** (場所の呼び方「本校」「亀井町」は
  通常時間割作成の校舎間の移動と同じ。`KOSHU_PLACES`・`BUILDER_TAB_PLACE` = 本校・名前からの既定
  `defaultPlaceForPeriodName`・移動時間の設定 `Project.travel` の形)。本体の `utils/seniorKoshu` と
  scheduleKey.migrateProject から使うので、ここに scheduleKey などの import を足さない (循環)
- 本体の時限は `SeniorKoshuPeriod.place` (任意)。無ければ名前から (高校①〜③ = 亀井町、予備校1〜4限 =
  本校、ほかは場所なし)。**既定と同じ場所は保存しない** (`upsertPeriod`)。`expandSeniorKoshu` の予定に
  `place` が入り、取り込み (`seniorKoshuImport`) が他学年セッションの `ExternalSession.place` に写す。
  同じ内容の判定 (`externalSessionContentKey`) は場所も見る (場所の無いものは従来と同じキー)。
  場所の欄の前に取り込んだもの (place なし) は `places.sessionPlace` がメモの最後の語 (時限の名前) から
  当て、取り込みの画面は「場所を入れる」(`placeOnlyIds`) として入れ直す。**手入力のセッションの場所は
  推し量らない**
- 判定は `utils/travel.ts` の 1 か所。間が移動時間 (既定 30 分) 未満 = **NG**、注意の分数 (既定 60 分) 未満 =
  **注意** (違反に数えない)。時間が重なるものは他学年の自動NG (sessions) のまま (移動に数えない)。端が
  接する (間 0 分) のは移動の NG。終了時刻の無いセッションは前のコマへの移動だけ。**同じ場所どうし・
  場所なし・移動時間の表に無い組は移動を見ない** (時間の重なりだけ)
- **NG への合流は `autoNg.computeAutoNgByTeacher` の 1 か所** (`AutoNgEntry.travel`、短い表示「移動」、
  理由 `travel.describeTravelHit`)。候補・違反の内訳・自動作成・Excel の ⚠NG・未充填の診断・セルの表は
  これを通る。**呼び出し側は第 5 引数に `places.resolveTravelSettings(project)` を渡す** (省略は既定の
  30 分。渡し忘れると、設定を変えたときにそこだけ 30 分のまま)
- **注意は `travel.computeTravelCautions`** (「移動30分」と「亀井町から戻り」)。「戻り」は本体の所属が予備校部
  (`planningHints.returnCautionTeachers`、連続出勤日数の上限の「予備校部」と同じ) の講師が、場所の違う授業の
  **あと**の本校のコマに入るとき (間の分数によらない)。現役部の先生には出さない。NG の時限には注意を
  付けない。画面は作業領域で 1 回だけ作る (`usualTeachersContext` → `planning.travelCautions` /
  `travelCautionList`)。⚠ の内訳は NG と別の「注意」の項目 (違反の件数に足さない。違反が無くても注意が
  あれば「🚗 注意 N件」)。セルの注意の帯は紙面に出さない
- 自動作成は「戻り」のコマでその講師を**後回し** (普段の担当でも。`planning.returnTeachers` → worker が
  `computeTravelCautions` で解く)。NG にはしない (ほかに入れる人がいなければ入れる)。30〜60 分の注意は
  順を変えない (「入れてよい」)
- 所属は本体の `builderTeacherCategories` (App)。**高校・予備校の講習だけの先生も名前に入れてある**
  (時間割にコマが無くても予備校部の既定が引けるように)
- **本体の通常授業 (とその代行) で教室が亀井町のものも同じに見る** (2026-12-17)。`RegularBusyItem.place`
  (`regularBusy` が教室の「亀」から入れる。本校は持たない) を `computeTravelHits` / `computeTravelCautions` の
  regularBusy で渡す (呼び出し側は `analysis.regularBusy` / `planning.regularBusy`)。間 30 分未満 = NG:移動、
  60 分未満 = 注意、予備校部は「戻り」、理由は「通常授業 高2桜井 数学 17:00〜18:10 (亀井町) のあと 20分」。
  時間が重なる / 接するものは通常授業の自動NG (「通常」) のまま (移動と二重にしない)。追加授業は
  NG:通常 と同じく対象外 (未決)。講師別 (1日) は前から全部の授業の間を見ている
- 範囲外 (2026-11-25): 「高校・予備校の講習」の画面の中の移動 (予備校4限 → 高校①)・他校舎の授業
  (村上高松) への移動。場所は `KOSHU_PLACES` に、移動時間は `TravelSettings.routes` に足せる形にしてある

## 講師別の 1 日タイムライン (2026-11-30)

1 日単位で「縦 = 講師、横 = 時間」の表を出し、誰がどの時間にどの授業に入っているかを
見る・刷る (閲覧・印刷専用。編集はしない)。入口は講習時間割作成のツールバーの表示の切替
「時間割 | 講師別（1日）」。表示部品は講習側にも本体側にも依存しない汎用部品で、後で
時間割管理・ダッシュボードからも呼べる。

- **コマの集め方は `utils/teacherDayLessons.collectDayLessons` の 1 か所**。実施判定は
  書かず、既存の集計に委ねて形 (`DayLesson`) だけそろえる: 通常授業・代行・振替・追加授業 =
  `computeTeachingMinutes` (授業時間の集計と同じ。明細に `grade / cls / subj / room` を足した)、
  講習のタブと手入力の他学年セッション = `buildKoshuLessons`、高校・予備校の講習 =
  `expandSeniorKoshu`。二重除けも月間と同じ `dropLessonsCoveredBySeniorKoshu`。
  **新しい呼び出し元もここを通す** (画面ごとに曜日・休講・代行を見に行かない)。
  特訓シフトと他校舎の授業は出していない (要件が出たら種別を足す)
- 場所: 講習のタブ = 本校、他学年セッション・高校・予備校の講習 = 登録の場所、通常授業・
  追加授業 = 教室が「亀」始まりなら亀井町 (`isKameiRoom`。ダッシュボードの分け方と同じ)
- **配置は `utils/teacherDayTimeline.buildTeacherDayTimeline`** (純関数)。教科は本体の教科
  マスタ (`pickSubjectId`) で 英語・数学・国語・理科・社会 に寄せ、ほかは「その他」(見出しは
  この 6 つで固定)。グループの中は 現役部 常勤 → 非常勤 (バイト以外) → バイト → 予備校部
  (サイドバーと同じ順)、同じ所属の中はよみ順 (`compareTeacherNames`)
  - 複数の教科を担当する講師は教科ごとに行を出し、その行の教科でないコマは薄く (dim)。
    薄くするのは**その講師の別の行に居場所があるコマだけ** (どの教科にも寄らない確認テスト
    などは薄くしない。そういうコマだけの講師が「その他」)
  - 全員表示 = コマの無い講師も担当教科のところに出す (講習の講師マスタの担当科目、マスタに
    居ない人は `chainSubstitution.resolveTeacherSubjectIds`)
  - 時刻の読めないコマは帯にせず行の右端に文字で出す (黙って落とさない)
- **移動・重なりの基準は既存の警告と同じ関数**: 場所の違う 2 コマの間 =
  `travel.travelLinkBetween` (`travelGapLevel` = 30 分未満 NG・60 分未満 注意。講習の自動NG・
  注意もこの関数を通る。**間の分数の決まりを別に書かない**)、「戻り」= 予備校部の講師が場所の
  違う授業のあとに講習のタブのコマへ、重なり = `timeRangesOverlap` (段を分ける)、講習のタブの
  コマと通常授業の間 0 分 = `timeRangesOverlapOrTouch` (自動NG の「通常」)。時間割の警告は
  「講習の時限 × 他学年セッション」だけだが、この表は**その日の全部のコマの間**に当てる
  (高校① → 通常授業 なども出る)。帯の間の文字に加えて、表の下の「注意」に文で並べる
- 講師の不在期間は行の「不在」の印 (**画面だけ**) と帯の斜線・注意書き。授業は動かさない
  (欠勤・代行は集計の側で反映済み)
- 表示部品は `components/teacherDay/` (`TeacherDayBoard` = 操作欄つき、`TeacherDayTimeline` =
  1 日ぶんの表、`teacherDayStyle` = CSS 文字列)。**Tailwind に依存しない** (講習側は preflight が
  無いので罫線は border-style まで書く)。位置は時間軸に対する % (幅を JS で測らない。年間
  カレンダーの学校別と同じ)。**講師名の列の幅は px / mm** (em にすると時間軸の行と講師の行で
  字の大きさが違うときに帯と目盛りがずれる)
  - 色だけに頼らない: 帯の文字は学年・クラス、学年の区分 (中3 / 中1・2 / 高校) は左の縁の形
    でも分け、亀井町「亀」・代行「代」・仮確定「仮」・作成中「作」・重なり「重」・間 0 分「接」
  - **本体の通常授業・追加授業は薄い灰色の帯** (`.tdl-bar--regular`、文字「通」「追」、
    2026-12-17)。講習のコマと見分けるため学年の色にしない
  - 入力は `lessonsForRange(start, end)` (日付 → コマ一覧) と並べ方の読み取り専用のデータ。
    見ている日・全員表示・紙の大きさ・改ページは sessionStorage (`storageKey`)。
    **現在時刻の線は入れない** (「いま授業中」の強調は却下済み)
- 講習時間割作成の側 (`timetable-builder/components/TeacherDayView`): **編集中の project を
  そのまま**読み、作成中のタブも出す (`buildKoshuLessons` の `includeDrafts`。本体の月間・集計は
  既定のまま出さない)。表示の切替 (`utils/viewMode`) は **project に持たせない** (sessionStorage。
  切り替えるたびに保存が走らないように。閲覧者も切り替えられる)。講師別の間はタブバーと
  グリッド用の操作 (強調・縮小・集計・印刷・まとめて・生成クリア・自動作成) を出さない。
  本体から教科マスタ・よみ・担当教科・バイト一覧・追加授業を hostData で渡す
- 印刷は PrintButton (window.print) 系統。**紙の向きは横、紙の大きさは @page に書かない**
  (年間カレンダーと同じ。「紙の大きさ A4 / B4・A3」の切替で段の高さを見積もり、用紙は印刷
  ダイアログで選ぶ)。時間割の `@page A3 portrait` (BUILDER_PRINT_STYLE) とは同時に出さない
  - **1 日 = 1 枚**: 段の高さと字は行数から mm で割り出す (`timelinePrintFit`)。見出し・凡例・
    時間軸・教科の見出し・注意書きの高さは `teacherDayStyle` の @media print と
    `teacherDayTimeline` の `PRINT` を**両方そろえて変える**。目安は A4 で約 32 行まで普通の字・
    約 39 行まで 1 枚、B4 で約 41 / 52 行 (実機の PDF で確かめた。見積もりは安全側)。収まらない・
    字が小さいときは画面に出す
  - 1 枚に収めるため、紙面ではアプリの見出し (`.app-topbar`)・本文の余白・講習の枠の余白を
    外す (この `<style>` は表を開いている間だけ文書にある)
  - 「教科ごとに改ページ」は紙面だけ (2 つ目の教科から見出しと時間軸を繰り返す `.tdl-rehead`)
  - 期間でまとめて印刷 = 印刷専用の欄に日ごとの紙面を並べてから window.print()
    (`hooks/useSheetBatchPrint`。講習の 🖨 まとめて (`useBatchPrint`) と同じ中身。popup を
    開かない)。既定はコマのある日だけ、上限 92 日

## 講習のクラスの丸ごと合同・セルの表 (2026-10-31)

- **丸ごと合同 (B4)**: `ClassEntity.mergedInto` = 同じタブの相手のクラス id (3A404 →
  3A403。⚙ 基本設定の「🏫 クラスと教室」の「丸ごと合同」)。科目単位の合同
  (`combinedGroups`) とは別物で、全科目・全日程。`scheduleKey.mergedClassesForTab` が
  従うクラスを外し、相手に `mergedWith` (保存しない) を付ける。**`effectiveConfigForTab`
  がこれを通す**ので、時間割の列・自動作成・分析・講師の計 (`tabUsage`)・Excel・配布用・
  本体の月間 (`builderLessons`) は 1 件 (名前は「3A403・3A404」、教室は「403/404」、
  `classRoom.classDisplayLabel` / `classLabelWithRoom`)。従うクラスのセルは消さずに
  `tab.schedule` に残る (`cleanSchedule` は `tab.config.classes` を見る) ので、外すと戻る。
  **クラスの名前・一覧を書き戻す画面は `tab.config.classes` を使う** (effective のクラスを
  書き戻すと従うクラスが消える。BasicSettings の `rawClasses`)。連鎖 (従うクラスに従う) は
  作らない (reducer と migrate で止める)。スナップショットはセルだけなので、合同の切替とは独立
- **セルの表 (B5)**: `utils/cellTsv` + `components/CellTsvDialog` (タブの「⋯ タブの操作」→
  「📋 セルを表で書き出す・貼り付ける」)。列は タブ / 日付 / 時限 / クラス / 科目 / 講師 /
  ロック。書き出しは使う日・時限の全部のセル (空も)。貼り付けは貼った行のセルだけ、科目と
  講師を両方空にした行は空に。ロックの列があればその通り (ロックしたセルも書き換える)、
  無ければロックしたセルは書き換えない。「確認」で行ごとの結果と、貼った後に**新しく増える**
  NG・講師の重なり・日上限を出す。適用は `schedule/importCells` の 1 アクション (Undo 1 回)。
  `importCells` の書き込みは `cellTsv.applyWritesToSchedule` の規則 (clear / locked /
  overrideLock。旗の無い従来の書き込みは従来どおり)。合同の伝播はしない (行で明示する)

## 講習時間割作成の罫線・ボタンの土台 (2026-10-09)

講習時間割作成は Tailwind の preflight を読み込んでいない (親アプリへの波及を
避けるため) ので、`border` 系ユーティリティは幅だけ付いて何も描かれず、ボタンは
ブラウザ既定の灰色の箱になっていた。`timetable-builder/tailwind.css` で
**`.koshu-builder` (BuilderApp のルート) 配下だけ**に土台 (罫線ユーティリティを
持つ要素とボタンに preflight 相当、`:where()` で詳細度 0) を当てている。

- **通常時間割作成は対象外** (同じ `.builder-root` だが、塗り分けで升目を見せる
  設計で確定。上の「紙面の可読性まわりの確定事項」)。`.builder-root` に広げない
- 講習時間割作成で**罫線のユーティリティを新しく使うときは、tailwind.css の
  一覧に足す** (無いと線が出ない)。罫線の土台はクラスで当たるので、罫線の
  クラスを付けた input / select にも効く。**ボタンの土台 (枠・背景・文字の
  リセット) は button だけ**で、input / select には当てない (枠のクラスを
  持たない入力欄の既定の枠が消えるため)
- ボタンの土台は文字の大きさも親から継ぐ (ブラウザ既定の 13.3px にしない)。
  **文字の大きさのクラスを持たないボタンは周りの文字の大きさになる**ので、
  並べて置くボタンには `text-sm` などを付ける (設定のタブが 16px になって
  1366 幅で溢れた)
- 同じ場所で **Tailwind の CSS 変数の既定値** (`--tw-ring-*` / `--tw-translate-*` /
  `--tw-brightness` など。ふつうは `@tailwind base` が出す) も講習側だけに当てて
  ある。無いと `ring-*` (選択中のセル・ドラッグ先・選択中のペン)・`hover:scale-*`・
  `hover:brightness-*` が何も描かれない。ul / ol も preflight と同じく黒丸・余白
  なしが土台 (黒丸が要る一覧は `list-disc` と `pl-*` を付ける。`list-disc` だけ
  では黒丸が枠の外に出る)
- 通知・確認ダイアログ (UIContext) は BuilderApp のルートの外に描くので、UIProvider
  の中で `.koshu-builder.builder-root` で包んである。**新しくルートの外に描くものを
  足すときも同じく包む**
- **講習・通常どちらの作成画面も、画面全体を覆うモーダル・メニューは z-[1000] 以上**
  (本体のサイドバーが position:fixed / z-index 999)。z-50 だとサイドバーの下に潜り、
  狭い画面でタイトル・先頭のタブが隠れる。確認ダイアログは 1010、通知は 1020。
  ボタンから開くポップアップ (absolute) は本体のメイン領域 (横スクロールの枠) で
  切れるので、**z-index では直らない**。開いたときに枠の内側へ寄せる
  (`SnapshotMenu` が実装例。800px 幅前後で左が切れていた)

## 講習時間割作成のスクロールは 1 本 (2026-12-05)

以前は本体の `.app-main` と表の枠 (`.builder-main-sheet`、`max-h-[70vh]` + overflow-auto)
の二重スクロールだった。**縦のスクロールは `.app-main` だけ**にして、表の枠の縦スクロールは
やめた。

- 学年タブの行 (`.koshu-sticky-tabs`) とツールバーのボタン群 (`.koshu-sticky-toolbar`) を
  sticky で上に固定。プロジェクト名・保存の行と進み具合 (⚠ の内訳を含む) は流れてよい
  (Toolbar は「進み具合の箱」と「固定するボタンの箱」の 2 つに分けてある。sticky は親の
  箱の中でしか効かないので、BuilderApp の地の枠の直下に置く)
- 固定バーの高さは画面幅で変わるので **`hooks/useStickyStack` が測って CSS 変数で渡す**
  (`--koshu-sticky-top` / `--koshu-toolbar-top` / `--koshu-head-top`。ResizeObserver +
  resize)。top は `.app-main` の padding-top を打ち消す負の値から積む。scroll-padding-top も
  固定バーぶんにする (Tab・→ でセルが裏に隠れない)。**top を決め打ちの数値にしない**
- **表の横スクロール (`.builder-sheet-scroll`) の中の thead は sticky にできない**
  (overflow-x: auto は overflow-y も auto にし、そこがスクロールの基準になる)。そこで
  `ScheduleTable` は**見出しの写し** (`.builder-sheet-head`、aria-hidden・no-print) を
  横スクロールの外に置き、`--koshu-head-top` に貼り付ける。列の幅は本物の th を測って
  合わせ、scrollLeft は横スクロールから写す。日付・時限の列の左固定は本物の表のまま
  - **写しを `.print-container` の中に入れない** (e2e の `.print-container thead` などが
    1 つに決まらなくなり、紙面にも出る)。本物の thead は紙面のために残し、`shadow-md` も
    そのまま (外すと紙面が変わる)
  - 横スクロール・見出しの固定は **`@media screen` だけ** (tailwind.css)。紙面で
    スクロール領域を作ると表が 1 ページで切れる。紙面のレイアウトは
    `builderPrintStyle` だけで決める
- 講師別 (1日) も同じ: `TeacherDayTimeline` の `stickyTop` を渡すと時間軸の写し
  (`.tdl-axis-sticky`) が貼り付く (講習側は `var(--koshu-head-top)`)。本体側から使うときは
  渡さなければ従来どおり
- 重なり順: タブの行 45 > ツールバー 44 > 見出しの写し 41 > 表の中の sticky な列 (10〜40)。
  サイドバー (999)・モーダル (1000〜) はその上

## 期切替 (前期/後期) の運用 (2026-08-01 確定、2026-08-02 更新)

- 時間割をゼロから設計する場合は専用タブ**「通常時間割作成」**
  (`src/regular-builder`、chord `g r`) を使う。曜日 × 時限 (時刻付き) ×
  クラスのグリッドで組み、講師・教室の重複をタブ横断で自動チェックし、
  「⤴ 本体へ反映」で Timetable + Slot に書き出す (新規作成 / 既存
  置き換え)。逆方向の**「⬇ 本体から取込」**で現行の時間割をプロジェクト
  化でき、取込オプション「中3 の 2学期変更を適用する」で 2026 2学期の
  たたき台を一発生成できる (平日前倒し + 土曜内申の午前枠)。複数
  プロジェクト (1学期 / 2学期など) をプルダウンで切替可能。下書きは
  `appData/genyakubu-regular-builder-project` に本体データと独立して
  保存・同期される。
  - **講習時間割作成 (builder) をそのまま流用する案は却下のまま**
    (日付ベースモデルで教室・隔週・並列コマを表現できず、単一
    プロジェクト前提のため)。通常時間割作成は操作感だけを踏襲した
    別サブシステム。
  - 反映は「作成フェーズ」の道具。運用開始後の日々の修正は本体側で行う。
- **期の切り替えは反映ダイアログの「期切替として反映する」で行う**
  (`regular-builder/reflect.js` の `buildSwitchPlan`)。本体の表示は
  **どの画面も時間割の `startDate`/`endDate` だけで決まる** (下の
  「表示する時間割は日付で決まる」節)。**前の期に終了日を入れないと
  切替日以降どちらも有効**になり、コマが二重に出る。期切替は
  「新: 開始日 = 切替日」「旧: 終了日 = 切替日の前日」を対で設定する
  - **期切替で前の期のコマは消さない** (終了日を入れるだけ)。旧期の代行・
    調整・回数補正・授業セットの紐付けを切らないため。過去の日付を開けば
    従来どおり見える
  - ダッシュボードは**その日の日付だけで判定する** (今日の「今の時間割」で
    二重に絞らない)。絞ると切替日より前の日のコマが消える (2026-08-16 修正)
  - 時間割の有効期間とは**別のフィルタ**である**表示期間設定**
    (`displayCutoff` の学年グループ / コース別終講日) が旧期で終わっていると、
    切り替えても新しい期のコマが画面に出ない。`buildSwitchPlan` が警告し、
    反映ダイアログの**チェックボックス「表示期間設定も新しい期に合わせる」**
    (`reflect.buildCutoffFollowUp`) で 1 手で直せる。**既定はオフ = 自動では
    触らない** (どこまで面倒を見るかは人が選ぶ)。同じ場所の「新しい期は
    オリエンなしにする」も同様にオプトイン。どちらも**新しい時間割だけの
    学年グループとして書く** (`timetableId` を渡す。前の期のコマが従う設定は
    変えない。下の「学年グループは時間割に結び付く」)
  - **既に切替日より前で終わっている時間割の終了日は伸ばさない**
    (`changesEndDate`)。夏期講習で止めてある期を期切替が黙って延長すると、
    休講中に旧期のコマが出る
  - **授業セット (ClassSet) は (学年, 曜日) 参照なので新しい期にもそのまま
    効く** (2026-08-18 に slot.id 参照から変更)。詳細は下の
    「授業セットと第N回の束ね」節。旧形式 (slotIds) のセットだけが期切替で
    切れるので、`buildSwitchPlan` はそれだけを警告する
- **部分反映 (学年・曜日を絞った反映)** は `regular-builder/reflectScope.js`。
  **下書きを絞るだけでは足りない** — 反映の突き合わせ (`matchReflection`) は
  「下書きに無い既存コマは削除」なので、**既存コマ側も同じ範囲で絞らないと
  範囲外のコマが丸ごと消える**。`applyReflection` / `diffReflection` は同じ
  述語 (`scopeMatcher`) を共有すること。**片方だけ直さない**
  (プレビューの削除件数と実際の削除件数がずれる)。
  - 範囲の判定は **slot / draft の `{day, grade}` だけ**を見る。下書きの
    セル参照 (tabId 等) に依存させないのは、本体のコマが下書きのタブを
    知らないため
  - 学年 × 曜日は **AND**。各軸の空 = その軸では絞らない
  - 学年で絞ったら `timetable.grades` もその学年に揃える (コマの無い学年を
    担当する時間割を作らない)

- 時刻だけ変わる軽微な期切替は時間割管理の**「時刻一括変換」**
  (`utils/timeBulkEdit` + `TimeBulkEditPanel`) でも組める。
- **「第N回」は期ごとにリセット** (通算しない仕様で確定)。カウント起点は
  `sessionCount.getSlotCountStartDate` = 学年グループ開始日と所属時間割
  startDate の遅い方。所属時間割の有効期間外の日はカウントしない。
- **開講日 1 限のオリエン扱いは学年グループの設定** (2026-08-18 確定)。
  `displayCutoff.groups[].orientationFirstDay` (真偽値) を時間割管理 →
  表示期間設定のチェックボックスで切り替える。判定は
  `sessionCount.isOrientationEnabledForSlot` に集約。
  - **対象は本科のコマだけ** (2026-11-19、`sessionCount.isOrientationTargetSlot`)。
    学年グループの学年そのもの (中1 / 中2 …) のコマで、学年をまたぐコマ (土曜
    プレップ「中1-3」)・附属 (学年「附中…」)・コマの編集で「オリエンの対象外」に
    したコマ (`Slot.noOrientation`、内申対策など) は外す (授業の前に簡単に済ませる
    ので回数から外さない)。開講日の「1 限」を決める顔ぶれ (pool) も本科のコマだけ
  - **未設定は年度の最初の期 (1学期) の中学部だけ有効** (2026-11-19 に変更。それまでは
    期を問わず中学部で有効だった。オリエンは 1学期だけの話なので)。最初の期かは
    `timetable.isFirstTermTimetable` (同じ年度に学年の重なる前の期が無い。年度は
    **3 月始まり**で見る = 3 月から始める新年度の期も最初の期)。開始日の無い時間割・
    時間割を渡さない呼び出しは最初の期とみなす (1 つだけの運用は従来どおり)
  - 2 学期以降のようにオリエンが入らない期はチェックを外す運用 (未設定なら既にオフ)。
    **期切替は自動では触らない**。反映ダイアログの「新しい期はオリエンなしに
    する」を**明示的に選んだときだけ** `buildCutoffFollowUp` が新しい時間割の
    学年グループに false を書き込む (前の期のグループは触らない)
  - 判定はコマの時間割に効く学年グループで引く
    (`sessionCount.isOrientationEnabledForSlot` / `getSlotGroupStartDate`)
  - オリエン日の基準は**学年グループ開始日**であって
    `getSlotCountStartDate` (時間割 startDate と遅い方) ではない。
    期切替で新しい時間割を足しても新期の初日がオリエンにならないように、
    **この基準を「カウント起点」に寄せ替えないこと**
- 時間割の複製では、旧形式 (slotIds) の授業セットだけを新スロット id に
  読み替えて引き継ぐ。units 形式は複製先のコマにもそのまま効くので複製しない
  (下の「授業セットと第N回の束ね」節)。
- **学年を選んで次の期へ続ける**のは時間割管理の「複製」(2026-10-31、
  `utils/timetableDuplicate.planTimetableDuplicate`)。写す学年のチップ (選んだ学年の
  コマだけ写し、対象学年もその学年に。共通学年「中1-3」「高1高2」もそのまま)、
  第N回 (既定は数え直し = 複製元の `sessionStartNumber` を写さない。「前の期の続き」は
  複製元の期の最後の授業の第N回 + 1 を `sessionStartNumber` に入れる。**複製した時点の
  見込み**で、前の期に後から休講を足しても追従しない)、担当の切り替えのあるコマの確定
  (切り替え後 / 元の担当)、表示期間設定の追従 (反映ダイアログと同じ
  `buildCutoffFollowUp`、既定オフ)。終講日は時間割に結び付くので外さなくてよい

## 表示する時間割は日付で決まる (2026-10-21、端末ごとの選択を廃止)

以前は週間・講師の一覧・週計などが**ヘッダの時間割セレクタ**
(`activeTimetableId`、端末ごとの localStorage) で絞っていた (週間は列に日付が
あるのに)。
期切替のあと閲覧用の端末だけ 1学期のまま (講師の月間の上の週計・サイドバーの
講師一覧・講師ごとのタグが前の期) という不具合になったので、**選択そのものを
やめた**。どの画面も時間割の開始日・終了日から決める:

- **日付を持つ画面はその日で見る** (`filterSlotsForDate` /
  `isSlotTimetableActiveOn`)。ダッシュボード・月間 (MonthView)・**週間
  (WeekView、列ごとの日付。期切替の週は曜日ごとに前後の期が並ぶ)**・
  タイムテーブルの**代行モード (代行日。`useSubstitutionMode` に全コマを渡し、
  曜日タブ・欠勤先生のパネルも代行日のコマから作る)**・
  iCal (コマごとに時間割の期間で UNTIL / DTSTART を決める。全コマを渡す)
- **日付を持たない画面は「今の時間割」= 今日** (`utils/timetable.filterSlotsCurrentOn`)。
  サイドバーの講師名の横のコマ数・講師の週計・全講師一覧・タイムテーブルの
  通常表示・出勤可能時間調査の Excel。App の `currentSlots`
  - **学年ごと**に、今日その学年に有効な時間割を全部 (学年を分けた並走も)。
    無い日 (期と期の間) は**次に始まる時間割、無ければ最後に終わった時間割**
    (前の期に早めの終了日を入れた夏休みに講師一覧が空にならないように)
  - 時間割が 1 つ以下なら絞らない (切り替わる相手が無い。以前のセレクタと同じ)
- **講師の名前を並べる一覧は「今の時間割 + これから始まる時間割」**
  (`filterSlotsCurrentOrUpcoming`、App の `rosterSlots`)。サイドバーの講師一覧・
  📋 まとめて印刷の講師・講師ごとのタグの導出。期切替は切替日より前に反映する
  ので、その間も次の期から入る講師の月間を開き、翌月の予定を刷れるように。
  **コマ数を数える用途 (週計・サイドバーのコマ数) には使わない** (切替前は
  2 つの期を足してしまう)。サイドバーのコマ数は以前は全時間割のコマを数えて
  いて、期切替の後は前の期の分まで足されていた
- ヘッダは**読むだけの表示** (`CurrentTimetableBadge`、押すと時間割管理)。
  同じ学年のコマが 2 つの時間割から出ている (= 前の期に終了日が無い) ときは
  ⚠ で知らせる (`describeCurrentTimetables` の `overlaps`)
- **時間割を選んで見るのはコースマスター管理の中だけ** (`TimetableScopePicker`。
  既定は今の時間割、前の期のコマを直す / 次の期を先に見るときに選ぶ。
  コマ一覧・隔週管理・時間割表に効き、「＋ 新規追加」の既定の時間割にもなる)。
  **選択を端末 (localStorage) やほかの画面に持ち越さない** — 持ち越すと同じ
  「前の期のまま止まる」が起きる。**ヘッダに時間割の切替を戻さないこと**
- 新しいコマの既定の時間割・反映ダイアログの期切替の既定の「前の時間割」は
  `defaultTimetableIdOn` (今の時間割のうち**コマの多いもの**。同数なら並び順。
  学年を分けた小さい時間割 (附属など) が並び順で先でも、期切替で終わらせる
  既定にならないように)。反映ダイアログの「表示中の時間割を
  切り替える」は廃止 (切り替える対象が無い)
- 古い端末に残った `genyakubu-active-timetable` は起動時に消す。バックアップにも
  書き出さない (旧バックアップの値は読み込みで無視)

## 担当の切り替え (学期の途中からの担当変更、2026-10-31)

コマの担当が学期の途中から変わる (10/27 から 高1 桜井・第一 数学 小見山 → 福江)
のを **`Slot.teacherChanges = [{from, teacher, partner?, memo?}]`** で表す。その日の
担当 = from がその日以前で一番新しい切り替えの teacher、無ければ `slot.teacher`
(切り替え前の担当)。期間限定の変更は戻す行 (from = 戻る日, teacher = 元の担当)。
コマ id が変わらないので代行・振替・回数補正・休講の例外はそのまま。

- **決まりは `utils/biweekly` の 1 か所** (`slotOnDate` / `slotsOnDate` /
  `teacherChangeOn` / `slotTeacherNamesEver` / `slotTeacherNamesBetween` /
  `normalizeTeacherChanges`)。`biweeklyActiveTeacher` と `isTeacherActiveOnDate` が
  先に切り替えを当てるので、`activeTeachersOnDate` を通る代行の元講師・講師の重なり・
  授業時間の集計・バイト出勤表・欠勤登録はそのまま切り替え後の担当になる
- **日付のある画面は入口で `slotsOnDate(slots, date)` を通す** (日別ダッシュボードの
  DashDayRow・タイムテーブルの表示日・代行モード (`useSubstitutionMode`)・欠勤登録 /
  代行登録 (`getAbsenceDaySlots`)・講師の月間 / 週間の各日・一覧の各レコードの日)。
  `slot.teacher` を日付のある処理で直に読まない
- 日によって担当が変わるかの前段は **`teacherVariesByDate`** (隔週 or 切り替え)。
  `isBiweekly(note) && !isTeacherActiveOnDate(...)` の形で書かない (切り替えだけの
  コマが日で絞られない)
- 日付の無い絞り込み (`isSlotForTeacher`)・名前を並べる一覧 (サイドバー・Cmd+K・
  代行候補・特訓シフトの候補・削除の件数) は**切り替えの前後の全員**。サイドバーの
  コマ数・全講師一覧 (`currentSlots`) は**今日の担当**
- **`slotOnDate` の結果 (その日のコマ) を保存に使わない** (切り替えが外れ、元の担当が
  書き換わる)。コマの編集は App の `editSlotRaw` が id で保存済みのコマを引き直す。
  振替で入るコマのカードは teacherChanges を外す (振替先の日でもう一度解かない)
- 第N回・隔週の週送り (biweeklyAnchors) は担当を見ないので変えない
- 登録はコースマスター管理の「👤 担当変更」タブ (`TeacherChangeTab` +
  `utils/teacherChangePlan`)。旧担当・開始日・新担当 (・◯日まで・メモ) → 対象のコマを
  時間割・学年・曜日・科目・学校で絞ってチェック → まとめて付ける (6 秒の「元に戻す」)。
  開始日以降の旧担当の代行・振替を知らせ、代行者が新担当と同じ代行はまとめて解除できる。
  一覧はコマの編集画面 (外すだけ) と講師の月間の「担当の変更:」の行 (新旧両方に出す)
  - **既定でチェックするのは期間に授業のある時間割のコマだけ** (2026-11-19、
    `teacherChangePlan.isSlotInChangePeriod`)。期間 = 開始日〜◯日まで (無ければ開始日の
    時点の期の終わり)、開始日が期と期の間なら次に始まる時間割
    (`timetable.currentTimetableIdsForGrade`)。前の期・次の期の同じコマは「この期間に
    授業の無いコマ N 件」に畳んで外しておく (開いて選べる)。時間割の選択の既定 (すべて) で
    関係ない期のコマにまで切り替えが付いていた
  - **担当が変わる授業日の一覧** (`listChangeLessonDates`。実施判定は日まるごと振替と同じ
    `collectDayRescheduleCandidates`、第N回つき。実施されない日は理由つき、時間割の期間外は
    並べない。期限なしはコマごとに最初の数回) と、**新担当の重なりの警告**
    (`findNewTeacherConflicts`: `buildDayOccupancy` + 講習の KoshuLesson。止めない)
- 通常時間割作成の取込は切り替え前の担当 (`slot.teacher`) を読み、置き換え反映は
  既定で切り替えを持ち越す (「下書きの担当で確定して消す」を選べる)
- iCal は日ごとの判定 (`isTaughtOn`) で担当でない日を EXDATE にする

## 対象学年に合わないコマ (2026-10-31)

時間割の対象学年 (`timetable.grades`、空 = 全学年) に無い学年のコマは、エラーも出ずに
どの画面にも出ない。`timetable.findSlotsOutsideTimetableGrades` /
`gradesOutsideTimetable` で、時間割管理の一覧・コマの編集画面・置き換え反映
(「対象学年に ◯◯ を加える」、既定オン) で知らせる。置き換え反映の名前の欄は空欄
(= 据え置き) から始める。

## コース別終講日は時間割に結び付く (2026-10-31)

`CohortCutoff.timetableId` が付いた終講日はその時間割のコマにだけ効く
(`cohorts.findCohortCutoff`。同じコースに両方あれば時間割の付いた方)。前の期の終講日を
残したまま次の期を作れる (期切替の追従でも消さない)。

- 時間割の付いていない旧データは、App が読み込みのたびに
  `cohorts.resolveCohortTimetables` で補う (終講日の時点で有効な時間割、無ければその日
  までに始まって最後に終わった時間割。決まらなければ従来どおり全部の時間割に効く)。
  **保存はしない**。コース別終講日の画面で保存したときに補った値ごと書かれる
- コース別終講日の画面は時間割を 1 つ選んで編集する。時間割の付いていない終講日を
  その画面で変えた / 消したときは、ほかの時間割には分けて残す
- 予定表から終講日を設定は、時間割ごとのコース (key = 時間割 + コース) で案を出す

## 授業セットと第N回の束ね (2026-08-18 確定)

「第N回」は**コマ単体ではなくコースごとに通算する**。どのコマを 1 本の
カウンタで数えるかの決め方は 3 段で、上から順に当たったものを使う
(`sessionCount.resolveSetSlotIds`)。

1. **授業セット (ClassSet)** — 人が明示的に登録した組
2. **コース (コホート、`utils/cohorts`)** — 未登録時の既定。
   高1・2 は学校の英数、高3 は科目別、**中学は学年の平日ぜんぶで 1 コース**
3. 自分ひとり (単体扱い)

**2 段目の「中学は平日ぜんぶで 1 コース」が効きすぎる学年がある。** 中3 のように
週内で **火木コース / 水金コース**へ分かれる学年は、セットを登録しないと
火曜と水曜が同じカウンタになり、水曜の第1回が第2回として出る
(2026-08-18 の症状)。**この既定を「曜日ごとに別コース」へ倒してはいけない** —
中1 火金・中2 月木のように週 2 日ぜんぶ同じ生徒が通う学年が多数派なので、
そちらが壊れる。分かれている学年だけセットで上書きするのが正。

- **授業セットは (学年, 曜日) の組 (`units`) で保存する**
  (`utils/classSets.js`)。コマ id を参照しないので**期切替でコマを作り直しても
  紐付けが切れない**。旧 `slotIds` 形式も読めるが、画面で「曜日ベースに変換」
  できる。**新しくセットを作る導線を足すときは必ず units 形式で書くこと**
- 期をまたいで同じ (学年, 曜日) のコマが並存しても二重には数えない。
  カウントはその日に有効な時間割のコマだけを見て、起点も所属時間割の
  開始日で決まる (旧期のコマはセットに入っていても新期の回数に寄与しない)
- **時間割の複製では units 形式のセットを複製しない** (複製先のコマにも
  そのまま効くので、複製すると二重定義になる)
- **旧 `slotIds` → units の変換は対象が広がりうる**。旧いセットが「その曜日の
  一部のクラスだけ」を指していると、曜日ベースにした時点で同じ学年・曜日の
  他クラスも同じセットに入る。画面で「N → M コマに増えます」を出し、増える
  ときだけ確認ダイアログを挟む (黙って数え方を変えない)
- 「🔀 コース分けの候補」は**曜日の間隔が 2 日または 3 日の組に分けきれるか**
  だけで作る (火水木金 → 火木 / 水金、月火木金 → 月木 / 火金)。**候補であって
  自動適用はしない** — 週 4 日ぜんぶ同じ生徒が通う学年もあり、どちらが実態かは
  人しか知らない。授業の中身や cls 名から推測する案は採らない
  (火木と水金で同じ cls 名 S/A/B を使うため区別できない)

### 数え方のオプション (2026-10-16)

予定表と回数が合わない 3 つの型を、人が明示的に選ぶオプションで直す
(どれも既定は従来どおり。保存形もキーを持たない)。判定は `utils/sessionCount`。

- **授業セットの「日数カウント」(`ClassSet.countByDay`)** — 同じ日の同じ
  教科・クラスのコマは 1 回と数える。土曜のプレップ・内申対策のように 1 日に
  同じ授業が 2 コマ続き、予定表 (☆14) は日数で数えているコース。**既定に
  しない** (1 日 2 コマを 2 回と数えるコースが無いとは言えない)。コース
  (コホート) の既定束ねにはオプションが無いので、セットを登録したときだけ効く。
  回数補正は set ならその日のコマ全部、skip のコマは外して残りで 1 回
- **コマの「この曜日のコマだけで回数を数える」(`Slot.separateWeekdayCount`)** —
  月 (本校) と土 (亀井町) のように会場違いで同じ内容のコマ。付けたコマは
  同じ曜日のコマとだけ通算し、**他の曜日のコマの通算からも外れる** (片側だけ
  外すと、土曜の回数に月曜が混ざったまま残る)。授業セットの units (学年 ×
  曜日) で分けないのは、高3 の他の講座の曜日またぎの通算まで切れるため
- **コマの「数え始め」(`Slot.sessionStartNumber`)** — その期の最初の回を第N回から
  (2 学期は⑨から)。バケットで最初に数えるコマの値を使う。回数補正の set でも
  同じことはできるが、期の初回の日付を探さずに済むように別に持つ

## 不定期のコマ (決まった日だけ実施、2026-10-16)

マークテストのように**毎週のコマとして時間割に載っているが、実施するのは
決まった日だけ**のコマ。実施しない日を 1 日ずつ休講日にしていた (2 学期だけで
10 日 + 終講日) のを置き換える。`Slot.irregular: true` + `Slot.onlyDates`
(`utils/slotDates.js`、コマの編集の「回数・実施日」でカレンダーから選ぶ)。

- **一覧に無い日は「その日のコマではない」= 画面に出さない** (休講とも出さない)。
  判定は `slotDates.isSlotScheduledOnDate` の 1 か所で、表示期間
  (`timetable.isSlotBeyondCutoff`) と回数計算 (`sessionCount.isSlotHeldOnDate`)
  の両方がここを通す。日付ベースの画面はどれも isSlotBeyondCutoff を見るので
  そのまま効く。**画面ごとに onlyDates を見に行かない**
- 実施日の一覧が空なら**どの日も実施しない** (毎週に戻らない)。モード
  (`irregular`) と一覧を分けて持つのはこのため (RTDB は空配列を消す)
- 実施日はそのコマの曜日だけ (保存時に曜日の違う日は外す。`normalizeSlotCountFields`)
- 理由の文言は `IRREGULAR_OFF_LABEL` (日まるごと振替の対象外・予定表チェック)
- 日まるごと振替は実施日でない日のコマを対象外にする (12/7 → 12/4 で実施の無い
  マークテストまで移っていた)

## いっしょに行うコマ (土曜の中学と高校のプレップ、2026-12-15)

土曜のプレップは中学 (中1-3「プレップ個別指導」、講師欄 香川·福江·川井) と高校
(高1高2「高予備プレップ」、講師欄は空) が同じ時間・同じ教室 (亀73)・同じ担当で、
データは別のコマ。中学の土曜コースが終講した 12/19 (高校だけの日) に、高校側に講師が
いないので 3 人の月間予定・まとめて印刷・バイト出勤表から消えていた。

- **`Slot.togetherSlotId` = 付いていく側 (高校) が担当を持つ側 (中学) の id を指す**
  (schema v33)。付いていく側の講師欄は空のまま、担当 (担当の切り替え・隔週も) は
  担当を持つ側だけで持つ。既存の「合同」(adjustments の combine、日付 × コマ) とは別物
  - 有効な結び付き = 相手が居て、同じ曜日で、相手自身はどこにも付いていかない
    (連鎖させない)。1 つの担当側に付いていく側がいくつあってもよい
- **決まりは `utils/togetherSlots` の 1 か所** (`applyTogetherOnDate` = 学校全体の画面、
  `applyTogetherForTeacher` + `withTogetherFollowers` = 講師の予定、`togetherStateOn` /
  `isSlotRunningOn`)。**画面ごとに togetherSlotId を見に行かない**
  - 実施するかは**それぞれのコマで**決める (`isSlotRunningOn`: 曜日・休講日・テスト期間・
    コマ休講 / 特別時程の部分休講・時間割の有効期間・表示期間 / コース別終講日 / 不定期の
    コマ)。振替・合同は見ない。第N回・表示期間の設定には関与しない
  - 両方実施 → 何も変えない (講師の予定は担当側の 1 行)。付いていく側だけ実施 → 付いて
    いく側のコマにその日の担当側の担当を入れたコピー (`togetherAlone: "follower"`)。担当側
    だけ実施 → 担当側に `togetherAlone: "lead"`
  - 片方だけの日は末尾に小さいタグ (`components/TogetherAloneTag`、学年の頭で「高のみ」
    「中のみ」「附中のみ」)。両方の日は付けない。講師の予定では同じ時間に 2 行並べない
    (担当を借りた日は担当側の行を外す)
  - 担当を入れたコピーは「その日のコマ」(slotOnDate と同じ)。**保存に使わない**。
    id は付いていく側のまま (代行・欠勤はそのコマに付く)
- 当ててある所: 授業時間の集計 (→ バイト出勤表・カード忘れ・出勤の表示。両方実施の日は
  付いていく側の講師欄が空なので二重に数えない)・講師の月間 (まとめて印刷・画像も)・
  週間・iCal (付いていく側だけの日を「(高のみ)」の予定として別に書く)・日別ダッシュボード・
  タイムテーブルの時間割モードと代行モード・欠勤組み換え・代行登録 (単一 / 1 日まとめて)・
  複数日の欠勤登録・日まるごと振替 (候補・塞がり)。**新しくその日のコマを並べる画面も
  どちらかの関数を通す**
- 講師の重なり (`teacherConflicts.findTeacherConflicts`)・特別時程の教室の重なり
  (`daySchedules.findNewConflicts`、循環を避けて id を直に比べる)・通常時間割作成の講師 /
  教室の重複と「(重複)」(`regular-builder/conflicts.isTogetherEntryPair`) は結び付けた組を
  外す。通常時間割作成はセルに相手の位置 (`cell.together = {grade, cls, subj}`) を持ち
  (本体から取り込むと付く、`sanitizeCell` が残す)、反映でこの時間割のコマの id に付け直す
  (`reflect.linkTogether`)
- コマの編集画面 (SlotForm) の「いっしょに行うコマ」で選ぶ・外す。候補は同じ時間割・
  同じ曜日のコマで、同じ時刻のものが先 (`togetherCandidates`)。付いていく側は講師欄が
  必須でなくなる (`validateTogether` が同じ曜日・同じ時間割・連鎖を止める)
- 時間割の複製 (`timetableDuplicate` と旧来の duplicate) は新しいコマ同士に付け替える
  (`remapTogetherSlotId`。相手を写さなければ外す)。コマを消したら付いていく側の結び付けを
  外す (`useSlotsCrud.del`、確認に件数)。相手の消えた結び付けは孤立データの掃除
  (`orphanCleanup.analyzeOrphanTogether`) とインポートの参照警告
  (`schema.collectReferentialWarnings`) に配線済み
- 範囲外 (要件が出たら): 担当側を振替・合同にした日を「担当側が実施しない日」として扱う
  こと。付いていく側のコマ自体を振り替えたときの振替先の担当 (講師欄が空のまま)

## 共通学年「高1-3」と、コマの学年を変えたときの引き継ぎ (2026-11-28)

土曜の Speaking/Listening (本澤・亀63) は高1〜高3 の全学年が対象なので、学年を
「高3」から共通学年「**高1-3**」にした (2026 2学期の slot 728。1学期の 502 / 222 は
触らない)。

- **共通学年の一覧と並びは `constants/schools.COMMON_GRADES`** (中1-3・附中・高1高2・
  高1-3。高1-3 は高1高2 の後ろ)。照合は表記で決まる (「中1-3」「高1-3」は
  `timetable.expandGradeRange` で広がり、「高1高2」は広がらない) ので、一覧は**選択肢と
  並びのためだけ**。新しい共通学年を足すときもここに足す (ダッシュボードの列の並びは
  `excelGrid.GRADE_ORDER` にも足す)
  - チップの選択肢 (休講・テスト期間・授業セット・特別イベント・特別時程) は従来どおり
    **時間割のコマにある**共通学年だけ (`gradeChoices` / `extraGradesFromSlots`)。自由入力の
    候補 (コマの編集・追加授業の datalist、時間割の対象学年のチップ) は、まだどのコマにも
    無くても出す (`gradeSuggestions`、`useSlotsCrud.suggestions`)
  - 「高校部一括」は 高1〜高3 だけ (高1高2 と同じく共通学年は入れない)
  - 学年グループは中1-3 と同じく最初に当たるグループ (高1・2) に従う。コースは
    `H|高1-3|<科目名>` (高1・2 の英数のまとめには入らない)。オリエンの対象外
- **予定表チェックの高校部の対応は、範囲の共通学年を予定表 (学年の組 = family) ごとに
  当てる** (`courseMapping.highGradeHit` / `suggestHighMapping`)。1 つのコマが 高1・高2 の
  予定表の「スピーキング・リスニング」列にも 高3 の予定表の同じ列にも当たる (どちらつかず
  にしない)。範囲でない学年 (「高1高2」を含む) は従来どおり全部の講座の中で 1 つ
- **コマの編集で学年だけを変えたら、学年をキーにしている設定を引き継ぐ**
  (`utils/slotGradeChange`、`useSlotsCrud.save` が呼ぶ。時間割・曜日・科目名も変えた編集は
  別のコースとみなして触らない):
  - コース別終講日: 変更前のコマに効いていた終講日を新しいコース (`H|高1-3|…`) へ。
    同じ時間割に前のコースのコマが残れば写し、残らなければ付け替える。変更後のコースに
    終講日があれば触らない。新しい学年でどのコースにも入らない (高1・2 の英数以外) ときは
    引き継がずに知らせる
  - 予定表チェックの講座の対応 (手で直したもの): 「旧学年|科目名」を選んでいる講座に
    「新学年|科目名」を入れる (前の期に旧学年のコマが残れば両方)。端末だけに残っている
    旧版の対応 (`LS.yoteihyoMapping`) は対象外
  - 書き込みは updater (保存値 = 時間割を補う前の値に当てる)。引き継いだことは通知に出す
  - **第N回は変えない** (コマの id で数えるので数え直しにはならない) が、学年グループ・
    学年を指定した休講やテスト期間の当たり方で回数がずれるときは、保存の前に前後の回数を
    並べて確かめる (`sessionNumberChanges`、今日の前後 8 週)。**回数補正を自動では入れない**
    (直すかは人が決める)
  - **学年をキーにしたデータを新しく足したら、ここで引き継ぐかを決める**

## 休講日の対象と例外 (2026-10-16)

- **休講日の解釈は `scheduleHelpers.holidayMatches` の 1 か所** (部門 scope ×
  対象学年 × 科目キーワード × 例外のコマ)。`isSlotCancelledByHoliday` と
  `dashboardHelpers.makeEventHelpers` の `isHolidayForSlot` / `isOffForGrade` が共有
- **対象学年は完全一致**。「附中」(確認テスト)・「中1-3」(土曜プレップ)・
  「高1高2」(高予備プレップ)・「高1-3」(土曜の Speaking/Listening) のような
  **共通学年は、それ自体を選んだときだけ止まる**。休講日・テスト期間の画面は時間割にある共通学年をチップに出す
  (`utils/gradeChoices`、点線のチップ)。**中1〜3 を選んだら中1-3 も止める、の
  ような自動の親子関係は入れない** — 中1-3 のプレップは期末特訓中も実施する
- 対象学年の「全解除」は全部外した状態 (全学年に戻さない)。何も選ばずに登録
  しようとしたら止める。「全学年」から 1 つ外すと共通学年は残る
- **例外 (この日は授業あり) = `Holiday.excludeSlotIds`** (`utils/holidayExceptions`)。
  「9/9 は高1・高2 休講、ただし高2 高松一 物理だけ授業あり」。休講日を学年で
  分けて個別にコマ休講を並べなくて済むように。休講日は日付ごとのレコードなので
  例外もその日だけ
  - **コマを描く経路は `isOffForGrade(date, grade, subj, slot.id)` /
    `isHolidayForSlot(…, slot.id)` とコマ id を渡す** (渡さないと例外のコマも
    休講に見える)。コマ id の無い呼び出し (学年単位の判定) は例外を見ない
  - 例外のある休講日は部門を丸ごと隠す「全日休講」「◯◯部休講」にしない
    (`isGranularHoliday`)。隠すと例外のコマごと消える
  - コマ id を参照するので孤立データ掃除・コマ削除の cascade・インポートの参照
    警告に配線済み (休講日は残して id だけ抜く。コマ id は使い回されるので、
    残すと後から作った別のコマが黙って例外になる)
- **欠勤組み換えからも例外を付けられる**: 休講日で灰色の「休講」カードは、クリック /
  右クリックで「この日はこのコマだけ授業あり（休講日の例外にする）」
  (`holidayExceptions.addHolidayException`)。**休講日は欠勤組み換えの下書きに
  入らない**のでその場で保存し、6 秒の「元に戻す」を出す (書き込みは updater、
  元に戻すのはさっき変えた休講日だけ)。例外のコマは通常のカードに「休講日の例外」の
  印 (読み上げ名にも)、メニューの「休講日どおり休講に戻す」(`removeHolidayException`)。
  **下書きのあるコマは戻させない** (灰色のカードになって下書きが見えないまま保存
  される)。その日のそのコマの保存済みの代行・調整は消さず、残る件数を知らせる。
  テスト期間でも止まっているコマは例外にしても授業にならない (知らせる)
- 休講日の対象クラスは学校名のチップに加えて**文字で指定できる** (科目名に含む
  文字。完全な科目名ならそのコマだけ) + 「その日のコマから選ぶ」。欄は部門を
  選んでいる間ずっと同じ高さで出す (学年を切り替えるたびに出入りして「更新」が
  上下した)
- 休講日は「📅 カレンダーで選ぶ」で飛び飛びの日をまとめて登録できる
  (`components/MultiDateCalendar`、不定期のコマの実施日と共有)

## 表示期間設定 / 終講日の扱い (2026-08-18 点検)

表示期間設定 (`displayCutoff.groups` = 学年グループの開始日・終了日) と
コース別終講日 (`displayCutoff.cohorts`) について、点検で確定した決まり。

- **学年グループの照合は必ず `timetable.findGroupForGrade`**。学年は自由
  入力なので「中1-3」(土曜プレップ) のような複合学年が実在し、完全一致で
  引くと表示は効くのに回数だけ出ない、という片肺になる
  (`sessionCount.getGradeStartDate` がこれで壊れていた)。**コマの判定には
  `timetable.findGroupForSlot`** (コマの時間割に効くグループの中で
  findGroupForGrade。下の「学年グループは時間割に結び付く」)
- **どのグループにも属さない学年は何のフィルタも効かない**
  (「附中」「高1高2」等の表記ゆれ)。`findUngroupedGrades` で検出して
  表示期間設定の画面に出す。**黙って素通しにしないこと**
- **全日判定は「開講前」と「終講後」を必ず出し分ける**
  (`timetable.getDayCutoffKind` → `constants/cutoffMessages`)。
  開始日前も期間外なので、一括で「未確定」と出すと 2 学期の開始日を先に
  入れた瞬間に夏休みが全部「未確定」になる
- 全日判定は **コマを持つ学年グループだけ**で行う
  (`getCutoffGroupLabelsWithSlots`)。ただし**どのグループにもコマが無い
  ときは絞り込みを無効化**する (grades を空にした「全学年」1 グループ運用が
  あるため)。判定材料を失って永久に false になるのを防ぐ
- **コマの一覧から日付を数える集計は、曜日と休講だけでは足りない。**
  時間割の有効期間 (`isTimetableActiveForDate`) と表示期間
  (`isSlotBeyondCutoff`) を必ず併せて見る (月次の「通常出勤日」がこれを
  見ておらず、終講後の曜日を数えていた)
- **日付を選んでその日のコマを並べる画面も同じ**。`slots.filter(s => s.day
  === 曜日)` だけで絞ると、期切替で残してある旧期のコマまで並び、同じクラスが
  2 重・3 重に出る (2026-08-20 の欠勤登録)。`filterSlotsForDate` +
  `isSlotBeyondCutoff` を通すこと (欠勤登録と授業管理の代行登録フォームは
  `absenceHelpers.getAbsenceDaySlots` に集約)。ただし**休講・テスト期間は
  ここで落とさない** — その日の状態を確かめる画面では「休講」カードとして
  出したままにする
- **日付付きのレコードを作るフォーム (代行登録など) も同じ絞り込みを通す**。
  旧期の同名コマを選べると、一覧には載るのにスケジュールのどこにも出ない
  レコードができる (2026-09-10 の中3C 社会)。レコード側の点検は
  `absenceHelpers.isSlotShownOnDate` (代行一覧の「⚠ この日は期間外」)
- **時間割管理の 3 枚は「全体像 → 学年グループ → コース」の順で読む**。
  期間の全体像 (`components/CutoffTimeline.jsx` + `utils/cutoffTimeline.js`) は
  **読む専用**で、編集は下の 2 枚のカードに集約する (設定を 2 か所から書ける
  ようにしない)。帯に出すのは「時間割の有効期間 / 表示期間 / コース終講日」と
  **その食い違い (斜線 = 時間割は有効なのにコマが出ない区間)** まで。
  半年〜1 年の物差しに数日の差 (終了日 vs 実際の最終授業日) を描いても
  バーの端に重なって読めないので、**日付は数字で出す**
- **「終了日」と「実際の最終授業日」は別物**。設定画面では
  `utils/lastSessionDate.findLastSessionOnOrBefore` で逆算して見せる。
  実施判定は `sessionCount.isSlotHeldOnDate` に委ね、**休講・テスト期間・
  特別時程・隔週・時間割の有効期間の解釈を回数計算と一本化する**
  (画面ごとに独自ルールを書き起こさない)
- **コース別終講日が未設定のコースには「予定上の最終授業日（案）」を薄く出す**
  (2026-10-16)。未設定のコースが従う終わり = 学年グループの終了日
  (`getSlotCutoffRange` と同じ) 以前で実際に授業がある最後の日を
  `findLastSessionOnOrBefore` (withSessionNo: false) で逆算する。**グループの終了日が
  無い・開始日 > 終了日なら推し量らない** (学年の見出しに「表示期間の終了日 未設定」/
  「学年グループなし」を出す。行ごとに断り書きを並べない)。案を出すだけでは何も
  書き換えず、「この日を終講日にする」を押したときだけ保存する (終講日を入れると、
  後で表示期間の終了日を延ばしてもそのコースはその日で止まるため、自動では入れない)。
  第N回は数えない (未設定のコースは数が多く、回数の走査まで足すと設定のたびに待たされる)

## 学年グループは時間割に結び付く (2026-11-19、P1-1)

表示期間設定の開始日を次の期 (2学期の 8/25) に合わせると、学年グループが期をまたいで
1 つだけだったので、前の期 (1学期) の日がまるごと「開講前」になり、過去の月の月間予定・
授業時間の集計・バイト出勤表を出し直せなかった。**学年グループは時間割 (期) に結び付けて
持つ** (`CutoffGroup.timetableId`。コース別終講日の `CohortCutoff.timetableId` と同じ考え方)。

- **決まりは `utils/timetable` の 1 か所**: `groupsForTimetable(groups, timetableId)` =
  その時間割に結び付いたグループが 1 つでもあればそれだけ、無ければ結び付いていない
  グループ (= 共通の設定)。コマには `findGroupForSlot(slot, groups)`。
  `getSlotCutoffRange` / `isSlotBeyondCutoff`・第N回の起点・オリエンはどれもここを通る。
  **コマの判定に学年だけの `findGroupForGrade(slot.grade, displayCutoff.groups)` を
  書かない** (前の期のコマに今の期の開始日が当たる)
- **旧データ (結び付きの無いグループだけ) は `resolveCutoffGroupTimetables`** で読み込みの
  たびに補う (App が `resolveCohortTimetables` の後に通す。**保存はしない**。画面で保存すると
  補った値ごと書かれる)。共通の開始日より前に終わっている時間割 (endDate < 開始日) に、
  **その時間割の期間 (開始日〜終了日) を表示期間とするグループ**を補う。当時の終了日・
  オリエンの設定は残っていないので、終わり側は時間割の終了日とコース別終講日、オリエンは
  未設定 (= 既定) で決まる。それ以外の時間割は共通のグループのまま
- 全日の判定 (`getDayCutoffKind`) は**同じ名前のグループの窓を期ごとにまとめて見る**
  (どれかの窓の中なら期間内、外ならこれから始まる窓があれば「開講前」、無ければ「終講後」)。
  前の期の窓が終わっていることで、期と期の間が「混在」にならないように。
  `getCutoffGroupLabelsWithSlots` / `summarizeCutoffGroups` のキーは `cutoffGroupKey`
  (共通 = 名前、結び付いたもの = 名前@時間割 id。結び付きが無ければ従来どおり名前)
- 表示期間設定の画面 (`DisplayCutoffEditor`) は**時間割を 1 つ選んで**編集する。結び付いた
  グループの無い時間割は共通の設定を表示し、**変えたらその時間割だけのグループとして保存**
  (ほかの時間割は変えない)。「共通の設定に戻す」はその時間割だけのグループを消す (前の期は
  読み込みで補い直されるので出さない)。時間割が 1 つだけの運用は従来どおり共通を直接編集
- 期切替・複製の「表示期間設定も新しい期に合わせる」「新しい期はオリエンなしにする」は
  **新しい時間割だけのグループとして書く** (`buildCutoffFollowUp` の `timetableId`。開始日は
  写したまま = 新しい期の初日をオリエンにしない従来の効き方)。共通のグループ・前の期の
  グループは書き換えない。**前の期の第N回・表示・集計を変えないため、共通のグループを
  その場で直す経路を新しく足さないこと**
- コース別終講日の画面も、選んだ時間割に効く学年グループで終了日の案・警告を出す
  (保存では全体の学年グループを書き戻す)。期間の全体像は同じ名前のグループを期ごとに
  1 行ずつ (時間割の名前を添える。どの時間割も従っていない共通のグループは出さない)
- 時間割を消したら、その時間割に結び付いた学年グループ・コース別終講日も外す
  (`dropTimetableFromCutoff`。時間割の id は最大 + 1 で使い回されるので、残すと後から
  作った時間割に黙って効く)
- 前の期 (1学期) に当時の終了日 (夏休みの前など) を入れ直すと、過去の月の予定・集計が
  合う (補った値のままだと時間割の終了日 8/24 まで毎週の授業として数える)

## サイドバーの導線 (2026-08-20 確定)

**機能はサイドバーに名前を出す。**「タブの中のボタン」だけにすると、機能が
あること自体に気付けない (日まるごと振替の指摘)。ただしサイドバーは
無制限には伸ばせないので、次のように使い分ける。

- **ビュー**は従来どおりサイドバーの項目 (+ `VIEW_CHORD_BY_VIEW` の
  chord)。項目の定義は **`constants/sidebarMenu.js` の `SIDEBAR_MENU`**
  (2026-10-15 に Sidebar.jsx から移した。メインメニューが名前・アイコン・
  権限をここから引く)
- **項目はカテゴリごとに開け閉めする** (2026-10-16。項目が 25 前後になり、
  画面の高さに収まらなかった)。各項目の `category` が属するカテゴリで、
  カテゴリの名前・アイコン・並びは **`constants/menuCategories.js`
  (メインメニューと共有)**。`category` の無い項目 (メインメニュー・
  ダッシュボード) だけ常に上に出す。親子 (`children`) はやめた — **新しい項目は
  どれかのカテゴリに入れる**
  - 既定で開いているのは「今日の対応」(`DEFAULT_OPEN_CATEGORIES`) と今いる画面の
    カテゴリ。人が開け閉めした状態は端末に覚える (`LS.sidebarOpenCategories`。
    明示的な操作の保存で、**使用頻度でどれを開くかを変えたりはしない** — A18)
  - 今いる画面のカテゴリは自動で開くが覚えはしない (覚えると、メインメニューから
    移るたびに開くカテゴリが増えて元の長さに戻る)
  - 閉じたカテゴリの見出しに項目の数と、未処理の代行の件数 (授業管理を含む
    カテゴリ) を出す
  - e2e でサイドバーの項目を押すときは先に `e2e/helpers.js` の
    `openSidebarCategory` でカテゴリを開く
- **ダイアログを開く操作**は `action: "modal"` の項目
  (💾 データ管理 / 📅 日まるごと振替 / 🎯 テスト対策の振替・追加 /
  🖼 月間予定の印刷・画像)。書き込み専用の操作には
  `adminOnly: true` を付け、閲覧者には出さない (月間予定の印刷・画像は閲覧者にも出す)
- **1 画面に複数のマネージャが縦に並ぶ画面**は、その画面を開いている間だけ
  子項目にセクション名を出す (`sections`)。クリックでアンカーまでスクロール。
  常時展開しないのは、サイドバーが長くなって元のビュー一覧が読めなくなるため

- **タブで切り替わる画面**も同じ扱い。開いている間だけタブ名を子項目に出し、
  クリックでそのタブへ切り替える (`Sidebar` の `SectionLinks` を共有)

いま `sections` を持つのは 6 画面。**どれも画面名から辿れない機能が
あるのが理由**なので、中身を増やしたら定義側の配列に足すこと:

- **「休講・テスト期間・イベント」** (休講 / テスト期間 / 特別イベント /
  **追加授業** / **特別時程** の 5 つ) = 縦に並ぶマネージャへスクロール。
  定義は `constants/eventKinds.js` の `EVENT_SECTIONS` (アンカー id は
  `eventSectionAnchorId`、App 側の `<div id=…>` と共有)
- **「コースマスター管理」** (コマ一覧 / **隔週管理** / 時間割表) = タブ切替。
  定義は `constants/masterTabs.js` の `MASTER_TABS` で、**MasterView の
  TabSwitcher もこの配列から作る** (ラベルを両方に書き起こさない)。
  タブは App が持つ (`masterTab`) ので、サイドバーは現在地を強調でき、
  Cmd+K からも「隔週管理」で直接開ける
- **「講師管理」** (旧「バイト管理」。バイト一覧 / **講師の所属** / 担当教科・よみ /
  教科マスター) = タブ切替。定義は `constants/staffTabs.js` の `STAFF_TABS`
  (画面のタブ・サイドバー・メインメニューの `staffTab`・Cmd+K が共有)。タブは
  App が持つ (`staffTab`)
- **「時間割管理」** (時間割一覧 / 時刻一括変換 (管理者のみ) / 期間の全体像 /
  表示期間設定 / **コース別終講日** / **授業セット**) = 縦に並ぶカードへスクロール
  (2026-10-16。カードが 6 枚並んで長く、コース別終講日が下の方 + 折りたたみの裏で
  見つけにくかった)。定義は `constants/timetableSections.js` の `TIMETABLE_SECTIONS`
  (アンカー id は `timetableSectionAnchorId`。画面先頭の目次・サイドバー・
  メインメニュー・Cmd+K が共有)。スクロールは EVENT_SECTIONS と違い**画面の側**で
  行う (App は `sectionRequest` ({key, token}) を渡すだけ。画面が受け取って
  `onConsumeSectionRequest` で消す。HandoverView の focusRequest と同じ)。
  **コース別終講日へ飛んだときは折りたたみ (「他 N コースを表示」) を全部開く**
  (`CohortCutoffEditor` の `expandRequest`)。`adminOnly` のセクション (時刻一括変換) は
  閲覧者の画面に描かれないので、目次・サイドバー・Cmd+K にも出さない。カードを
  足したら配列と画面のアンカーの両方に足す
- **「授業時間の集計」** (授業時間 / **バイト出勤表**) = タブ切替 (2026-10-23)。定義は
  `constants/minutesTabs.js` の `MINUTES_TABS` (画面のタブ・サイドバー・メインメニューの
  `minutesTab`・Cmd+K が共有)。タブは App が持つ (`minutesTab`)
- **「講習時間割作成」** (🌸 春期講習 / 🌻 夏期講習 / ⛄ 冬期講習) = 季節の切替
  (2026-10-23)。定義は `timetable-builder/utils/seasons.ts` の `KOSHU_SEASONS`
  (画面の上の切替バー・メインメニューの `koshuSeason` 項目・Cmd+K が共有)。季節は
  App が持つ (`koshuSeason`、sessionStorage)。開いた画面の子項目がメニュー欄の下に
  隠れないよう、Sidebar は開いている項目を子項目ごと見える位置へスクロールする
  (`data-sidebar-current`)

## メインメニュー (2026-10-15 実装、起動時の画面)

機能をカテゴリごとに並べ、ボタンでその場所へ飛ぶ画面 (`VIEWS.MENU`、サイドバーの
先頭「🏠 メインメニュー」、chord `g g`、`components/views/MainMenuView.jsx`)。
**新しいタブで開いたときの最初の画面はメインメニュー** (App の `START_VIEW`。
データの初期化の後も。インポートは画面を変えない)。リロードは従来どおり
sessionStorage の直前の画面。画面を移ると本文のスクロールは先頭へ戻す
(App の `mainScrollRef`。ダッシュボードの下のメニューから移ると、次の画面が
途中の位置で開いていた)
ダッシュボードの下にも同じメニューの小さい版を出す (`MainMenuPanel` の
`variant="compact"`)。

- **中身は `constants/mainMenu.js` の `MAIN_MENU` の 1 か所**。カテゴリは
  今日の対応 / 振替・追加授業 / 予定・休み / 講師・スタッフ / 時間割 / 記録・データ
  (名前・アイコン・並びは `constants/menuCategories.js`。サイドバーのカテゴリと共有)。
  **名前・アイコン・権限 (adminOnly / adminData)・ダイアログの種類は
  サイドバー (`SIDEBAR_MENU`) から引く** (`navItem`)。画面の中のセクションは
  `EVENT_SECTIONS` / `TIMETABLE_SECTIONS`、タブは `MASTER_TABS` / `SUBS_TABS` (`constants/subsTabs.js`。
  Cmd+K と共有)。名前を書き起こさない
- **サイドバーに機能を足したらメインメニューのどのカテゴリかに足す**。
  `mainMenu.test.js` が、サイドバーの項目 (ビュー / ダイアログ)・
  `EVENT_SECTIONS`・`MASTER_TABS` がすべてメニューにあるかを突き合わせて止める
  (時間割管理の表示期間設定・コース別終講日・授業セットもメニューにあるかを見る)
- 押したときの移動は App の `navigateMenuItem` (kind: view / modal / section /
  timetableSection / masterTab / subsTab / staffTab / koshuSeason)。サイドバー・Cmd+K と同じ経路 (`selectView` +
  初期状態の要求) を通す。ダイアログを足したらここにも足す
- **並びは固定**。使用頻度・履歴で並べ替えない・「よく使う」欄を作らない (A18)
- ビューへ移る項目には g chord (`g a` など) を添える (`mainMenu.menuItemChord` →
  `MainMenuPanel` の `MenuChordHint`。サイドバーの ChordHint と同じ `VIEW_CHORD_BY_VIEW`)。
  画面の中のセクション・タブ・ダイアログには出さない (g では親の画面になる)。
  読み上げ名には入れず (aria-hidden)、タッチ端末では消す (appShell.css の
  `.main-menu-chord`)。小さい版は title に入れる
- 閲覧者には管理者専用の項目を出さない (`visibleMainMenu`)
- **ダッシュボードの下のメニューは紙面に載せない** (`no-print`。PrintButton の
  window.print と 🖨 の popup のどちらでも消える。e2e の印刷テストが見ている)。
  メインメニュー画面には 🖨 印刷を出さない
- メインメニュー画面の先頭はダッシュボードへの大きな入口と、今日以降の未処理の
  代行 (サイドバーの赤バッジと同じ `summarizeOpenSubs`)。「去年のこの時期」
  (引継ぎメモ) もダッシュボードと同じく上に出す。講師ごとの予定 (月間・週間) は
  サイドバーの講師名から (メニューには並べない)
- e2e でサイドバーのボタンを名前で押すときは `.sidebar` で絞る (メニューにも同じ
  名前のボタンがある)。ダッシュボードから始めるテストは sessionStorage の view を
  `dash` にしてから開く (`print.spec.js` の `gotoDashboard`)
- サイドバーのメニュー部分は高さの 6 割まで (`.sidebar-menu`、中でスクロール)。
  管理者は項目が 20 行を超え、背の低くない画面でも下のログイン欄に重なっていた。
  統合スクロールの画面 (幅 768 以下 / 高さ 860 以下) では外す。2026-10-16 から
  カテゴリごとに開け閉めする (上の「サイドバーの導線」)

## 日まるごと振替 (2026-08-19 実装)

「12/7 (月) の授業を 12/4 (金) にまとめて移す」操作
(`utils/dayReschedule.js` + `components/DayRescheduleDialog.jsx`、
授業管理 → 時間割調整一覧の 📅 ボタン / Cmd+K)。決めごと:

- **モデルは足さない**。作るのは既存の別日振替 (`adjustments` の
  `reschedule`) をコマの数だけ並べたものなので、表示・印刷・一覧・個別解除は
  既存の振替の経路に乗る。**日単位の新レコードを導入しないこと**
- **対象は「振替元日に実施されるコマ」だけ**。判定は
  `sessionCount.isSlotHeldOnDate` + `timetable.isSlotBeyondCutoff` に委ねる
  (休講・テスト期間・時間割の有効期間・表示期間・特別時程の部分休講・隔週
  B 週)。**画面側で独自の実施判定を書き起こさない**。外したコマは理由を
  出す
- **時刻は変えない**。まるごと移す操作なので `targetTime` は入れない
  (1 コマだけずらすのは欠勤組み換え画面の振替)
- **第N回は振替元の日付で数えたまま** (`sessionCount` は振替を見ない)。
  総回数は変わらないので日付の付け替えはしない。**回数側に振替を配線する
  案は、要件が出てから**
- 講師・教室の重なりは**警告であって禁止ではない**。振替先が同じ曜日の
  別の週 (12/7 月 → 12/14 月) は通常授業と二重になるので必ず警告に出る
- **代行・合同授業・コマ移動は (コマ, 日付) 参照なので振替先に付いてこない**。
  日をまるごと動かすと振替元の日に取り残されるので、件数を注意書きに出す。
  **これらを自動で振替先へ付け替えないこと** (どれも「その日にそうする」と
  決めたものなので、移した先で同じにしたいかは人しか知らない)
- **振替元日に担当のいないコマ (講師欄が空。隔週は A/B を解いた後) は候補に並べるが
  既定では選ばない** (2026-10-16)。12/7 → 12/4 で、12/7 に実施しないマークテストまで
  一緒に振り替わっていた。判定と既定の選択は `dayReschedule.isUnstaffedOnDate` /
  plan の `unstaffedSlotIds` / `resolveDayRescheduleSelection` に置き、ダイアログは
  人が触ったチェックだけを持つ (振替元日を変えたら消す)。**画面で既定の選択を
  書き起こさない**。不定期のコマ (`slotDates`) は実施日でない日は最初から候補に
  入らない (対象外の理由「実施日でない (不定期のコマ)」)

**振替の表示は「全日休講の日」で消えやすい** (2026-08-20 修正)。他日から入る
コマは**休講日でも消さないこと** — 「休みの日へ寄せる」のが日まるごと振替の
典型なので、休講で隠すと画面のどこにも出なくなる (追加授業
`ExtraLessonBanner` と同じ扱い)。実際に 3 経路とも塞いである:

- **日別ダッシュボード** (`DashDayRow`) — 全日休講の分岐より前に
  `RescheduleInBanner` を出す。出ていくコマには「振」バッジ
- **タイムテーブル / ダッシュボードの時間割モード** (`ExcelGridView`) —
  全日休講とコマ 0 件の日は**セクションを描かない**ので、セクション内の
  振替バナー (`ExcelSection`) ごと消える。グリッド上部にまとめて出す
- **月次カレンダー** (`MonthView`) — 全日休講の日のカードを消していた。
  カットオフ (未確定日) では消すが、休講では消さない

日付 → 入ってくる振替の一覧は `adjustmentDisplay.collectIncomingReschedules`
に集約。**新しく日付ベースのビューを足すときはここを呼ぶこと。**

**振替で入ってくるコマの担当は `adjustmentDisplay.rescheduleTargetTeachers`**
(2026-10-03)。`targetTeacher` があればその人、無ければ**振替元の日**の担当
(隔週は振替元の日の A/B で解決)。`adj.targetTeacher || slot.teacher` を講師名と
完全一致で比べないこと — 「香川·福江」の複数担当や隔週のパートナーの週で、
講師別の月間から振替先のカードが丸ごと消えていた。表示は
`rescheduleTeacherLabel` (バナー・週間・タイムテーブル・欠勤組み換え)。

**入ってくる振替をコマ id で引かない** (2026-10-03)。同じコマの 9/7 と 9/14 を
同じ 9/19 へまとめて振り替えると 2 件になる。`buildAdjustmentIndex` の
`rescheduleIn` は配列 (以前の `rescheduleInBySlot` は Map で、後の 1 件で上書き
されてタイムテーブルの「振替で入るコマ」から 1 コマ消えていた)。

**振替元 (出ていった側) は「休みになった」と読めるまで出す** (2026-08-20 の
指摘)。コマに「振」バッジを付けるだけでは、月の一覧でその日が空いたことに
気付けない。ヘルパは `adjustmentDisplay` に集約:

- **コマ側**: 教科・時刻に取消線 + `describeRescheduleTarget` の行き先
  ("→ 12/4 (金) 19:40 (福江)"、狭いところは `{short: true}` で "12/4")。
  **コマは消さない** — どこへ移したかを調べる手がかりなので残す
- **日単位**: `collectOutgoingReschedules` + `isDayEmptiedByReschedule` が
  true (= その日のコマが全部出ていき、入ってくる振替・追加授業・講習・
  他人の代行も無い) のときだけ「振替で休み」を出す。日別ダッシュボードと
  タイムテーブルは `components/RescheduleOutBanner`、月間カレンダーは
  セルの色 + 日付横の「↻ 振替で休み」
- **一部だけ振り替えた日には日単位の表示を出さない** (コマ側のバッジで足りる。
  出すと「休みではない日」が休みに見える)

## 振替先での合同 (2026-10-10 実装)

「10/16 (金) の高1 文系数学・理系数学を、高1・2 が休みの 10/9 (金) へ振り替え、
10/9 では合同にする」のように、**振替はコマごとに登録したまま、振替先の日で
合同にする**。日まるごとではなく一部のコマだけを動かす運用が主なので、
コマ単位の振替 (欠勤組み換えの「振替にする…」) と組み合わせて使う。

- **モデルは足さない**。吸収される側の振替 (reschedule) に `combineWith` =
  受け入れる側の振替の**振替元の日とコマ `{date, slotId}`** を持たせるだけ
  (`adjustmentDisplay.incomingCombineKey`)。**振替先の日付で `combine`
  (日付 × コマ) を作らないこと** — 振替元と振替先が同じ曜日だと同じコマ id が
  振替先の日の通常のコマとしても居て、どちらを合同にしたのか区別できない
  (休講でない日なら通常のコマまで消える)
- **相手を adjustment の id で指さないこと**。id は `nextNumericId` (最大 + 1)
  なので、いちばん新しい振替を消した後に作った別のコマの振替が同じ id になり、
  黙ってそちらへ合同される。振替元の日とコマなら、受け入れる側の振替を
  登録し直しても (id が変わっても) 合同が残る
- 吸収される側の振替を**同じ振替先のまま登録し直すときは `combineWith` を
  引き継ぐ** (欠勤組み換えの振替ピッカー → `useAbsenceDraft.toBatchPayload`、
  日まるごと振替の置き換え `applyDayReschedule`)。振替先の日を変えたら外す。
  振替を作り直す経路を新しく足すときも同じにする (メモを直しただけで合同が
  外れないように)
- 読み取りは **`adjustmentDisplay.resolveIncomingCombines` の 1 か所**。相手の
  振替が消えた / 別の日になった / 連鎖している合同は無かったことにして、
  吸収された側も 1 コマの振替として出す (黙って消さない)。
  `collectIncomingReschedules` / `buildIncomingItems` は吸収された側を既定で外し、
  受け入れる側に `combined` を付ける。**授業が行われたかを見る用途 (予定表
  チェック・イベントカレンダーの件数) は `includeAbsorbed: true`**
- 吸収された側の講師はその日に教えていない: 授業時間の集計・講師別の月間・
  日まるごと振替の埋まり判定から外れる。振替元の日の表示・第N回は何も変えない
  (合同と同じく回数計算に関与しない)
- **設定は振替先の日の欠勤組み換え**「この日に振替で入るコマ」のチップから
  (クリック / 右クリック)。相手は同じ日へ入ってきた同学年・同教科の振替だけ
  (`absenceHelpers.canCombineIncoming`。振替元の曜日は問わない)。保存済みの
  振替どうしの付け替えなので**下書きを通さずその場で保存**する
- **振替と (振替元の日の) 合同は排他のまま**。「合同にしたコマをまとめて
  振り替える」形は採らない (合同は「その日にそうする」と決めたものなので、
  振替先でどうするかは振替先の日で決める)
- 振替ピッカーの振替先は**振替元より前の日・今日より前の日も選べる**
  (前倒しの振替・済んだ振替の後からの記録)。注意書きは出すが止めない。
  振替先が休講日なのも想定どおり (休みの日へ寄せる) なので確認を求めない。
  講師の重なりの警告は、振替先の日に休講・テスト期間のコマを数えない

### 欠勤組み換えの「振替で入るコマ」のカード (2026-10-10)

振替先の日の欠勤組み換えでは、振替で入るコマを**通常のコマと同じグリッドの
セルにカードで並べる** (上の帯だけでは気付けず、そのセルに「休講」が出ていた
という指摘)。

- カードは `adjustmentDisplay.buildIncomingCards` のコマの形。**id は
  `"rs:<振替の id>"` で、本物のコマ id を使わないこと** — 同じ曜日の振替
  (10/16 金 → 10/9 金) では同じコマが振替先の日の通常のコマとしても並び、
  下書き・代行・合同の索引が混ざる。担当は振替先の担当 (振替元の日で A/B を
  解決済み)、科目は振替元の日の科目、`note` は空 (振替先の日で隔週を解き直さない)
- **同じセルに出る「そのコマ自身の休講カード」は隠す** (休講日・テスト期間の
  操作の無いカードだけ。振替先で合同にした吸収された側のぶんも)。コマ休講
  (取り消しのメニューがある) と、その日に実施される通常のコマはそのまま並べる
- カードの操作は**振替そのものを直すので、下書きを通さずその場で保存**し、
  6 秒の「元に戻す」を出す: 合同にする / 外す・「振替先の担当・時刻を変更…」
  (振替ピッカー。振替元の日の回数補正に触らないので「回数カウントから外す」は
  出さない)・振替元の日を開く・振替を取り消す (cascade の無い削除なので
  removeWithUndo。振替元の日の「振替に伴う skip」は消さず、残ることを知らせる)
- **振替で入るコマに代行レコードを立てない** ((日付, コマ, 元講師) なので、同じ
  曜日の振替では通常のコマと区別できない)。担当を変えるのは振替の
  `targetTeacher`。欠勤登録 (1 日 / 複数日) では「振替で入るコマ (振替先の担当を
  変えてください)」と理由つきの対象外に出す (`collectAbsenceTargets` の `incoming`)
- 講師の重なり・欠勤の ❗ 印には入れる (`collectTeacherAssignments` にカードも
  渡す)。第N回のバッジは出さない (振替元の日で数える)。ドラッグでの移動もしない
  (時刻は振替ピッカーで直す)

## テスト対策の振替・追加授業 (2026-10-15 実装)

高校部の授業は学校ごとのコース (「高松桜井 英語」) で、学校ごとにテストの日程が
違うので、テスト前は「10/14 の高2 桜井 英語を 10/15 の 17:00-18:00 に別の教室で」
のような振替や追加授業が多い。それを**コースを選ぶだけで**登録するダイアログ
(サイドバー「🎯 テスト対策の振替・追加」= `action: "modal"` の管理者専用項目、
`components/TestPrepLessonDialog.jsx` + `utils/testPrepLessons.js`)。Cmd+K・
時間割調整一覧のボタン・追加授業管理の「🎯 コースから登録」も同じものを開く
(ダイアログ本体は App が持つ)。

- **モデルは足さない**。振替は adjustments の reschedule、追加授業は extraLessons。
  足したのは振替の **`targetRoom` (振替先の教室)** だけ。特訓
  (examPrepSchedules = バイトの出勤シフト) とは別物
- **振替で入るコマの教室は `adjustmentDisplay.rescheduleRoom`** (targetRoom、
  無ければ元のコマの教室)。振替先の日の表示・塞がり (`buildDayOccupancy`)・
  欠勤組み換えのカード (`buildIncomingCards`) はこれを通す。`slot.room` を
  振替先の教室として直に出さない。振替元の側の行き先は `describeRescheduleTarget`
  の `originalRoom` (元の教室と同じなら出さない。担当の `originalTeacher` と同じ)
- **振替を作り直す経路は `targetRoom` も引き継ぐ** (欠勤組み換えの下書き
  `row.reschedule.targetRoom` → `toBatchPayload`、振替で入るコマの変更
  `handleUpdateIncoming`)。新しく振替を作る / 直す経路を足すときも落とさない。
  日まるごと振替は時刻と同じく教室も変えない (まるごと移す操作なので持たない)
- コースの並びは 学年 (高校部 → 中学部) → 学校 → 科目 → 曜日 → 時刻。学校は
  `schoolOfSubj` (= 科目名の頭の語。空白の無い科目名は学校なし)。候補のコマは
  **今日から 9 週間に時間割が有効なものだけ** (期切替で残した旧期のコマを二重に
  並べない)。並べ替えに使用頻度・履歴は使わない (A18)
- 振替元の日の候補は `upcomingHeldDates` (isSlotHeldOnDate + isSlotBeyondCutoff)。
  振替できるかは `buildTestPrepReschedulePlan` が決める: 実施されない日・合同に
  関わるコマは止める (欠勤組み換えと同じ排他)、同じ日のコマ移動は外す、代行は
  注意書きだけ (振替先へ付いてこない。日まるごと振替と同じ)。**画面側で実施判定を
  書き起こさない**
- **第N回は振替元の日付で数えたまま** (日まるごと振替と同じ。回数補正の skip は
  付けない)。振替先が休講日・振替元より前・今日より前でも止めない。講師・教室の
  重なりは警告であって禁止ではない (`dayReschedule.findOccupancyConflicts` を
  日まるごと振替と共有)
- **塞がり (`buildDayOccupancy`) の講師は代行・欠勤を入れた後**
  (`teacherConflicts.collectTeacherAssignments` を通す。代行者は塞がり、休む人は
  空く) で、**他校舎の授業も講師を塞ぐ** (移動時間込みで `offsiteClashOf`)。
  呼び出し側は `subs` / `offsiteLessons` を渡すこと (2026-10-15 の校正レビュー。
  元の担当だけを見ていて、代行に入っている人の重なりを見逃していた)
- **「元のコマと同じ時間か」は `dateHelpers.canonicalTimeRange` で比べる**
  (コマの時間は自由入力で "9:30-10:50" もある。整えた "09:30-10:50" と文字列で
  比べると、変えていない時間を振替先の時間として持ってしまう)
- 振替登録済みの日を振替元に選ぶと、その振替を**直す扱い**で読み込む (別の振替を
  直している途中でも、直す相手を切り替える。前の振替を黙って消さない)。
  コースを選び直したら時間・教室・担当は持ち越さない (前のコースの担当のまま
  保存されていた)。「元に戻す」は**登録したものがそのまま残っているときだけ**
  (id は使い回されるので id だけで消さない。`stableStringify` で中身まで比べる)
- 欠勤組み換えの振替ピッカーの重なりの警告は**時間帯の重なり**で見る (自由入力に
  したので文字列の一致では見逃す)。教室の重なりも出す。時間の欄は既定で空
  (= 元のコマの時間。元の時間を入れておくと候補が絞られて出てこない)
- 保存は**書き込む時点の配列から** (`saveAdjustments((prev) => apply…)`)、同じ
  振替元の日の同じコマの振替は置き換え、同じ振替先なら `combineWith` を引き継ぐ。
  新しい振替の id は消したものも含めた最大 + 1 (消した振替の id を使い回さない)。
  登録・取り消しは 6 秒の「元に戻す」(cascade の無い操作なので removeWithUndo と
  同じ扱い)
- 時間の入力は `dateHelpers.normalizeTimeRange` (全角・「〜」・"1700-1800"。開始
  だけなら元の授業の長さを足す)。欠勤組み換えの振替ピッカーも同じ関数を使い、
  時間割の時間は**候補であって選択肢に縛らない** (以前は select だけで 17:00-18:00 が
  入れられなかった)
- タイムテーブルの「振替で入るコマ」のバナーは**元のコマの教室の部 (本校 /
  亀井町) に出す** (`ExcelSection`)。振替先の教室の部にその日のコマが無いと
  セクションごと描かれず、振替が黙って消えるため。振替先の教室は「@亀21」で
  読める (欠勤組み換えのカードは振替先の教室の列に並ぶ)
- 登録してもダイアログは閉じない (同じ学校の授業を続けて動かす)。下の一覧は
  選んだコース → 学校 → 学年の範囲の、今日以降の振替・追加授業

## コマ休講 (日付 × コマ 1 つの休講、2026-09-15 実装)

「9/19 (土) は 15:30 より前の授業だけ休講」「このコマだけ今日は休講」のように
休講 (Holiday: 日付 × 部 × 学年 × 科目キーワード) では表せない**時刻・コマ
単位の休講**。**モデルは足さない** — 時間割調整 (`adjustments`) の種別
`cancel` (`{type: "cancel", date, slotId, memo}`) で表す。(日付, コマ) 参照
なので時間割調整一覧・孤立データ掃除・removeWithUndo の経路にそのまま乗る。

- **「そのコマがその日に休講か」は `utils/slotCancel.isSlotCancelledOnDate`
  の 1 か所**。特別時程の部分休講 (`daySchedules.cancelTimes`) とコマ休講の
  両方を見る。**`isSlotCancelledByDaySchedule` を直に呼ぶ経路を残さない**
  (片方だけ見ると、コマ休講が第N回を進めたり出勤日に数えられたりする)。
  回数計算の ctx (`useSessionCtx`) には `adjustments` と索引 `_cancelIndex`
  を渡す (sessionCount が見る種別は cancel だけ。合同・振替は従来どおり
  回数計算に関与しない)
- 休講 (Holiday) / テスト期間は含めない。それらは従来どおり
  `isOffForGrade` の担当 (学年単位で日ごとに決まるので、コマを持たない
  画面でも判定できる)
- **登録導線は欠勤組み換え**。ツールバーの「🚫 コマを休講にする…」
  (`SlotCancelDialog`。時刻を入れて「より前に始まるコマを選ぶ」で 9/19 型を
  1 手で選べる) と、コマの右クリック「🚫 このコマを休講にする」。取り消しは
  灰色の休講カードの右クリック「休講を取り消す」(保存済みは解除マーク、
  下書きは `clearCancel`)。時間割調整一覧からも削除できる
- **代行・移動・振替とは排他** (`useAbsenceDraft.setCancel` が下書きを消し、
  `toBatchPayload` が同じコマの保存済み代行 / 調整を解除マークに回す)。
  合同に関わるコマには設定しない (先に合同を外す)。休講のコマは講師の
  重なり判定・欠勤登録の対象・合同の候補から外れる
- **黙って減らさない**: 日別ダッシュボード / タイムテーブルの表示日は
  `SlotCancelBanner` で「この日はこのコマだけ休講」を出す
  (`slotCancel.collectCancelledSlots`)。講師別月間はカードを消さず取消線 +
  「休」バッジ + 理由 (`teacherDayOff.AWAY_CANCEL`。全部休講なら
  「休 休講で担当なし」)、週間は「🚫 直近2週間のコマ休講」バナー
- **確定 (2026-12-09、石原と確認)**: 特別時程の部分休講と同じく、隔週の週送り
  (biweekly) には関与しない。コマ休講にした隔週コマも週タイプは進む。**biweekly 側へ
  配線しないこと**。理由:
  - 1 コマだけ週を止めると、組になった隔週コマとずれる (中3S 金「英/数 堀上 / 河野」と
    中3B 金「数/英 河野 / 堀上」は左右で入れ替わる組。片方だけ止まると、その後は同じ
    講師が同じ時間に 2 か所に居ることになる)
  - 学期の残りの担当週が全部入れ替わり、配った予定表と合わなくなる
  - 失った 1 回は振替で取り戻せる
  その代わり、**隔週のコマを休講にするときは注意を出す** (「コマを休講にする」の
  ダイアログ・右クリックの項目名・休講 (下書き) のカード。止めはしない)。文言は
  `slotCancel.biweeklyCancelWarning` の 1 か所 (「隔週のコマです。週は送らないので、
  この週の英（A 週・堀上）は 1 回分なくなります。必要なら振替にしてください」)
- 休講 (Holiday) に時刻条件を足す案は採らなかった — 「全日休講」として
  日ごと隠す分岐 (タイムテーブルのセクション非表示・日別・月間) を全部
  「一部だけ休講」に読み替える必要があり、コマ単位の方が誤爆が無い

## 第N回の ctx は useSessionCtx で作る (2026-12-09)

欠勤組み換えだけ第N回の ctx を画面の中で手で組み、holidays / examPeriods /
daySchedules が抜けていた (休講が奇数回あった後の隔週「英/数」と、特別時程の部分休講の
後で 1 つずれた)。代行確定一覧は adjustments (コマ休講) が抜けていた。

- **第N回の ctx は `hooks/useSessionCtx` で作る** (純関数で要るときは
  `slotGradeChange.buildSessionCtxFor`、同じ材料)。**画面の中で ctx を手で組まない**
- 欠勤組み換えは共通の ctx に**下書きを足した adjustments / sessionOverrides だけを
  差し替える** (`sessionCount.withSessionInputs` + `utils/absenceDraftSession.mergeDraftSessionInputs`)。
  ほかの材料 (休講・テスト期間・特別時程・隔週の基準日・表示期間) は差し替えない
- **adjustments を差し替えたら `_cancelIndex` も作り直す** (`withIndexes` は索引が無いとき
  しか作らないので、`{...ctx, adjustments}` だと古いコマ休講の索引が残る)。
  `withSessionInputs` が作り直す
- `useSessionCtx` は開発中、holidays / examPeriods / daySchedules / adjustments の
  渡し漏れを console.warn する (`SESSION_CTX_REQUIRED_INPUTS`)。新しく呼ぶ所は全部渡す

## 合同の相手の講師名は「その日に教える人」(2026-12-09)

合同の本体に代行が入っている日、吸収された側のカードに本体の講師欄 (川井) が出ていて、
実際に教える代行者 (福江) が読めなかった。

- **本体の講師名は `utils/effectiveTeachers` の 1 か所で決める** (`slotTeacherAssignments` →
  `effectiveTeacherLabel` / `formatAssignments`)。決め方は授業時間の集計と同じ:
  `activeTeachersOnDate` (隔週の A/B・担当の切り替え) − 代行レコードのある元講師
  (代行者 = 元講師のものは担当のまま) + 代行者。代行者が空 (代行未定) は誰も足さず
  「代行未定」、依頼中 (未確定) は名前を出して色を変える。**`hostSlot.teacher` を
  合同の相手の名前として直に出さない**
- 使う所: ダッシュボード (SectionColumn)・講師の月間 (紙面・画像も)・週間・時間割調整
  一覧の合同の行 (本体・相手とも「川井→福江」)・欠勤組み換えの本体のカード・
  タイムテーブル / ダッシュボードの時間割モード (`excelGrid/ExcelSection` が文字列にして
  ExcelCell へ渡す。代行モードの仮代行も当てる)
- **タイムテーブルの本体のセルの「+ 相手」はその日にやる教科、講師名なし** (2026-12-11)。
  教科は `absenceHelpers.combineSubjectDisplay` (combineSubjectsOnDate と同じ決め方) を
  `excelGrid/CombineSubjectText` で出す: 隔週の複合教科はその日の方を太字、やらない方を
  括弧つきの灰色で添える (B 週「+ 中3S (英/)数」、A 週「英(/数)」)。振替先で合同にした
  バナーの相手も同じ (相手の振替元の日で解く)。合同で教えるのは本体の講師なので、相手の
  講師名は出さない (吸収された側のセルに取消線で出ている)
- **合同で出勤・授業時間に数えるのは本体の担当 (代行込み) だけ** (授業時間の集計の決まり)。
  欠勤組み換えの本体のカードに「出勤：◯◯」、吸収される側の担当は取消線で添え、吸収される
  側の代行者が本体の担当にいなければ注意する (止めない)。本体を替えるのは本体のメニューの
  「本体を入れ替える」(保存済みは作り直し、下書きは `useAbsenceDraft.swapCombineHost`)。
  **本体の決まり (先に選んだ方) は変えない**

## 出勤の表示は授業時間の集計に揃える (2026-12-09)

講師の月間の代行カード・講師管理の「今月の出勤状況」・授業管理の「代行の集計」が、
それぞれ独自に数えていた (曜日 × 休講で通常出勤、代行レコードはそのまま 1 件)。隔週の
担当しない週・合同で吸収された日・振替で他の日へ出た日も出勤にし、バイト出勤表と食い違った。

- **出勤日・代行した日は `computeTeachingMinutes` の結果から引く**
  (`utils/staffAttendanceDates`: `computeMonthTeachingRows` → `attendanceDatesFor` (own / 確定した
  sub) / `taughtSubKeySet` + `isSubTaught`。画面では `hooks/useMonthTeachingRows`)。
  **曜日 × 休講で出勤日を数え直さない** (`staffHelpers.staffMonthlyRegularDates` /
  `staffMonthlyWorkDates` は画面では使わない。残してあるのは食い違いを固定するテストのため)
- 講師の月間の「他人のコマの代行」は `isSubTaught` で絞る (吸収された側・振替で出たコマ・
  休講のコマの代行を出さない)。日単位の「休み」の判定もこの数を使う
- `monthlyTally(subs, y, m, { taughtSubKeys })` で「代行した / された」の件数も同じレコード
  だけ。代行された日 (`staffMonthlyAbsenceDates`) も同じ絞り込みを通す。代行未定の欠勤は従来どおり
- 鍵 (`subRecordKey` = 日付|コマ|代行者) は `staffHelpers` に置く (staffAttendanceDates は
  teachingMinutes を読むので、本体の束に集計のモジュールを持ち込まないように)
- 授業時間の集計・バイト出勤表の結果は変えていない (あちらが正)

## 回数補正は見て分かるようにする (2026-12-09)

第N回のバッジは回数補正 (sessionOverrides の set / skip) で決まった番号でも通常と同じ
見た目で、12/11 の中3A ⑲ のように補正が残っていることに気付けなかった。

- **第N回のバッジは `components/SessionBadge`** (各画面の見た目はそのまま style で渡す)。
  補正のある回だけ 紫 (`SESSION_OVERRIDE_COLOR`) + 「補」の印 (白黒の紙面でも分かる)、
  title に「第19回（回数補正。補正なしなら第18回）／メモ／登録日」。「カウントしない」で
  番号も無い日は「補」だけ出す。**新しく第N回のバッジを出す所も SessionBadge を使う**
- 補正のあるコマは `sessionCount.buildSessionOverrideInfoMap(slots, date, ctx)`
  (`{override, baseNumber}`。補正の無い日は走査しない)。「補正なしなら第何回か」は
  `computeSessionNumberWithoutOverride` (その (コマ, 日) の補正だけ外し、ほかの補正は効かせる)
- 文言は `utils/sessionOverrideDisplay` の 1 か所 (バッジの説明・欠勤組み換えのカードの補正の
  行・補正の入力欄の注意 (欠番 / 同じ番号が 2 回)・補正一覧の「補正なしなら」の列)
- 合同の本体のカードには吸収するコマの回数も並べ、違えば強調する (合同は回数計算に
  関与しないので、各コマの回数のまま)
- **数え方 (sessionCount) は変えていない**。補正を自動で外す・入れる処理は足さない
  (外すのは人が回数補正の一覧から)

## 「この講師にとっては休みの日」 (2026-08-20 実装)

代行・合同・振替はどれも**そのコマがその講師の手を離れる**操作。判定と文言は
`utils/teacherDayOff.js` (`teacherAwayReason` / `summarizeTeacherDayOff`) に
集約し、**講師別の月間カレンダー (MonthView) だけ**が使う。

- **学校全体の画面 (日別ダッシュボード・タイムテーブル) には無い概念**。
  代行や合同が付いても授業そのものは行われるので、休みになるのは担当を
  外れた本人だけ。日をまるごと移す振替だけは学校全体でも休みになるので、
  そちらは `adjustmentDisplay.isDayEmptiedByReschedule` が別に見る
- **コマ側**: 手を離れたコマは取消線 + 行き先 (「→ 河野」/「→ 香川 に合同」/
  「→12/4」)。**tooltip だけにしない** — 一覧を見ているときに気付けない。
  他人のコマを代行する側にも「(◯◯ の代行)」を出す
- **日単位**: その日のコマが全部手を離れ、かつ**その日に残る仕事**
  (他人の代行・他日から入る振替・追加授業・講習コマ) が無いときだけ
  「代行で休み」「合同で休み」「振替で休み」、理由が混ざったら
  「この日は担当なし」。**カードの away 判定と同じ関数を使うこと**
  (2 か所に書くと片方だけ直して食い違う)
- **振替は振替先の担当を問わず「その日は担当なし」** (2026-08-21 修正)。
  振替はコマが**その日から出ていく**操作なので、振替先で教えるのが自分でも
  振替元の日は空く。**`targetTeacher` で away 判定を絞ってはいけない** —
  振替ピッカーが「振替先の担当」に元担当を既定で書き込んでいたため、
  ほぼ全部の振替で「↻ 振替で休み」も取消線も行き先も消えていた
- **`targetTeacher` が元担当と同じなら担当の表記を出さない**
  (`describeRescheduleTarget` の `originalTeacher`、一覧・セル・帯も同様)。
  出すと担当が変わった振替のように読める。ピッカーの既定も空
  (= 「(元担当 ◯◯ のまま)」) に戻した

導線は**サイドバーの「📅 日まるごと振替」** (`Sidebar` の `action: "modal"`
項目。管理者のみ表示) が正面。ダイアログ本体は App が持ち、時間割調整一覧の
ボタンと Cmd+K も同じものを開く。**タブの中だけに置かない** — 機能があること
に気付けない (2026-08-20 の指摘)。

## 欠勤・代行の 4 状態 (2026-08-21 実装)

代行レコード (`Substitute`) は「誰が休むか」と「その穴をどうするか」を 1 本で
表す。判定の軸は 2 つあり、**混ぜてはいけない** (`utils/substituteState.js`)。

| `substitute` | `status` | 状態 | 意味 |
| --- | --- | --- | --- |
| `""` | requested | pending | 欠勤・代行を探し中 (代行未定) |
| `""` | confirmed | nosub | 欠勤・代行なしで確定 (他の担当者で回す) |
| 名前 | requested | requested | 代行を頼んだが未確定 |
| 名前 | confirmed | confirmed | 代行確定 |

- **「代行が付いたか」を `status` で判定しない。** confirmed には「代行なしで
  確定」が含まれる。代行者の有無は必ず `substitute` を見る (代行確定一覧・
  月次集計・バイト管理の「代行された日」がこれを取り違えていた)
- **「代行を探しているか」は `needsSubstitute` (pending だけ)。** 代行なしで
  確定したものを代行未定の一覧・玉突き代行の候補・依頼中バッジに出さない
- 状態のラベルと色は `subStateMeta` / `subTargetLabel` から引く
  (画面ごとに「未定」「?」などと書き起こさない)
- **代行者が空でも `confirmed` にできる。** 空欄を requested に丸める正規化を
  足すと「代行なし」が作れなくなる (`useSubsCrud` / `absenceBatch` は
  status 自体が無いときだけ既定を決める)

「代行なし」は 3 人担当のプレップのように**1 人休んでも残りの担当者で回す**
ケース。休んだ事実はスケジュールに出すが、代行を探す導線には出さない。

## 欠勤・代行は「コマ × 講師」単位 (2026-08-21 確定)

**1 コマに複数の代行レコードが立つ。** プレップ (`香川·福江·川井` のように
1 コマを複数人で担当するコマ) では「香川と福江は休むが川井は出る」を
表す必要があり、コマ単位では成立しない。

- 索引は必ず **(日付, コマ, 元講師)**。`(日付, コマ)` だけで引くと、他人の
  欠勤を自分の欄に出す / 自分の欠勤を落とす (講師別カレンダーがこれで
  壊れていた)。画面に並べるときは `getSubsForSlot` (複数件) を使う。
  `getSubForSlot` は「そのコマに何かあるか」を見る先頭 1 件専用
- 欠勤組み換えの下書きも講師ごと (`useAbsenceDraft` の
  `row.subs[originalTeacher]`)。`updateSub(slotId, teacher, patch)` /
  `clearSub(slotId, teacher)` — teacher 省略は「そのコマの下書きを全部消す」
  (合同・振替へ切り替えたとき)
- **元講師は登録する側で隔週の A/B を解決してから渡す**
  (`absenceHelpers.activeTeachersOnDate`)。下書きのキーがそのまま
  `originalTeacher` になる。**代行レコードを作る経路は欠勤組み換えだけでは
  ない** — タイムテーブル代行モード (`useSubstitutionMode` / `ExcelSection`)
  と授業管理の代行登録フォーム (`SingleSubForm` / `DayBulkSubForm`) も同じ
  関数を通す。`getSlotTeachers(slot)` / `slot.teacher` を元講師にすると
  B 週のコマに A 週の主担当で代行が付く (2026-09-04 修正)
- カードやセルでは**休む人だけ取消線**を引き、出る人はそのまま残す
  (全員休みに見えない)
- **代行者の候補は「その日のコマの講師」で閉じない**。欠勤組み換えの
  ピッカーの「全員表示」は時間割に出てくる全講師 (曜日を問わない
  `allTeachers`) + バイトで、それでも無い名前は直接入力できる。常勤は
  その曜日にコマが無くても代行に入る (2026-09-10 の西岡)

## 欠勤 (代行未定) の扱い (2026-08-21 実装)

「先生が休むが代行がまだ見つかっていない」は **代行者が空の代行レコード**
(`substitute: ""` / `status: "requested"` = 依頼中) で表す。**欠勤専用の
モデルは足さないこと** — 代行が決まったら同じレコードに名前が入るだけなので、
一覧・スケジュール・玉突き代行 (`ChainSubstitutionPanel` は元々この形の
レコードを探している) の経路にそのまま乗る。

- 登録導線は 3 つ。どれも同じレコードを作る:
  - 欠勤組み換えの **「❗ 欠勤にする (N 件)」**(欠勤する先生を選ぶと出る)。
    押すと**対象コマの一覧ダイアログ** (`AbsenceRegisterDialog`) が開き、
    来られるコマのチェックを外して登録する (川井は本校の内申対策には来るが
    プレップには来ない、のようなケース)。代行を探すか (代行未定) 探さずに
    残りの担当者で回すか (代行なし) もここで選ぶ
  - コマの右クリック / 代行ピッカーの **「❗ ◯◯ を欠勤にする」**
    (多担任コマは講師ごとに項目が並ぶ)
  - 授業管理 → 代行登録で代行者欄を空にする (従来からある導線)
- **代行の有無で分岐する箇所は「レコードの有無」で判定する。**
  `sub.substitute` を条件にすると欠勤が画面から丸ごと消える (タイムテーブルの
  セル `ExcelCell` がこれで通常授業のように見えていた)。代行未定は「欠」
  バッジ + 「代行未定」で出す
- 講師別カレンダーの日単位の休みは `teacherDayOff` の **`absent`**。代行が
  決まった `sub` と出し分ける (「代行で休み」と出すと代行が見つかったように
  読める)
- 一括登録の対象は「その日にその先生が**実際に**担当するコマ」だけ
  (`absenceHelpers.collectAbsenceTargets`。返すのは **(コマ, 講師) の組**)。
  休講・テスト期間・隔週の担当外の週・すでに代行/振替/合同で片付いている
  コマは**理由つきで**外す (日まるごと振替と同じで、黙って減らさない)。
  ただし**複数日の欠勤登録は「時間割の期間外」(前の期・次の期の同じコマ) を対象外に
  出さない** (2026-11-19、`absenceRange`。その日のコマではないので、並べると本当に
  見たい対象外が埋もれる。文言は `dayReschedule.OUT_OF_TIMETABLE_REASON`)
- **同じ (日付, コマ, 元講師) にレコードを 2 本作らない。**「欠勤だけ登録 →
  後から代行を割り当て」の流れがあるので、欠勤組み換えの保存時に古い方を
  解除マークへ回す (`useAbsenceDraft.toBatchPayload` の `existingSubs`)。
  ここを外すと画面が古い方 (代行未定) を拾い続ける。**元講師が違えば別件**
  なので消さない (多担任コマ)
- タイムテーブルの代行モードは、その日の代行未定を欠勤先生の選択に取り込み
  (`ExcelGridView`)、代行者の入っていないコマを「代行が要るコマ」として
  扱う (`useSubstitutionMode` の `uncoveredSlots`)
- バイト管理・月次集計の「代行された日」は**代行者が付いて確定した日だけ**。
  代行者が空の欠勤 (代行未定 / 代行なし) は別行「欠勤・代行未定」
  (`staffMonthlyPendingAbsenceDates`) で出す
- **第N回は代行レコードを見ない** (`sessionCount` は代行も欠勤も参照しない)。
  代行が付けば授業は行われるので通常はこれで正しい。代行が見つからず実際に
  授業をしなかった日は、**回数補正 (第N回調整) でカウント外にする**運用。
  欠勤登録から自動で回数を止める案は、要件が出てから

## 欠勤組み換えの未保存バー (2026-10-16)

- 欠勤組み換えの操作は下書きで、「保存」を押すまでどこにも書かれない。下書きが
  ある間は画面下に固定の未保存バー (`absence/DraftSaveBar`、no-print) を出す
  (件数・種類ごとの内訳・保存・破棄。保存 / 破棄は既存の `handleSave` /
  `handleDiscard`)。旧来の右下の浮きボタンは通知 (右下) と同じ位置で、下書きを
  作った直後の通知に隠れていた (「N コマを休講にする」が下書きのまま残った原因)
- バーの高さは CSS 変数 `--app-bottom-bar-height` に書き、本文の下の余白と
  `ToastContainer` の bottom がそれを見る。**画面下に固定のものを足すときも同じ
  変数を通す** (通知が保存ボタンを隠さないように)
- 下書きを作った通知は「まだ保存されていません」+「今すぐ保存」(最新の handleSave を
  ref で呼ぶ。画面を離れた後は保存しない = 破棄して移動した下書きを保存しない)
- 離れるときの確認は 3 段: 別の画面へ = App の `navigateGuarded` / 同じ画面の中で
  日付が変わる (日付欄・前後・`t`・振替元の日を開く・initDate) = `handleDateChange` /
  `draftDiscardPrompt` / タブを閉じる・再読み込み = beforeunload。**同じ画面の中で
  日付を変える導線を足すときは `handleDateChange` を通す**

## 講師の同時刻の重なり (本体側、2026-09-09 実装)

作成ツール (講習時間割作成 / 通常時間割作成) の NG 判定とは別に、**本体の
タイムテーブルと欠勤組み換えは「代行を入れた後」の重なりを見る**。判定は
`utils/teacherConflicts.js` の 1 か所 (`collectTeacherAssignments` →
`findTeacherConflicts` / `teacherBusyAt`)。**画面ごとに「誰がその時間に
居るか」を書き起こさないこと** (2026-09-09: 福江が 19:50 に 2 コマの代行で
二重なのに、どの画面も出していなかった)。

- **「その日に実際に教える人」= 元講師 (隔週 A/B 解決後) − 代行/欠勤レコードの
  ある人 + 代行者 (保存済み + 下書き / 仮代行)**。代行者が空の欠勤も元講師を
  外す (手は離れている)
- 時刻は移動・特別時程を反映した実効時刻。**休講・テスト期間・振替で他日へ
  出るコマ・合同で吸収された側は数えない** (吸収された側の講師が空くのが
  合同の狙い)
- **警告であって禁止ではない** (作成ツールと同じ)。1 人で 2 教室を回す運用が
  実在するので、目立たせるだけで登録は止めない
- 出し方は **バッジ + セル/カード内の 1 行** (「⚠ 福江: 中3A 理科 (代行) と
  重複」)。tooltip だけにしない (一覧を眺めているときに気付けない)。
  読み上げ名にも含める
- 索引を組む場所は**日単位・セクション横断** (ExcelGridView /
  AbsenceTimetable)。中学部 ↔ 高校部で同じ人が当たるので、セクション内で
  組んではいけない
- 代行ピッカー (欠勤組み換えの `SubstitutePickerPopover`) は同じ一覧から
  候補ごとに「授業中: ◯◯ / 代行中: ◯◯」を出す。タイムテーブル代行モードの
  `SubstitutionPopover` は従来の「空き / 授業中 / 時間重複」のまま
  (`chainSubstitution.computeAvailableTeachers`)
- 同じ位置のコマの重複登録 (曜日・時刻・学年・クラス・科目が同じ) は
  重なりに数えない。合同授業は cls "S/AB" の 1 コマなので特別扱い不要

## 講師別カレンダーのカードは開始時刻順 (2026-08-21)

月次カレンダー (MonthView) の 1 日ぶんのカードは、通常コマ / 他人のコマの
代行 / 振替で入るコマ / 追加授業 / 講習 / 特訓シフトを**種類をまたいで
開始時刻順**に 1 本に並べる (`dayCards` + `pushCards`)。種類ごとに固めると
17:00 の代行が 19:40 の自分のコマより後に出て、その日の動きが時系列で
読めない。

- 並べ替えのキーは**カードに出ている時刻**。移動・特別時程で時刻が読み替わる
  コマは読み替え**後**の時刻を使う (表示と並び順を食い違わせない)
- 時刻を持たないカード (時限表記だけの講習コマ) だけ末尾へ
- **カードを増やすときは `pushCards` に載せること**。JSX に直接並べると
  その種類だけ時系列から外れる

## テスト期間の授業停止判定 (2026-08-29 実装)

テスト期間 (`examPeriods`) が (日付, 学年) の通常授業を止めるかどうかは
**`utils/scheduleHelpers.examPeriodStopsClassesOn` の 1 か所**で決める。
期間・対象学年・`stopsClasses`・例外日をまとめて見るので、**画面ごとに
`ep.startDate <= d && d <= ep.endDate` を書き起こさないこと。**

- **例外的に授業を行う日 = `ExamPeriod.classExceptions`**
  (`{ date, grades?, memo? }` の配列)。特訓は始まっているのに授業は
  休みにしない日 (2026-09-19 土の中3) を表す。`grades` 空 / 未指定 =
  そのテスト期間の対象学年すべて
- **専用のモデルを足さない**。テスト期間に埋めてあるので、期間を消せば
  例外も一緒に消え、エクスポート / インポート / 同期の経路にそのまま乗る
- 判定の入口は 3 つあり、全部この述語を通す:
  `dashboardHelpers.makeEventHelpers` の `isInExamPeriodForGrade`
  (→ `isOffForGrade` 経由でダッシュボード・第N回・欠勤登録・日まるごと
  振替まで波及)、`scheduleHelpers.isSlotOffOnDate` (バイトの出勤日)、
  `scheduleHelpers.isSlotCancelledForBiweeklyShift` (隔週の週送り)
- **例外日は隔週の週送りをしない** (授業を行う週なので「実施されなかった
  週」ではない)
- **休講 (Holiday) の方が強い**。例外はテスト期間による休止だけを外す
- **テスト期間の表示は消さない**。日付帯・イベントカレンダーには期間名を
  出したまま「📖 ◯◯ 授業あり」を併記する (その日がテスト期間中である
  ことは変わらない)
- **特訓シフト (`examPrepSchedules`) とは独立**。例外日でも特訓の出勤は
  そのまま出る (両方ある日がこの機能の動機)

## 特訓シフトの途中入り・途中抜けと表 (2026-10-31)

- 校時の途中から来る / 途中で帰る人は **`ExamPrepDay.staffTimes = {名前: {from?, to?}}`**
  (講師ごとに 1 組。空欄 = 校時どおり、片方だけも可)。いったん抜けて戻る人は校時の
  チェックで表す。実際の時間はチェックした各校時を from〜to で切り詰めたもので、0 分に
  なる校時は出さない (端を切るだけなので、バイト出勤表のかたまりの数は変わらない)
- **特訓の時刻を読むところは `examPrepHelpers.staffShiftPeriods` を通す** (講師の月間・
  週間 (`getExamPrepShiftsForStaff`)・授業時間の集計 → バイト出勤表・カード忘れ)。
  `day.assignments` と校時の時刻を直に組み合わせない
- 出勤を外したら時刻も消す (`withoutOrphanStaffTimes`。1 マスずつ・全解除・講師の削除・
  保存のたび)。日のコピーは時刻も写す。範囲外・来る ≥ 帰るは注意 (`staffTimeWarnings`)
  で、保存は止めない。空の staffTimes はキーごと持たない (RTDB は空を消す)
- 保存は書き込む時点の値から (`useExamPrepSchedulesCrud` の updater / `updateDay`)。
  描画時点の値で上書きすると、時刻を続けて打ったときに前の入力が消える
- **表 (TSV) の書き出し・貼り付け** (`utils/examPrepTsv` + `ExamPrepTsvDialog`、特訓シフトの
  画面の「📋 表で書き出す・貼り付ける」)。校時の表 (日付 / 校時 / 開始 / 終了) と出勤の表
  (日付 / 講師 / 校時 "1-4"・"1,2,5" / 来る / 帰る) を空行で区切る。貼った日だけを置き換え
  (`replaceDays`、1 回の保存)、6 秒の「元に戻す」は置き換えた日を元に戻す (`restoreDays`)。
  候補にいない名前・無い校時・期間外の日・時刻の逆転はエラー (エラーがあると適用しない)

## 特別時程 (daySchedules) の設計要点 (2026-08-05 実装)

附属コース等の「行事都合で特定日だけ時程が変わる」対応。要件は
① 全体を 50 分授業にして 17:00 開始 (テ 21:00-21:30 は据え置き)、
② 1 限カット。実装ルール:

- モデルは **日付 × 対象学年 × 時刻読み替え表 (timeMap) + 部分休講
  (cancelTimes)** (`utils/daySchedules.js`、schema v16)。**slot.id を
  参照しない** (slot.time との完全一致で照合) — コマ入替・期切替に強く、
  孤立データ掃除の対象にもならない。
- 時刻読み替えの表示は `buildAdjustmentIndex` の opts (slots +
  daySchedules) で既存の**コマ移動表示網に合流**させる。**個別の move
  調整が同じコマにあればそちらが優先**。休講側は各ビューの既存の
  休講経路 (isOffForGrade と並置) で処理する。
- cancelTimes のコマは sessionCount で「実施なし」(第N回を進めない)。
  **隔週 A/B 週送りには関与しない仕様** (附属に隔週コマが無いため。
  必要になったら biweekly 側へ配線する)。
- プリセット (50 分授業 / 1 限カット) は**その日のコマから時間帯を導出**
  して生成する — 時程をコードに固定しない。
- 削除は cascade 無しなので removeWithUndo (上の削除 UX ルール準拠)。

## 附属の授業予定 (2026-09-30 実装)

附属コース (学年「附中…」のコマ。水曜) の月間予定を組む画面
(サイドバー「🎒 附属の授業予定」、chord `g f`、`components/views/FuzokuPlanView.jsx`)。
以前 Excel で「水曜ごとに通常 / 50分を決め、科目を写し、確認テストの科目を
書く」としていたものの置き換え。配るのは**講師だけ**なので紙面は
PrintButton (window.print) 系統で足りる (Excel 出力は作らない)。

- **モデルは最小限しか足さない。** 時程は特別時程 (daySchedules) の
  レコードそのもの (「50分授業」「1限カット」ボタンがプリセットと同じ中身の
  レコードを作る / 書き換える / removeWithUndo で消す)。休みは休講・テスト
  期間・表示期間を**読むだけ**。新しく持つのは既存モデルに受け皿の無い 2 つ
  だけ = `fuzokuPlan` (`LS.fuzokuPlan`、schema v19):
  - `notes[date] = {bus, memo}` … 学校の予定表のバス欄と学校メモ (時程の根拠)
  - `tests[date][grade] = {subjects} | {none: true}` … 確認テストの手動指定
  - **「なし」を空配列で表さない** (RTDB が消す)。`none: true`。
    `migrateFuzokuPlan` が消えた map を補う
- 時程の判定 (`fuzokuPlan.classifyDayPattern`) は**レコードの中身で**見る
  (label は人が書き換えるので見ない)。附属に効くレコードが 1 件で、授業の
  学年を全部含み、中身がプリセットと一致するときだけ 50分 / 1限カット。
  それ以外 (学年ごとに違う・2 件ある・コマの時刻が後から変わった) は
  「個別の特別時程」として**この画面では切り替えず**、特別時程の画面へ案内する
  (設定を 2 か所から別の意味で書かないため)
- 50分授業の読み替え元は**授業の時間帯だけ** (`collectLessonTimes`。確認テストを
  除く)。混ぜると授業 3 コマの日にテストまで 20:00 へ読み替える。特別時程の
  画面のプリセット (`DayScheduleManager.applyPreset`) も科目に「テスト」を含む
  コマを除いて同じ中身を作る (**片方だけ変えない** — 変えるとこの画面が
  「個別の特別時程」と判定する)
- 実施判定・時刻・休みの理由は `utils/fuzokuBoard.js` が既存の経路
  (`isSlotHeldOnDate` + `isSlotBeyondCutoff` / `slotCancelReason` /
  `buildAdjustmentIndex`) に委ねる。**画面側で独自の実施判定を書き起こさない**。
  開講日 1 限のオリエンは「来ている」扱い (確認テストを受ける)。学年共通の
  テストのコマ (学年 "附中") は自分 1 つだけの学年なので、"附中" を学年グループに
  入れると開講日に「1 限 = オリエン」と判定される — テストのコマはオリエンに
  しない。合同で吸収されたコマの生徒も相手のクラスで受けているので「来ている」
- 講師の重なりは本体共通の `utils/teacherConflicts` (代行・欠勤を入れた後) で
  見て、附属のコマが絡むものだけ出す。教室は特別時程の読み替えで新たに
  重なるものだけ (`daySchedules.findNewConflicts`)。時刻はどちらもセルと同じ
  実効時刻 (コマ移動 > 特別時程)
- **バス → 時程は提案であって自動では切り替えない** (`suggestPatternFromBus`)。
  運用の写し (2026-09-30 確定): 近い便 (**その便の最初の時刻から** 30 分以内) は
  1 本にまとめて**遅い方**、離れた便 (1 時間後の部活便など) は別の便として
  **最初の便**で判定 (直前の便との差で数えると 30 分おきの便が数珠つなぎに
  なり、1 時間後の便まで同じ便に入る)。
  基準の便が 15:30 までなら通常 (16:25 開始)、16:15 までなら 50分 (17:00 開始)、
  それより遅いと要判断。提案と時程の食い違いは画面で ⚠ (1限カットは遅い便への
  対処としてあり得るので、50分の提案に対しては食い違いにしない)
- **確認テストは 英→数→国→理→社 を 2 科目ずつ** (2026-09-30 確定)。
  `fuzokuPlan.resolveTestChain` が学年ごとに日付順でたどる:
  - **手で決めた週が起点**。起点が無い週は「未設定」— 勝手に「英 数」から
    始めない (新学期の中1 のように始まりが学年ごとに違う)
  - 手で決めた週 (1 科目だけ・3 科目でも) の次は、その週の最後の科目の次から
  - 「なし」の週・その学年の休みの週・テストのコマ自体が休みの週は進めない
  - **期 (時間割 + 回数の起点。第N回と同じ区切り) が変わったら自動を止める**。
    新しい期の最初の週を手で決め直す。起点 (学年グループの開始日と時間割の
    開始日の遅い方) は設定の値で日付によらないので、**起点より前の日を別の期**
    として扱う (同じ時間割のまま 2学期の開始日を入れた場合も 1学期の続きで
    回さない)
  - 並びは「最後の科目の次」が次の週を決めるので、手で選んだ科目は
    ローテーション上で続いている並びの頭から保存する (社・英 → 社→英。
    `sortByRotation`)
  - 学年共通のテストのコマ (学年 "附中") は学年別の休講・テスト期間では
    止まらない (完全一致照合) ので、「その学年が来ているか」は学年の授業の
    コマで見る
- 対象は附属のコマだけ。本科 (中1・中2) の確認テストの教科は下の「テキスト
  進度表」が同じローテーション (`utils/testRotation`) で決める

## テキスト進度表 (中学 中1・中2 の 3学期、2026-12-06)

手入力していた「テキスト進度表」(Excel の「1-3」シート) の 3学期分をアプリから出す画面
(サイドバー「📘 テキスト進度表」(時間割)、`components/views/TextProgressView.jsx`)。
組み立ては **`utils/textProgress.buildTextProgress` の 1 か所** (純関数)、Excel は
`utils/textProgressExport` (dynamic import)。対象は名前に「3学期」を含む時間割 (無ければ
中1・中2 の本科のコマがある時間割)。1学期・2学期・中3 は出さない (要件が出たら)。

- 表の形は見本どおり: 1 月｜2 月 を左右、3 月はその下。列は 中2 (本科 S・AB・C・確テ /
  附中 確テ)・中1 (本科 S・AB・確テ / 附中 確テ)・プレップ。1 日 3 行で、そのクラスの
  その日の授業を時刻順に 1〜3 行目 (学年の時限の並びで行を決めるので合同 S/AB は同じ行で
  結合)。確テ (本科)・附属の回・プレップの回は 2 行目。4 コマ以上の日だけ行を増やす
- **計算を書き起こさない**: 回数 = `sessionCount` (`buildSessionCountsUntil` = 同じバケットの
  走査、教科 = `heldSubjectOnDate`。隔週「英/数」の A/B も)、実施判定 = 時間割の期間・
  `isSlotBeyondCutoff` (コース別終講日の後は空欄)・`examPeriodStopsClassesOn`・
  `holidayMatches`・`slotCancelReason`。振替は振替先の日に出し、回数は振替元で数えたまま
- 文字を入れる日: テスト期間 →「テスト直前特訓」、一部の休講 →「休講」(塾全体の休講日・
  日曜は灰色)、中学向けの行事 (塾のテスト・講習・その他) → 行事名、振替で入った
  日 →「↑12/7（月）の授業を振替」、1/7 までの冬期講習 →「冬期講習 N日目」。入れる場所の
  無い文字は月の下の「※」
- 実データの照合 (2026-12-16、2学期 × 見本「9-12」) で決めたこと:
  - **保護者会は出さない** (何日も続く期間で授業はふだんどおり。見本にも書かない。書くと
    期間中の空いた列が全部その名前になる)。冬期講習の N日目 を出す日は講習の行事
    (「冬期講習（後半）」) を重ねない
  - **土曜だけの休み** (塾全体の休講日で、前の金曜・次の月曜が休みでない。10/17 など) は
    灰色にせずプレップの列の 2 行目に「休講」(見本どおり)。連休の中の土曜 (5/2) は灰色
  - **合同で吸収されたコマは受け入れる側のマスを広げて 1 つに** (10/15 の C 数学 → AB 数学
    = AB・C を結合)。同じ時間に移動してきたコマと重ねない
  - 照合で残る違いは見本の側の事情: 中1 の理・国 は見本が 11/6 と 11/13 に同じ ⑩ を
    書いている (アプリは 11/13 から 1 つ多い = 正)、10/15 の中2 C は見本が当日の合同・移動を
    写していない
- **冬期講習の日は講習時間割作成の冬期の project から** (`utils/textProgressCourseDays`。
  作成中のタブは数えない = `publishStateForTab`。作成中しか無ければ画面に断り書き)
- **確テ (本科) は `utils/testRotation`** (附属と共通。英→数→国→理→社、本科は 1 回 1 科目・
  期の始めは英、回数は教科ごと)。手で決めた回は **`fuzokuPlan.tests[日付][学年 "中1"/"中2"]`**
  (附属と同じ保存先・同じ「なし」= `{none: true}`)。手で決めた日が休みになったら注意を出す。
  附中の確テ列は `fuzokuBoard.buildFuzokuMonth` (1 行目 = 附属の回、2・3 行目 = 科目)
- 日付ごとの注記は **`textProgressNotes`** (`LS.textProgressNotes`、appData、schema v32、
  `{YYYY-MM-DD: 文字}`、200 字まで、`utils/textProgressNotes`)。バックアップに含め (無ければ
  現状維持)、データの初期化では消す。確テの指定・注記の書き込みは管理者だけ
- **閲覧者 (経理) も見る・刷る・Excel を出す** (権限で出し分けない)
- 印刷は PrintButton (window.print)。`@page` は縦の向きだけ (紙の大きさは書かない)
- Excel は 1 シート「1-3」、B4 縦・見積もった固定倍率 (fitToPage にしない)・ページの切れ目で
  手動改ページ。**印刷範囲は `A$1:AA$192` の形で渡す** (exceljs は "A1:AA192" を
  "$A1:$AA192" と書き、行が選んでいるセルからの位置になる)
- 計算の照合 (`textProgress.verify.test.js`、ふだんは飛ばす): 手入力の見本 (「9-12」= 2学期)
  とマスごとに比べ、違いを列 × 種類で出す。学校の資料・実データはリポジトリに入れないので
  手元のパスを渡す:
  `TEXT_PROGRESS_BACKUP=<エクスポートの JSON> TEXT_PROGRESS_SAMPLE=<xlsx> [TEXT_PROGRESS_REPORT=<md>] npx vitest run src/utils/textProgress.verify.test.js`
  (読み取りは `textProgressCompareTestUtils`。テスト専用でアプリからは import しない)

## 引継ぎメモ (2026-10-01 実装)

責任者が日々気付いたことを書き溜めて後任に渡す画面 (サイドバー「📝 引継ぎ
メモ」、chord `g n`、`components/views/HandoverView.jsx` + `utils/handoverNotes.js`)。

- **保存先は `adminData/` (管理者だけが読める)**。`appData/` は閲覧者
  (匿名ログイン) が全部読めるので、責任者の申し送りは置かない。
  `useSyncedStorage(key, init, { root: "adminData", enabled })` で、
  **閲覧者のときは購読しない** (`enabled: false`。権限エラーで listener が
  切れたまま、ログイン後も戻らなくなるため)。判定は
  `useAppData.canUseAdminData` (管理者 or Firebase 未設定の端末)。
  サイドバー項目は `adminData: true`
  - 管理者専用のデータを増やすときも同じ経路 (adminData + enabled) に乗せ、
    `database.rules.json` の `adminData` 側に列挙する
- **バックアップには管理者が書き出したときだけ含める**。閲覧者の書き出しに
  空配列を入れると、それを読み込んだときにメモが消える。読み込みは
  「無ければ現状維持」
- **データの初期化 (データ管理 / ErrorBoundary) では消さない**。初期化は
  時間割まわりのやり直しのための操作で、何年分もの引継ぎを巻き添えにしない
- 読み方の主役は**月別 (年度の流れ、4 月始まり)** と「📌 去年までのこの時期」
  (今日の 1 週間前〜1 か月先に当たる去年以前のメモ)。どちらも**日付だけで
  決まる** — 閲覧履歴や使用頻度で並べ替えない (A18 系の原則)
- 削除は cascade なしなので removeWithUndo
- 入力欄は `components/HandoverNoteForm.jsx` を画面とダイアログ
  (`HandoverQuickAddDialog`、Cmd+K / ダッシュボードから) で共有する。
  作成・更新は `handoverNotes.addHandoverNote` / `updateHandoverNote`
- **`pinned` (いつでも必要なこと) は日付の並びに混ぜない**。月別・時系列・
  「この時期」のどれにも入れず、先頭の固定欄にだけ出す (`splitPinned`)
- ダッシュボードの「📌 去年のこの時期」(`HandoverSeasonBanner`) は App が
  Dashboard の前に置く (Dashboard に引継ぎメモを渡さない)。閲覧者には出さない。
  クリック → `openHandoverNote(id)` → 画面が `focusRequest` を受けて
  スクロール + 強調し、`onConsumeFocus` で要求を消す (サイドバーから開き
  直したときに古い要求で飛ばない)

## 作業メモ (Claude 用) と URL で画面を開く (2026-12-03)

Claude (Claude in Chrome など) が作業の前に読む方針と、進行中の作業・作業ログを置く画面
(サイドバー「🤖 作業メモ」(記録・データ)、`components/views/WorkNotesView.jsx` +
`utils/workNotes.js`)。引継ぎメモ (人の後任へ渡すもの) とは別に持つ。

- 保存は **appData の `genyakubu-work-notes`** (`{policies, tasks, logs}`)。閲覧は全員
  (閲覧者の端末の Claude も読む)、書き換えは管理者だけ。**責任者の申し送り (引継ぎメモ・
  有給) のような adminData の内容をここへ写さない**。バックアップに含め (無ければ現状維持)、
  データの初期化では消さない
- 3 区分: 方針・ルール (常設、並べ替えは手で ▲▼)・進行中・保留 (状態・関係する先生・期限。
  完了は畳む)・作業ログ (新しい順)。**並びに使用頻度・閲覧履歴は使わない** (A18)
- 「全部をテキストで表示・コピー」(`workNotesToText`) は 3 区分を 1 つの文章にする
  (`<pre>` で出すのでページの文字として読める)
- 引継ぎメモとの行き来は**人が押したときだけ**: 項目ごとの「引継ぎメモに転記」
  (`handoverDraftFrom`) と、引継ぎメモの常設メモ (「【常設・作業前に読む】…」) から方針を
  取り込む (`policiesFromHandoverNote`、同じ文の方針は足さない)。自動で同期しない
- **URL で画面を開ける** (`utils/viewUrl.js`): `?view=work-notes` / `#work-notes`
  (値は `VIEWS` の値、"_" は "-" と同じ)。作業メモは `&text=1` でテキスト表示、講習時間割作成は
  `&season=winter`。読むのは起動時と hashchange / popstate。講師の週間 / 月間は講師を
  選んでいないと空なので URL だけでは開かない
  - **URL で画面を指定して開いたときだけ**、画面を移ったら `?view=` を今の画面に書き換える
    (replaceState)。指定の無い普段の使い方では URL を触らない (新しいタブ = メインメニューの
    決まりを変えない)。共有リンクの hash (`#/share/…`) は触らない

## 講師の所属と有給・半休 (2026-10-16 実装)

講師を **現役部 常勤 / 現役部 非常勤 / 予備校部** に分ける「🏷 講師の所属」
(講師管理のタブ。`components/views/AffiliationView.jsx` + `utils/teacherAffiliations.js`) と、
現役部 常勤の休暇を記録する「🌴 有給・半休」(`components/views/LeaveView.jsx` +
`utils/staffLeave.js`、chord `g l`)。

- **区分は年度 (4 月始まり) ごと。保存するのは「この年度からこの区分」という変更
  だけ** (`{name, fromYear, category}` の配列、`LS.teacherAffiliations`、appData)。
  何もしなければ前の年度の区分を引き継ぐ。ある年度で変えるとその年度以降に効き、
  前の年度は変わらない (去年の有給の一覧が今年の区分で書き換わらない)。
  `setAffiliation` / `resetAffiliation` は「直前と同じ区分」の変更を落として最小の
  形に保つ — **年度ごとに全員分を書き込む形にしない** (4 月に全員入れ直しになる)
- **既定: 登録なしは予備校部、バイト一覧 (partTimeStaff) の人は現役部 非常勤**
  (`baseCategoryOf`)。バイトを現役部 非常勤として別に登録させない (二重管理になる)
- 区分の種類は **`AFFILIATION_CATEGORIES` の 1 か所** (有給を記録するかは
  `tracksLeave`)。予備校部の常勤 / 非常勤のように分けたくなったらここに足す。
  保存は key の文字列なので、知らない key も読み捨てない (`categoryMeta` が名前を出す)。
  **特定の講師名を区分の判定にコードで書かない**
- 区分は名前で持つ (teacherKana と同じ理由: 時間割のコマにしか出てこない常勤にも
  付けたい)。講師の改名に追従させる仕組みは無い (要件が出たら)
- 一覧に並べる講師 = その年度に時間割のコマを持つ人 (`teacherNamesForYear`、隔週の
  相手を含む) + バイト + 現役部に入れてある人。予備校部に戻した人は時間割にいなければ
  消える (辞めた人をいつまでも並べない)。時間割にいない人は画面の「＋ 加える」から
- 操作は「名前を押して何人でも選ぶ → 移す先を押す」。4 月の入れ替えで何人も動かす
  ので 1 人ずつのプルダウンにしない。変更・取り消しは 6 秒の「元に戻す」
- **「退職・非表示」の区分** (`RETIRED_CATEGORY`、2026-10-27)。退職した講師を、その年度
  から講習時間割作成 (出勤可能調査の一覧・講師マスタの案内「講師マスタから外す」・
  親アプリからの取込・季節や時間割を写すとき)・授業時間の集計の講師ボタン・バイト
  出勤表の行・サイドバーの講師一覧に出さない。判定は `retiredNamesForYear` (登録の
  ある人だけを見る)。**授業の記録が残っている画面では出す** (時間割にコマが残っている
  人はサイドバーに、期間内に授業のあった人は集計・出勤表に。給与や予定から黙って
  消さない)。所属の画面には**退職にした年度だけ**並べる (次の年度からは時間割・
  バイト一覧にいなければ並ばない)。退職だけを付けたときはサイドバーを区分の見た目に
  しない (`useTeacherGroups` の `grouped`)。年度は、本体の画面は今日 / 集計は期間の
  終わり、講習へ渡すのは今日の年度

有給・半休:

- 記録は 1 人 × 1 日 1 件 (`records`、入れ直しは置き換え) + 年度ごとの持ち日数
  (`grants`、任意)。有給 1 日・午前 / 午後半休 0.5 日。「その他の休み」(代休など) は
  有給の日数に数えない。集計の区切りは年度 (所属と同じ)
- **保存先は adminData/** (`LS.staffLeave`。引継ぎメモと同じ: 閲覧者は appData/ を
  全部読める)。閲覧者のときは購読しない (`enabled: handoverEnabled`)。バックアップには
  管理者が書き出したときだけ含め、**データの初期化 (データ管理 / ErrorBoundary) では
  消さない**
- 月の表に並ぶのは**その年度の現役部 常勤 + その月に記録のある人** (区分を外しても
  記録は黙って隠さない。「区分外」と出す)
- **休暇の記録は代行レコードを作らない** (授業の欠勤とは別物)。その日に担当の授業が
  あって代行・欠勤の登録が無ければ知らせ、複数日の欠勤登録をその人・その日で開く。
  判定は `leaveClassCheck` → `absenceRange.buildAbsenceRangePlan` に委ねる
  (**画面側で実施判定を書き起こさない**)。午前半休は授業 (夕方) にかかるか時間しだい
  なので注意 (ⓘ) にとどめ、警告 (!) にしない
- ダッシュボードの「今後7日の休暇」と講師の月間の 🌴 は**管理者の画面だけ**。月間の
  🌴 は `no-print` (紙面・まとめて画像に載せない。月間はバイトへ LINE で送るので、
  常勤の人事の記録を広げない)
- 入れ直し・消すの「元に戻す」は**控えた (人, 日) だけを戻す** (`restoreLeaveRecords`)。
  保存値まるごとを書き戻さない (その間に入った他の記録を消さない)
- 1 人 × 1 日の入力欄は **`components/LeaveEditor.jsx` の 1 か所** (有給・半休の画面の
  マスの下と、講師の月間の 🌴 から開く `LeaveQuickDialog` が共有)。画面ごとに
  入力欄を書き起こさない
- **欠勤の登録からも記録できる** (`components/LeaveRecordOption.jsx`): 複数日の欠勤登録と
  欠勤組み換えの「欠勤にする」で、休む人が現役部 常勤のときだけ「🌴 有給・半休にも
  記録する」を出す。**既定は記録しない** (欠勤が有給とは限らない — 代休・出張など。
  人事の記録を黙って作らない)。複数日は期間の日曜以外、欠勤組み換えはその日
  (コマを全部外した = 来られる人には付けない)。欠勤組み換えの欠勤は下書きだが、
  有給・半休は人事の記録なのですぐ書く (ダイアログにそう書いてある)。判定と書き込みは
  App の `isLeaveTracked` / `recordLeave`

入れる導線 (2026-10-16。「有給の入れ方が分かりにくい、確認するところから飛べると
いい」の指摘):

- 有給・半休の画面の先頭に**「＋ 有給・半休を入れる」**。押すとマスの下の欄が
  **人のボタン + 日付** つきで開く (マスを探さなくても入れられる。日付を別の月に
  すると表の月も移る)。マスを押したときも同じ欄で、人と日を選び直せる。空いている
  マスはホバー / フォーカスで「+」を出す (画面だけ。紙面には出さない)
- 年度のまとめの行ごとに「＋ 入れる」(その人の欄を開く)、月の見出しはその月の表へ
- **外から入る欄を開くのは App の `openLeave({name?, date?})` の 1 か所**
  (`leaveFocus` → LeaveView の `focusRequest` / `onConsumeFocus`。引継ぎメモの
  focusRequest と同じ形)。ダッシュボードの「今後7日の休暇」は 1 行ずつ押せて
  (その人・その日の欄へ) 「＋ 入れる」(人を選ぶ欄へ)。カード全体はボタンにしない
  (中にボタンを並べるため)。講師の月間のダイアログの「有給・半休の画面で…」と
  Cmd+K の「有給・半休を入れる」も openLeave を通す。**新しい導線を足すときも
  openLeave を通す** (画面に直接 setView しない — 入れる欄が開かない)

教員用の年間カレンダー (常勤の公休、2026-10-16):

- 予定表の Excel に入っている「2026年度カレンダー」の**「土日 休み」「日月 休み」の列**
  (「1」= その型の常勤の公休。年間 105 日) を年度ごとに取り込み (`staffLeave.calendars`)、
  人ごとの**休みの型** (`staffLeave.workPatterns`、講師の所属と同じく「この年度から
  この型」の変更だけ。"none" = 型なし) と合わせて**その人のその日が公休か**を出す
  (`publicOffOf`)。月の表のマスに薄い「休」、日付の見出しに 祝=祝日 / 休=塾の休み /
  半=教員半休 / ・=行事、年度のまとめに「休みの型」(選ぶ) と「公休」(年間の日数)
- **期間でまとめて入れるときは公休を除く** (`offDayPredicate` → `leaveRangeDates` の
  `isOff`)。カレンダーと型がそろわない年度・人は従来どおり日曜を除く。複数日の欠勤登録の
  「有給・半休にも記録する」も人ごとに同じ判定 (App の `leaveOffDay`。人で日数が違えば
  内訳を出す)。**公休の日に有給を数えない**のが狙い (土日休みの人の 1 週間の有給は 5 日)
- 公休の日の記録は消さず「公休の日」と印を出すだけ (入れたものは人が決めたこと)
- 取り込みは有給・半休の画面の「📅 年間カレンダー」(Excel を直接読む。読み取りは
  `utils/yoteihyo` を `import()`) と、予定表チェックの「有給・半休に取り込む」の 2 か所。
  同じ年度は入れ替え、6 秒の「元に戻す」は控えた年度のカレンダーだけを戻す
  (`restoreCalendars`)。保存は staffLeave と同じ adminData/
- calendars / workPatterns は**空ならキーごと持たない** (取り込む前の保存値・テストの形を
  変えない)。読む側は `leave?.calendars || []`
- 前の年度のカレンダーを翌年度に使わない (祝日も塾の休みも年度で違う)。翌年度は
  その年度の表を取り込み直す

所属で講師を分ける画面 (2026-10-16):

- **サイドバーの講師一覧**は、所属を誰か分けていれば 現役部 常勤 → 現役部 非常勤
  (バイト以外) → バイト → 予備校部 (教科別) の順 (`useTeacherGroups.buildTeacherGroups`、
  年度は今日)。**誰も分けていなければ従来どおり** (機能を使わない人の見た目を
  変えない)。現役部 常勤の人はコマが無くても並べる。グループの `section`
  ("genyaku" / "yobiko") でサイドバーが「現役部」「予備校部」の見出しを挟む
- 講師管理の「担当教科・よみ」タブ (旧「常勤講師」タブ。中身はバイト以外の全講師で、
  予備校部の非常勤も含むので改名した) は名前の横に今年度の所属を出す

## 講師メモ (季節をまたぐ先生ごとの事情、2026-12-03)

講師管理の「📝 講師メモ」タブ (`components/views/staff/TeacherProfilesTab.jsx` +
`utils/teacherProfiles.js`)。自由記述のメモ・フラグ・担当したい / 避けたいクラスを先生ごとに
1 か所に持ち、講習時間割作成が読み取り専用で使う (毎季の講習の講師マスタに書き直さない)。

- 保存は **appData の `genyakubu-teacher-profiles`** (`[{name, memo?, flags?, priorityClasses?,
  ngClasses?}]`。名前を RTDB のキーにしないため配列)。teacherKana と同じく名前で持つ
  (時間割のコマにしか出ない常勤にも付ける)。閲覧は全員、書き換えは管理者。バックアップに含め、
  データの初期化では消さない。並びはよみ順 (`sortTeacherNames`)
- フラグは **`TEACHER_FLAGS` の 1 か所** (generous 多めに入れてよい / streakExempt 連続出勤の
  上限の対象外 / threePlus 1日3コマ以上OK / unused 基本使わない)。講習側の効き方:
  - unused → `planningHints.resolveTeacherUsage` の既定が「使わない」(**講師マスタで使い方を
    明示した講師はそちらが優先**)
  - streakExempt → `resolveStreakRules` / `computeStreakViolations` が外す (違反に出さない・
    自動作成の制約にもしない)
  - threePlus → 方針のチェック「2コマ連続」の 3 連続を違反にしない
  - generous → 自動作成で優先クラスと同じ組 (先に試す)。**解けるかは変えない** (試す順だけ)
  - 講習側は `utils/teacherProfileHints.flagMapFromProfiles` (worker には名前の配列で渡す)。
    **画面ごとに講師メモの配列を読み直さない** (PlanningContext の `profiles` / `flags`)
- 担当したい / 避けたいクラスは、講習の講師マスタの「📝 講師メモを取り込む」と新しく季節を
  作るとき (始め方の写す / 作り直す) に**優先クラス / 担当不可クラスへ足すだけ**
  (`applyProfileClasses`。外さない。担当不可に入ったクラスは優先クラスから外す = 担当不可が
  勝つ。講習の講師マスタに居ない講師は飛ばす。クラス名は名前のまま写す = どのタブにも無い
  名前は効かないだけ)。読み込みのたびに自動では当てない
- 出る場所: 講習の講師プルダウン (📝 と説明)・セルの下の 📝 (紙面には出さない)・講師マスタの
  目印・出勤可能調査の回答の画面・講師の月間 (**管理者だけ・no-print**。月間は画像にして
  バイトへ送るので先生の事情を広げない)

## 講師の不在期間 (2026-11-19、P2-6)

「福武先生が 1/4〜1/22 不在」を 1 か所に登録する (サイドバー「🧳 講師の不在期間」
(講師・スタッフ)、`components/views/TeacherAwayView.jsx` + `utils/teacherAway.js`)。
以前は担当変更 (期間限定) / 複数日の欠勤登録 / 欠勤組み換えの 3 通りしかなく、どれも
講習時間割作成に伝わらなかった (休む側の講師が講習の自動作成で入りうる)。

- 形は **講師 1 人 × 開始日 × 終了日 (× メモ)** (`teacherAways`、`LS.teacherAways`、appData、
  schema v30)。講師は「・」で何人でも書けるが 1 人 1 件で作る。終了日の空欄 = 1 日だけ
- **予定の目印であって授業は動かさない**。代行レコード・担当の切り替えは作らない
  (有給・半休が代行を作らないのと同じ)。登録画面が期間の授業を並べ、担当変更 /
  欠勤登録へ値を入れて開く (App の `openTeacherChange` = 担当変更タブの `prefill`、
  `setMultiDayAbsence({teachers, fromDate, toDate, memo})`)。どちらにするかは人が選ぶ
- **期間の授業は `utils/teacherAwayLessons.listAwayLessons`** = 授業時間の集計と同じ
  `computeTeachingMinutes` の結果からその講師の分 (代行・担当変更・振替・休講・表示期間を
  反映した後)。代行に入る予定・追加授業・講習・特訓も出す (担当変更では外れないので、
  ボタンは自分の通常授業があるときだけ)。**画面側で実施判定を書き起こさない**
- **講習時間割作成の自動NG は通常授業との重なりと同じ経路** (`hostData.teacherAways` →
  `utils/regularBusy.buildRegularBusy` が `RegularBusyItem` の `absence: true` として載せる →
  `autoNg.computeAutoNgByTeacher` がその日の**全時限** (時刻の無い時限も) を NG)。由来の
  短い表示は「不在」、理由は `describeRegularBusy` (「不在 1/4〜1/22 (研修)」)。
  `analysis.regularBusy` を渡している所 (Excel・自動作成・違反チェック・セルの表) には
  自然に届く。**講習側で不在期間を別に見に行かない**。講習の講師マスタに居ない名前は入れない
- 見せ方: 講師の月間 (日付の横の「🧳不在」と月の上の一覧)・週間 (週の上と列の見出し)・
  ダッシュボード (「今後7日の不在」)・欠勤組み換え (「この日に不在」の帯と代行ピッカーの
  「🧳 不在」)。**どれも no-print** (月間は画像にしてバイトへ送るので講師の事情を広げない)。
  代行候補から外したり並べ替えたりはしない (目印だけ。来られるかは人が判断)。
  タイムテーブル代行モードの候補にはまだ出していない
- 閲覧者も読める (代行を探す人が見る)。書き込みは管理者だけ。削除は cascade なしなので
  removeWithUndo。新しい id は画面を開いてから見た最大の id より後
- 開く導線は App の **`openTeacherAway({id} | {teacher})`** (月間・週間・ダッシュボード・
  欠勤組み換え・Cmd+K)。新しい導線もここを通す
- 有給・半休 (`staffLeave`) との違い: あちらは現役部 常勤の 1 日ずつの人事の記録 (adminData)、
  こちらは誰にでも付ける期間の目印 (appData)。「この講師にとっては休みの日」
  (`teacherDayOff`) とは独立 (不在期間の授業を代行にすれば、その日は「代行で休み」とも出る)
- バックアップに含める (無ければ現状維持)。データの初期化では消す (休講日・他校舎の授業と同じ
  時間割まわりの予定)

## 他校舎の授業 (2026-10-02 実装)

講師が別の校舎・学校で授業をする「行き先 × 曜日 × 時間 × 期間」
(サイドバー「🏫 他校舎の授業」、chord `g k`、`components/views/OffsiteLessonView.jsx`
+ `utils/offsiteLessons.js`)。「石原: 村上高松 火・木 14:50-15:40 10/1〜未定」。

- **Slot にも ExtraLesson にもしない** (専用の `offsiteLessons`、`LS.offsiteLessons`、
  schema v21)。Slot にすると塾の授業としてタイムテーブル・第N回・表示期間に
  並び、ExtraLesson にすると終わりの決まっていない毎週の予定を日付の数だけ
  作ることになる。**塾の授業ではない**ので第N回・表示期間・休講による授業
  停止のどれにも関与しない
- **1 件 = 講師 1 人**。フォームは「石原・片岡」を `splitTeacherField` で分けて
  1 人 1 件で作る (月間・代行候補の照合は完全一致)
- 時刻は `"14:50-15:40"`、**終了時刻未定は開始だけ `"13:30"`**、終了日未定は
  `endDate` 無し (RTDB は null を消す)。入力は `normalizeOffsiteTime` で
  全角・「〜」区切りを吸収する
- 休み: `skipDates` (先方の行事・冬休み。画面の「📅 日程」で日付ごと / 期間で
  まとめて) と、**塾の全体休講日は既定で休み** (学校も祝日は休みのため。
  `keepOnHolidays: true` で外す)。全体休講の定義は
  `scheduleHelpers.isFullDayHoliday` で、月間・日別・タイムテーブルの「休講日」と
  共有している。**片方だけ書き換えない**
- その日に行くかは `offsiteDayStatus` / `isOffsiteOnDate` の 1 か所。画面ごとに
  曜日・期間・休みを書き起こさない
- 出る場所: 講師別の月間 (「他」カード、`pushCards` に載せる。紙面の凡例にも
  「他」) / 週間 (曜日の列に通常コマと開始時刻順。休みの日は取消線で残す) /
  日別ダッシュボード・タイムテーブル・欠勤組み換え (`OffsiteLessonBanner`) /
  iCal エクスポート (RRULE + UNTIL + EXDATE) / Cmd+K。タイムテーブルは
  **日付を持つ表示 (ダッシュボード・代行モード) だけ** — 通常の表示の
  displayDate は「その曜日の直近の日」の代用なので日付ものは出さない
- **講師別月間の「代行で休み」等の日単位の判定に数えない** (`summarizeTeacherDayOff`
  の staying は塾の仕事だけ。特訓シフトは塾に来る仕事なので数える)
- 講師の重なり (`teacherConflicts`) には `opts.offsiteLessons` で role
  `"offsite"` の仮のコマ (id `"offsite:<id>"`・学年欄「他校舎」・科目欄が行き先)
  として入る。結果の Map は仮の id にも積まれるが、表示側は実在のコマ id で
  引くだけなので出ない。重なりは `offsiteOverlap` で見て、**確かに重なるもの
  だけ**を重なりに数える。終了時刻未定の予定の後に始まるコマは `"maybe"` =
  代行候補の注意書き (`teacherOffsiteMaybeAt`) だけ。警告にすると毎晩のコマに
  出続ける
- 代行の空き判定 (`chainSubstitution`) は**時刻ごとに外す** (`isAwayAtOffsite`)。
  `isFreeAllDay` (塾のコマが無い) の意味は変えないこと — 他校舎の時刻を
  busyTimes に入れると「全日空き」が「自分の休講コマの時刻だけ空き」に
  縮んで、夜のコマの代行候補から消える
- **移動時間 (`travelMinutes`、任意・片道の分)** を入れた予定は、時間帯が
  重ならなくても間が移動時間より短いコマを `"travel"` として扱う
  (`offsiteOverlap` の第 3 引数。予定からは `offsiteClashOf(rec, time)`)。
  `"overlap"` と `"travel"` はどちらも「その時間は塾に居られない」=
  `isOffsiteClash` で同じに扱い、文言だけ「移動が間に合わない」に変える。
  **重なり・代行の空き判定で `offsiteOverlap(rec.time, …)` を直に呼ばない**
  (移動時間が抜ける)。終了時刻未定の予定は前のコマにだけ移動を見る
- **講習時間割作成への取り込み** (`utils/offsiteBuilderImport.buildOffsiteSessionItems`
  + 講習の ⚙ 設定 →「講師不在・NG」の `OffsiteImport`)。講習の日付ラベルを
  `builderLessons.resolveDateLabelYmd` で年つきに解決し、その日に行く予定を
  他学年セッション (時刻つき = 自動 NG) にする。移動時間は前後に足す。
  **ボタンを押したときだけ**取り込む (自動同期しない。講習側の正は講習の
  project)。講習の講師に居ない名前は取り込まず名前を出す。本体のデータは
  `BuilderApp` の props → `contexts/hostDataContext` で読み取り専用に渡す
- 行き先・時間の入力候補はこれまでの入力から (五十音 / 開始時刻順)。使用頻度で
  並べない (A18)
- 削除は cascade なしなので removeWithUndo。閲覧者も読める `appData/` に置く
  (講師の予定で、管理者限定にする理由が無い)

## 授業時間の集計 (2026-10-03 実装、旧「講師比較」を置き換え)

給与を「分」で計算する講師のために、期間内に講師ごとに**実際に教えた**時間を
一覧する画面 (サイドバー「⏱ 授業時間の集計」、chord `g j`、
`components/views/TeachingMinutesView.jsx` + `utils/teachingMinutes.js`)。

- **誰がその日に教えたかは本体の判定に委ねる** (`computeTeachingMinutes`)。
  対象コマの絞り込みは日別ダッシュボードと同じ (isOffForGrade・
  `isSlotCancelledOnDate`・時間割の有効期間・`isSlotBeyondCutoff`)、担当は
  `activeTeachersOnDate` − 代行 / 欠勤レコードのある人 + 代行者
  (`teacherConflicts.collectTeacherAssignments` と同じ決め方)、時刻は
  `buildAdjustmentIndex` の実効時刻。**画面側で独自の実施判定を書き起こさない**
- 振替は**振替先の日**に数える (一覧は `collectIncomingReschedules`、担当は
  `adjustmentDisplay.rescheduleTargetTeachers`。振替先の担当が元の担当と違えば
  代行として数える)。合同で吸収された側は数えない。代行者が元講師と同じ
  レコードは担当のまま
- **日付を指定して登録したもの (振替で入るコマ・追加授業・講習) は表示期間の
  外の日でも数える**。月間カレンダーは全学年が表示期間外の日 (「未確定」) に
  振替・追加授業を出さないが、夏休みの補講のように実際に行った授業が給与から
  黙って消えるため。数えた上で「表示期間外の日」と印を付けて知らせる
- 代行の 4 状態は `substituteState` で読む: 代行者が付いたもの (依頼中も) は
  代行者の時間、**代行なしで確定は誰にも付けず知らせない** (残りの担当者で
  回す意図どおり)、**代行未定は誰にも付けず一覧で知らせる** (給与を締める前に
  片付けるべきデータ)。依頼中 (未確定) の代行も件数を出す
- **黙って二重に払わない / 黙って落とさない**。決めきれないものは数えた上で
  一覧で知らせる (`issues`): 元講師がその日の担当にいない代行レコード (隔週の
  週違い・後から講師を変えたコマ。担当と代行者の両方に数える)・同じ講師の
  同じ時間の重なり (1 人で 2 教室もあるので両方に数える)・相手の読めない
  「隔週」の B 週 (主担当に数える)・終了時刻なし (0 分にしない)
- 追加授業・講習 (`koshuLessons` の kind="koshu" だけ)・**特訓シフト**
  (月間カレンダーと同じくテスト期間の範囲内の日だけ、校時ごと) も種別を分けて
  数える。**他校舎の授業は塾の授業ではないので数えない**
- 分は「開始-終了」の差。終了時刻の読めないコマは **0 分にせず件数を出す**
- **「合計に含める」種別**を画面で選べる (講習・特訓を別の単価で払う運用)。
  種別ごとの分は常に全部持ち、合計・コマ数・出勤日数は
  `summarizeTeacherRow(row, included)` で選んだ種別だけから出す。外した種別は
  列を消さず「(合計外)」と出す。明細 CSV は全行に「合計に含める」列を付ける
  (Excel で絞れば合計と突き合わせられる)
- 今の時間割では絞らない (日付ベース。`slots` は全コマを渡す)
- 締め日・選んだ講師・合計に含める種別は localStorage (`LS.teachingMinutes*`。
  人が明示的に選んだ表示の好み)。使用頻度で講師を並べ替えない (A18)。見ている
  期間は sessionStorage (`SS.teachingMinutesPeriod`) — 講師名から**その月の**
  月間を開き (`selectTeacher(t, {month})`)、戻ってきたときに今月へ戻らないように
- 選択ボタンに並べる講師は時間割の全員 + 隔週の相手 + バイト + 期間内に授業の
  あった人 + 選んである人。**月によって一覧から消えて選択が黙って外れない**
  ようにするため (代行や特訓だけのバイトは月によって授業が無い)
- 日付列は上限 (400 日) で**打ち切りながら作る** (`datesInRange`)。全部作って
  から切ると、終了日に 5 桁の年を打たれただけで固まる
- 印刷はトップバーの 🖨 (popup 系統)。操作部は `no-print`。見出し (h2) に期間と
  選択を書いて紙面に載せ、印刷ジョブ名は `data-print-title` (上の「印刷システムの
  二系統」)

## バイト出勤表 (給与用、2026-10-23 実装)

バイトの給与 (出勤日数 × 単価) の月の表 (画面は日数まで。金額はパスワード付きの Excel だけ)。手で作っていた
`アルバイトコマ数YYYY.M.D-M.D.xlsx` をアプリのデータから出す。授業時間の集計の
タブ (`constants/minutesTabs` の `MINUTES_TABS`。サイドバーの子項目・メインメニュー・
Cmd+K「バイト」「出勤」「給与」から直接開く。タブは App が持つ = `minutesTab`、
sessionStorage `SS.teachingMinutesTab`)。画面 `components/views/PartTimeAttendanceSheet.jsx`、
数え方 `utils/partTimeAttendance.js`、Excel `utils/partTimeAttendanceExport.js` (dynamic import)。

- **授業は `computeTeachingMinutes` の rows をそのまま使う** (集計画面と同じ結果を
  親から渡す)。出勤表の側で授業を拾い直さない
- **出勤日数 = 1 日の「時間の離れたかたまり」の数** (`countDayAttendance`)。開始時刻順に
  並べ、前の授業の終わりから次の開始までが `gapMinutes` (既定 60 分、ちょうど 60 で別) 以上
  空いたら別のかたまり。**コマ数は関係ない** (連続 3 コマ = 1、離れた 1 + 1 = 2)。種別が
  混じっても時刻だけで分ける。既存の「出勤日数」列 (`summarizeTeacherRow().days` = 日付の
  数) は変えていない — 2 つを混ぜない
- 「要確認」(数はルールどおり、印だけ): かたまり 3 つ以上 / 時刻の読めない授業 (開始なしは
  かたまりを作らない。時刻のある授業が無い日は 1。終了なしは開始を終わりとみなす)
- 合計に含める種別は集計画面と**同じ選択** (`LS.teachingMinutesIncluded`)。締め日は
  **タブごと** (`LS.partTimeAttendanceClosingDay`、既定 20 日)。タブを切り替えたとき、
  「◯月分」で見ていたら同じ月をそのタブの締め日で作り直す。**画面を離れて別のタブで
  開き直したときも同じ** (見ていた期間 `SS.teachingMinutesPeriod` にタブを持たせ、
  授業時間の 10/1〜10/31 のままバイト出勤表を出さない)。バイト出勤表から始めると
  **締め終わった最新の月分** (`latestClosedPeriodYm`。給与を締めるのは締め日の後)
- **1 日ずつの手での上書きはこの端末だけ** (`LS.partTimeAttendanceOverrides`、期間キー
  `開始日_終了日`、新しい方から 12 期間)。appData に書き戻さない (依頼どおり。閲覧者は
  appData に書けない)。単価・空き時間・書き出しの種類も端末ごとの好み (A18 とは別物)
- **画面 (と紙面) には金額・単価を出さない** (2026-10-23、生々しすぎるとの判断)。画面は
  日数まで。表データ (`buildPartTimeAttendanceSheet`) も金額を持たない。**金額・単価の列を
  画面に戻さないこと**。単価を見せて入れるのは Excel の書き出しのダイアログ
  (`AttendanceExportDialog`) で「金額入り」を選んだときだけ
- **Excel は書き出すときに 2 通りから選ぶ**: 金額なし (単価・金額の列なし、鍵なし、
  `…_日数のみ.xlsx`) / 金額入り (**開くのにパスワードが要る**、手で作っていた表と同じ名前)。
  金額入りは Excel の「ドキュメントの暗号化」と同じ ECMA-376 Agile Encryption
  (`utils/officeEncryption.js`: AES-256 + SHA-512 × 100000 + HMAC、OLE2 コンテナも自前。
  exceljs に暗号化が無いため)。**シート保護 (列を隠してロック) にしない** — 暗号化では
  ないので中身を unzip すれば読める。**金額入りを鍵なしで作る経路を足さない**
  (`buildPartTimeAttendanceFile` がパスワード無しの金額入りを止める)
- **金額入りのパスワードは管理者が決めて固定する全員共通の設定** (2026-10-23、
  `utils/partTimeAttendanceSettings` の `{ excelPassword }`、`LS.partTimeAttendanceSettings`、
  appData、`database.rules.json` に列挙)。書き出す人はパスワードを入れない。決めるのは
  書き出しのダイアログの管理者だけの欄 (`ExcelPasswordSetting`、canUseAdminData のとき =
  App の `onSaveAttendanceSettings`)。閲覧者にはパスワードそのものを見せない。決まるまでは
  金額入りを選べない
  - **強さは問わない、との判断** (日数と単価が分かれば誰でも計算できる金額を、生々しいので
    隠しておく程度の目的)。経理 (閲覧者) の端末でも金額入りを書き出すので adminData には
    置けず、閲覧者も読める appData に置いている (技術的には閲覧者も読める)。秘密を守る
    用途に流用しないこと。コードに既定のパスワードを書かない
  - バックアップ (エクスポート / インポート) には含めない (配りやすいファイルにパスワードを
    書かない)。データの初期化 (データ管理 / ErrorBoundary) でも消さない
  - 空にして保存 = パスワードを外す (`{}` を保存。RTDB の空は useSyncedStorage のマーカー)
  - SHA-512 の 100000 回は WebCrypto で 1 回ずつ await すると 4 秒以上かかるので同期の
    SHA-512 を持つ (Node で約 1.2 秒)。定数は素数の平方根・立方根から計算している。
    AES・HMAC・乱数は WebCrypto
  - テストの復号は Node の crypto で別に書いたもの (`utils/officeEncryptionTestUtils.js`)。
    2026-10-23 に msoffcrypto-tool (復号・HMAC 検証) と LibreOffice (パスワードを入れて
    開き、式の再計算) でも確かめた
- **閲覧者 (経理) も使う** — 出勤表を出すのは経理のことが多い。サイドバー・メニューの項目に
  adminOnly を付けない、画面・Excel・🖨 を権限で出し分けない (`mainMenu.test.js` が見ている)
- 行 = `partTimeStaff` (講師管理のバイト一覧の並び順)。授業の無いバイトも 0 で出す
- 担当の目安 (「（火H2・水T3）」) は期間中に有効な通常の時間割から (`buildDutyHints`):
  中学 = T・高校 = H・中学のプレップ = P、学年をドットで。講師は `splitTeacherField` +
  `biweeklyPartner` (B 週の相手も担当)
- Excel は手書きの様式: 1 行目 表題・年 (表題がはみ出す分を空けて日付の 8 列目)・単価
  (1 セル、金額入りだけ)、2 行目 月、3 行目 日、4 行目 曜日、月の切れ目に空の列。A 列
  「◯◯ 先生」+ 改行して担当の目安。**日数 =SUM、金額 =日数 × 単価セル、合計 =SUM の式**
  (出力後に Excel で直しても合う)。A4 横・幅 1 ページ・1〜4 行目の繰り返し
- 印刷は 🖨 (popup 系統)。`.pt-attendance-sheet` があると `printStyles` が A4 横 +
  横スクロール・先頭列固定を外す CSS (`attendancePrintCss`) を入れる

## バイトのカード忘れ (2026-10-27 実装)

バイトが出退勤のカード (塾の別のシステム) を通し忘れた日の記録。給与の締めで経理が
カードの記録とバイト出勤表を突き合わせるとき、カードの記録が無い日の理由が分かるように
する (`utils/cardForgets.js` + `components/CardForgetDialog.jsx`)。

- **1 人 × 1 日で 1 件** (`cardForgets`、`LS.cardForgets`、appData、schema v27)。入れ直しは
  置き換え。`missing` = 打刻できなかったもの (出勤・退勤 / 出勤だけ / 退勤だけ)、実際の
  時刻 `inTime` / `outTime` は任意で、**打刻できなかった側だけ持つ** (normalize が落とす)。
  空の値はキーごと持たない
- **出勤日数は変えない** (授業から数える)。セルの印・一覧・Excel の塗りとメモだけ。
  カード忘れで日数を足す / 引く仕組みにしない (日数を直すのは出勤表の手での上書き)
- **書くのは管理者 (責任者)、読むのは全員** (経理は閲覧者)。閲覧者は appData に書けないので、
  記録の導線は全部 `isAdmin` のときだけ。バイト本人が記録する形にするなら Firebase の
  ルールから考え直すことになる (今の権限では書けない)
- 記録のダイアログは App の **`openCardForget({name?, date?})` の 1 か所**から開く
  (サイドバー「今日の対応」の `action: "modal"` = `cardForget`・メインメニュー・Cmd+K
  「カード忘れ」「打刻」「タイムカード」・講師の月間の 💳・バイト出勤表のセル / 一覧 /
  ツールバー)。画面は移らない。ダイアログは遅延読み込み (その日の授業を
  `computeTeachingMinutes` で拾うので、集計のモジュールを本体に持ち込まない)
- ダイアログの人の並び: **その日に授業がある人 (時間帯つき) → その他のバイト**、それぞれ
  よみ順。時間割と代行・振替から決まる並びで、使用頻度・履歴は使わない (A18)
- 保存・消すは 6 秒の「元に戻す」(cascade の無い操作。戻すのは控えた (人, 日) だけ =
  `restoreCardForget`。有給・半休の restoreLeaveRecords と同じ考え)
- **バイト出勤表**: セルに 💳 + 橙の枠 (紙面にも出るよう outline)、表の下に期間の一覧
  (無い期間も「ありません」と書く。紙面にも載せる)。一覧には **バイト一覧にいない人の
  記録・出勤 0 の日の記録も黙って隠さず注意を添える** (`cardForgetSheetNote`)。Excel は
  セルの塗り + セルのメモ、合計の 1 行下を空けて一覧 (表の幅で結合)。数・式は変えない
- **講師の月間**: 日付の横に「💳カード忘れ」の印 (誰にでも見える)。**no-print** — 月間は
  画像にしてバイトへ (グループにも) 送るので本人の勤怠の記録を広げない。経理が刷る紙は
  バイト出勤表。管理者には今日までの・その講師のカードがある日の日付の横に 💳 (記録する)
- データの初期化 (データ管理 / ErrorBoundary) では消さない (給与の記録。有給・半休と同じ)。
  バックアップには含める (無ければ現状維持)
- 講師名の並びには `compareJa` を使わない決まりなので、`cardForgetsInRange` は名前の
  比べ方を受け取る (出勤表は表の行の順、ダイアログはよみ順)

## 予定表チェック (2026-10-09 実装)

学校から届く予定表 (Excel) とシステムの休講・振替の登録を突き合わせる画面
(サイドバー「📑 予定表チェック」(時間割管理の下)、chord `g y`、
`components/views/YoteihyoCheckView.jsx` + `utils/yoteihyo/`)。読むのは
**高校部の予定表 (高1・高2 / 高3、`highSchoolSheet`) と中学部の予定表 (中1・中2 /
中3、`middleSchoolSheet`、2026-10-16)** と**教員用の年間カレンダー
(`annualCalendarSheet`、2026-10-16。下の「教員用の年間カレンダー」節)**。

- **.xls は自前の読み取りで読む** (`xlsReader.js` = BIFF8。.xlsx は `xlsxReader.js`
  で exceljs。形式は拡張子ではなく先頭バイトで見分ける)。要るのは値だけでなく
  **セルの塗り** (灰色 = 休講、黄色 = 変更・振替、赤 = 休校・祝日の行) と結合。
  exceljs は .xls を読めず、SheetJS は npm 版が 0.18.5 で止まっていて既知の
  脆弱性があり、新しい版は SheetJS の CDN からしか入らない (作業環境・CI から
  取れない) ので足さない
- **壊れた・細工されたファイルで固まらないこと** (読み込みはメインスレッド)。
  シートの走査は実際にあるセルだけ (`sheetGrid` の `cells()`)、結合はセル単位に
  展開しない (行ごとの索引 + 何百行にもまたがる結合は別に並べる)。
  **`maxRow × maxCol` の升目をなめるループを書かない** — 65535 行目のセル 1 つや
  シート全体を覆う結合 1 つで数十秒止まった。CFB はセクタの大きさ・FAT の数・
  DIFAT の循環・途中で切れたストリームを確かめる
- **塗りの色は XFEXT (Excel 2007 以降が書く本当の色) を XF の色番号より優先**する。
  色番号は近い色の目安でしかなく、学校の予定表では 969696 と読んでいたセルの
  本当の色が a6a6a6 / bfbfbf、c0c0c0 が d9d9d9 だった (色の計算は `colors.js`。
  テーマ色の明るさは Excel と同じく HSL の明度に掛ける)。休講の灰色は
  「白、背景 1、黒 + 基本色 15〜50%」まで (`isGrayFill`、f2f2f2 などのごく薄い
  灰色は含めない)。.xlsx のテーマ色はブックのテーマ (theme1.xml)、.xls の
  テーマ色は Office 既定の配色で読む (THEME レコードは読まない)
- 授業の印の記号は**文字の一覧ではなく範囲**で見る (図形・記号の U+25A0〜27BF と
  「〇」)。学校によって「★■」のように一覧に無い記号を使い、黙って授業が消えた
- 利用者に見せるエラーは日本語 (`errors.WorkbookError`)。それ以外の例外
  (exceljs の英語のエラーなど) は `workbookFile` が「ファイルが壊れているか…」に
  包む。パスワード付き (.xls の FILEPASS / .xlsx の EncryptedPackage) と Excel 95 は
  理由と直し方を出す。日付は 1950 年以降だけを日付にする (書式「d」の日の列の
  1〜31 が 1900 年 1 月にならないように)。曜日だけの書式 (「aaa」) の数値は曜日の
  文字として読む
- **学校の予定表そのものはリポジトリに入れない** (生徒向けの行事や学校名が
  載っている)。テストは形だけ写した合成の表 (`utils/yoteihyo/testUtils.js`) と
  合成の `.xls` (`utils/yoteihyo/testdata/`、作り方は同じ場所の README)
- **自動では何も書き換えない**。食い違う日と直す案を出し、人が押したときだけ
  既存のモデル (休講日 / コマ休講 = `adjustments` の cancel) を足す。予定表用の
  データの形は作らない。登録は 1 日ずつ / 表示中をまとめて (確認ダイアログ。
  今日より前の日が入っていれば第N回が変わると知らせる) の 2 通りで、どちらも
  6 秒の「元に戻す」(cascade の無い追加なので removeWithUndo と同じ扱い)。
  **書き込みは updater で、書き込む時点の配列から足す分と id を決める**
  (`newHolidaysFor` / `newCancelsFor`)。確認の間に他の端末で足された休講日を
  古い配列で上書きしない
- **システム側の実施判定は既存の関数に任せる** (`compare.systemSlotStatus` は
  時間割の有効期間・`isSlotBeyondCutoff`・`isSlotHeldOnDate` に委ね、理由の文言
  だけ作る)。画面側で独自の実施判定を書き起こさない。開講日 1 限のオリエンは
  授業のある日として比べる (予定表もその日は授業)。振替は adjustments の
  reschedule を見る (出ていく側は `buildAdjustmentIndex` と同じ条件、入ってくる
  側は `collectIncomingReschedules`)
- 比べるのは講座の**いつもの曜日** (予定表で 3 回以上、かつ最多の曜日の 1/4 以上
  ある曜日) だけ。それ以外の曜日の授業は振替として、システムに入ってくる振替・
  追加授業・その曜日のコマの授業があるかを見る。注記「←12/7(月)の振替→」から
  振替元を読んだら (`parseSourceDate`)、**振替元の曜日のコマが全部この日へ
  振り替えてあるか**まで見る (1 コマだけ振り替えて残りが振替元に残るのを見逃さない)
- **振替元の日には休講日・コマ休講の案を出さない** (`buildDayPlans` の `moves`)。
  予定表では休校でも、その講座のコマは日まるごと振替で移すのが正しい直し方。
  休講日を先に入れると日まるごと振替の対象から外れ、第N回も振替元の日で
  数えられなくなる (振替なら振替元の日付で数える)。カードには日まるごと振替を
  振替元・振替先を入れた状態で開くボタンを出し (`DayRescheduleDialog` の
  `initialSourceDate` / `initialTargetDate`)、まとめて登録にも入れない。
  **振替そのものは作らない** — どのコマを移すかは日まるごと振替の画面で人が見る
- 比べる日は、**システムの表示期間・時間割の期間の中と、その外側 10 日まで**
  (`compare.OUTSIDE_MARGIN`。開始日・終了日のずれを拾う)。それより外は
  「比べていない期間」として画面に出す (黙って減らさない)。**予定表の学期の
  切れ目で比べる範囲を決めない** — 冬休みは空きが 2 週間ほどしかなく、
  2学期と 3学期が 1 つにつながって、12 月に 3学期の全日が「終講後」と出た。
  比べる日の窓は表示期間 (`getSlotCutoffRange`) と時間割の期間だけで決める。
  `isSlotBeyondCutoff` は不定期のコマの実施日でない日も窓の外にするので使わない
  (実施日の間が「比べていない期間」に入る)。比べていない期間は学年の組ごとに、
  重なる・続く期間をまとめて講座の数を添える (`groupSkippedRanges`)
- 直す案 (`compare.proposeFixes`) は**高校部の休講日で表せるものを優先**する:
  高校部まるごと → 学年 → 学年 × 対象クラス (科目名の頭の語 / 頭の 2 文字 /
  括弧の前 / 科目名そのもの) → どれでも表せなければコマ休講。
  **休講日が当たってはいけないコマは、その日に時間割が有効な同じ曜日のコマ全部**
  (中学部・予定表に無い講座、**今たまたま休みのコマも含む**)。今授業がある
  コマだけを守ると、隔週の B 週のコマに休講日が当たって A/B が入れ替わり
  (`isSlotCancelledForBiweeklyShift`)、テスト期間・終講後のコマは後で期間を
  変えたときに休講日で黙って消える。案は必ず `isSlotCancelledByHoliday` で
  確かめ、当たるなら全部コマ休講に倒す。**代行・合同・移動のあるコマにはコマ休講を
  置かない** (欠勤組み換えと同じ排他。「手で直す」と出す)。休講日で止めるコマに
  それらがあれば「注意」として出す (休講日を登録した後に外す)。同じ日・同じ対象の
  休講日、同じコマのコマ休講が既にあれば足さない。休講日の名前は予定表の休校の
  行の文字、無ければ「休講 (予定表)」(どこから来た休講日か一覧で分かるように)
- 予定表で授業があるのにシステムで休みの日は、理由 (どの休講日・テスト期間・
  コマ休講か) と「休講日を開く」(管理者だけ) を出すだけ。**休講日の削除・縮小は
  案にしない** (他の日・学年にも効くので、休講日の画面で人が決める)。ただし休講日で
  休みのコマには「この日はこのコマだけ授業あり」(休講日の例外。`addHolidayException`、
  そのコマ・その日だけ) の案を出し、不定期のコマの実施日でない日には「実施日に加える」を
  出す (どちらも 6 秒の「元に戻す」。元に戻すは足した休講日からだけ例外を外す)
- 予定表の講座 → システムのコマ (`学年|科目名`) は `courseMapping.suggestMapping`
  が自動で当てはめる。**比べるかどうかは `courseMapping.mappingStatus` の 1 か所**
  (突き合わせと対応表で共有)。ok 以外は比べず、「コマが見つからない」「今の時間割に
  無いコマを選んでいる」「いつもの曜日にコマが無い」は直してほしいものとして
  対応表の件数と結果の一覧に出す。比べない講座を「比べていない期間」に混ぜない。
  手で直した対応は**同期データ** (appData の `genyakubu-yoteihyo-course-mapping`、
  `[{course, subjects} | {course, skip}]` の配列。講座キーは RTDB のキーに使えない
  文字 (`/` など) を含みうるのでオブジェクトのキーにしない)。PC と iPad で共有し
  (2026-10-16)、書き換えは管理者だけ。旧版で端末に保存していた `LS.yoteihyoMapping` は
  **共有するまで同期データの下に重ねて使い**、対応を直したとき・「他の端末と共有する」で
  同期データへ移してから消す (同じキーで useSyncedStorage に切り替えると、後から開いた
  端末の対応が先の端末の値で上書きされて消える)。対応表では講座と違う学年のコマも
  選べる (`mappingStatus` は学年を見ない。予定表は高1・高2、システムは高3 の
  Speaking/Listening)
- **確認済み (対応不要)** は同期データ (appData の `genyakubu-yoteihyo-confirmed`、
  `[{date, course, fp, at}]`、`utils/yoteihyo/confirmations`)。講座は `courseIdentity`
  (学年の組 + 講座名、記号の講座は記号も) で識別し、**行・列の位置を使わない**
  (改訂版を読み直しても効く)。`fp` は確認したときの中身の目印で、**中身が変われば
  確認済みを無かったことにしてまた出す** (前の確認を添える)。既定では出さず
  「確認済みも表示」で出す (紙面も同じ)。確認済みは直す案・まとめて登録から外すが、
  振替元の日の案内 (休講日にしない) は確認済みも含めた全部の食い違いで決める
  (`buildDayPlans` の `allFindings`)
- 追加授業も授業ありとして照合する (`compare.extraLessonMatchesCourse`)。学年は
  「中1-高3」のような部をまたぐ範囲も `courseMapping.expandGradeLabel` で広げて
  重なりで見る (`timetable.expandGradeRange` は同じ頭の範囲だけ)。科目名は部分一致
  (2 文字以上)
- **予定表から終講日を設定** (`utils/yoteihyo/cutoffProposals`、管理者だけ): 比べられる
  講座 (ok) の最後の授業日を、そのコマのコース (utils/cohorts の id) の終講日の案に
  する。1 コースに講座がいくつも当たれば遅い方、今の終講日と同じ案は出さない。
  読み込んだ予定表の終わり 14 日以内まで授業があれば (年度末まである表を除く) 続きが
  あるかもしれないので既定では選ばない。書くのは選んで確認した後、`saveDisplayCutoff`
  の updater で (6 秒の「元に戻す」)
- 読み込んだ予定表 (ファイル名・シート・選んだシート) は **App が持つ**
  (`yoteihyoSession`)。「休講日を開く」で画面を離れて戻っても読み直さずに済むように。
  端末には保存しない。読み込みは後から選んだファイルが勝つ (連番で古い結果を
  捨てる)。読めなかったファイルは、前に読み込んだ結果を消さずに知らせる
- 既定で選ぶシートは今年度の高校部のシート。同じ学年の組で期間が重なれば
  教員用 (休講の灰色がある) → 改訂・訂正・変更 → ブックの左 の 1 枚。両方
  選んだときも重なる日は同じ順で先のシートを使う (`selectedInMergeOrder`)。
  今年度以外のシートは一覧で畳む (分け方は年度だけ。チェックで表をまたいで
  動かさない)
- 予定回数の点検は、シートの期間・シート名の月 (「【9-12月】」= 9/1〜12/31、
  `namedMonthRange`)・学期のどれかで数えて合えば一致とみなす
- 予定表そのものの点検 (warnings) は、曜日が暦と合わない・集計表の 1 行の記号どうしで
  印の数が違う (予定回数の点検は窓のどれかで合えば一致なので、これが無いと 8/28 だけ
  ★☆ の表を見逃す)・表の外に残った印 (凡例・注記・集計表・右に説明のある記号は除く)・
  シート名と題で期間が違う・凡例/見出しに無い塗りの色 (曜日ごと・列ごとの色分けは除く)。
  どれも実際にあるセルだけを回る
- **印刷はトップバーの 🖨 (popup 系統)**。紙面に載せるのは食い違う日の一覧と
  予定表の点検で、ファイル選択・シート一覧・対応表・ボタン・チェックボックスは
  `no-print`。印刷ジョブ名は一覧の見出しの `data-print-title`
  (「予定表チェック <ファイル名>」。日付入力が無いので既定だと「授業予定」になる)
- 表示期間設定のどの学年グループにも入っていない学年 (「高1高2」など) は
  表示期間も終講日も効かず、休みの期間にコマが出て食い違いに見えるので、別に警告する

### 中学部の予定表 (2026-10-16)

形は 2026 年度のシート「T1T2」「T3」(`utils/yoteihyo/middleSchoolSheet.js`)。月の
ブロックは高校部と同じ探し方 (`findDayBlocks` / `assignDates` を共有) で、ブロックの
中は見出しの結合で欄が 2 つ (「中1」「中2」/「本科コース」「附中コース」)。

- **授業の印は「記号 + 回数」**(「■21  英⑤」= そのコースの第21回)。記号の意味は
  表の題の凡例 (「中1…■：本科，◇：附中　中2…□：本科，◆：附中　☆：プレップ」。
  `parseMiddleLegend`: 「中N…」のあとはその学年、2 つ以上の空白で区切りが終わる)。
  凡例の名前に「附中」があれば学年を「附中N」にする (システムの学年と同じ書き方)
- **コースのキーは予定表を読み直しても変わらない形**: 欄 1 つのコースは
  `学年|sym:記号`、**2 つの欄をまたぐ記号 (☆ プレップ・★ 内申対策) は
  `中学|sym:記号`** (T1T2 と T3 の ☆ は同じ 1 コース。まとめるときに学年
  `sheetGrades` を足す)。キーに読み込んだシートの組み合わせを入れないこと
  (講座の対応・確認済みが鍵にしている)
- コースの欄の「※」= その日はそのコースの授業なし。どのコースかは**その欄の、その
  曜日がいつもの曜日のコース** (`courseWeekdays`。振替で 1 回だけその曜日に入った
  コースは含めない)。曜日の欄が黒 (3 学期は灰色) = 休日。黄色 = 振替・変更。凡例の
  色 (緑 = 公立中の定期テスト、橙 = 学習の診断) はその日の注記
- 備考は日付の入った行をその日の注記にする (直前の「＜…＞」を見出しとして添える)。
  「12/7(月)の授業を12/4(金)に振替」は両方の日の注記になり、振替元は
  `parseSourceDate` が読む。「休校」の注記があって印の無い日は休みの日
- **曜日が暦と合わない月 (前の年の曜日の書き残し) は比べない** (行の半分以上が
  合わないブロック。日付が 1 日ずれて読めてしまうため)。点検に出す
- システムのコマとの対応 (`courseMapping.suggestMiddleMapping`) は**科目名ではなく
  学年 × いつもの曜日**。名前のあるコース (プレップ・内申対策) は科目名に名前の語を
  含むコマを先に当て、残りは欄 1 つのコース → 学年の少ないコースの順に、その学年・
  曜日のコマを当てる (★ 中3 を ☆ 中1〜3 より先に)。対応表の候補は
  `courseGradeMatches` (学年をまたぐコースは「中1-3」のような共通学年も)
- 直す案 (`proposeFixes`) の休講日は**コマの学年の部** (中学部の予定表なら中学部)
- 予定表の第N回とシステムの第N回の食い違い (`compareSessionNumbers`、画面の
  「第N回の食い違い」) は**回数のカウンタが 1 本の講座だけ** (対応するコマの科目名が
  1 つ = プレップ・内申対策・マークテスト)。中学部の本科はシステムでは教科ごとに
  数えるので、予定表の「■21」(コースの 21 日目) と比べない。1 日に 2 コマで 2 回
  進んでいれば授業セットの「日数カウント」、最初から同じだけずれていれば
  「数え始め」、途中からなら休講・振替の登録を確かめる案内。**この画面からは
  書き換えない**
- 集計表の 1 行 (「金 ●★☆ 15」) の記号どうしの回数は、シートの中に加えて**まとめた
  学期全体でも比べる** (`checkPlannedGroupsInTerm`)。学期の頭が前のシートにある
  (【8-9月】の 8/28) と、シートの中だけでは合って見えるため
- 凡例に無い色の点検 (`checkFills`) は、文字の無い色見本の右に説明がある凡例
  (「■■■ 公立中学校定期テスト」) も説明のある色とみなす。Office の「80%」の薄い色
  (#e2f0d9) も色として見る

### 教員用の年間カレンダー (2026-10-16)

形は 2026 年度のシート「2026年度カレンダー」(`utils/yoteihyo/annualCalendarSheet.js`)。
月のブロックが横に 12 個 (4 月 → 3 月)、ブロックは [日][曜日][行事 (4 列結合)]
[土日 休み][日月 休み]。日付の行の下に月ごとの休日数、その下に年間の合計 (105)、
その下に凡例。

- 月のブロックの探し方は他の予定表と同じ (`findDayBlocks` / `assignDates` を共有)。
  **休みの型の列は見出しの「休」で読む** (型が増えても列があれば読む。key は見出しから
  「休み」と空白を除いたもの)
- **年度は「2026年度」の候補のうち曜日が暦と合う方**。2026 年度の表の右端に
  「2025年度カレンダー」の書き残しがあり、題 (findTitle) を信じると 1 年ずれる。
  書き残しは点検に出す
- 行事の欄の塗りの意味は**凡例から読む** (日付の行より下の、塗りのある文字。
  「予備校授業なし→現役生も休み」= closed、「予備校授業あり→現役生も授業可能」=
  open、「教員半休」= half)。橙 (#ffc000) は黄色の判定 (`isYellowFill`) にも当たるので、
  **色の範囲で決めない** (凡例の色と完全一致)。凡例に無い色 (模試の緑) は意味を付けない
- 曜日の欄が黒で日曜でない日 = 祝日 (行事の欄の文字が名前)
- 月ごとの休日数・年間の合計を「1」の印の数と比べて点検に出す。2026 年度は 1 月の
  「共通テスト※」(注記「※共通テストは，どちらか1日出勤」) の 2 日に両方印があり、
  表の数は 1 日少ない (= 印 106 / 合計 105)。※ の日を添えて知らせるだけで直さない
- 行事・注記の文字は **NFKC しない** (「チャレ④」「公立プレ③」の丸数字が数字になる)
- シートの読み取り結果は `analyzeWorkbook` の **`calendar`** に持ち、`parsed` (講座の表)
  には入れない (`selectedInMergeOrder` / 講座の突き合わせに混ぜない)。既定では今年度の
  カレンダーを 1 枚選ぶ
- **照合は日単位** (`calendarCompare.compareCalendar`): 授業の無い日 = 塾の休み + 「授業
  可能」の印の無い祝日。システムでその日に授業があるコマ (`systemSlotStatus`) があれば
  食い違いで、直す案は**全日休講** (休講日、部門 = 全部)。**予定表 (講座の表) の注記で
  振り替えている日 (12/7 → 12/4) は休講日にせず日まるごと振替の案内**
  (`collectMovesFromSheets`。選んでいない講座の表の注記も見る)。「授業可能」の祝日の
  全日休講・カレンダーに印の無い日 (日曜を除く) の全日休講は知らせるだけ (休講日の削除は
  休講日の画面で)。登録は 6 秒の「元に戻す」、書き込みは updater (`newHolidaysFor`)
- 「有給・半休に取り込む」(管理者で adminData を読める人だけ) は常勤の公休を有給・半休へ
  (`calendarForLeave` → App の `importLeaveCalendar`。上の「講師の所属と有給・半休」節)

## 特別イベントの種別と月間予定への表示 (2026-10-21 実装)

行事の登録は **Claude が予定表 Excel を読んでまとめて入れる**前提。種別ごとに
「講師の月間予定 (バイトに送る画像・まとめて印刷を含む) に出すか」を決める。

- **種別は `constants/specialEvents.js` の `SPECIAL_EVENT_TYPES` の 1 か所** (schema v24):
  school 🏫 学校の予定 / jukuTest 📝 塾のテスト / entrance 🎓 入試 / course 📚 講習 /
  parents 👪 保護者会 / staff 🏢 社内 / mock ✏️ 模試 (2026-10-22、schema v26) / other 📌 その他。
  `teacherMonth` が月間予定に出すかの既定値 (学校の予定・入試・模試は出さない)
  - **種別を足すときは必ずこの配列に入れる**。`migrate.migrateSpecialEvents` は未知の
    eventType を "other" に落とす。古い版を開いたままの端末も新しい種別を "other" に
    潰すので、リリースノートに「全端末で再読み込み」を書く
- **旧種別・タグの仮置きの寄せは `utils/specialEventTypes.upgradeSpecialEventType`**
  (読み込みの migrate とバックアップの v24 移行が共有。冪等なので毎回の読み込みで通る)。
  読み替えるのは旧種別 (trip/ceremony/festival/announcement) か other のときだけで、
  仮置きのタグ (`SPECIAL_EVENT_TYPE_TAGS`: 公立中・塾テスト・入試・講習・保護者会) が
  あればタグを優先し、**移したタグは消す**。学校名・部のタグ (「中学」「高松」) は残す
  (`utils/teacherTags` の講師ごとの導出に使う)。**種別をタグに入れない** — other の
  イベントに「講習」タグを付けると次の読み込みで course に寄る (意図どおり)。
  テスト期間 (`examPeriods`) のタグは同じタグ空間だが触らない
- **「講師の月間予定に出す種別」は全員共通の設定** (`LS.specialEventDisplay`、同期。
  `{ monthTypes: { school: false, ... } }`)。RTDB は空の {} を消すので
  `utils/specialEventDisplay.normalizeSpecialEventDisplay` を migrate に通して**全種別の
  真偽値を必ず持たせる**。エクスポート / インポート (無ければ現状維持) / 初期化
  (既定値に戻す) と database.rules.json に配線済み。切り替えは管理者だけ
  (特別イベント管理の見出しの下の 1 行。閲覧者には表示のみ)
- **判定は `EventVisibilityToggles.isSpecialEventVisibleInTeacherView` の 1 か所**
  (種別の設定 → 閲覧者の表示トグル・タグの絞り込み)。効くのは**講師別の月間
  (MonthView)・週間 (WeekView)** だけで、まとめて印刷・画像は MonthView を通るので揃う。
  **イベントカレンダー・ダッシュボードは全種別を出す** (全体を見る画面)。各ビューで
  種別の判定を書き起こさない
  - イベントカレンダーの「種別」チップは閲覧者の端末の絞り込み (`eventVisibility` の
    `specialTypeFilters`、タグと同じ「キー無し = ON / false = OFF」)。**読むのは
    カレンダーだけ** (`isSpecialEventVisibleInCalendar`)。講師の月間予定は全員共通の
    設定で決めるので、こちらを月間に効かせない。種別とタグのチップは別の行
  - `DEFAULT_EVENT_VISIBILITY.special` (特別イベントの既定表示) は false のまま。
    種別で絞れるようになったので既定 ON にするかは要相談
- **期間が `SPECIAL_EVENT_BAND_MIN_DAYS` (8) 日以上のイベントは、講師別の月間では
  日のセルに出さず月の上部の帯** (`.month-print-band`「この月: 📚 中3 直前ポイント
  1/12〜3/4」) にまとめる (`utils/specialEventDisplay.bandSpecialEventsInRange`)。帯は
  `.month-print-root` の中なので印刷・画像にも載る。紙面の規則は `printStyles.monthPaperCss`
  (印刷と画像で共有)。週間は直近 2 週間のイベントを 1 件ずつ期間付きで並べるだけなので
  帯は無い。イベントカレンダーは続きのバーのまま
- **講習の期間 (種別 course) は講師別の月間では本体の箱にしない** (2026-12-17。バイトが
  自分の授業と見間違えた)。日付の行の右上 (考査期間と同じ `.month-notice`。考査の下) に
  小さい青緑の字 (`.month-course-notice`)、セルの上の辺に 3px の線 (`.month-course-line`。
  紙面の CSS がセルの枠を上書きするので子の要素で引く)。**背景は塗らない** (背景の色は
  考査期間だけの意味)。本体に箱で残すのは講習以外の行事だけ。字は
  `specialEventDisplay.courseNoticeLabel` (特別イベントの「略称」`shortName` (講習だけ、
  まとめて登録の「略称」列) があればそれ、無ければ「直前ポイント → 直前P」「演習」を落とす。
  「講習」が無ければ頭に付ける)。時間などはメモ = ホバーの title。月の下に凡例
  (`.month-print-footnote`、紙面・画像にも)。「表示:」・講師の月間予定に出す種別はそのまま効く
  (同じ `specialEventsForDate` から分けているだけ)。週間は上の「イベント:」の帯に並べるだけで
  日の列に箱が無いので変えていない
- **📋 まとめて登録** (特別イベント管理の中、管理者だけ。`SpecialEventBulkImportDialog`):
  1 行目が見出しの TSV (`開始日 | 終了日 | 種別 | 名称 | 対象学年 | タグ | メモ` + 任意で
  `出典`) を貼り、「確認」で行ごとに OK / エラー理由 / 重複 (同じ名称・開始日・終了日。
  既定で飛ばす) を出してから 1 回の save (updater) で入れる。toast の「元に戻す」は
  足した id だけ消す。パーサは `utils/specialEventImport` (純関数)。前半の
  `parseTsvTable` / `parseFlexibleDate` (11/1 は年度から年を補う) / `parseGradeList` /
  `splitList` は特別イベントに依存しないので、**休講・追加授業のまとめて登録はこれを
  使って列の対応だけ書く**
  - 任意の `source` (出典) を持てる。一覧で出典ごとに表示 (期間に関係なく全件) /
    まとめて削除 (`useRemoveManyWithUndo`、cascade 無し) → 改訂版の予定表は「出典ごと
    消して入れ直す」。逆向きの「📄 表として書き出す (TSV をコピー)」は貼り戻すと同じ
    内容で読める形 (`specialEventsToTsv`)
  - 入口は画面の中のボタンだけ (サイドバー・メインメニュー・Cmd+K には出していない。
    「特別イベント」のセクションへはサイドバーから飛べる)。足すなら「サイドバーの導線」
- 特別イベント管理の一覧は月ごとの見出し + 種別のチップ (件数は期間・出典で絞った後)
- 未実装 (要相談): **対象学年での絞り込み** (その講師の現在の担当コマに対象学年が
  1 つも無いイベントを月間予定に出さない。担当コマは時間割から導出し、使用履歴は使わない)

## 年間カレンダー (予備校部 / 現役部、2026-10-21 実装)

月のカレンダーの 1 日の欄を**上 = 予備校部 / 線 / 下 = 現役部**に分けて並べる画面
(サイドバー「📆 年間カレンダー」(予定・休み)、`components/views/YearCalendarView.jsx` +
`utils/yearCalendar.js`)。他校舎の授業 (村上学園など) の段は**作らない** (来年度もあるか
分からないので要らない、との判断。2026-10-21)。

- **予備校部の予定は専用の `yobikoEvents`** (`LS.yobikoEvents`、appData、schema v25、
  `utils/yobikoEvents`)。**特別イベント (specialEvents) に部門の印を足して混ぜない** —
  特別イベントは講師の月間・週間・ダッシュボード・附属の授業予定など 20 か所近くが読むので、
  混ぜると予備校部の予定が現役部の画面に漏れる。**予備校部の予定を読むのは年間カレンダー
  だけ** (2026-10-21 確定: まずはカレンダーだけ。予備校部の講師の月間予定に出す案は保留)
- 予備校部の予定の種別は予備校部の年間行事予定表 (教員用) の凡例 (`constants/yobikoEvents`):
  休校日 / 月〜金出勤者休日 / 火〜土出勤者休日 / 登校日で授業のない日 / 入寮日 = **日付の
  数字の塗り** (名称は任意。書けば欄にも出る: 休校日の「スポーツの日」)、行事 = 名称を欄に
  出す。1 日に塗りが重なったら `rank` の小さい方 (休校日が最優先)
- **現役部の段は既存の記録を読むだけ** (`genyakuEntries`: 休講・テスト期間・特別イベント。
  特別イベントは全種別)。追加授業・振替などコマ単位のものは出さない (年間の見取り図には
  細かすぎる。日ごとの詳細はイベントカレンダー / ダッシュボード)。管理者はクリックで
  「休講・テスト期間・イベント」の編集へ (イベントカレンダーと同じ `setEventEditRequest`)
- 予備校部の予定の入れ方は特別イベントと同じく**表を貼ってまとめて登録**
  (`YobikoBulkImportDialog`。列: 開始日 | 終了日 | 種別 | 名称 | メモ (+ 出典))。
  予定表の写真・PDF は Claude が読んで表にする運用。読み取りの汎用部分は
  `specialEventImport` の `parseTsvTable` / `parseFlexibleDate` / `buildImportedEvents` を使う。
  出典ごとにまとめて削除できる (改訂版は出典ごと入れ直す)。削除は cascade が無いので
  removeWithUndo / useRemoveManyWithUndo
- 現役部の段のテスト期間は、授業を止めない期間に「[表示のみ]」、例外的に授業を行う日に
  「📖 授業あり」を添える (イベントカレンダーと同じ言い方。止める期間と同じ見た目だと
  その日は授業が無いと読める)
- 週は日曜始まり (イベントカレンダー・講師の月間と同じ)。期間は 1 / 3 / 6 か月と年度。
  見ている期間・表示する段は sessionStorage (`SS_YEAR_CAL_KEY`)
- **「年度」ボタンとまとめて登録の年度の既定は、今日ではなく見ている月の年度**
  (3 月に来年度の予定表を貼ると、今日の年度では 1 年早く入る)。12 か月の表示では
  ◀ / ▶ が 1 年ずつ動く。まとめて登録は日付に添えた曜日 (「4/8(水)」) が暦と
  合わない行をエラーにする (`yobikoEvents.weekdayMismatch`。年度の取り違えに気付く)
- 新しい id は**この画面を開いてから見た最大の id より後** (`allocId` / ダイアログの
  `idFloor`)。消した直後に足すと消した id を使い回し、6 秒の「元に戻す」が何もしなく
  なるため (removeWithUndo は同じ id があると戻さない)
- バックアップの検証 (`schema.isYobikoEvent`) は形だけを見る (終了日の欠け・知らない
  種別は `migrateYobikoEvents` が直す)。1 件のためにバックアップ全体を拒まない
- 印刷は PrintButton (window.print) 系統。1 か月 = 1 ページ (`.year-cal-month + .year-cal-month`
  で改ページ)、週の途中で改ページしない (`<tbody>` 1 つ = 1 週)。**紙の向きは既定で横**
  (2026-10-22。画面の「印刷の向き 横 / 縦」、sessionStorage)。`@page` はこの画面の `<style>` に
  あるので開いている間だけ効き、トップバーの 🖨 (popup) でも本文ごと写った `<style>` が popup の
  既定 (A4 縦) より後ろに来るので同じ向きになる。**`size` は向きだけで紙の大きさを書かない**
  (書くと Chrome の印刷ダイアログで用紙 (A3・B4) を選べなくなる)。横の A4 で予定の多い月は
  週の切れ目で 2 枚目に送られる (列の見出しは繰り返す)塗りは紙面にも出す
  (print-color-adjust)。段の見出し (予備校部 / 現役部) を左の列に出し、色だけに頼らない。
  期間の続きの日を薄くするのは画面だけ (`.year-cal-cont`。紙面の小さい字をさらに薄く
  しない)。紙面の見出しは表示中の段だけを書き、トップバーの 🖨 で刷ったときの印刷
  ジョブ名は `data-print-title`
- 読み上げ用の `.year-cal-sr` (absolute) は `.year-cal-month` (position: relative) の中に
  収める (2026-10-22)。無いと右端の欄の分だけページ全体が横にはみ出し、スマホ幅で揺れる
- **罫線は「1 日 = 太い枠」** (2026-10-29、紙面で読みやすく)。日の縦の線は太め
  (`DAY_FRAME`)、週の境は濃い線、日付と段の間は細い線、**予備校部と現役部の間は点線**。
  表は border-collapse なので、**同じ太さなら実線が点線に勝つ**。段の線は上の行の下の線を
  引かず (`border: 0`)、下の行の上の線だけで描く。予備校部の段を隠したときは日付の行の
  すぐ下が現役部になるので細い実線 (`.year-cal-lane > td`)、点線は
  `.year-cal-lane-yobiko + .year-cal-lane-genyaku` のときだけ。紙面ではアプリの灰色の地
  (`.app-shell` の背景) を白にする (`* { print-color-adjust: exact }` で灰色まで刷られる。
  この画面の `<style>` に書いているので、他の画面の印刷には効かない)
- **紙の大きさ「A4 / B4・A3」** (2026-10-29、画面の「紙の大きさ」、sessionStorage の
  `paper`: `"a4"` | `"large"`)。B4・A3 は大きい紙に刷る前提で、**画面も同じ表示になる**
  (`.year-cal-view--large`): 字を大きくし、カレンダーはバッジの下に模試の名前・対象学年と
  考査の範囲 (`SchoolBadgeDetails`)、学校別は札に発表日・考査日まで出す。**紙の大きさは
  `@page` に書かない** (向きと同じ理由。用紙は印刷ダイアログで選ぶので、B4・A3 にしたら
  画面にそう案内を出す)。B4 は JIS (257×364mm) と CSS の B4 (ISO 250×353mm) が違うのも
  書かない理由

## 学校の考査・模試 (年間カレンダーの学校バッジ / 学校別タイムライン、2026-10-22)

高校部は学校ごとにテストの日程が違う。年間カレンダーの現役部に学校ごとの
**考査発表〜考査**と**模試**を「データは全部入れて、画面では要約して見せる」
(期間の毎日に 1 件ずつ帯を並べると、3 校分のテスト期間と模試で読めなくなる)。
組み立ては **`utils/schoolSchedule.js` (純関数) の 1 か所**。

- **考査日 `ExamPeriod.examDates` は表示専用** (schema v26)。高校の学校別テストは
  `startDate` = 考査発表日で登録し、考査がある日を examDates に持つ。その日の状態は
  `examDayState` (発表 / 発表後 / 考査 n 日目 / 期間中の休み。考査日が無ければ期間全体を
  `period` = 従来の見え方)。**授業停止 (`examPeriodStopsClassesOn`)・特訓・隔週の週送り・
  第N回には使わない — この判定に混ぜないこと**
  - 保存形は昇順・重複なし・期間内。空ならキーごと持たない (`migrate.normalizeExamDates`
    を読み込みの `migrateExamPeriods` で通す)
  - フォーム (ExamPeriodManager の「考査日 (任意・表示用)」) は MultiDateCalendar
    (`minDate` = 開始日)。**終了日が最後の考査日より前なら保存を止める (自動では伸ばさない)**。
    「終了日を最後の考査日に合わせる」ボタンで直す
- **模試は特別イベントの種別 `mock`** (✏️ 模試、藍色。講師の月間予定には既定で出さない)
- **学校キー = 予約タグを除いた tags の先頭** (`schoolKeyOf`)。新しいフィールドは作らない
  (ExamPeriod と SpecialEvent は同じタグ空間)。予約タグ = **「希望者」(`OPTIONAL_MOCK_TAG`)**
  と部のタグ (中学・中学部・高校・高校部。学校ではない)。模試に「希望者」タグ = 希望者・
  冠模試 (東大京大OP・希望者だけの小論文模試)。既定では出さず、出すときは点線
- **バッジにまとめる対象は 2 つだけ**: 授業を止めない (`stopsClasses === false`) + 学校キーの
  あるテスト期間 (`isSchoolBadgeExam`)、種別 mock + 学校キーのある特別イベント
  (`isSchoolBadgeMock`)。それ以外 (授業を止めるテスト期間・学校タグの無い記録・休講・
  他の種別) は従来どおり 1 件ずつ。**バッジにした記録は `genyakuEntries(…,
  { excludeSchoolBadged: true })` で 1 件ずつから外す** (二重に出さない。バッジの絞り込みで
  隠したものも 1 件ずつには戻らない)
- 1 日 × 1 学校 = チップ 1 つ (`buildSchoolBadges`)。同じ学校のテスト期間が重なる日 (発表日が
  学年で違う 1学期期末を 2 行で入れた場合) は 考査日 > 発表 > 発表後 > 休み の強い方を
  見た目に使い、内訳には全部出す
- **状態は色だけに頼らない**: チップの文字 (「桜井 発表」「桜井❷」「模」) + aria-label / title の
  全文 (`describeSchoolBadge`)。期間の続きを薄くする `.year-cal-cont` はバッジに使わない。
  紙面にも刷る (print-color-adjust)
- 押すと内訳のポップオーバー (`yearCalendar/SchoolSchedulePopover`、no-print)。閲覧者も
  見られる。管理者は記録ごとに「編集」= `onEditGenyakuEvent` (現役部の記録と同じ経路)
- **学校別タイムラインは年間カレンダーのツールバーの切替「表示: カレンダー｜学校別」**
  (`yearCalendar/SchoolTimeline` + `buildSchoolTimeline`)。**タブにはしていない** =
  サイドバー・メインメニュー・Cmd+K の定数には足していない。タブにするなら「サイドバーの
  導線」「メインメニュー」の決まりに従う
  - 期間 (1 / 3 / 6 か月・年度) と ◀ ▶ はカレンダーと共有。行 = 学校、上段 = テスト期間
    (開始日〜終了日の淡い帯・考査日の塗り・発表日に ▼)、下段 = 模試 (対象学年で色分け、
    希望者は点線)。重なる帯は段を分ける。最上段は「考査中」の学校数
  - **位置は日数に対する割合 (%)** — JS で幅を測らない (画面幅・紙面に追従)。画面で狭い
    ときだけ min-width で横スクロール。印刷は学校の行の途中で改ページしない。月の境に縦の線
  - **名前の札** (2026-10-29、A4 でも出す。縦に余裕があるため): テスト期間の帯の上に名前と
    対象学年 (B4・A3 は「発表 10/6 → 考査 10/13〜16（4日）」まで)、模試の点の右に対象学年の
    小札 (模試の点と同じ色、希望者・冠模試は点線 + 「希望者」) と名前。札が重ならないように、
    **紙の幅の目安 (`PAPER_LAYOUT.trackPx`: A4 960px / B4・A3 1200px) から札の幅を見積もって
    段を分ける** (`buildSchoolTimeline` の `labelDays`、`estimateTextPx` = 全角 1 字・半角 0.6 字)。
    幅は測らないので、見積もりより狭い画面・紙では**同じ段の次の帯の手前で「…」で切る**
    (`roomDays`)。札の字の大きさを変えたら `PAPER_LAYOUT` の font も合わせる。札は
    `aria-hidden` (読み上げは点・帯のボタンの全文)、押すと同じ内訳
  - **学校ごとの一覧** (`yearCalendar/SchoolScheduleList` + `buildSchoolScheduleList`、
    タイムラインの下、A4 でも出す): 学校を横に並べ、行は日付順 (テスト期間は最初の考査日、
    模試は開始日)。テスト期間は考査の範囲・発表日・考査日 (`examDatesText`)、模試は名前・
    対象学年・希望者・冠模試か。札が「…」で切れても全文はここで読める。学校名は表の見出しの
    行 (`<thead>`) に入れる (紙面で次のページへ続くとき見出しごと繰り返し、見出しだけが
    ページの末尾に取り残されない)。絞り込み・期間はタイムラインと同じ。memo は出さない
- **カレンダーのバッジの下の説明の行は B4・A3 だけ** (`schoolBadgeDetails`)。考査の名前は
  **発表日・その月の最初の日・最初の考査日だけ** (毎日並べるとバッジにまとめた意味が無い。
  月の最初の日に出すのは、前の月から続く考査で紙面に名前が 1 つも無くならないように)。
  模試は模試の日ごとに学校・対象学年・名前。読み上げはバッジの全文で足りるので `aria-hidden`
  - 祝日の色付けはしない (全員が読める祝日のデータが無い。staffLeave のカレンダーは
    adminData なので使わない)
- **絞り込み (学年 [全学年 / 高1・2 / 高3]・発表〜考査・模試・希望者・冠模試) はバッジと
  タイムラインだけに効く** (休講など 1 件ずつの記録には効かせない)。学年は記録の
  targetGrades と交わるか (空 = 全学年は常に出す)。保存は sessionStorage
  (`SS_YEAR_CAL_KEY` の `display` / `schoolFilter`。`normalizeSchoolFilter` で不正値は既定)。
  localStorage・使用統計は使わない
- 学校の並びはタグ名の五十音で固定 (A18: 使用頻度・履歴で並べ替えない)
- **テスト期間の 📋 まとめて登録** (`utils/examPeriodImport` + `ExamPeriodBulkImportDialog`。
  表の読み取り・日付・学年は `specialEventImport` の前半を使う): 列 学校 | 名称 | 発表日 |
  考査日 | 終了日 (空 = 最後の考査日) | 対象学年 | 授業を止める (空 = しない) | 出典。
  startDate = 発表日 (空なら最初の考査日)、tags = [学校]。重複 (同じ学校・名称・発表日) は
  既定で飛ばす。登録直後の「元に戻す」は足した id だけ
  - `ExamPeriod.source` (出典) で一覧の絞り込み・まとめて削除。**テスト期間の削除は特訓
    シフトへの cascade があるので確認ダイアログ** (削除 UX のルール。Undo にしない)。
    cascade は `examPrepCrud.cascadeDeletePeriod(ids)` の 1 回の保存で (1 件ずつ呼ぶと
    どれも古い一覧から書いて最後の 1 件しか消えない)
- 付録 B のデータ (2026 年度の桜井・第一の行事予定表から読み取った考査・模試) は
  `utils/testdata/schoolSchedule2026.js` にテスト専用で置き、受け入れ条件 (11・12 月の
  バッジ、高1・2 / 冠模試の絞り込み、2 校重なる日) を固定している

## Firebase 同期の「空」と「未初期化」 (2026-09-04 確定)

RTDB は `[]` / `{}` (子が全部空のオブジェクトも) を書くと**ノードごと消し**、
他端末には `null` が届く。`useSyncedStorage` はこれを次のように扱う。
**このルールを崩す変更をしないこと** (最後の 1 件を消した削除が他端末から
復活する、の再発防止)。

- **空の値は `{__empty: "<JSON>"}` のマーカーで書く**
  (`useSyncedStorage.encodeForServer` / `decodeFromServer`)。`null` が届くのは
  本当に一度も書かれていないキーだけ
- `null` からの localStorage seed は**セッション中 1 回だけ**。値を受け取った
  後の `null` は無視して手元を保つ (再 seed すると端末同士で書き戻し合う)
- **`useSyncedStorage` を通さずに `appData/*` へ `set()` する経路を足さない**。
  足すなら同じ encode / decode を通す (講習作成の `builder/schedule_project_<季節>`
  (と季節に分ける前の `builder/schedule_project`) は JSON 文字列なので対象外)
- 配列のキーに RTDB がオブジェクト (`{0: …, 2: …}`) を返す場合は decode で
  配列に直す。`migrate` 側でこれを前提にしない
- **項目の中の空の配列・null は RTDB が消したまま届く** (時間割の `grades: []`・学年グループの
  `date: null` など)。そのままエクスポートしたバックアップは検証で「形式が不正」になり
  読み込めなかった (2026-12-16 に発覚)。`schema.migrateExportBundle` の
  `fillCloudDroppedFields` が読み込みのときに補う。**検証で必須にしている項目が空の配列・
  null になりうるなら、ここにも足す**

書込権限 (`database.rules.json`) は **password ログイン かつ
`/admins/<uid>: true`**。ルールを変えたら手動で
`npx firebase-tools deploy --only database`。`appData` 直下のキーは列挙制で、
**同期するキーを増やしたらルールにも足す** (`$other` で拒否される)。

## クラウドを読めていないことを黙らない (2026-10-22)

閲覧用の PC で、代行が抜け・1学期の時間割・サイドバーでバイトが先頭 (講師の所属が
無い) の画面が出ていた。どれも**クラウドのデータを読めず、アプリに組み込まれた見本の
データ (`data.js` の INIT_*) を表示していた**ときの姿。読み取りの失敗は console.warn
だけで、左下の「同期中」は接続 (ソケット) しか見ていなかったので気付けなかった。

- **読み取りの結果は `firebase/cloudState` に集める** (Firebase の SDK に依存しない
  置き場)。`useSyncedStorage` / `useSyncedStorageRaw` / `useBuilderProjects` の onValue は
  成功で `reportCloudRead`、拒否で `reportCloudReadError`、匿名ログインの失敗は
  config が `reportAuthError`。**onValue を張る新しい経路を足すときも報告する**
- 画面: 左下の `SyncStatus` は拒否があれば「読み込みエラー」、ログイン失敗は
  「認証エラー」。本文の一番上に **`CloudReadWarning`** (どの画面でも出る。no-print)。
  拒否・ログイン失敗は 4 秒、応答なし (一度も読めない) は 20 秒続いたら出す (ログアウトの
  瞬間の一時的な拒否で出さない)。最後に読めた日時 (`LS.lastCloudRead`) があれば「◯時点の
  データ」、無ければ「アプリに組み込まれた見本のデータ」と出し、理由にエラーの code を
  添える (問い合わせのときに原因を絞れるように)。**Firebase 未設定のローカルモード
  (開発・e2e) では出さない**
- **ログインの見張りは起動後も続ける** (`firebase/config`)。誰もいなくなったら
  (管理者のログアウト・サーバ側で消えた匿名セッション) 匿名で入り直す
  (`ensureAnonymousSession`。同時に 1 本だけ。`useAuth.signOutAdmin` も同じ関数)。
  **ユーザがいる間は何もしない** (管理者のログインを匿名で置き換えない)
- **RTDB は権限が無くなった瞬間 (ログアウトの間など) に購読を取り消し、権限が戻っても
  張り直さない**。ユーザが変わるたびに進む「ログインの世代」(`cloudState` の
  `bumpAuthGeneration`、フックは `useAuthGeneration`) を onValue の effect の依存に
  入れて張り直す。以前はログアウトした端末が再読み込みするまで新しい値を受け取らず、
  画面はログアウト時点のまま止まっていた
- 閲覧者 (匿名ログイン) は appData を全部読める (database.rules.json)。読めないのは
  adminData (引継ぎメモ・有給) だけ。**「閲覧者に見えない」と言われたら、まず左下の表示と
  この警告を見る** (権限の設計の問題ではないことが多い)

## 時間割の削除と同じ内容のコマ (2026-11-19、P1-2)

時間割の削除は「コマをデフォルト時間割 (id 1) へ移す」だけだったので、複製で作った
時間割を消すと、複製元と同じコマがデフォルト側に二重に入った (2026 1学期に 151 組。
担当変更・Cmd+K に同じコマが 2〜3 行並んだ原因)。

- **時間割の削除は確認ダイアログで「コマも一緒に削除する」/「デフォルト時間割へ移す」を
  選ぶ** (`useTimetablesCrud.remove`、`confirmedRemove` の `choices`)。**どちらも既定に
  しない** (コマごと消すと代行・調整も消え、移すと二重になりうる)。消す側には消える
  代行・調整などの件数 (`detectSlotRemoval` = `orphanCleanup.detectOrphans`)、移す側には
  移す先にある同じ内容のコマの数 (`duplicateSlots.countDuplicatesInTarget`) を出す。
  コマごと消したら孤立データの掃除 (App の `handleSlotsReflected`) を通す
- **「同じ内容」の決まりは `utils/duplicateSlots.slotContentKey` の 1 か所**: id 以外の
  中身が全部同じ (同じ時間割・曜日・時刻・学年・クラス・科目・講師・教室・備考 (隔週の
  相手を含む)・担当の切り替え・回数や実施日の設定)。講師の「・」と時刻のゼロ埋めは
  そろえる。**別の時間割の同じコマは重複ではない** (期切替で残した前の期)
- 時間割管理の一覧に「同じ内容のコマ N 組」と「整理する」(`DuplicateSlotsDialog`)。
  **自動では消さない**。組ごとに残すコマを選ぶ (既定は参照 = 代行・調整・回数補正・
  休講日の例外・旧式の授業セットの多い方、同じなら番号の小さい方。
  `orphanCleanup.countSlotReferences` / `duplicateSlots.defaultKeepSlotId`)。決め方は
  「番号の小さい方 / 大きい方」にもまとめて切り替えられる。消すのは確認の後
  (`useTimetablesCrud.removeSlots` → 孤立データの掃除)。閲覧者は一覧だけ

## 孤立データ (消えたコマへの参照) の扱い (2026-09-04 確定)

コマ (Slot) が消える経路は 3 つ: コマ削除 (`useSlotsCrud.del`)・通常時間割
作成の置き換え反映 (`ReflectDialog` → App の `handleSlotsReflected`)・
インポート。**消えたコマに紐づくデータは残さない**のが方針で、対象は
代行・時間割調整 (合同は id を抜く)・回数補正・**旧形式 (slotIds) の授業
セット**・**休講日の例外 (excludeSlotIds、id を抜く)**。判定は `utils/orphanCleanup` (`detectOrphans` /
`cascadeOrphansForSlots`) に集約し、**画面ごとに参照チェックを書き起こさない**。

- **インポートの参照整合性は警告** (`validateExportBundle` の `warnings`)。
  拒否に戻さないこと — 孤立を含むバックアップが復元できなくなる。掃除は
  インポート後に「孤立データ掃除」で
- 新しくコマ id を参照するモデルを足したら、`orphanCleanup` と
  `schema.collectReferentialWarnings` の両方に足す (片方だけだと、掃除で
  消えない参照が警告に出続ける)

## App.jsx の構成 (2026-09-04 分割)

- **永続 state は `hooks/useAppData.js`** に集約 (20 本の `useSyncedStorage` +
  `eventVisibility` + `onStorageError`)。App は分割代入で受ける。
  **App.jsx に直接 `useSyncedStorage` を書き足さない**
- **popup 系の印刷は `hooks/usePrintJobs.js`** (`handlePrint` / 一括印刷)。
  印刷 2 系統の使い分けは上の「印刷システムの二系統」のとおり
- **App のグローバル CSS は `styles/appShell.css`**。`<style>` 文字列を
  App.jsx に戻さない
- App 全体のスモークは `App.smoke.test.jsx` (全ビュー遷移でクラッシュしない)。
  ビューを足したら `VIEW_LABELS` に名前を足す (メインメニューにも足す。上の
  「メインメニュー」節)
- chord を足したら `?` のヘルプ (`constants/shortcuts.js`) と、g を押した後の
  待機中バッジの短ラベル (`chords.js` の `VIEW_CHORD_LABEL`) にも足す。
  `ShortcutsHelp.test.jsx` / `chords.test.js` が `VIEW_CHORDS` と突き合わせて
  止める (2026-10-03 に `g j` を両方とも載せ忘れた)

## ErrorBoundary の 2 段構え (2026-09-04)

- `main.jsx` のルート (`scope="app"`) が最後の砦。**「保存データを初期化」
  ボタンはここだけ**
- `App.jsx` の `#main-content` に `scope="view"` を置き、ビュー 1 つの
  描画バグでサイドバーごと落とさない。`resetKey` (現在のビュー) が変われば
  自動復帰
- **デプロイ後の古いタブ** (lazy import のチャンク取得失敗) は
  `isChunkLoadError` で判別して「再読込」だけを案内する。ここに初期化を
  見せると、単なるキャッシュ切れで事務員がデータを消す

## 参考: 今後の候補として残っている未実装アイデア

ブラッシュアップ作業のメモ。優先度は都度相談。

- **通常時間割作成**: 主な候補は実装済み (自動生成 RB26 のみ却下)。
  Excel 出力は「画面の曜日ビュー再現」を紙面要件として確定 (B4 横 +
  全曜日まとめ)。掲示用の専用レイアウトが必要になったら要件定義から。
  (2026-08-11 時点の実装済み: 手動入力・重複 (講師・教室・クラス)/NG/
  校舎間移動チェック + 承認 + 無効承認の掃除・反映 (コマ id 引き継ぎ / 差分
  プレビュー / 未承認警告 / 対象学年の限定 / 学年・曜日の部分反映)・本体から取込 + 平日/土曜タブ
  分割・複数プロジェクト + プロジェクト間の差分比較・Undo/Redo + 内容 toast +
  ジャンプ・セル D&D 入替 + Ctrl+ドラッグコピー・右クリック/長押しメニュー・
  Ctrl+C/V/Delete・複数選択 + 一括クリア/ロック/一括変更/選択範囲へ貼り付け・
  ⧉ 曜日まるごとコピー・合同セル結合表示・講師リネーム追従・講師NG (複数
  曜日一括・時限から選択)・コマ数上限・時限の一括時刻シフト・科目/教室
  マスタ (並べ替え・マスタ外の教室の検出)・📊 集計 (講師×曜日 + 稼働/拘束/
  空き + クラス×科目)・👁 講師/教室の強調 + 週間ミニビュー (講師は NG 表示・
  教室は空き状況) + 講師別週間印刷・📅 週表示・📌 スナップショット + 差分 +
  反映時の自動保存 + 保存サイズ表示・印刷 (単曜日/全曜日)・空行・空列
  非表示・本校/亀井町の分割表示・リロード時の曜日復元・教室入力の候補補完・
  時限/クラス/講師削除の確認 (セルまで後始末)・JSON 書き出し/読み込み
  (RB20)・セルのロック 🔒・⚙ 全体設定のモーダル + タブ化 (RB19)・
  はじめかたガイド (RB23)・Excel 出力 (曜日別 B4 横 + 全曜日まとめ +
  集計/講師別)・隔週コマの表示/集計/チェック (0.5 重み + パートナー)・
  合同コマの作成・変更 (`jointEdit.js`)・◫ 曜日を並べる + コースセット
  (`courseSets.js`)・グリッド横断 D&D・講師マスタのよみ/担当科目 +
  講師プルダウンの科目別グループ + アイウエオ順 (`teacherOrder.js`))
  - 未実装で残っているもの: **クラス×科目の目標コマ数と過不足表示**。要相談。

- **A7**: `Shift+?` を US / JP キーレイアウトで確実に拾えるか実機検証（コード変更ではなく実機テスト案件）
- **A8**: ショートカット設定のユーザーカスタム化（要件定義から）
- **A5b**: cascade ありの削除を Undo 対応にする検討（連鎖更新の復元設計が必要）
