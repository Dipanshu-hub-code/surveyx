"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, LogOut, Globe, FileText, Moon, Sun } from "lucide-react";
import { Lang, LANG_LABELS, t } from "@/lib/i18n";

interface PortalHeaderProps {
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  user?: {
    fullName: string;
    role: string;
    employeeCode: string;
  } | null;
  onLogout?: () => void;
}

export function PortalHeader({
  lang,
  onLangChange,
  user,
  onLogout,
}: PortalHeaderProps) {
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("pb_survey_theme");
    const isDark = saved === "dark";
    setDarkMode(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("pb_survey_theme", next ? "dark" : "light");
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white shadow-sm">
      <div className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-[11px] font-medium text-amber-900">
        {t(lang, "demoBanner")}
      </div>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-600 text-white shadow-xs">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <Link
              href={user?.role === "SURVEYOR" ? "/surveyor" : user ? "/admin" : "/"}
              className="text-sm font-bold tracking-tight text-slate-900 sm:text-base"
            >
              {t(lang, "appTitle")}
            </Link>
            <p className="text-xs text-slate-500">{t(lang, "appSubtitle")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden md:inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
            <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Operational
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            title={darkMode ? "Light Mode" : "Dark Mode"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {darkMode ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-slate-600" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <Globe className="ml-1.5 h-3.5 w-3.5 text-slate-500" />
            {(["en", "pa", "hi"] as Lang[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLangChange(code)}
                className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                  lang === code
                    ? "bg-sky-600 text-white shadow-xs"
                    : "text-slate-700 hover:bg-slate-200"
                }`}
              >
                {LANG_LABELS[code]}
              </button>
            ))}
          </div>

          <Link
            href="/privacy"
            aria-label={t(lang, "privacyLink")}
            title={t(lang, "privacyLink")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <FileText className="h-3.5 w-3.5 text-sky-600" />
            <span className="hidden sm:inline">{t(lang, "privacyLink")}</span>
          </Link>

          {user && (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-2">
              <div className="hidden text-right sm:block">
                <div className="text-xs font-semibold text-slate-900">{user.fullName}</div>
                <div className="text-[11px] text-slate-500">
                  {user.employeeCode} • {user.role}
                </div>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label={t(lang, "logout")}
                  title={t(lang, "logout")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t(lang, "logout")}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
