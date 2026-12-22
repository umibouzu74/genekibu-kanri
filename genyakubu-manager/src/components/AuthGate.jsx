import { authMode, isConfigured } from "../firebase/config";
import { useAuth } from "../hooks/useAuth";
import { LoginForm } from "./LoginForm";

// ─── AuthGate (2026-12-22) ─────────────────────────────────────────
// authMode "account" (ビルドのときに VITE_AUTH_MODE=account) のときだけ働く。
// 未ログインならアプリ本体を出さずにログイン画面を出す。管理者・閲覧用の
// どちらのアカウントでもここから入る (どちらかは useAuth が /admins で決める)。
// 既定の "anonymous" と Firebase 未設定 (ローカルだけ) のときは何もしない。
// 共有ページ (#/share/…) は main.jsx でこの外に出すので、ここは通らない
export function AuthGate({ children }) {
  const { loading, needsLogin, checkingRole, signIn, signOutAdmin } = useAuth();

  if (authMode !== "account" || !isConfigured) return children;

  if (loading || checkingRole) {
    return (
      <div style={screen} role="status">
        <div style={{ color: "#8888aa", fontSize: 12 }}>読み込み中…</div>
      </div>
    );
  }

  if (needsLogin) {
    return (
      <div style={screen}>
        <div style={panel}>
          <div style={heading}>現役部 授業管理システム</div>
          <LoginForm isAdmin={false} onSignIn={signIn} onSignOut={signOutAdmin} title="ログイン" />
        </div>
      </div>
    );
  }

  return children;
}

const screen = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#1a1a2e",
};

const panel = {
  width: 280,
  padding: "16px 4px 8px",
  borderRadius: 8,
  background: "#1a1a2e",
  border: "1px solid #2a2a4e",
};

const heading = {
  color: "#fff",
  fontSize: 13,
  fontWeight: "bold",
  textAlign: "center",
  marginBottom: 8,
};
