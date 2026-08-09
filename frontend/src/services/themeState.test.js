import assert from "node:assert/strict";
import test from "node:test";

import {
  RURALCARE_THEME_KEY,
  applyRootTheme,
  resolveTheme,
  safelyReadPreference,
  safelyWritePreference,
  subscribeToSystemTheme,
  toggleTheme,
  validateSavedPreference,
} from "./themeState.js";

test("saved preference validation rejects missing and invalid values", () => {
  assert.equal(validateSavedPreference(null), null);
  assert.equal(validateSavedPreference(undefined), null);
  assert.equal(validateSavedPreference("system"), null);
  assert.equal(validateSavedPreference("DARK"), null);
});

test("saved light and dark preferences are retained", () => {
  assert.equal(validateSavedPreference("light"), "light");
  assert.equal(validateSavedPreference("dark"), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("missing preference falls back to the system theme", () => {
  assert.equal(resolveTheme(null, true), "dark");
  assert.equal(resolveTheme(null, false), "light");
});

test("root theme application adds and removes the dark class", () => {
  const classes = new Set(["existing"]);
  const root = {
    classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); } },
    dataset: {},
    style: {},
  };
  applyRootTheme("dark", root);
  assert.equal(classes.has("dark"), true);
  assert.equal(root.dataset.theme, "dark");
  assert.equal(root.style.colorScheme, "dark");
  applyRootTheme("light", root);
  assert.equal(classes.has("dark"), false);
  assert.equal(classes.has("existing"), true);
  assert.equal(root.style.colorScheme, "light");
});

test("preference read and write failures are contained", () => {
  const failingStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
  assert.equal(safelyReadPreference(failingStorage), null);
  assert.equal(safelyWritePreference("dark", failingStorage), false);
  assert.equal(safelyReadPreference(undefined), null);
  assert.equal(safelyWritePreference("invalid", undefined), false);

  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
  };
  assert.equal(safelyWritePreference("dark", storage), true);
  assert.equal(values.get(RURALCARE_THEME_KEY), "dark");
  assert.equal(safelyReadPreference(storage), "dark");
});

test("system-theme subscription reports changes and cleans up", () => {
  let listener;
  let removed;
  const matchMedia = () => ({
    matches: false,
    addEventListener(type, callback) { assert.equal(type, "change"); listener = callback; },
    removeEventListener(type, callback) { assert.equal(type, "change"); removed = callback; },
  });
  const observed = [];
  const unsubscribe = subscribeToSystemTheme((theme) => observed.push(theme), matchMedia);
  listener({ matches: true });
  listener({ matches: false });
  assert.deepEqual(observed, ["dark", "light"]);
  unsubscribe();
  assert.equal(removed, listener);
});

test("unavailable system APIs return a harmless cleanup function", () => {
  assert.doesNotThrow(() => subscribeToSystemTheme(() => {}, undefined)());
  assert.doesNotThrow(() => subscribeToSystemTheme(() => {}, () => { throw new Error("blocked"); })());
});

test("toggle behavior alternates canonical themes", () => {
  assert.equal(toggleTheme("light"), "dark");
  assert.equal(toggleTheme("dark"), "light");
  assert.equal(toggleTheme("invalid"), "dark");
});
