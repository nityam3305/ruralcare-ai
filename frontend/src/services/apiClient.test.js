import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest, readAccessToken, restoreAuthenticatedSession, storeAccessToken, subscribeToSessionExpiry } from "./apiClient.js";

function installSessionStorage() {
  const values = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("initial restoration failure clears the saved session", async () => {
  installSessionStorage();
  storeAccessToken("expired-token");
  globalThis.fetch = async () => new Response(JSON.stringify({ success: false }), { status: 401, headers: { "Content-Type": "application/json" } });
  assert.equal(await restoreAuthenticatedSession(), null);
  assert.equal(readAccessToken(), "");
});

test("runtime authenticated 401 clears the token and notifies exactly once", async () => {
  installSessionStorage();
  storeAccessToken("expired-token");
  let expirations = 0;
  const unsubscribe = subscribeToSessionExpiry(() => { expirations += 1; });
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  await apiRequest("/api/queue");
  unsubscribe();
  assert.equal(readAccessToken(), "");
  assert.equal(expirations, 1);
});

test("login failure never emits authenticated-session expiry", async () => {
  installSessionStorage();
  let expirations = 0;
  const unsubscribe = subscribeToSessionExpiry(() => { expirations += 1; });
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  await apiRequest("/api/auth/login", { method: "POST" });
  unsubscribe();
  assert.equal(expirations, 0);
});
