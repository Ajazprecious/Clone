import React, { createContext, useContext, useEffect, useState } from "react";
import { fooda } from "@/api/client";
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null),
    [isLoadingAuth, setLoading] = useState(fooda.auth.hasToken()),
    [authError, setError] = useState(null);
  async function checkAppState() {
    setError(null);
    if (!fooda.auth.hasToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setUser(await fooda.auth.me());
    } catch (e) {
      setUser(null);
      if (e.status !== 401)
        setError({ type: "connection", message: e.message });
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    checkAppState();
    window.addEventListener("fooda:session", checkAppState);
    return () => window.removeEventListener("fooda:session", checkAppState);
  }, []);
  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoadingAuth,
        isLoadingPublicSettings: false,
        authError,
        logout: fooda.auth.logout,
        navigateToLogin: fooda.auth.redirectToLogin,
        checkAppState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const state = useContext(AuthContext);
  if (!state) throw Error("AuthProvider missing");
  return state;
}
