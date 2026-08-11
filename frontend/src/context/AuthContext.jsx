/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState } from "react";
import { apiRequest, restoreAuthenticatedSession, storeAccessToken, subscribeToSessionExpiry } from "../services/apiClient";

const AuthContext = createContext(null);

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const restoredUser = await restoreAuthenticatedSession();
        if (active) setUser(restoredUser);
      } finally {
        if (active) setLoading(false);
      }
    }
    restore();
    return () => { active = false; };
  }, []);

  useEffect(() => subscribeToSessionExpiry(() => setUser(null)), []);

  const login = async (username, password) => {
    try {
      const response = await apiRequest("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok || !data.token || !data.user) {
        return { success: false, message: data.error || "Invalid username or password." };
      }
      storeAccessToken(data.token);
      setUser(data.user);
      return { success: true, user: data.user };
    } catch {
      return { success: false, message: "Authentication service is unavailable." };
    }
  };

  const logout = async () => {
    try { await apiRequest("/api/auth/logout", { method: "POST" }); } catch { /* local logout still applies */ }
    storeAccessToken("");
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, login, logout, isAuthenticated: Boolean(user), loading }}>
    {children}
  </AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside an AuthProvider");
  return context;
}

export default AuthProvider;
