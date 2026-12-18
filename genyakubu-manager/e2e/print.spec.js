import { test, expect } from "@playwright/test";
import { openKoshuBuilder, openSidebarCategory } from "./helpers.js";

// E3c: 印刷出力のスモークテスト (構造検証)。
//
// 印刷は 2 系統 (リポジトリ CLAUDE.md の印刷ルール参照):
//  A. window.print() 直接系 (PrintButton): App.jsx 末尾のグローバル
//     @media print で sidebar / .no-print が消え、本文が残る。
//     ここでは print メディアエミュレーションで「消えるべきものが消え、
//     残るべきものが残る」ことを検証する (2026-07-03 に発覚した
//     トップバー操作ボタンの写り込みのような回帰を検出する)。
//  B. popup 注入系 (handlePrint): #main-content をコピーしてビュー別の
//     印刷ヘッダ (タイトル・印刷日・凡例) を動的注入する。popup の DOM に
//     ヘッダが実際に注入されることを検証する。
//
// ピクセル比較 (VRT) はフォント環境差で flaky になるため導入しない
// (ROADMAP E3c の判断メモ参照)。

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("builder.onboarding_seen", "1");
  });
});

// 紙面 (A4 縦) の幅 ≒ 210mm - @page margin 8mm×2 = 194mm ≒ 733 CSS px。
// 印刷時のメディアクエリは「画面幅」ではなく「紙面幅」で評価されるため、
// デスクトップ幅のまま emulateMedia('print') しただけでは
// @media (min-width: 769px) 前提の回帰 (下の「紙面が暗くならない」) を
// 取りこぼす。紙面幅を再現したいテストはこの幅にビューポートを合わせる。
const PRINT_PAGE_WIDTH = 733;


// ダッシュボードの時間割グリッド (.excel-grid-sections) を見るテスト用の
// 固定日。祝日 (デモデータの holidays) に当たると「本日休講」に切り替わって
// グリッドが描画されないため、実行日に依存しないよう時計を固定する。
// 2026-09-17 は木曜で祝日でない。
const GRID_DAY = new Date("2026-09-17T10:00:00+09:00");

// 起動時の画面はメインメニュー (2026-10-15)。ダッシュボードを見るテストは
// 「ダッシュボードを開いたままリロードした」状態 (view を sessionStorage から
// 復元) から始める。サイドバーを押して移ると sidebarOpen が閉じるので、
// リロード直後の通常運用 (backdrop が DOM に居る) を再現できなくなる。
async function gotoDashboard(page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("genyakubu-session-view", "dash");
  });
  await page.goto("/genekibu-kanri/");
}

// print メディアで、印刷に出ないはずの要素が全て消えていることを確認する。
async function expectPrintChromeHidden(page) {
  await expect(page.locator(".sidebar")).toBeHidden();
  // .no-print が 1 つでも表示状態で残っていたら NG (写り込み回帰の検出)。
  // evaluateAll は「要素を拾う」と「調べる」が別の往復なので、その間に画面から外れる
  // 要素がある (講習時間割作成の見出しの写し .builder-sheet-head は、印刷の表示に
  // 切り替わると表の幅が 0 になって外れる)。外れた要素の getComputedStyle は display が
  // "" になり表示中に数えてしまうので、文書に残っている要素だけを数え、落ち着くまで待つ
  await expect
    .poll(() =>
      page
        .locator(".no-print")
        .evaluateAll((els) =>
          els.filter((el) => el.isConnected && getComputedStyle(el).display !== "none").length
        )
    )
    .toBe(0);
  // 紙面を覆う不透明・半透明のオーバレイが残っていないこと。
  // サイドバーの backdrop (rgba(0,0,0,.4)) が紙面全体に乗って出力が
  // 暗くなる不具合の回帰ガード。
  const overlays = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed") continue;
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const bg = cs.backgroundColor;
      // 透明 (rgba(...,0) / transparent) なら紙面を汚さない
      if (bg === "transparent" || /,\s*0\)$/.test(bg)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 300 || r.height < 300) continue;
      out.push(`${el.className || el.tagName}: ${bg}`);
    }
    return out;
  });
  expect(overlays).toEqual([]);
}

test("ダッシュボード: print で操作 UI が消え本文が残る", async ({ page }) => {
  await gotoDashboard(page);
  await expect(page.locator(".app-h1")).toHaveText("ダッシュボード");
  // ダッシュボードの下のメニューは画面には出ている
  const menu = page.getByRole("navigation", { name: "メニュー" });
  await expect(menu).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);
  // 紙面にはメニューを載せない
  await expect(menu).toBeHidden();
  // 本文 (ビュータイトル) は残る
  await expect(page.locator(".app-h1")).toBeVisible();
});

test("起動時はメインメニュー。ボタンでダッシュボードへ移れる", async ({ page }) => {
  await page.goto("/genekibu-kanri/");
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
  await page.locator("#main-content").getByRole("button", { name: /^ダッシュボード/ }).click();
  await expect(page.locator(".app-h1")).toHaveText("ダッシュボード");
});

test("印刷: サイドバー未操作 (リロード直後) でも紙面が暗くならない", async ({
  page,
}) => {
  await gotoDashboard(page);
  await expect(page.locator(".app-h1")).toHaveText("ダッシュボード");
  // sidebarOpen の初期値は true。view は sessionStorage から復元されるため、
  // 「サイドバーを一度も操作せずに印刷する」= backdrop が DOM に居る状態は
  // リロード直後の通常運用そのもの。まずその前提を固定する。
  await expect(page.locator(".sidebar-backdrop")).toHaveCount(1);
  // 画面 (デスクトップ幅) では backdrop は見えていない
  await expect(page.locator(".sidebar-backdrop")).toBeHidden();

  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: PRINT_PAGE_WIDTH, height: 1040 });

  // 紙面幅では @media (min-width: 769px) が効かない。それでも backdrop は
  // 紙面に出ない (出ると rgba(0,0,0,.4) が全面に乗って出力が真っ暗になる)
  await expect(page.locator(".sidebar-backdrop")).toBeHidden();
  await expectPrintChromeHidden(page);
  await expect(page.locator(".app-h1")).toBeVisible();
});

test("印刷: 用紙サイズを変えても紙面レイアウトが変わらない", async ({ page }) => {
  // レスポンシブ規則を screen 限定にしたことの回帰ガード。
  // 印刷のメディアクエリは紙面幅で評価されるので、screen を外すと
  // 「A4 縦なら 1 カラム / A3 なら 2 カラム」のように用紙で紙面が化ける。
  await page.clock.setFixedTime(GRID_DAY);
  await gotoDashboard(page);
  await expect(page.locator(".excel-grid-sections")).toBeVisible();
  await page.emulateMedia({ media: "print" });

  const sample = () =>
    page.evaluate(() => {
      const pick = (sel, props) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return Object.fromEntries(props.map((p) => [p, cs[p]]));
      };
      return {
        sections: pick(".excel-grid-sections", ["display", "gridTemplateColumns"]),
        h1: pick(".app-h1", ["fontSize"]),
        main: pick(".app-main", ["paddingLeft"]),
      };
    });

  await page.setViewportSize({ width: PRINT_PAGE_WIDTH, height: 1040 }); // A4 縦
  const a4 = await sample();
  await page.setViewportSize({ width: 1062, height: 1500 }); // A3 縦
  const a3 = await sample();

  expect(a4).toEqual(a3);
  // 中学/高校は紙面では必ず縦積み (popup 印刷と同じ紙面にする)
  expect(a4.sections.display).toBe("block");
});

test("イベントカレンダー: print で追加授業バッジが紙面に残る", async ({ page }) => {
  // 今月 15 日の追加授業を仕込み、visibility を ON にしておく (H1b)
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  await page.addInitScript(([ymArg]) => {
    localStorage.setItem(
      "genyakubu-extra-lessons",
      JSON.stringify([
        {
          id: 1,
          date: `${ymArg}-15`,
          time: "18:30-20:00",
          grade: "中3",
          cls: "A",
          room: "",
          subj: "プレップ個別指導",
          teacher: "香川·福江",
          label: "夏期講習",
          note: "",
        },
      ])
    );
    localStorage.setItem(
      "genyakubu-event-visibility",
      JSON.stringify({ extraLesson: true })
    );
  }, [ym]);

  await page.goto("/genekibu-kanri/");
  // メインメニューにも同じ名前のボタンがあるのでサイドバーで押す。サイドバーは
  // カテゴリごとに開け閉めする (イベントカレンダーは「予定・休み」の中)
  await openSidebarCategory(page, "予定・休み");
  await page.locator(".sidebar").getByRole("button", { name: /イベントカレンダー/ }).click();
  await expect(
    page.getByText(/18:30 中3A プレップ個別指導/).first()
  ).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);
  await expect(
    page.getByText(/18:30 中3A プレップ個別指導/).first()
  ).toBeVisible();
  // 月送りボタンは消えるが、年月の見出しは紙面に残る
  await expect(
    page.getByText(`${now.getFullYear()}年${now.getMonth() + 1}月`, { exact: true })
  ).toBeVisible();
});

test("附属の授業予定: print で操作 UI が消え、週ごとの表と学校メモが残る", async ({ page }) => {
  // 2026-10 の水曜 (10/7・14・21・28) を並べる。時計を固定して今月を決める
  await page.clock.setFixedTime(new Date("2026-10-01T10:00:00+09:00"));
  await page.addInitScript(() => {
    localStorage.setItem(
      "genyakubu-fuzoku-plan",
      JSON.stringify({
        notes: { "2026-10-07": { bus: "12:30×2 12:40×1", memo: "3時間授業" } },
        tests: { "2026-10-07": { 附中1: { subjects: ["英", "数"] } } },
      })
    );
  });
  await page.goto("/genekibu-kanri/");
  await openSidebarCategory(page, "予定・休み");
  await page.locator(".sidebar").getByRole("button", { name: /附属の授業予定/ }).click();
  const first = page.getByRole("region", { name: "10/7 (水) の予定" });
  await expect(first).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: PRINT_PAGE_WIDTH, height: 1200 });
  await expectPrintChromeHidden(page);
  await expect(page.getByText("2026年10月", { exact: true })).toBeVisible();
  await expect(first.getByText("🚌 12:30×2 12:40×1 / 3時間授業")).toBeVisible();
  await expect(first.getByRole("table")).toBeVisible();
  // 手で決めた週の次は自動で回る (英 数 → 国 理)
  await expect(
    page.getByRole("region", { name: "10/14 (水) の予定" }).getByText("国 理")
  ).toBeVisible();
  // 表が紙面の幅に収まっている (横溢れなし)
  const overflow = await first
    .getByRole("table")
    .evaluate((t) => t.scrollWidth - t.parentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("講師の個人予定 (既定は月間): print で操作 UI が消える", async ({ page }) => {
  await page.goto("/genekibu-kanri/");
  // サイドバーの講師リストから講師を選ぶ (奥村はデモデータの既定講師)
  await page.locator(".sidebar button").filter({ hasText: /^奥村/ }).first().click();
  await expect(page.locator(".app-h1")).toHaveText(/奥村/);

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);
  await expect(page.locator(".app-h1")).toBeVisible();
});

test("タイムテーブル: popup 印刷に中学/高校のセクションヘッダが注入される", async ({
  page,
  context,
}) => {
  // popup 側の window.print() を止めて onafterprint → close を防ぐ
  await context.addInitScript(() => {
    window.print = () => {};
  });

  await page.clock.setFixedTime(GRID_DAY);
  await gotoDashboard(page);
  // Dashboard の既定は時間割モード (ExcelGridView)
  await expect(page.locator(".excel-grid-sections")).toBeVisible();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "現在のビューを印刷" }).click(),
  ]);

  // buildTimetableHeaderHtml が中学 / 高校の各セクション先頭に注入するヘッダ
  await expect(popup.locator(".excel-print-page-title").first()).toContainText(
    "中学の時間割"
  );
  await expect(popup.locator(".excel-print-page-title").nth(1)).toContainText(
    "高校の時間割"
  );
  // 対象日は和式 (E1h: formatPrintDate)
  await expect(popup.locator(".excel-print-page-title").first()).toContainText(
    /\d{4}年\d{2}月\d{2}日/
  );
  await expect(popup.locator(".excel-print-meta").first()).toContainText("印刷");
});

test("講習時間割作成: print で全列収め (横溢れなし) と日付単位の改ページが効く", async ({
  page,
}) => {
  // 「全クラス列が紙面幅に収まる」を実挙動で検証するため、列数の多いタブ
  // (中１・２ = 7クラス) を、その min-width 合計より狭い viewport で開く。
  // table-layout:fixed が無ければ横溢れする状況を作り、収まることを assert する。
  await page.setViewportSize({ width: 1000, height: 900 });

  await page.goto("/genekibu-kanri/");
  // サイドバーから講習時間割作成ビューへ (builder-worker.spec と同経路)
  await openKoshuBuilder(page);
  await expect(page.getByRole("button", { name: /自動作成/ })).toBeVisible({
    timeout: 30_000,
  });
  // 列数の多いタブ (7クラス) へ切り替え
  await page.getByRole("tab", { name: /中１・２/ }).click();
  // スケジュール表 (.print-container) が出るまで待つ
  await expect(page.locator(".print-container table")).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);

  // (要件2) 全クラス列が紙面幅に収まる = コンテナ内で横溢れ (overflow) しない。
  // table-layout:fixed + width:100% + min-width:0 が外れると scrollWidth が
  // clientWidth を超える (=列が切れて 2 ページ目送りになる) ので、その回帰を捕捉。
  const fit = await page.locator(".print-container").evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth + 1);

  // 全日程が印刷される = アプリシェル (.app-main) のスクロールペインが
  // 印刷時に解除され、1 ページ (ビューポート高) でクリップされない。
  // 以前は .app-main{overflow:auto;height:100vh} が全内容を最初の1ページに
  // 切り落としていた (縦に長い時間割の 2 日目以降が印刷されない不具合)。
  const vscroll = await page.locator(".app-main").evaluate((el) => ({
    overflow: getComputedStyle(el).overflow,
    clips: el.scrollHeight > el.offsetHeight + 2,
  }));
  expect(vscroll.overflow).toBe("visible");
  expect(vscroll.clips).toBe(false);

  // 収める手段として table-layout: fixed が印刷時に効いていることも確認
  const tableLayout = await page
    .locator(".print-container table")
    .evaluate((el) => getComputedStyle(el).tableLayout);
  expect(tableLayout).toBe("fixed");

  // 列見出しを各ページ先頭に繰り返させるため、印刷では thead の sticky を
  // 静的化している (sticky のままだと Chromium の thead 自動繰り返しが阻害され、
  // A3縦で複数ページに跨ると 2 ページ目以降が見出し無しになる)。
  const theadPosition = await page
    .locator(".print-container thead")
    .evaluate((el) => getComputedStyle(el).position);
  expect(theadPosition).toBe("static");

  // (要件3) 1 日分 (tbody) はページ境界で分断しない (break-inside: avoid)。
  // 日付ごとに tbody.builder-day-group が分かれている前提。
  // 注: emulateMedia('print') では実ページボックスを観測できないため、ここは
  // CSS が当たっていることの検証まで。実際のページ分割が日境界に一致するかは
  // Chromium の table break-inside 対応に依存し、A3 縦 PDF の目視で担保する。
  const dayBodies = page.locator(".print-container tbody.builder-day-group");
  expect(await dayBodies.count()).toBeGreaterThan(0);
  const breakInside = await dayBodies
    .first()
    .evaluate((el) => getComputedStyle(el).breakInside);
  expect(breakInside).toBe("avoid");
});

// L2g (2026-11-07): 強調表示 (教科) を紙面の見出し・凡例に出し、セルの科目欄・講師欄は
// select ではなく紙面用の文字 (科目名 / ★ + 講師名) を出す。強調は ring (box-shadow) では
// なく outline を style まで書いた太枠、ほかは薄表示 (画面より濃い)。画面の見た目は変えない。
const HIGHLIGHT_PROJECT = (() => {
  const T = (name, subjects) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [] });
  return {
    version: 4,
    name: "2026 冬期講習 中123",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    teachers: [T("小松", ["国語"]), T("堀上", ["英語"])],
    activeTabId: 1,
    dates: [{ id: 1, label: "12/25(金)" }, { id: 2, label: "12/26(土)" }],
    periods: [{ id: 1, label: "1限 (13:00~14:10)" }],
    tabs: [
      {
        id: 1,
        name: "中3",
        config: {
          // 普段のクラスに結び付けたクラスがあるタブなので、凡例に ★ の説明が出る
          classes: [
            { id: 1, label: "3S", regular: { grade: "中3", classes: ["S"] } },
            { id: 2, label: "3A" },
          ],
          subjectCounts: { 国語: 1, 英語: 1 },
        },
        schedule: {
          "d1-p1-c1": { subject: "国語", teacher: "小松" },
          "d1-p1-c2": { subject: "英語", teacher: "堀上" },
        },
      },
    ],
    subjects: ["英語", "国語"],
    subjectColors: {},
    combinedGroups: [],
    externalCounts: {},
    externalSessions: [],
    externalSessionPresets: [],
    snapshots: [],
  };
})();

test("講習時間割作成: 教科の強調が紙面の見出し・凡例・太枠に出て、select の代わりに紙面用の文字が出る", async ({
  page,
}) => {
  await page.addInitScript((project) => {
    if (sessionStorage.getItem("__seeded")) return;
    localStorage.setItem("builder.schedule_project.winter", JSON.stringify(project));
    sessionStorage.setItem("__seeded", "1");
  }, HIGHLIGHT_PROJECT);
  await page.goto("/genekibu-kanri/");
  await openKoshuBuilder(page, { season: "winter" });
  await page.getByLabel("強調表示").selectOption("s:国語");

  // 画面: select がそのまま出て、紙面用の文字・見出しは隠れている (見た目を変えない)
  await expect(page.locator("#select-1-1-1-subject")).toBeVisible();
  await expect(page.locator("#select-1-1-1-cell .builder-print-subject")).toBeHidden();
  await expect(page.locator(".builder-print-heading")).toBeHidden();

  // 画面のプルダウンで選ばれている項目の文字 (紙面の講師欄と同じになるはず)
  const selectedText = (id) => page.locator(id).evaluate((el) => el.options[el.selectedIndex].textContent);
  const screenTeacher1 = await selectedText("#select-1-1-1-teacher");
  const screenTeacher2 = await selectedText("#select-1-1-2-teacher");

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);

  const heading = page.locator(".builder-print-heading");
  await expect(heading).toBeVisible();
  await expect(heading).toContainText("2026 冬期講習 中123 — 中3【強調: 国語】");
  await expect(heading).toContainText("太枠 = 国語のコマ / 薄い表示 = それ以外");
  await expect(heading).toContainText("★ = 普段 (通常授業) このクラスのこの科目を担当している講師");

  // 紙面: select は隠れ、科目名と「講師名 (その日N/M)」の文字が出る (2026-12-01。
  // 講師欄の付記は画面のプルダウンで選ばれている項目と同じ)
  await expect(page.locator("#select-1-1-1-subject")).toBeHidden();
  await expect(page.locator("#select-1-1-1-teacher")).toBeHidden();
  await expect(page.locator("#select-1-1-1-cell .builder-print-subject")).toHaveText("国語");
  await expect(page.locator("#select-1-1-1-cell .builder-print-teacher")).toHaveText("小松 (その日1/6)");
  // 堀上は見本のデータでその日に通常授業がある (「通常n」、2026-12-17)。数は日付ラベルを
  // 何年に解くか (= テストを走らせた日) で変わるので形だけ見る
  const horikami = /^堀上 \(その日1\/6( 通常\d+)?\)$/;
  await expect(page.locator("#select-1-1-2-cell .builder-print-teacher")).toHaveText(horikami);
  expect(screenTeacher1).toBe("小松 (その日1/6)");
  expect(screenTeacher2).toMatch(horikami);
  expect(await page.locator("#select-1-1-2-cell .builder-print-teacher").textContent()).toBe(screenTeacher2);
  // 付記は一回り小さい
  const sizes = await page.locator("#select-1-1-1-cell .builder-print-teacher").evaluate((el) => [
    parseFloat(getComputedStyle(el).fontSize),
    parseFloat(getComputedStyle(el.querySelector(".builder-print-teacher-load")).fontSize),
  ]);
  expect(sizes[1]).toBeLessThan(sizes[0]);

  // 強調のセルは outline の太枠 (ring に頼らない)、ほかは薄表示 (画面の 0.4 より濃い)
  const match = await page.locator("#select-1-1-1-cell").evaluate((el) => {
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: cs.outlineWidth, shadow: cs.boxShadow };
  });
  expect(match).toEqual({ style: "solid", width: "3px", shadow: "none" });
  const dimOpacity = await page
    .locator("#select-1-1-2-cell")
    .evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(dimOpacity).toBeGreaterThan(0.4);
  expect(dimOpacity).toBeLessThan(1);
});

// L2h (2026-11-07): まとめて印刷。タブを切り替えずに (タブ × 強調) の組ごとの紙面を印刷専用の
// 欄に描き、window.print() する。各組は新しいページから、見出し・凡例・紙面用の文字は個別印刷と
// 同じ。終わったら (afterprint) 欄を片付け、開いているタブ・強調はそのまま。
test("講習時間割作成: まとめて印刷が 2 タブ × 2 教科の紙面を組ごとの改ページで刷り、元の状態のまま", async ({
  page,
}) => {
  const project = {
    ...HIGHLIGHT_PROJECT,
    tabs: [
      HIGHLIGHT_PROJECT.tabs[0],
      {
        id: 2,
        name: "中1・2",
        config: { classes: [{ id: 1, label: "1S" }], subjectCounts: { 国語: 1, 英語: 1 } },
        schedule: {
          "d1-p1-c1": { subject: "英語", teacher: "堀上" },
          "d2-p1-c1": { subject: "国語", teacher: "小松" },
        },
      },
    ],
  };
  await page.addInitScript((p) => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls += 1;
    };
    if (sessionStorage.getItem("__seeded")) return;
    localStorage.setItem("builder.schedule_project.winter", JSON.stringify(p));
    sessionStorage.setItem("__seeded", "1");
  }, project);
  await page.goto("/genekibu-kanri/");
  await openKoshuBuilder(page, { season: "winter" });
  await page.getByLabel("強調表示").selectOption("t:堀上");

  await page.getByRole("button", { name: "🖨️ まとめて" }).click();
  const dialog = page.getByRole("dialog", { name: "まとめて印刷" });
  await expect(dialog).toContainText("2 タブ × 2 強調 = 4 枚");
  await dialog.getByRole("button", { name: "🖨️ 4 枚を印刷" }).click();
  await page.waitForFunction(() => window.__printCalls === 1);
  await expect(dialog).toBeHidden();

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);
  // 画面の時間割・見出しは紙面に出ない
  await expect(page.locator(".print-container.builder-main-sheet")).toBeHidden();
  const sheets = page.locator(".builder-batch-print .builder-batch-sheet");
  await expect(sheets).toHaveCount(4);
  await expect(sheets.locator(".builder-print-heading > div:first-child")).toHaveText([
    "2026 冬期講習 中123 — 中3【強調: 英語】",
    "2026 冬期講習 中123 — 中1・2【強調: 英語】",
    "2026 冬期講習 中123 — 中3【強調: 国語】",
    "2026 冬期講習 中123 — 中1・2【強調: 国語】",
  ]);
  // 各組は新しいページから (2 組目以降)
  const breaks = await sheets.evaluateAll((els) => els.map((el) => getComputedStyle(el).breakBefore));
  expect(breaks).toEqual(["auto", "page", "page", "page"]);
  // セルの中身は「-」ではなくそのタブの科目・講師 (2 組目 = 中1・2 の 1 日目は英語・堀上 = 強調)
  const second = sheets.nth(1);
  await expect(second.locator('td[data-highlight="match"] .builder-print-subject')).toHaveText(["英語"]);
  // 堀上は 12/25 に中3 と中1・2 で 1 コマずつ (まとめて印刷でもプルダウンと同じ全タブの数)
  // (その日に通常授業があれば「通常n」も付く。数はテストを走らせた年で変わる)
  await expect(second.locator('td[data-highlight="match"] .builder-print-teacher')).toHaveText([
    /^堀上 \(その日2\/6( 通常\d+)?\)$/,
  ]);
  await expect(second.locator('td[data-highlight="dim"] .builder-print-subject')).toHaveText(["国語"]);
  await expect(page.locator(".builder-batch-print select")).toHaveCount(0);

  // 印刷が終わったら片付け、開いているタブ・強調はそのまま
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".builder-batch-print")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /中3/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("強調表示")).toHaveValue("t:堀上");
  const stored = await page.evaluate(
    () => JSON.parse(localStorage.getItem("builder.schedule_project.winter")).activeTabId
  );
  expect(stored).toBe(1);
});

// 出勤可能まとめ (2026-12-01、2026-12-18 に B4 縦へ作り直し): ⚙ 設定 → 出勤可能調査 → 誰が入れるか
// の 🖨 印刷。設定のモーダル (no-print) の中から刷るので、紙面は body 直下の印刷専用の欄に描き、
// 印刷の間だけアプリ全体を紙面から外す。行 = 日付 × 時限、列 = 講師。入っているマスは
// クラス + 科目の略と黒の太枠、× / 未記入なのに入っているマスは赤の太枠と左上の印。
// 週の計、期間全体の集計と備考。afterprint で片付ける。
test("講習時間割作成: 出勤可能まとめの印刷がアプリを隠して一覧・集計・備考を刷り、終わったら片付ける", async ({
  page,
}) => {
  const T = (name, subjects, extra = {}) => ({ name, subjects, ngSlots: [], ngClasses: [], priorityClasses: [], ...extra });
  const project = {
    ...HIGHLIGHT_PROJECT,
    teachers: [
      T("小松", ["国語"], {
        availability: { "12/25(金)": { "1限 (13:00~14:10)": "ng" }, "12/26(土)": { "1限 (13:00~14:10)": "ok" } },
        availabilityMemo: "2月以降の予定は全くあてになりません",
      }),
      T("堀上", ["英語"], { availability: { "12/26(土)": { "1限 (13:00~14:10)": "ok" } } }),
    ],
  };
  await page.addInitScript((p) => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls += 1;
    };
    if (sessionStorage.getItem("__seeded")) return;
    localStorage.setItem("builder.schedule_project.winter", JSON.stringify(p));
    sessionStorage.setItem("__seeded", "1");
  }, project);
  await page.goto("/genekibu-kanri/");
  await openKoshuBuilder(page, { season: "winter" });
  await page.getByRole("button", { name: "⚙️ 設定" }).click();
  await page.getByRole("tab", { name: "🙋 出勤可能調査" }).click();
  await page.getByRole("tab", { name: "👀 誰が入れるか" }).click();
  await page.getByRole("button", { name: "🖨 印刷" }).click();
  await page.waitForFunction(() => window.__printCalls === 1);

  await page.emulateMedia({ media: "print" });
  const sheet = page.locator(".avs-print-root");
  await expect(sheet).toBeVisible();
  // アプリ (設定のモーダルも時間割も) は紙面に出ない
  await expect(page.locator("#root")).toBeHidden();
  await expect(sheet.locator(".avs-title")).toHaveText("2026 冬期講習 中123\u3000出勤可能まとめ（全講師 2名）");
  // 列 = 講師 (画面の一覧と同じ教科のまとまり順: 英語の堀上 → 国語の小松) + 空き○
  await expect(sheet.locator(".avs-week thead th")).toHaveText(["日付", "時間", "堀上", "小松", "空き○"]);
  // 行 = 日付 × 時限 (週ごと)
  await expect(sheet.locator(".avs-wl").first()).toHaveText("12/21（月）〜 12/26（土）の週");
  await expect(sheet.locator("td.avs-time")).toHaveText(["1限 13:00", "1限 13:00"]);
  // 小松 12/25 は × なのに 3S 国語、堀上 12/25 は未記入なのに 3A 英語に入っている → 赤の太枠 + 左上の印
  const alert = sheet.locator("td.avs-alert");
  await expect(alert).toHaveText(["未3A英", "×3S国"]);
  const shadow = await alert.first().evaluate((el) => getComputedStyle(el).boxShadow);
  expect(shadow).toContain("inset");
  // 12/26 は 2 人とも ○ で入っていない → 空き○ 2
  await expect(sheet.locator("td.avs-free")).toHaveText(["0", "2"]);
  await expect(sheet.locator("tr.avs-wsum")).toContainText("1コマ／1日");
  await expect(sheet).toContainText("期間全体の集計（12/25〜12/26）");
  await expect(sheet.locator("table.avs-st")).toContainText("2月以降の予定は全くあてになりません");

  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".avs-print-root")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains("avs-printing"))).toBe(false);
});

// 講師別（1日）(2026-11-30): 講習時間割作成の表示の切替。縦 = 講師・横 = 時間の閲覧・印刷用の
// 表で、紙面は横向き・1 日 1 枚。時間割の A3 縦の @page とは同時に出さず、アプリの見出しと
// 講習の枠の余白は紙面で外す (1 枚に収めるため)。期間でまとめては日ごとに改ページ。
test("講習時間割作成: 講師別（1日）が横向き 1 枚の紙面になり、期間でまとめて印刷は日ごとに改ページ", async ({
  page,
}) => {
  await page.addInitScript((project) => {
    if (sessionStorage.getItem("__seeded")) return;
    localStorage.setItem("builder.schedule_project.winter", JSON.stringify(project));
    sessionStorage.setItem("__seeded", "1");
  }, HIGHLIGHT_PROJECT);
  await page.goto("/genekibu-kanri/");
  await openKoshuBuilder(page, { season: "winter" });
  const before = await page.evaluate(() => localStorage.getItem("builder.schedule_project.winter"));

  await page.getByRole("radio", { name: "講師別（1日）" }).click();
  const day = page.locator(".tdl-main .tdl-day");
  await expect(day).toBeVisible();
  await page.getByLabel("表示する日").fill("2026-12-25");
  await expect(day.getByRole("heading")).toContainText("2026年12月25日(金) 講師別タイムライン");
  // 見本の通常授業 (金曜) と講習の 2 コマが 1 枚に並ぶ。講習のコマは帯の文字がクラス名
  const koshuBar = day.locator('.tdl-group[data-subject="国語"] .tdl-row[data-teacher="小松"] .tdl-bar').first();
  await expect(koshuBar).toContainText("3S");
  // 帯は時刻に比例した位置と幅 (13:00〜14:10 の講習のコマは、夜の通常授業より左。
  // 幅は 70 分ぶん = 時間軸に対する割合)
  const pos = await koshuBar.evaluate((el) => {
    const track = el.parentElement.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const lefts = [...document.querySelectorAll(".tdl-main .tdl-bar")].map(
      (b) => b.getBoundingClientRect().left
    );
    return { left: r.left, width: r.width, trackWidth: track.width, maxLeft: Math.max(...lefts) };
  });
  expect(pos.maxLeft).toBeGreaterThan(pos.left + pos.width);
  expect(pos.width).toBeGreaterThan(20);
  expect(pos.width).toBeLessThan(pos.trackWidth / 4);
  // 表示を切り替えても project は書かない
  expect(await page.evaluate(() => localStorage.getItem("builder.schedule_project.winter"))).toBe(before);

  await page.emulateMedia({ media: "print" });
  await expectPrintChromeHidden(page);
  await expect(day).toBeVisible();
  await expect(page.locator(".tdl-controls")).toBeHidden();
  // アプリの見出し (画面名) は紙面に出さない (日付つきの見出しが紙面の中にある)
  await expect(page.locator(".app-h1")).toBeHidden();
  // 紙面は横向き。時間割の A3 縦の @page は出ていない
  const pageRules = await page.evaluate(() => {
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        if (r.type === CSSRule.PAGE_RULE) out.push(r.style.getPropertyValue("size"));
        else if (r.cssRules) walk(r.cssRules);
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        walk(sheet.cssRules);
      } catch {
        // 他オリジンのシートは読めない
      }
    }
    return out;
  });
  expect(pageRules).toContain("landscape");
  expect(pageRules).not.toContain("A3 portrait");
  // 横にはみ出さない (帯の位置は % なので紙面の幅に追従する)
  const overflow = await page.evaluate(() => {
    const grid = document.querySelector(".tdl-main .tdl-grid");
    return grid.scrollWidth - grid.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
  // 1 日 = 1 枚
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length).toBe(1);

  // 期間でまとめて: コマのある日ごとの紙面を印刷専用の欄に並べる (window.print は差し替える)
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls += 1;
    };
  });
  await page.getByRole("button", { name: /期間でまとめて/ }).click();
  const panel = page.getByRole("group", { name: "期間でまとめて印刷" });
  await panel.getByLabel("開始日").fill("2026-12-25");
  await panel.getByLabel("終了日").fill("2026-12-27");
  await panel.getByRole("button", { name: /この期間を印刷/ }).click();
  await expect.poll(() => page.evaluate(() => window.__printCalls)).toBe(1);
  await page.emulateMedia({ media: "print" });
  const sheets = page.locator(".tdl-batch .tdl-day");
  // 12/27 (日) は通常授業も講習も無いので飛ばす
  await expect(sheets).toHaveCount(2);
  await expect(page.locator(".tdl-main")).toBeHidden();
  const breaks = await sheets.evaluateAll((els) => els.map((el) => getComputedStyle(el).breakBefore));
  expect(breaks).toEqual(["auto", "page"]);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".tdl-batch")).toHaveCount(0);
});

// 通常時間割作成の紙面を、列数の違うセクション (中学部 3 列 / 高校部 8 列)
// が同居する形で検証する。時間列の幅は `table-layout: fixed` の等分に任せると
// **セクションの列数で変わる** (実測 A4 縦: 3 列で 171px / 8 列で 76px / 1 列で
// 343px) ため、曜日ごとに刷った紙で左端が揃わず、狭いほうでは時刻
// (「18:30-19:30」= 約 86px) が隣のクラス列へはみ出していた。CSS 文字列の
// 単体テスト (printStyle.test.js) では拾えない実挙動なのでここで測る。
test("通常時間割作成: 紙面の時間列が全セクションで同じ幅・時刻がはみ出さない", async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("genyakubu-session-view", "regular-builder");
    const cell = { subj: "高松一文系数学", teacher: "堀上" };
    const fill = (periodIds, classIds) => {
      const out = {};
      for (const p of periodIds)
        for (const c of classIds) out[`水|${p}|${c}`] = { ...cell };
      return out;
    };
    localStorage.setItem(
      "genyakubu-regular-builder-project",
      JSON.stringify({
        version: 2,
        activeProjectId: 1,
        projects: [
          {
            id: 1,
            version: 1,
            name: "E2E 紙面",
            periods: [
              { id: 1, label: "", time: "18:00-18:45" },
              { id: 2, label: "", time: "18:55-19:40" },
              { id: 3, label: "", time: "18:30-19:30" },
              { id: 4, label: "", time: "19:40-20:40" },
            ],
            subjects: ["数学"],
            teachers: [{ name: "堀上" }],
            tabs: [
              {
                id: 1,
                name: "中3",
                grade: "中3",
                group: "中学部",
                classes: [1, 2, 3].map((id) => ({
                  id,
                  label: "SAB"[id - 1],
                  room: `50${id}`,
                })),
                days: ["水"],
                periodIds: [1, 2],
                schedule: fill([1, 2], [1, 2, 3]),
              },
              // 8 列 = 時間列が最も狭くなるセクション (高2 4 列 + 高3 4 列)
              ...[2, 3].map((tabId) => ({
                id: tabId,
                name: tabId === 2 ? "高2" : "高3",
                grade: tabId === 2 ? "高2" : "高3",
                group: "高校部・本校",
                classes: [1, 2, 3, 4].map((id) => ({
                  id,
                  label: "",
                  room: `${tabId === 2 ? 40 : 70}${id}`,
                })),
                days: ["水"],
                periodIds: [3, 4],
                schedule: fill([3, 4], [1, 2, 3, 4]),
              })),
            ],
          },
        ],
      })
    );
  });

  await page.goto("/genekibu-kanri/");
  await expect(page.locator(".regb-section")).toHaveCount(2, {
    timeout: 30_000,
  });

  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: PRINT_PAGE_WIDTH, height: 1040 });

  const measure = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".regb-section")].map((sec) => {
        const th = sec.querySelector("tbody .regb-timecol");
        const range = document.createRange();
        range.selectNodeContents(th);
        const rects = [...range.getClientRects()];
        return {
          cols: sec.querySelectorAll("thead tr")[1].children.length,
          // 見出し行の時間列 = 実際に列幅を決めているセル
          width: Math.round(
            sec
              .querySelector("thead .regb-timecol")
              .getBoundingClientRect().width
          ),
          // 時刻が 2 行に折り返していないか (= 幅が足りているか)
          lines: rects.length,
          textWidth: Math.round(Math.max(...rects.map((r) => r.width))),
          cellWidth: Math.round(th.getBoundingClientRect().width),
        };
      })
    );

  for (const compact of [false, true]) {
    if (compact) {
      // コンパクト表示は文字が小さいぶん時間列も詰める (別の固定幅)。
      // ツールバーを押すのは画面幅を戻してから (紙面幅ではモバイル扱いに
      // なり、サイドバーの backdrop がクリックを吸う)
      await page.emulateMedia({ media: "screen" });
      await page.setViewportSize({ width: 1200, height: 900 });
      await page.getByRole("button", { name: /コンパクト/ }).click();
      await page.emulateMedia({ media: "print" });
      await page.setViewportSize({ width: PRINT_PAGE_WIDTH, height: 1040 });
    }
    const rows = await measure();
    expect(rows.map((r) => r.cols)).toEqual([3, 8]);
    // 列数が違っても時間列の幅は同じ (曜日をまたいでも同じ実寸になる)
    expect(new Set(rows.map((r) => r.width)).size).toBe(1);
    for (const r of rows) {
      // 時刻が隣のクラス列へはみ出さない (収まらなければ折り返す)
      expect(r.lines).toBe(1);
      expect(r.textWidth).toBeLessThan(r.cellWidth);
    }
  }
});

test("月次カレンダー: popup 印刷にタイトル・印刷日・凡例が注入される", async ({
  page,
  context,
}) => {
  // popup 側の window.print() を止めて onafterprint → close を防ぐ
  await context.addInitScript(() => {
    window.print = () => {};
  });

  await page.goto("/genekibu-kanri/");
  await page.locator(".sidebar button").filter({ hasText: /^奥村/ }).first().click();
  await page.getByRole("button", { name: "月間", exact: true }).click();
  await expect(page.locator(".month-print-root")).toBeVisible();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "現在のビューを印刷" }).click(),
  ]);

  // buildMonthHeaderHtml が注入するヘッダ 3 点セット
  await expect(popup.locator(".month-print-page-title")).toContainText("月");
  await expect(popup.locator(".month-print-page-title")).toContainText("奥村");
  await expect(popup.locator(".month-print-meta")).toContainText("印刷");
  await expect(popup.locator(".month-print-legend")).toContainText("代行");
  // 本文 (カレンダー) もコピーされている
  await expect(popup.locator(".month-print-root")).toHaveCount(1);
});

test("タイムテーブル: 全曜日まとめ印刷が曜日ごとの紙面を 1 つの popup に出す", async ({
  page,
  context,
}) => {
  // popup 側の window.print() を止めて onafterprint → close を防ぐ
  await context.addInitScript(() => {
    window.print = () => {};
  });

  await page.clock.setFixedTime(GRID_DAY);
  await gotoDashboard(page);
  // Dashboard の既定は時間割モード (ExcelGridView)
  await expect(page.locator(".excel-grid-sections")).toBeVisible();

  // 画面に出ている曜日 (木) を控えておく。印刷後に戻ることを確かめる。
  const activeDayBefore = await page
    .locator(".excel-print-day-body")
    .textContent();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "全曜日をまとめて印刷" }).click(),
  ]);

  // 曜日ブロックが複数枚 (デモデータは月〜土にコマがある)
  const days = popup.locator(".excel-print-day");
  await expect(days.first()).toBeAttached();
  expect(await days.count()).toBeGreaterThan(1);
  // 各ブロックに中学/高校のセクションヘッダが付く
  await expect(
    days.first().locator(".excel-print-page-title").first()
  ).toContainText("中学の時間割");
  // 曜日ごとに改ページ (先頭ブロックだけ auto)。改ページ規則は @media print
  // の中なので popup を print メディアにしてから読む。
  await popup.emulateMedia({ media: "print" });
  const breaks = await days.evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).breakBefore)
  );
  expect(breaks[0]).toBe("auto");
  expect(breaks.slice(1).every((b) => b === "page")).toBe(true);

  // 画面側は元の曜日に戻っている (印刷用の差し替えが残らない)
  await expect(page.locator(".excel-print-day-body")).toHaveText(
    activeDayBefore
  );
});

// 月次の 📋 まとめて印刷 (usePrintJobs.handleBatchPrint)。
// - popup はクリック直下で先に開くので、実ブラウザでは開いた瞬間に新しい
//   タブへフォーカスが移り、元のタブは background になる。background のタブ
//   では requestAnimationFrame が呼ばれないため、rAF 待ちにすると 1 枚目で
//   永久に止まる (2026-09-12 の「まとめて印刷が効かない」)。ここでは rAF を
//   一切呼び返さない stub にして、rAF に依存しない実装だけが通るようにする
// - テスト期間のタグは講師ごとに担当コマから導出する (サイドバーで講師を
//   選んだときと同じ)。杉原 (高松西) と 奥村 (高松桜井・高松一) で
//   「除外タグ」が違う紙面になること
test("月次カレンダー: まとめて印刷が background タブでも完了し、タグは講師ごとに絞られる", async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    window.print = () => {};
    // background タブの挙動を再現: rAF のコールバックを決して呼ばない
    window.requestAnimationFrame = () => 0;
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "genyakubu-exam-periods",
      JSON.stringify([
        {
          id: 1,
          name: "高松西 中間",
          startDate: "2026-09-14",
          endDate: "2026-09-16",
          targetGrades: [],
          stopsClasses: false,
          tags: ["高松西"],
          classExceptions: [],
        },
      ])
    );
  });

  await page.goto("/genekibu-kanri/");
  await page.locator(".sidebar button").filter({ hasText: /^奥村/ }).first().click();
  await page.getByRole("button", { name: "月間", exact: true }).click();
  await expect(page.locator(".month-print-root")).toBeVisible();

  await page.getByRole("button", { name: "講師を選んでまとめて印刷" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // チェックは 杉原 → 奥村 の順だが、印刷順はダイアログに出ている順
  // (よみ未設定なので名前順: 奥村 → 杉原)
  await dialog.getByLabel("杉原", { exact: true }).check();
  await dialog.getByLabel("奥村", { exact: true }).check();
  // タグの扱いの既定は「講師ごとに絞る」
  await expect(dialog.getByRole("radio", { name: /講師ごとに担当コマから絞る/ })).toBeChecked();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    dialog.getByRole("button", { name: "2 名分を印刷" }).click(),
  ]);

  // 生成が終わると popup に講師ごとの紙面が入り、ダイアログが閉じる
  await expect(popup.locator(".batch-print-page")).toHaveCount(2, { timeout: 15_000 });
  await expect(dialog).toBeHidden();

  const titles = popup.locator(".month-print-page-title");
  await expect(titles.nth(0)).toContainText("奥村");
  await expect(titles.nth(1)).toContainText("杉原");
  // 奥村は 高松西 のコマを持たないので除外、杉原は持つので除外なし
  const metas = popup.locator(".month-print-meta");
  await expect(metas.nth(0)).toContainText("除外タグ: 高松西");
  await expect(metas.nth(1)).not.toContainText("除外タグ");

  // 元のタブは元の講師 (奥村) の月間ビューに戻っている
  await expect(page.locator(".month-print-root")).toBeVisible();
  await expect(page.locator("h1, h2").filter({ hasText: "奥村" }).first()).toBeVisible();
});

// 「現在の表示設定のまま」を選ぶと、講師ごとの導出はせず今のタグ設定を
// 全員に使う (全員のテスト期間をぜんぶ載せて刷りたいとき)
test("月次カレンダー: まとめて印刷で「現在の表示設定のまま」を選ぶと全員同じタグになる", async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    window.print = () => {};
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "genyakubu-exam-periods",
      JSON.stringify([
        {
          id: 1,
          name: "高松西 中間",
          startDate: "2026-09-14",
          endDate: "2026-09-16",
          targetGrades: [],
          stopsClasses: false,
          tags: ["高松西"],
          classExceptions: [],
        },
      ])
    );
    // 奥村を選んだときの導出値 (高松西 は除外) が保存されている状態
    localStorage.setItem(
      "genyakubu-event-visibility",
      JSON.stringify({ exam: true, special: false, tagFilters: { 高松西: false } })
    );
  });

  await page.goto("/genekibu-kanri/");
  await page.locator(".sidebar button").filter({ hasText: /^杉原/ }).first().click();
  await page.getByRole("button", { name: "月間", exact: true }).click();
  // 杉原 (高松西 担当) を選んだので導出で 高松西 は ON に戻る。ここから
  // 手動で 高松西 を OFF にした状態を作る
  await page.getByRole("button", { name: /高松西/ }).first().click();

  await page.getByRole("button", { name: "講師を選んでまとめて印刷" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("奥村", { exact: true }).check();
  await dialog.getByLabel("杉原", { exact: true }).check();
  await dialog.getByRole("radio", { name: /現在の表示設定のまま/ }).check();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    dialog.getByRole("button", { name: "2 名分を印刷" }).click(),
  ]);
  await expect(popup.locator(".batch-print-page")).toHaveCount(2, { timeout: 15_000 });
  const metas = popup.locator(".month-print-meta");
  await expect(metas.nth(0)).toContainText("除外タグ: 高松西");
  await expect(metas.nth(1)).toContainText("除外タグ: 高松西");
});

// 月次の 🖼 画像にする (usePrintJobs.handleBatchImages)。まとめて印刷と同じ
// 講師 × 月の紙面を 1 人 1 枚の PNG にして、ダイアログから保存・共有する
// (LINE でバイトに送る用。2026-10-15)。実 Chromium で SVG foreignObject →
// canvas → PNG が通り、白紙でない画像になることまで確かめる。
// (Linux の Chromium には共有シートが無いので「保存」= ダウンロードの経路)
test("月次カレンダー: まとめて印刷ダイアログから 1 人 1 枚の画像を作って保存できる", async ({
  page,
}, testInfo) => {
  // 保存時に付けたファイル名を記録する。Playwright の suggestedFilename は
  // 実行環境のロケールが UTF-8 でないと日本語名が "download" に化けるので、
  // <a download> に入れた名前そのものを見る
  await page.addInitScript(() => {
    window.__downloadNames = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) window.__downloadNames.push(this.download);
      return click.call(this);
    };
  });
  await page.goto("/genekibu-kanri/");
  await page.locator(".sidebar button").filter({ hasText: /^奥村/ }).first().click();
  await page.getByRole("button", { name: "月間", exact: true }).click();
  await expect(page.locator(".month-print-root")).toBeVisible();

  await page.getByRole("button", { name: "講師を選んでまとめて印刷" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("杉原", { exact: true }).check();
  await dialog.getByLabel("奥村", { exact: true }).check();
  await dialog.getByRole("button", { name: "2 名分を画像にする" }).click();

  // できた画像の一覧 (並びは印刷と同じ: 奥村 → 杉原)
  const list = dialog.getByRole("list", { name: "できた画像" });
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
  const imgs = list.getByRole("img");
  await expect(imgs.nth(0)).toHaveAttribute("alt", /^奥村 \d{4}年\d{1,2}月の月次予定$/);
  await expect(imgs.nth(1)).toHaveAttribute("alt", /^杉原 /);

  // 紙面の幅 (1120px) × 2 倍の画素で、白紙ではない (罫線・文字が描かれている)
  const stats = await imgs.nth(0).evaluate(async (img) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4 * 7) {
      if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) ink++;
    }
    return { w: img.naturalWidth, h: img.naturalHeight, ink };
  });
  expect(stats.w).toBe(2240);
  expect(stats.h).toBeGreaterThan(600);
  expect(stats.ink).toBeGreaterThan(5000);

  // 保存は講師名・年月の付いたファイル名のダウンロードになる
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "奥村 の画像を保存" }).click(),
  ]);
  const names = await page.evaluate(() => window.__downloadNames);
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/^奥村_\d{4}年\d{2}月_月次予定\.png$/);
  await download.saveAs(testInfo.outputPath("okumura-month.png"));

  // 画面は元の講師 (奥村) の月間ビューに戻っている
  await expect(page.locator(".month-print-root")).toBeVisible();
  await expect(page.locator("h1, h2").filter({ hasText: "奥村" }).first()).toBeVisible();

  // 「選び直す」で選択画面に戻り、チェックは残っている
  await dialog.getByRole("button", { name: "← 選び直す" }).click();
  await expect(dialog.getByLabel("奥村", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("杉原", { exact: true })).toBeChecked();
});

// 共有シートのある端末 (iPad / iPhone) では、行の「共有」でその人の画像だけ、
// 「まとめて共有」で全員分を navigator.share に渡す。Linux の Chromium には
// 共有シートが無いので navigator.share / canShare を差し替えて確かめる。
// 画面幅は iPad の縦向き。
test("月次カレンダー: 画像は共有シートへ 1 人ずつ / まとめて渡せる (iPad 幅)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = () => true;
    navigator.share = (data) => {
      window.__shared.push(Object.keys(data).join(","));
      window.__shared.push(data.files.map((f) => `${f.name}:${f.type}`));
      return Promise.resolve();
    };
  });
  await page.goto("/genekibu-kanri/");
  await page.locator(".sidebar button").filter({ hasText: /^奥村/ }).first().click();
  await page.getByRole("button", { name: "月間", exact: true }).click();
  await expect(page.locator(".month-print-root")).toBeVisible();

  await page.getByRole("button", { name: "講師を選んでまとめて印刷" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("奥村", { exact: true }).check();
  await dialog.getByLabel("杉原", { exact: true }).check();
  await dialog.getByRole("button", { name: "2 名分を画像にする" }).click();
  await expect(dialog.getByRole("list", { name: "できた画像" }).getByRole("listitem")).toHaveCount(
    2,
    { timeout: 30_000 }
  );
  await dialog.screenshot({ path: testInfo.outputPath("dialog-ipad.png") });

  await dialog.getByRole("button", { name: "杉原 の画像を共有" }).click();
  await dialog.getByRole("button", { name: "2 枚をまとめて共有" }).click();
  const shared = await page.evaluate(() => window.__shared);
  expect(shared[0]).toBe("files");
  expect(shared[1]).toHaveLength(1);
  expect(shared[1][0]).toMatch(/^杉原_\d{4}年\d{2}月_月次予定\.png:image\/png$/);
  expect(shared[3]).toHaveLength(2);
  expect(shared[3][0]).toMatch(/^奥村_/);
});

// メインメニューからも 月間予定の印刷・画像 を開ける (2026-10-15)。講師を選んで
// いない画面から始めても、講師 × 月を描き替えて撮り、終われば元のメインメニューへ
// 戻ること (usePrintJobs は selected = null / view = MENU を戻す)。
test("メインメニュー: 月間予定の印刷・画像から画像を作り、終わるとメインメニューに戻る", async ({
  page,
}) => {
  await page.goto("/genekibu-kanri/");
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
  await page
    .locator("#main-content")
    .getByRole("button", { name: /^月間予定の印刷・画像/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "月次予定をまとめて印刷・画像にする" });
  await dialog.getByLabel("奥村", { exact: true }).check();
  await dialog.getByLabel("杉原", { exact: true }).check();
  await dialog.getByRole("button", { name: "2 名分を画像にする" }).click();

  const list = page.getByRole("list", { name: "できた画像" });
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
  await expect(list.getByRole("img").nth(0)).toHaveAttribute("alt", /^奥村 /);
  // 後ろの画面はメインメニューに戻っている (講師の月間のままにしない)
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
  await expect(page.locator(".month-print-root")).toHaveCount(0);

  // ✕ (aria-label 閉じる) ではなく、一覧の下の「閉じる」
  await page.getByRole("dialog", { name: "月次予定の画像" }).getByText("閉じる", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
});

// メインメニューから開いた まとめて印刷 (popup)。月間をまだ 1 度も描いていない
// ので、遅延読み込みの MonthView が最初は「読み込み中...」になる。紙面が出るまで
// 待ってから撮ること (待たないと全員分が空で「印刷データを生成できません」に
// なっていた)。background タブの再現 (rAF を呼ばない) も上と同じ
test("メインメニュー: まとめて印刷も月間を開かずに刷れ、終わるとメインメニューに戻る", async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    window.print = () => {};
    window.requestAnimationFrame = () => 0;
  });
  await page.goto("/genekibu-kanri/");
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
  await page
    .locator("#main-content")
    .getByRole("button", { name: /^月間予定の印刷・画像/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "月次予定をまとめて印刷・画像にする" });
  await dialog.getByLabel("奥村", { exact: true }).check();
  await dialog.getByLabel("杉原", { exact: true }).check();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    dialog.getByRole("button", { name: "2 名分を印刷" }).click(),
  ]);
  await expect(popup.locator(".batch-print-page")).toHaveCount(2, { timeout: 15_000 });
  await expect(popup.locator(".month-print-page-title").nth(0)).toContainText("奥村");
  await expect(popup.locator(".month-print-grid").first()).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".app-h1")).toHaveText("メインメニュー");
});
