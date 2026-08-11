import { apiUrl } from "../config/api.js";

const TOKEN_KEY = "ruralcare_access_token";
const expiryListeners = new Set();

export function subscribeToSessionExpiry(listener) {
  expiryListeners.add(listener);
  return () => expiryListeners.delete(listener);
}

function expireSession() {
  storeAccessToken("");
  for (const listener of expiryListeners) listener();
}

export function readAccessToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}

export function storeAccessToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* Authentication will fail closed on the next request. */ }
}

export async function apiRequest(path, options = {}) {
  const token = readAccessToken();
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(apiUrl(path), { ...options, headers });
  if (response.status === 401 && token && path !== "/api/auth/login") expireSession();
  return response;
}

export async function restoreAuthenticatedSession() {
  if (!readAccessToken()) return null;
  try {
    const response = await apiRequest("/api/auth/me");
    const data = await response.json();
    if (!response.ok || !data?.user) {
      storeAccessToken("");
      return null;
    }
    return data.user;
  } catch {
    storeAccessToken("");
    return null;
  }
}
