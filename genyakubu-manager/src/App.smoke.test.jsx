// @vitest-environment jsdom
// App 全体のスモーク (2026-09-04)。App.jsx にはテストが無かったので、
// 「サイドバーから全ビューを開いてもクラッシュしない」ことだけを固定する。
// 各ビューの中身は個別のテストが担う。Firebase は未設定 (vite.config の
// test.env) なので localStorage だけで動く。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { ToastProvider } from "./hooks/useToasts";
import { ConfirmProvider } from "./hooks/useConfirm";
import { ErrorBoundary } from "./components/ErrorBoundary";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // URL で画面を開くテストが書き換えた URL を戻す
  window.history.replaceState(null, "", "/");
});

function renderApp() {
  return render(
    <ErrorBoundary>
      <ToastProvider render={() => null}>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

// サイドバーの全項目 (MENU_CONFIG の親 + 子)。ダイアログを開くもの
// (データ管理・日まるごと振替) は閲覧者には出ないか、ビューではないので除く。
// 欠勤組み換えは管理者専用 (adminOnly) で、このテストは閲覧者として動くので
// サイドバーに出ないことを別に確かめる
const VIEW_LABELS = [
  "メインメニュー",
  "ダッシュボード",
  "全講師一覧",
  "授業時間の集計",
  "時間割管理",
  "休講・テスト期間・イベント",
  "予定表チェック",
  "イベントカレンダー",
  "年間カレンダー",
  "講習時間割作成",
  "通常時間割作成",
  "附属の授業予定",
  "他校舎の授業",
  "引継ぎメモ",
  "作業メモ",
  "授業管理",
  "代行確定一覧",
  "講師管理",
  "有給・半休",
  "コースマスター管理",
];

async function expectNoCrash() {
  // Suspense の読み込みが終わるまで待ち、境界のフォールバックが出ていないこと
  await waitFor(
    () => {
      expect(screen.queryByText("読み込み中...")).toBeNull();
    },
    { timeout: 10000 }
  );
  expect(screen.queryByTestId("error-boundary-view")).toBeNull();
  expect(screen.queryByTestId("error-boundary-app")).toBeNull();
  expect(screen.queryByTestId("error-boundary-chunk")).toBeNull();
}

describe("App smoke", () => {
  it("初期表示 (メインメニュー) が描け、ボタンでダッシュボードへ移れる", async () => {
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();
    await expectNoCrash();
    // 閲覧者には管理者専用の項目 (欠勤組み換え) を出さない
    const main = document.getElementById("main-content");
    expect(within(main).queryByRole("button", { name: /欠勤組み換え/ })).toBeNull();
    fireEvent.click(within(main).getByRole("button", { name: /^ダッシュボード/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /ダッシュボード/ })).toBeInTheDocument();
    await expectNoCrash();
    // ダッシュボードの下にもメニュー (紙面には載せない)
    const menu = screen.getByRole("navigation", { name: "メニュー" });
    expect(menu.className).toContain("no-print");
    fireEvent.click(within(menu).getByRole("button", { name: /隔週管理/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /コースマスター管理/ })).toBeInTheDocument();
    await expectNoCrash();
  });

  it("メインメニューから画面の中のセクション (追加授業) へ飛べる", async () => {
    // jsdom には scrollIntoView が無いので、どこへスクロールしたかを記録する
    const original = Element.prototype.scrollIntoView;
    const scrolled = [];
    Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolled.push(this.id);
    };
    try {
      renderApp();
      await expectNoCrash();
      const main = document.getElementById("main-content");
      fireEvent.click(within(main).getByRole("button", { name: /^追加授業/ }));
      expect(
        await screen.findByRole("heading", { level: 1, name: /休講・テスト期間・イベント/ })
      ).toBeInTheDocument();
      await waitFor(() => expect(scrolled).toContain("hv-extraLesson"));
      await expectNoCrash();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("メインメニューから時間割管理のコース別終講日へ飛べる (C4)", async () => {
    const original = Element.prototype.scrollIntoView;
    const scrolled = [];
    Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolled.push(this.id);
    };
    try {
      renderApp();
      await expectNoCrash();
      const main = document.getElementById("main-content");
      fireEvent.click(within(main).getByRole("button", { name: /^コース別終講日/ }));
      expect(
        await screen.findByRole("heading", { level: 1, name: /時間割管理/ })
      ).toBeInTheDocument();
      await waitFor(() => expect(scrolled).toContain("tt-section-cohortCutoff"));
      await expectNoCrash();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("サイドバーの全ビューを順に開いてもクラッシュしない", async () => {
    renderApp();
    const nav = await screen
      .findByRole("navigation", { name: "メインナビゲーション", hidden: true })
      .catch(() => null);
    const scope = nav ? within(nav) : screen;
    // サイドバーはカテゴリごとに開け閉めする。全部開いてから順に押す
    for (const head of scope.queryAllByRole("button", { expanded: false })) {
      fireEvent.click(head);
    }
    for (const label of VIEW_LABELS) {
      const btn = scope.getAllByRole("button", { name: new RegExp(`^\\S*\\s*${label}`) })[0];
      fireEvent.click(btn);
      await expectNoCrash();
    }
    // 管理者専用の画面は閲覧者のサイドバーに出さない (開いても行き止まり)
    expect(scope.queryByRole("button", { name: /欠勤組み換え/ })).toBeNull();
  }, 60000);

  it("トップバーの 🔍 検索 / ? ボタンからコマンドパレットとヘルプを開ける (タッチ端末向け)", async () => {
    renderApp();
    await expectNoCrash();
    const search = screen.getByRole("button", { name: "コマンドパレットを開く" });
    expect(search.title).toMatch(/K/);
    expect(screen.getByRole("button", { name: "キーボードショートカット" })).toBeInTheDocument();
    fireEvent.click(search);
    // lazy 読み込みなので出るまで待つ
    const palette = await screen.findByRole("dialog", { name: "コマンドパレット" });
    expect(within(palette).getByRole("combobox")).toBeInTheDocument();
  });

  it("講師を選ぶと月間 (既定) と週間が描ける", async () => {
    renderApp();
    await expectNoCrash();
    // 初期データ (INIT_SLOTS) の講師がサイドバーに並ぶ
    const teacherBtns = screen.getAllByRole("button", { name: /^[^\s]+\s*\d+(\.5)?$/ });
    expect(teacherBtns.length).toBeGreaterThan(0);
    fireEvent.click(teacherBtns[0]);
    await expectNoCrash();
    fireEvent.click(screen.getByRole("button", { name: "週間", exact: true }));
    await expectNoCrash();
    fireEvent.click(screen.getByRole("button", { name: "月間", exact: true }));
    await expectNoCrash();
  }, 60000);

  // 月間予定のまとめて印刷・画像 (2026-10-15)。講師の月間のツールバーにしか
  // 無かったものをメインメニュー・サイドバーからも開く。対象月の既定は今月
  // (前に見ていた月間の月を引きずらない)
  it("月間予定の印刷・画像をメインメニューから開ける (対象月の既定は今月)", async () => {
    renderApp();
    await expectNoCrash();
    // 講師の月間で翌月へ動かしてから、メインメニューへ戻る
    const teacherBtns = screen.getAllByRole("button", { name: /^[^\s]+\s*\d+(\.5)?$/ });
    fireEvent.click(teacherBtns[0]);
    await expectNoCrash();
    fireEvent.click(screen.getByRole("button", { name: "次の月" }));
    const nav = await screen.findByRole("navigation", { name: "メインナビゲーション", hidden: true });
    fireEvent.click(within(nav).getByRole("button", { name: /^\S*\s*メインメニュー/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();

    const main = document.getElementById("main-content");
    fireEvent.click(within(main).getByRole("button", { name: /^月間予定の印刷・画像/ }));
    const dialog = await screen.findByRole("dialog", { name: "月次予定をまとめて印刷・画像にする" });
    const d = new Date();
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    expect(within(dialog).getByLabelText(`${d.getFullYear()}年${d.getMonth() + 1}月`)).toBeChecked();
    expect(
      within(dialog).getByLabelText(`${next.getFullYear()}年${next.getMonth() + 1}月`)
    ).not.toBeChecked();
    // 画面はメインメニューのまま
    expect(screen.getByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();
  }, 30000);

  // まとめて印刷・画像は月間を描き替えて撮るので、その間いまの画面は外れて
  // 作り直しになる。画面の中に入力途中のものを持ちうる画面からは、メインメニューへ
  // 移ってから開く (印刷のついでに黙って捨てない)
  it("授業管理からサイドバーで開くと、メインメニューへ移ってから開く", async () => {
    renderApp();
    await expectNoCrash();
    const nav = await screen.findByRole("navigation", { name: "メインナビゲーション", hidden: true });
    fireEvent.click(within(nav).getByRole("button", { name: /^\S*\s*授業管理/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /授業管理/ })).toBeInTheDocument();
    await expectNoCrash();
    // 月間予定の印刷・画像は「講師・スタッフ」のカテゴリの中
    fireEvent.click(within(nav).getByRole("button", { name: /講師・スタッフ/, expanded: false }));
    fireEvent.click(within(nav).getByRole("button", { name: /月間予定の印刷・画像/ }));
    expect(
      await screen.findByRole("dialog", { name: "月次予定をまとめて印刷・画像にする" })
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();
  }, 30000);

  // URL で画面を開く (2026-12-03)。Claude in Chrome が作業メモを直接開くため
  it("?view=work-notes&text=1 で作業メモをテキスト表示で開ける", async () => {
    localStorage.setItem(
      "genyakubu-work-notes",
      JSON.stringify({
        policies: [{ id: 1, title: "予備校部は早い時限から", category: "koshu" }],
        tasks: [{ id: 1, title: "福武先生の確認", status: "waiting" }],
        logs: [{ id: 1, date: "2026-12-01", summary: "中3 火木を作成" }],
      })
    );
    window.history.replaceState(null, "", "/?view=work-notes&text=1");
    renderApp();
    expect(
      await screen.findByRole("heading", { level: 1, name: /作業メモ/ })
    ).toBeInTheDocument();
    await expectNoCrash();
    const text = await screen.findByTestId("work-notes-text");
    expect(text.textContent).toContain("## 1. 方針・ルール");
    expect(text.textContent).toContain("予備校部は早い時限から");
    expect(text.textContent).toContain("## 2. 進行中・保留");
    expect(text.textContent).toContain("## 3. 作業ログ");
    // 別の画面へ移ると URL の view も移る (リロードで同じ画面に戻る)
    const nav = await screen.findByRole("navigation", { name: "メインナビゲーション", hidden: true });
    fireEvent.click(within(nav).getByRole("button", { name: /^\S*\s*メインメニュー/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe("?view=menu"));
  }, 30000);

  it("#work-notes でも開け、URL に指定が無ければ URL を変えない", async () => {
    window.history.replaceState(null, "", "/#work-notes");
    renderApp();
    expect(
      await screen.findByRole("heading", { level: 1, name: /作業メモ/ })
    ).toBeInTheDocument();
    await expectNoCrash();
    cleanup();
    // 新しいタブ (sessionStorage が空) で URL に指定なし = メインメニュー
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: /メインメニュー/ })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  }, 30000);

  it("ダッシュボードの「去年のこの時期」から引継ぎメモのその 1 件へ飛べる", async () => {
    const d = new Date();
    const lastYear = `${d.getFullYear() - 1}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    localStorage.setItem(
      "genyakubu-handover-notes",
      JSON.stringify([{ id: 9, date: lastYear, category: "事務", title: "去年の今日の申し送り" }])
    );
    renderApp();
    await expectNoCrash();
    const banner = await screen.findByRole("region", { name: "去年のこの時期 (引継ぎメモ)" });
    fireEvent.click(within(banner).getByRole("button", { name: "去年の今日の申し送り" }));
    expect(await screen.findByRole("heading", { level: 1, name: /引継ぎメモ/ })).toBeInTheDocument();
    await expectNoCrash();
    const card = (await screen.findAllByText("去年の今日の申し送り"))
      .map((el) => el.closest("article"))
      .find(Boolean);
    expect(card.id).toBe("handover-note-9");
  }, 30000);
});
