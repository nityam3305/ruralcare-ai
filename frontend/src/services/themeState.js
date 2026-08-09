export const RURALCARE_THEME_KEY = "ruralcare:theme";

export function validateSavedPreference(value) {
  return value === "light" || value === "dark" ? value : null;
}

export function resolveTheme(explicitPreference, systemPrefersDark = false) {
  return validateSavedPreference(explicitPreference) || (systemPrefersDark ? "dark" : "light");
}

export function safelyReadPreference(storage = globalThis.localStorage) {
  try {
    return validateSavedPreference(storage?.getItem(RURALCARE_THEME_KEY));
  } catch {
    return null;
  }
}

export function safelyWritePreference(preference, storage = globalThis.localStorage) {
  const validPreference = validateSavedPreference(preference);
  if (!validPreference) return false;
  try {
    storage?.setItem(RURALCARE_THEME_KEY, validPreference);
    return Boolean(storage);
  } catch {
    return false;
  }
}

export function applyRootTheme(theme, root = globalThis.document?.documentElement) {
  const resolvedTheme = resolveTheme(theme);
  if (!root) return resolvedTheme;
  root.classList.toggle("dark", resolvedTheme === "dark");
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
  return resolvedTheme;
}

export function getSystemPrefersDark(matchMedia = globalThis.matchMedia) {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches === true;
  } catch {
    return false;
  }
}

export function subscribeToSystemTheme(callback, matchMedia = globalThis.matchMedia) {
  if (typeof callback !== "function" || typeof matchMedia !== "function") return () => {};
  try {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const listener = (event) => callback(resolveTheme(null, event.matches));
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", listener);
      return () => query.removeEventListener?.("change", listener);
    }
    query.addListener?.(listener);
    return () => query.removeListener?.(listener);
  } catch {
    return () => {};
  }
}

export function toggleTheme(theme) {
  return resolveTheme(theme) === "dark" ? "light" : "dark";
}
