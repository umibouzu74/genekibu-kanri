// @vitest-environment jsdom
// アカウントで入る形 (VITE_AUTH_MODE=account、2026-12-22) のログイン画面。
// 既定 (匿名で閲覧) と Firebase 未設定のときは何もしない。
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({
  config: { authMode: "account", isConfigured: true },
  auth: {
    loading: false,
    needsLogin: false,
    checkingRole: false,
    signIn: () => Promise.resolve(),
    signOutAdmin: () => Promise.resolve(),
  },
}));

vi.mock("../firebase/config", () => ({
  get authMode() {
    return state.config.authMode;
  },
  get isConfigured() {
    return state.config.isConfigured;
  },
}));
vi.mock("../hooks/useAuth", () => ({ useAuth: () => state.auth }));

import { AuthGate } from "./AuthGate";

function renderGate() {
  return render(
    <AuthGate>
      <div>本体</div>
    </AuthGate>
  );
}

afterEach(() => {
  cleanup();
  state.config = { authMode: "account", isConfigured: true };
  state.auth = { ...state.auth, loading: false, needsLogin: false, checkingRole: false };
});

describe("AuthGate", () => {
  it("既定 (anonymous) では本体をそのまま出す", () => {
    state.config.authMode = "anonymous";
    state.auth.needsLogin = true;
    renderGate();
    expect(screen.getByText("本体")).toBeTruthy();
  });

  it("Firebase 未設定 (ローカルだけ) では本体をそのまま出す", () => {
    state.config.isConfigured = false;
    state.auth.needsLogin = true;
    renderGate();
    expect(screen.getByText("本体")).toBeTruthy();
  });

  it("account で未ログインならログイン画面を出し、本体は出さない", () => {
    state.auth.needsLogin = true;
    renderGate();
    expect(screen.queryByText("本体")).toBeNull();
    expect(screen.getByLabelText("メールアドレス")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
  });

  it("account でログインの確認中は読み込み中を出す", () => {
    state.auth.checkingRole = true;
    renderGate();
    expect(screen.queryByText("本体")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("account でログイン済みなら本体を出す", () => {
    renderGate();
    expect(screen.getByText("本体")).toBeTruthy();
  });
});
