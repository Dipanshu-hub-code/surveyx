"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { AnalyticsDashboard } from "@/components/AnalyticsDashboard";
import { MapAreaPolygon, MapSurveyorMarker, MapSurveyPoint } from "@/components/LiveSurveyMap";
import { PortalHeader } from "@/components/PortalHeader";
import { Lang } from "@/lib/i18n";

interface UserInfo {
  id: string;
  fullName: string;
  role: string;
  employeeCode: string;
}

export default function AdminAnalyticsPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [authState, setAuthState] = useState<"loading" | "authorized" | "unauthorized">("loading");
  const [user, setUser] = useState<UserInfo | null>(null);
  const [districts, setDistricts] = useState<Array<{ id: string; name_en: string }>>([]);
  const [constituencies, setConstituencies] = useState<
    Array<{ id: string; name_en: string; district_id?: string; ac_number?: number }>
  >([]);
  const [mapData, setMapData] = useState<{
    surveyors: MapSurveyorMarker[];
    areas: MapAreaPolygon[];
    surveyPoints: MapSurveyPoint[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const meRes = await fetch("/api/auth/me");
      if (!meRes.ok) {
        router.replace("/login");
        return;
      }
      const me = await meRes.json();
      if (!active) return;

      setUser(me.user);
      if (me.user?.role !== "ADMIN") {
        setAuthState("unauthorized");
        return;
      }

      setAuthState("authorized");
      const [mgRes, mapRes] = await Promise.all([
        fetch("/api/admin/manage"),
        fetch("/api/admin/live-map"),
      ]);
      if (!active) return;

      if (mgRes.ok) {
        const mg = await mgRes.json();
        setDistricts(mg.districts || []);
        setConstituencies(mg.constituencies || []);
      }
      if (mapRes.ok) {
        setMapData(await mapRes.json());
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalHeader lang={lang} onLangChange={setLang} user={user} onLogout={handleLogout} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {authState === "loading" && (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-xs">
            Verifying administrator credentials...
          </div>
        )}

        {authState === "unauthorized" && (
          <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-700">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Unauthorized Access</h1>
            <p className="mt-2 text-sm text-slate-600">
              The Punjab Election Analytics Dashboard is restricted to authenticated{" "}
              <b>Administrators</b> only. Your current role ({user?.role || "Visitor"}) does not
              have permission to view this page.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href={user?.role === "SURVEYOR" ? "/surveyor" : "/"}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Return Home
              </Link>
              <Link
                href="/login"
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
              >
                Sign In as Admin
              </Link>
            </div>
          </div>
        )}

        {authState === "authorized" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Admin Control Center
              </Link>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                Admin-Only Protected View
              </span>
            </div>

            <AnalyticsDashboard
              districts={districts}
              constituencies={constituencies}
              mapData={mapData}
              onUnauthorized={(status) => {
                if (status === 401) router.replace("/login");
                else setAuthState("unauthorized");
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
