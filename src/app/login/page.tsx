"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Mail, ShieldAlert, UserCheck } from "lucide-react";
import { PortalHeader } from "@/components/PortalHeader";
import { Lang, t } from "@/lib/i18n";

export default function LoginPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        setLoading(false);
        return;
      }
      if (data.user?.role === "SURVEYOR") {
        router.push("/surveyor");
      } else {
        router.push("/admin");
      }
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  function fillDemo(demoEmail: string, demoPassword: string) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError("");
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalHeader lang={lang} onLangChange={setLang} />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:py-12">
        <div className="grid gap-6 md:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs md:col-span-3 sm:p-8">
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
              {t(lang, "loginTitle")}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{t(lang, "loginSubtitle")}</p>

            {error && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                >
                  {t(lang, "emailLabel")}
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@punjabsurvey.org"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                >
                  {t(lang, "passwordLabel")}
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
              >
                {loading ? t(lang, "signingIn") : t(lang, "signInBtn")}
              </button>
            </form>

            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <UserCheck className="h-4 w-4 text-sky-600" />
                Demo Accounts (Sample Data Only)
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => fillDemo("admin@punjabsurvey.org", "Admin@Punjab2026!")}
                  className="rounded-lg border border-slate-300 bg-white p-2.5 text-left text-xs hover:border-sky-600 hover:bg-sky-50/50"
                >
                  <div className="font-semibold text-slate-900">Admin Dashboard</div>
                  <div className="text-slate-500">admin@punjabsurvey.org</div>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo("gurpreet@punjabsurvey.org", "Survey@Punjab2026!")}
                  className="rounded-lg border border-slate-300 bg-white p-2.5 text-left text-xs hover:border-emerald-600 hover:bg-emerald-50/50"
                >
                  <div className="font-semibold text-slate-900">Surveyor (Amritsar)</div>
                  <div className="text-slate-500">gurpreet@punjabsurvey.org</div>
                </button>
              </div>
            </div>
          </div>

          <aside className="space-y-4 md:col-span-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldAlert className="h-4 w-4 text-sky-600" />
                Independent Research Charter
              </div>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
                <li>
                  • Supports independent, non-partisan public-opinion & civic research in Punjab.
                </li>
                <li>
                  • Strictly prohibited for voter intimidation, coercion, micro-targeting, or
                  influencing individual voters.
                </li>
                <li>
                  • No respondent names, phone numbers, or exact home addresses are collected.
                </li>
                <li>
                  • Precise GPS coordinates are encrypted at rest, visible only to authorized
                  administrators, and auto-purged per retention policy.
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
