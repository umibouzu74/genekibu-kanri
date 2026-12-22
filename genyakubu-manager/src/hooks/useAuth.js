import { useCallback, useEffect, useState } from "react";
import {
  auth,
  db,
  isConfigured,
  authReady,
  ensureAnonymousSession,
  authMode,
} from "../firebase/config";
import {
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  onAuthStateChanged,
} from "firebase/auth";
import { get, ref } from "firebase/database";

// ─── useAuth ───────────────────────────────────────────────────────
// Manages Firebase authentication state.
//   - 既定 (authMode "anonymous"): 閲覧者は自動で匿名サインイン、メール＋パスワードで
//     ログインした人が管理者 (書き込みできる)
//   - authMode "account" (2026-12-22): 匿名では入らない。メール＋パスワードの人のうち、
//     RTDB の /admins/<uid> が true の人だけが管理者、ほかは閲覧用 (isViewer)。
//     未ログインの間は needsLogin が true (AuthGate がログイン画面を出す)
export function useAuth() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // authMode "account" のとき、/admins/<uid> を読んだ結果 (null = まだ / 対象外)
  const [adminFlag, setAdminFlag] = useState(null);

  useEffect(() => {
    if (!isConfigured || !auth) {
      setLoading(false);
      return;
    }

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });

    return unsub;
  }, []);

  const isSignedIn = Boolean(user && !user.isAnonymous);
  const accountMode = authMode === "account" && isConfigured;

  useEffect(() => {
    if (!accountMode || !isSignedIn || !db) {
      setAdminFlag(null);
      return;
    }
    let cancelled = false;
    setAdminFlag(null);
    get(ref(db, `admins/${user.uid}`))
      .then((snap) => {
        if (!cancelled) setAdminFlag(snap.val() === true);
      })
      .catch((err) => {
        console.warn("[auth] admins の確認に失敗:", err);
        if (!cancelled) setAdminFlag(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountMode, isSignedIn, user]);

  const isAdmin = accountMode ? isSignedIn && adminFlag === true : isSignedIn;
  const isViewer = accountMode && isSignedIn && adminFlag === false;
  const needsLogin = accountMode && !loading && !isSignedIn;
  // 管理者かどうかを確かめている間 (ログイン直後の一瞬)
  const checkingRole = accountMode && isSignedIn && adminFlag === null;

  const signIn = useCallback(async (email, password) => {
    if (!auth) throw new Error("Firebase未設定");
    await authReady;
    return signInWithEmailAndPassword(auth, email, password);
  }, []);

  const signOutAdmin = useCallback(async () => {
    if (!auth) return;
    await fbSignOut(auth);
    // config の見張りも入り直すので、同じ 1 本を待つ (匿名ユーザを 2 つ作らない)。
    // authMode "account" では何もしない (ログイン画面に戻る)
    await ensureAnonymousSession();
  }, []);

  return { user, isAdmin, isViewer, needsLogin, checkingRole, loading, signIn, signOutAdmin };
}
