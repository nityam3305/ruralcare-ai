import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

import {
  applyRootTheme,
  getSystemPrefersDark,
  resolveTheme,
  safelyReadPreference,
  safelyWritePreference,
  subscribeToSystemTheme,
  toggleTheme,
} from "../services/themeState";

function ThemeToggle() {
  const [preference, setPreference] = useState(() => safelyReadPreference());
  const [theme, setTheme] = useState(() => resolveTheme(
    safelyReadPreference(),
    getSystemPrefersDark()
  ));

  useEffect(() => {
    applyRootTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (preference) return undefined;
    return subscribeToSystemTheme(setTheme);
  }, [preference]);

  const isDark = theme === "dark";
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  const handleToggle = () => {
    const nextTheme = toggleTheme(theme);
    safelyWritePreference(nextTheme);
    setPreference(nextTheme);
    setTheme(nextTheme);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={label}
      title={label}
      className="theme-toggle fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[100] inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-lg transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 sm:right-4 sm:h-11 sm:w-11"
    >
      {isDark ? <Sun aria-hidden="true" size={20} /> : <Moon aria-hidden="true" size={20} />}
    </button>
  );
}

export default ThemeToggle;
