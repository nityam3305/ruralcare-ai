import assert from "node:assert/strict";
import test from "node:test";
import { currentConnectivity, subscribeConnectivity } from "./connectivity.js";

test("connectivity state and listener cleanup are deterministic", () => {
  assert.equal(currentConnectivity({ onLine: false }), "offline");
  assert.equal(currentConnectivity({ onLine: true }), "online");
  const listeners = new Map(); const removed = [];
  const windowApi = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => removed.push(name) };
  const states = []; const cleanup = subscribeConnectivity((state) => states.push(state), windowApi);
  listeners.get("offline")(); listeners.get("online")(); cleanup();
  assert.deepEqual(states, ["offline", "online"]); assert.deepEqual(removed.sort(), ["offline", "online"]);
});
