"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  LifeBuoy,
  Map as MapIcon,
  RefreshCw,
  Route as RouteIcon,
  Server,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  LiveSurveyMap,
  MapAreaPolygon,
  MapSurveyorMarker,
  MapSurveyPoint,
} from "@/components/LiveSurveyMap";
import { RouteHistoryMap, RouteSessionItem } from "@/components/RouteHistoryMap";
import { AreaPickerMap } from "@/components/AreaPickerMap";
import { PortalHeader } from "@/components/PortalHeader";
import { Lang, t } from "@/lib/i18n";

interface ChartItem {
  label: string;
  count: number;
}

interface AnalyticsData {
  summary: {
    totalSurveys: number;
    verifiedSurveys: number;
    flaggedSurveys: number;
    undecidedVoters: number;
    undecidedPct: number;
  };
  charts: {
    byDistrict: ChartItem[];
    byConstituency: ChartItem[];
    byAge: ChartItem[];
    byGender: ChartItem[];
    byParty: ChartItem[];
    byVerification: ChartItem[];
    byIssue: ChartItem[];
  };
  surveyorProductivity: Array<{
    id: string;
    code: string;
    name: string;
    workStatus: string;
    totalSurveys: number;
    verifiedSurveys: number;
    flaggedSurveys: number;
  }>;
}

function HorizontalBarChart({
  title,
  subtitle,
  items,
  barColor = "bg-blue-800",
}: {
  title: string;
  subtitle?: string;
  items: ChartItem[];
  barColor?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
      <div className="mt-4 space-y-2.5">
        {items.length === 0 ? (
          <p className="text-xs text-slate-400">No data for current filter.</p>
        ) : (
          items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-slate-700">{item.label}</span>
                <span className="font-semibold text-slate-900">{item.count}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${barColor}`}
                  style={{ width: `${Math.round((item.count / max) * 100)}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [tab, setTab] = useState<
    "analytics" | "map" | "routes" | "records" | "manage" | "tickets" | "audit" | "retention"
  >("analytics");

  const [user, setUser] = useState<{
    id: string;
    fullName: string;
    role: string;
    employeeCode: string;
  } | null>(null);

  // Filters
  const [districtFilter, setDistrictFilter] = useState("");
  const [constituencyFilter, setConstituencyFilter] = useState("");
  const [verificationFilter, setVerificationFilter] = useState("");

  // Data states
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [mapData, setMapData] = useState<{
    surveyors: MapSurveyorMarker[];
    areas: MapAreaPolygon[];
    surveyPoints: MapSurveyPoint[];
  } | null>(null);
  const [records, setRecords] = useState<Array<Record<string, unknown>>>([]);
  const [manageData, setManageData] = useState<{
    campaigns: Array<Record<string, unknown>>;
    districts: Array<Record<string, unknown>>;
    constituencies: Array<Record<string, unknown>>;
    areas: Array<Record<string, unknown>>;
    users: Array<Record<string, unknown>>;
    assignments: Array<Record<string, unknown>>;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [routesData, setRoutesData] = useState<RouteSessionItem[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>("");
  const [routeSurveyorFilter, setRouteSurveyorFilter] = useState("");
  const [routeTaskFilter, setRouteTaskFilter] = useState("");
  const [routeDateFilter, setRouteDateFilter] = useState("");
  const [routeStatusFilter, setRouteStatusFilter] = useState("");
  const [healthData, setHealthData] = useState<{
    status: string;
    database: string;
    environment: string;
    version: string;
    timestamp: string;
    stats?: {
      districts: number;
      constituencies: number;
      activeCampaigns: number;
      totalSurveys: number;
    };
  } | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [ticketsData, setTicketsData] = useState<Array<Record<string, unknown>>>([]);
  const [assignSurveyorId, setAssignSurveyorId] = useState("usr-surv-1");
  const [assignCampaignId, setAssignCampaignId] = useState("camp-pb-2026");
  const [assignAreaId, setAssignAreaId] = useState("area-asr-1");
  const [assignTarget, setAssignTarget] = useState(25);
  const [retention, setRetention] = useState<{
    policy: {
      gps_retention_days: number;
      survey_retention_days: number;
      auto_anonymize_enabled: number;
      last_purge_at: string | null;
    };
    stats: {
      totalSurveys: number;
      surveysWithPreciseGps: number;
      anonymizedSurveys: number;
    };
  } | null>(null);

  // Management form states
  const [newCampaignTitle, setNewCampaignTitle] = useState("");
  const [newCampaignCode, setNewCampaignCode] = useState("");
  const [newCampaignType, setNewCampaignType] = useState<
    "VIDHAN_SABHA" | "LOK_SABHA" | "LOCAL_BODY" | "CIVIC_RESEARCH"
  >("VIDHAN_SABHA");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserCode, setNewUserCode] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newAreaDistrict, setNewAreaDistrict] = useState("");
  const [newAreaUnitNo, setNewAreaUnitNo] = useState("");
  const [newAreaName, setNewAreaName] = useState("");
  const [newAreaVillage, setNewAreaVillage] = useState("");
  const [newAreaConstituency, setNewAreaConstituency] = useState("ac-asr-e");
  const [newAreaType, setNewAreaType] = useState<"URBAN_WARD" | "RURAL_VILLAGE">("URBAN_WARD");
  const [newAreaLat, setNewAreaLat] = useState(31.634);
  const [newAreaLng, setNewAreaLng] = useState(74.8723);
  const [newAreaRadiusKm, setNewAreaRadiusKm] = useState(1.5);
  const [newAreaCampaign, setNewAreaCampaign] = useState("camp-pb-2026");
  const [newAreaSurveyor, setNewAreaSurveyor] = useState("");
  const [newAreaTarget, setNewAreaTarget] = useState(25);
  const [newConstDistrict, setNewConstDistrict] = useState("dist-asr");
  const [newConstAcNum, setNewConstAcNum] = useState("");
  const [newConstName, setNewConstName] = useState("");
  const [qCampaignId, setQCampaignId] = useState("camp-pb-2026");
  const [newQLabel, setNewQLabel] = useState("");
  const [newQType, setNewQType] = useState<"SINGLE_CHOICE" | "YES_NO" | "TEXT">("SINGLE_CHOICE");
  const [newQOptions, setNewQOptions] = useState("Satisfied, Neutral, Dissatisfied");
  const [newQRequired, setNewQRequired] = useState(false);
  const [actionMsg, setActionMsg] = useState("");

  const queryString = new URLSearchParams({
    ...(districtFilter ? { districtId: districtFilter } : {}),
    ...(constituencyFilter ? { constituencyId: constituencyFilter } : {}),
    ...(verificationFilter ? { verificationStatus: verificationFilter } : {}),
  }).toString();

  const routeQueryString = new URLSearchParams({
    ...(routeSurveyorFilter ? { surveyorId: routeSurveyorFilter } : {}),
    ...(routeTaskFilter ? { assignmentId: routeTaskFilter } : {}),
    ...(routeDateFilter ? { date: routeDateFilter } : {}),
    ...(routeStatusFilter ? { status: routeStatusFilter } : {}),
  }).toString();

  const loadAll = useCallback(async () => {
    const meRes = await fetch("/api/auth/me");
    if (!meRes.ok) {
      router.push("/login");
      return;
    }
    const me = await meRes.json();
    if (me.user.role === "SURVEYOR") {
      router.push("/surveyor");
      return;
    }
    setUser(me.user);

    const [anRes, mapRes, recRes, mgRes, audRes, retRes, rtRes, hlRes, tktRes] = await Promise.all([
      fetch(`/api/admin/analytics?${queryString}`),
      fetch("/api/admin/live-map"),
      fetch(`/api/surveys?${queryString}`),
      fetch("/api/admin/manage"),
      fetch("/api/admin/audit-logs"),
      fetch("/api/admin/retention"),
      fetch(`/api/admin/routes?${routeQueryString}`),
      fetch("/api/health"),
      fetch("/api/tickets"),
    ]);

    if (anRes.ok) setAnalytics(await anRes.json());
    if (mapRes.ok) setMapData(await mapRes.json());
    if (recRes.ok) setRecords((await recRes.json()).records || []);
    if (mgRes.ok) setManageData(await mgRes.json());
    if (audRes.ok) setAuditLogs((await audRes.json()).logs || []);
    if (retRes.ok) setRetention(await retRes.json());
    if (hlRes.ok) setHealthData(await hlRes.json());
    if (tktRes.ok) setTicketsData((await tktRes.json()).tickets || []);
    if (rtRes.ok) {
      const rJson = await rtRes.json();
      const rList = (rJson.routes || []) as RouteSessionItem[];
      setRoutesData(rList);
      if (rList.length > 0 && !rList.some((r) => r.routeId === selectedRouteId)) {
        setSelectedRouteId(rList[0].routeId);
      }
    }
  }, [queryString, routeQueryString, router, selectedRouteId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleExportExcel() {
    const XLSX = await import("xlsx");
    const rows = records.map((r) => ({
      "Survey ID": r.surveyUid,
      "Collected At": r.collectedAt,
      District: r.districtName,
      Constituency: r.constituencyName,
      Area: r.areaName,
      "Village/Ward": r.villageOrWard,
      "Age Range": r.ageRange,
      Gender: r.gender,
      Occupation: r.occupation,
      "Voting Likelihood": r.votingLikelihood,
      "Preferred Party (Demo)": r.preferredParty,
      "Verification Status": r.verificationStatus,
      "Distance Outside Zone (m)": r.distanceToZoneMeters,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Punjab Survey Demo");
    XLSX.writeFile(wb, `punjab-survey-export-${new Date().toISOString().slice(0, 10)}.xlsx`);

    await fetch("/api/admin/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "XLSX",
        districtId: districtFilter,
        constituencyId: constituencyFilter,
        verificationStatus: verificationFilter,
        recordCount: rows.length,
      }),
    });
    loadAll();
  }

  async function handleExportPdf() {
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(13);
    doc.text("Punjab Civic & Election Research Portal — Filtered Survey Report", 14, 15);
    doc.setFontSize(9);
    doc.text(
      "SAMPLE DEMO DATA ONLY — Independent Research Platform. Official Boundary Reference: Survey of India (incl. J&K & Ladakh).",
      14,
      21
    );

    autoTable(doc, {
      startY: 26,
      head: [
        [
          "Survey ID",
          "District",
          "Constituency",
          "Age",
          "Gender",
          "Party (Demo)",
          "Verification",
          "Dist (m)",
        ],
      ],
      body: records.slice(0, 100).map((r) => [
        String(r.surveyUid),
        String(r.districtName),
        String(r.constituencyName),
        String(r.ageRange),
        String(r.gender),
        String(r.preferredParty),
        String(r.verificationStatus),
        String(r.distanceToZoneMeters ?? 0),
      ]),
    });

    doc.save(`punjab-survey-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    await fetch("/api/admin/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "PDF", recordCount: records.length }),
    });
    loadAll();
  }

  async function handleRecordAction(id: string, action: "VERIFY" | "FLAG" | "ANONYMIZE" | "DELETE") {
    setActionMsg("");
    const res = await fetch(`/api/surveys/${id}`, {
      method: action === "DELETE" ? "DELETE" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: action === "DELETE" ? undefined : JSON.stringify({ action }),
    });
    if (res.ok) {
      setActionMsg(`Record updated (${action}).`);
      loadAll();
    }
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "campaign",
        code: newCampaignCode,
        titleEn: newCampaignTitle,
        electionType: newCampaignType,
        description: "Authorized Punjab legislative & civic research campaign",
        startDate: new Date().toISOString().slice(0, 10),
        endDate: "2027-03-31",
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? "Campaign created." : data.error);
    if (res.ok) {
      setNewCampaignCode("");
      setNewCampaignTitle("");
      loadAll();
    }
  }

  async function handleCreateSurveyor(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "user",
        employeeCode: newUserCode,
        email: newUserEmail,
        fullName: newUserName,
        role: "SURVEYOR",
        password: newUserPass,
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? "Surveyor account created." : data.error);
    if (res.ok) {
      setNewUserCode("");
      setNewUserEmail("");
      setNewUserName("");
      setNewUserPass("");
      loadAll();
    }
  }

  const selectedAreaConst = manageData?.constituencies.find(
    (c) => String(c.id) === newAreaConstituency
  );
  const selectedAreaDist = manageData?.districts.find(
    (d) => String(d.id) === String(selectedAreaConst?.district_id)
  );
  const distShort = String(selectedAreaDist?.code || "PB").replace(/^PB-/, "");
  const acNumberVal = selectedAreaConst?.ac_number ?? 18;
  const unitPrefix = newAreaType === "URBAN_WARD" ? "W" : "V";
  const cleanUnit = newAreaUnitNo.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const autoAreaCode = cleanUnit
    ? `${distShort}-AC${acNumberVal}-${unitPrefix}${cleanUnit.padStart(2, "0")}`
    : `${distShort}-AC${acNumberVal}-${unitPrefix}01`;

  async function handleCreateSurveyArea(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "area",
        constituencyId: newAreaConstituency,
        code: autoAreaCode,
        nameEn: newAreaName,
        villageOrWard:
          newAreaVillage ||
          `${newAreaType === "URBAN_WARD" ? "Ward" : "Village"} ${cleanUnit || "1"}`,
        areaType: newAreaType,
        centerLat: newAreaLat,
        centerLng: newAreaLng,
        radiusKm: newAreaRadiusKm,
        ...(newAreaCampaign && newAreaSurveyor
          ? {
              campaignId: newAreaCampaign,
              surveyorId: newAreaSurveyor,
              targetSurveys: newAreaTarget,
            }
          : {}),
      }),
    });
    const data = await res.json();
    setActionMsg(
      res.ok
        ? `Survey area ${autoAreaCode} created${newAreaSurveyor ? " and assigned to surveyor" : ""}.`
        : data.error
    );
    if (res.ok) {
      setNewAreaUnitNo("");
      setNewAreaName("");
      setNewAreaVillage("");
      loadAll();
    }
  }

  async function handleCreateConstituency(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "constituency",
        districtId: newConstDistrict,
        acNumber: Number(newConstAcNum),
        nameEn: newConstName,
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? `Constituency AC-${newConstAcNum} (${newConstName}) added.` : data.error);
    if (res.ok) {
      setNewConstAcNum("");
      setNewConstName("");
      setNewAreaConstituency(data.id);
      loadAll();
    }
  }

  async function handleAddQuestion(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ADD_QUESTION",
        campaignId: qCampaignId,
        labelEn: newQLabel,
        type: newQType,
        options:
          newQType === "SINGLE_CHOICE"
            ? newQOptions
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        required: newQRequired,
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? "Question added for surveyors." : data.error);
    if (res.ok) {
      setNewQLabel("");
      loadAll();
    }
  }

  async function handleDeleteQuestion(campaignId: string, questionId: string) {
    const res = await fetch("/api/admin/manage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "DELETE_QUESTION",
        campaignId,
        questionId,
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? "Question deleted from campaign." : data.error);
    if (res.ok) loadAll();
  }

  async function handlePurgeExpiredGps() {
    const res = await fetch("/api/admin/retention", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setActionMsg(
        `Purged ${data.purgedSurveyGps} expired survey GPS records and ${data.purgedLocationPings} location pings.`
      );
      loadAll();
    }
  }

  async function handleRefreshHealth() {
    setHealthLoading(true);
    try {
      const res = await fetch("/api/health");
      if (res.ok) setHealthData(await res.json());
    } finally {
      setHealthLoading(false);
    }
  }

  async function handleCreateAssignment(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "assignment",
        surveyorId: assignSurveyorId,
        campaignId: assignCampaignId,
        surveyAreaId: assignAreaId,
        targetSurveys: assignTarget,
      }),
    });
    const data = await res.json();
    setActionMsg(res.ok ? "Task assigned to surveyor." : data.error);
    if (res.ok) loadAll();
  }

  async function handleUpdateAssignmentStatus(
    assignmentId: string,
    status: "ASSIGNED" | "IN_PROGRESS" | "COMPLETED"
  ) {
    const res = await fetch("/api/admin/manage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPDATE_ASSIGNMENT_STATUS",
        assignmentId,
        status,
      }),
    });
    if (res.ok) {
      setActionMsg(`Task updated to ${status}.`);
      loadAll();
    }
  }

  async function handleUpdateTicket(
    id: string,
    status: "OPEN" | "IN_REVIEW" | "RESOLVED",
    adminNote?: string
  ) {
    const res = await fetch("/api/tickets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, adminNote }),
    });
    if (res.ok) {
      setActionMsg(`Support ticket marked ${status}.`);
      loadAll();
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <PortalHeader lang={lang} onLangChange={setLang} user={user} onLogout={handleLogout} />

      <main className="mx-auto max-w-7xl px-4 py-6 space-y-5">
        {/* Top Navigation Tabs + Exports */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
          <div className="flex flex-wrap gap-1">
            {[
              { id: "analytics", label: t(lang, "overview"), icon: BarChart3 },
              { id: "map", label: t(lang, "liveMap"), icon: MapIcon },
              { id: "routes", label: "Route Tracking", icon: RouteIcon },
              { id: "records", label: t(lang, "records"), icon: Database },
              { id: "manage", label: t(lang, "management"), icon: Users },
              { id: "tickets", label: `Support Tickets (${ticketsData.length})`, icon: LifeBuoy },
              { id: "audit", label: t(lang, "auditLogs"), icon: History },
              { id: "retention", label: t(lang, "privacySettings"), icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    tab === item.id
                      ? "bg-sky-600 text-white shadow-sm"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pr-1">
            <a
              href={`/api/admin/export?${queryString}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              {t(lang, "exportCsv")}
            </a>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {t(lang, "exportExcel")}
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
            >
              <FileText className="h-3.5 w-3.5" />
              {t(lang, "exportPdf")}
            </button>
          </div>
        </div>

        {/* Filter Bar (shown on Analytics & Survey Records tabs) */}
        {(tab === "analytics" || tab === "records") && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <select
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setConstituencyFilter("");
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Punjab Districts</option>
              {manageData?.districts.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>
                  {String(d.name_en)}
                </option>
              ))}
            </select>
            <select
              value={constituencyFilter}
              onChange={(e) => setConstituencyFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">
                All Constituencies ({manageData?.constituencies.length ?? 117})
              </option>
              {manageData?.constituencies
                .filter((c) => !districtFilter || String(c.district_id) === districtFilter)
                .map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    AC-{String(c.ac_number)} {String(c.name_en)}
                  </option>
                ))}
            </select>
            <select
              value={verificationFilter}
              onChange={(e) => setVerificationFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Verification Statuses</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="OUTSIDE_ZONE">OUTSIDE_ZONE</option>
              <option value="LOW_ACCURACY">LOW_ACCURACY</option>
              <option value="SUSPICIOUS_PATTERN">SUSPICIOUS_PATTERN</option>
            </select>
            {actionMsg && (
              <span className="ml-auto rounded-lg bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
                {actionMsg}
              </span>
            )}
          </div>
        )}
        {tab !== "analytics" && tab !== "records" && actionMsg && (
          <div className="rounded-xl bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-900">
            {actionMsg}
          </div>
        )}

        {/* TAB 1: Analytics */}
        {tab === "analytics" && analytics && (
          <section className="space-y-5">
            {healthData && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Server className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900">
                      System Health: {healthData.status.toUpperCase()} • DB: {healthData.database}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Env: {healthData.environment} • v{healthData.version} •{" "}
                      {healthData.stats?.districts ?? 23} Districts /{" "}
                      {healthData.stats?.constituencies ?? 117} Constituencies • Verified{" "}
                      {new Date(healthData.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshHealth}
                  disabled={healthLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? "animate-spin" : ""}`} />
                  Refresh Health
                </button>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="text-xs font-semibold uppercase text-slate-500">
                  Total Demo Responses
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {analytics.summary.totalSurveys}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-xs">
                <div className="text-xs font-semibold uppercase text-emerald-800">
                  GPS Verified Inside Zone
                </div>
                <div className="mt-2 text-3xl font-bold text-emerald-900">
                  {analytics.summary.verifiedSurveys}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-5 shadow-xs">
                <div className="text-xs font-semibold uppercase text-rose-800">
                  Flagged / Outside Zone
                </div>
                <div className="mt-2 text-3xl font-bold text-rose-900">
                  {analytics.summary.flaggedSurveys}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 shadow-xs">
                <div className="text-xs font-semibold uppercase text-amber-800">
                  Undecided Voters (Sample)
                </div>
                <div className="mt-2 text-3xl font-bold text-amber-900">
                  {analytics.summary.undecidedVoters}{" "}
                  <span className="text-base font-medium">
                    ({analytics.summary.undecidedPct}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <HorizontalBarChart
                title="Party Preference (Sample Demo Only)"
                subtitle="Not official election predictions or results"
                items={analytics.charts.byParty}
                barColor="bg-indigo-700"
              />
              <HorizontalBarChart
                title="Responses by Constituency"
                items={analytics.charts.byConstituency}
                barColor="bg-blue-800"
              />
              <HorizontalBarChart
                title="Responses by District"
                items={analytics.charts.byDistrict}
                barColor="bg-sky-700"
              />
              <HorizontalBarChart
                title="Key Local Issues"
                items={analytics.charts.byIssue}
                barColor="bg-emerald-700"
              />
              <HorizontalBarChart
                title="Respondent Age Range"
                items={analytics.charts.byAge}
                barColor="bg-teal-700"
              />
              <HorizontalBarChart
                title="Respondent Gender"
                items={analytics.charts.byGender}
                barColor="bg-slate-700"
              />
            </div>

            {/* Surveyor Productivity Table */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900">Surveyor Productivity</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Code</th>
                      <th className="py-2 pr-4">Surveyor</th>
                      <th className="py-2 pr-4">Work Status</th>
                      <th className="py-2 pr-4">Total Surveys</th>
                      <th className="py-2 pr-4">Verified</th>
                      <th className="py-2 pr-4">Flagged</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.surveyorProductivity.map((sp) => (
                      <tr key={sp.id}>
                        <td className="py-2.5 pr-4 font-mono">{sp.code}</td>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">{sp.name}</td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              sp.workStatus === "ACTIVE"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {sp.workStatus}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 font-bold">{sp.totalSurveys}</td>
                        <td className="py-2.5 pr-4 text-emerald-700">{sp.verifiedSurveys}</td>
                        <td className="py-2.5 pr-4 text-rose-700">{sp.flaggedSurveys}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 2: Live Map */}
        {tab === "map" && mapData && (
          <section className="space-y-4">
            <LiveSurveyMap
              mode="admin"
              areas={mapData.areas}
              surveyors={mapData.surveyors}
              surveyPoints={mapData.surveyPoints}
              heightClass="h-[520px]"
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {mapData.surveyors.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{s.full_name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        s.work_status === "ACTIVE"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {s.work_status}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-500">
                    {s.assigned_area_name || "Unassigned"}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-slate-700">
                    <span>Surveys: {s.survey_count}</span>
                    <span
                      className={
                        s.inside_assigned_zone === 0 ? "font-bold text-rose-700" : "text-emerald-700"
                      }
                    >
                      {s.inside_assigned_zone === 0
                        ? `Outside (${s.distance_to_zone_meters}m)`
                        : "Inside Zone"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 2b: Surveyor Route Tracking & History */}
        {tab === "routes" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <select
                value={routeSurveyorFilter}
                onChange={(e) => {
                  setRouteSurveyorFilter(e.target.value);
                  setSelectedRouteId("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
              >
                <option value="">All Surveyors</option>
                {manageData?.users
                  .filter((u) => u.role === "SURVEYOR")
                  .map((u) => (
                    <option key={String(u.id)} value={String(u.id)}>
                      {String(u.full_name)} ({String(u.employee_code)})
                    </option>
                  ))}
              </select>

              <select
                value={routeTaskFilter}
                onChange={(e) => {
                  setRouteTaskFilter(e.target.value);
                  setSelectedRouteId("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
              >
                <option value="">All Tasks / Assignments</option>
                {manageData?.assignments.map((a) => (
                  <option key={String(a.id)} value={String(a.id)}>
                    {String(a.surveyor_name)} — {String(a.area_name)}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={routeDateFilter}
                onChange={(e) => {
                  setRouteDateFilter(e.target.value);
                  setSelectedRouteId("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
              />

              <select
                value={routeStatusFilter}
                onChange={(e) => {
                  setRouteStatusFilter(e.target.value);
                  setSelectedRouteId("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">Surveyor: ACTIVE</option>
                <option value="PAUSED">Surveyor: PAUSED</option>
                <option value="OFF_DUTY">Surveyor: OFF_DUTY</option>
                <option value="IN_PROGRESS">Task: IN_PROGRESS</option>
                <option value="ASSIGNED">Task: ASSIGNED</option>
                <option value="COMPLETED">Task: COMPLETED</option>
              </select>

              {(routeSurveyorFilter || routeTaskFilter || routeDateFilter || routeStatusFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setRouteSurveyorFilter("");
                    setRouteTaskFilter("");
                    setRouteDateFilter("");
                    setRouteStatusFilter("");
                    setSelectedRouteId("");
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Filters
                </button>
              )}
            </div>

            {(() => {
              const selectedRoute =
                routesData.find((r) => r.routeId === selectedRouteId) || routesData[0] || null;
              return (
                <div className="grid gap-4 lg:grid-cols-3">
                  <div className="lg:col-span-2">
                    <RouteHistoryMap route={selectedRoute} />
                  </div>
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <h3 className="text-sm font-bold text-slate-900">
                      Route History ({routesData.length})
                    </h3>
                    {routesData.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                        No recorded route paths match the selected filters.
                      </div>
                    ) : (
                      <div className="max-h-[400px] space-y-2.5 overflow-y-auto pr-1">
                        {routesData.map((rt) => {
                          const isSelected = selectedRoute?.routeId === rt.routeId;
                          const distLabel =
                            rt.totalDistanceMeters >= 1000
                              ? `${(rt.totalDistanceMeters / 1000).toFixed(2)} km`
                              : `${rt.totalDistanceMeters} m`;
                          const mins = Math.round(rt.durationSeconds / 60);
                          const durLabel =
                            mins >= 60
                              ? `${Math.floor(mins / 60)}h ${mins % 60}m`
                              : `${mins} min`;
                          const lastPt = rt.points[rt.points.length - 1];
                          return (
                            <button
                              key={rt.routeId}
                              type="button"
                              onClick={() => setSelectedRouteId(rt.routeId)}
                              className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                                isSelected
                                  ? "border-blue-700 bg-blue-50/50 shadow-xs"
                                  : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">
                                  {rt.surveyorName}
                                </span>
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-900">
                                  {rt.pointCount} pts
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-600">
                                {rt.areaName} ({rt.areaCode})
                              </div>
                              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                                <div>
                                  <span className="text-slate-500">Distance:</span>{" "}
                                  <b>{distLabel}</b>
                                </div>
                                <div>
                                  <span className="text-slate-500">Duration:</span>{" "}
                                  <b>{durLabel}</b>
                                </div>
                                <div>
                                  <span className="text-slate-500">Start:</span>{" "}
                                  {new Date(rt.startTime).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </div>
                                <div>
                                  <span className="text-slate-500">End:</span>{" "}
                                  {new Date(rt.endTime).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </div>
                              </div>
                              {lastPt && (
                                <div className="mt-1.5 font-mono text-[10px] text-slate-500">
                                  Last: {lastPt.latitude.toFixed(4)}, {lastPt.longitude.toFixed(4)}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </section>
        )}

        {/* TAB 3: Survey Records & Verification */}
        {tab === "records" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">
              Individual Survey Records & GPS Verification
            </h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Survey ID</th>
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Assigned Area</th>
                    <th className="py-2 pr-3">GPS (Admin)</th>
                    <th className="py-2 pr-3">Status & Flags</th>
                    <th className="py-2 pr-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => (
                    <tr key={String(r.id)}>
                      <td className="py-2.5 pr-3 font-mono font-semibold">
                        {String(r.surveyUid)}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {new Date(String(r.collectedAt)).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900">
                          {String(r.areaName)}
                        </div>
                        <div className="text-slate-500">{String(r.surveyorName)}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {r.gpsLat !== null
                          ? `${Number(r.gpsLat).toFixed(4)}, ${Number(r.gpsLng).toFixed(4)}`
                          : "Purged/Anon"}
                        <div className="text-slate-500">
                          ±{String(r.gpsAccuracyMeters ?? 0)}m • Dist:{" "}
                          {Math.round(Number(r.distanceToZoneMeters ?? 0))}m
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                            r.verificationStatus === "VERIFIED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {r.verificationStatus === "VERIFIED" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {String(r.verificationStatus)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleRecordAction(String(r.id), "VERIFY")}
                            className="rounded border border-emerald-300 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRecordAction(String(r.id), "ANONYMIZE")}
                            className="rounded border border-amber-300 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                          >
                            Anonymize
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRecordAction(String(r.id), "DELETE")}
                            className="rounded border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 4: Campaigns, Geography & Users Management */}
        {tab === "manage" && manageData && (
          <section className="grid gap-5 lg:grid-cols-2">
            <form
              onSubmit={handleCreateCampaign}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900">Create Survey Campaign</h3>
              <select
                value={newCampaignType}
                onChange={(e) =>
                  setNewCampaignType(
                    e.target.value as
                      | "VIDHAN_SABHA"
                      | "LOK_SABHA"
                      | "LOCAL_BODY"
                      | "CIVIC_RESEARCH"
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="VIDHAN_SABHA">Vidhan Sabha (Legislative Assembly Election)</option>
                <option value="LOK_SABHA">Lok Sabha (Parliamentary Election)</option>
                <option value="LOCAL_BODY">Municipal / Panchayat Local Body</option>
                <option value="CIVIC_RESEARCH">Independent Civic Research</option>
              </select>
              <input
                required
                placeholder="Campaign Code (e.g. PB-VS-2027)"
                value={newCampaignCode}
                onChange={(e) => setNewCampaignCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Campaign Title (English)"
                value={newCampaignTitle}
                onChange={(e) => setNewCampaignTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Create Campaign
              </button>
            </form>

            <form
              onSubmit={handleCreateSurveyor}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900">Add Authorized Surveyor</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  placeholder="Code (PB-SRV-105)"
                  value={newUserCode}
                  onChange={(e) => setNewUserCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Full Name"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <input
                required
                type="email"
                placeholder="Official Email"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                type="password"
                placeholder="Strong Password (10+ chars, upper/lower/num/special)"
                value={newUserPass}
                onChange={(e) => setNewUserPass(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Create Surveyor Account
              </button>
            </form>

            {/* Add Survey Area with Interactive Map GPS Picker */}
            <form
              onSubmit={handleCreateSurveyArea}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 lg:col-span-2"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Add New Survey Area for Campaign (Map GPS Picker)
                </h3>
                <p className="text-xs text-slate-500">
                  Click on the map to choose the GPS center and preview the geofenced survey zone boundary.
                </p>
              </div>

              <AreaPickerMap
                lat={newAreaLat}
                lng={newAreaLng}
                radiusKm={newAreaRadiusKm}
                onSelect={(lat, lng) => {
                  setNewAreaLat(lat);
                  setNewAreaLng(lng);
                }}
              />

              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Filter by District
                  </label>
                  <select
                    value={newAreaDistrict}
                    onChange={(e) => {
                      const dId = e.target.value;
                      setNewAreaDistrict(dId);
                      const first = manageData.constituencies.find(
                        (c) => !dId || String(c.district_id) === dId
                      );
                      if (first) setNewAreaConstituency(String(first.id));
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">All Districts ({manageData.districts.length})</option>
                    {manageData.districts.map((d) => (
                      <option key={String(d.id)} value={String(d.id)}>
                        {String(d.name_en)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Assembly Constituency
                  </label>
                  <select
                    value={newAreaConstituency}
                    onChange={(e) => setNewAreaConstituency(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {manageData.constituencies
                      .filter((c) => !newAreaDistrict || String(c.district_id) === newAreaDistrict)
                      .map((c) => (
                        <option key={String(c.id)} value={String(c.id)}>
                          AC-{String(c.ac_number)} {String(c.name_en)} ({String(c.district_name)})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Area Type
                  </label>
                  <select
                    value={newAreaType}
                    onChange={(e) =>
                      setNewAreaType(e.target.value as "URBAN_WARD" | "RURAL_VILLAGE")
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="URBAN_WARD">Urban Ward</option>
                    <option value="RURAL_VILLAGE">Rural Village</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Ward / Village No.
                  </label>
                  <input
                    required
                    placeholder="e.g. 15"
                    value={newAreaUnitNo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewAreaUnitNo(val);
                      const cleaned = val.trim();
                      if (cleaned) {
                        setNewAreaVillage(
                          `${newAreaType === "URBAN_WARD" ? "Ward" : "Village"} ${cleaned}`
                        );
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Auto Area Code
                  </label>
                  <input
                    readOnly
                    value={autoAreaCode}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs font-semibold text-blue-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Survey Area Name
                  </label>
                  <input
                    required
                    placeholder="e.g. Majitha Road Belt"
                    value={newAreaName}
                    onChange={(e) => setNewAreaName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Village / Ward Label
                  </label>
                  <input
                    required
                    placeholder="e.g. Ward 15 (Majitha Road)"
                    value={newAreaVillage}
                    onChange={(e) => setNewAreaVillage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Latitude (Punjab: 29–33)
                  </label>
                  <input
                    type="number"
                    step="0.00001"
                    min={29}
                    max={33}
                    value={newAreaLat}
                    onChange={(e) => setNewAreaLat(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Longitude (Punjab: 73–77.5)
                  </label>
                  <input
                    type="number"
                    step="0.00001"
                    min={73}
                    max={77.5}
                    value={newAreaLng}
                    onChange={(e) => setNewAreaLng(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Zone Radius ({newAreaRadiusKm} km)
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={newAreaRadiusKm}
                    onChange={(e) => setNewAreaRadiusKm(Number(e.target.value))}
                    className="mt-2.5 w-full"
                  />
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Campaign (Optional Auto-Assign)
                  </label>
                  <select
                    value={newAreaCampaign}
                    onChange={(e) => setNewAreaCampaign(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {manageData.campaigns.map((c) => (
                      <option key={String(c.id)} value={String(c.id)}>
                        {String(c.title_en)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Assign Surveyor (Optional)
                  </label>
                  <select
                    value={newAreaSurveyor}
                    onChange={(e) => setNewAreaSurveyor(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">-- Create Area Only --</option>
                    {manageData.users
                      .filter((u) => u.role === "SURVEYOR")
                      .map((u) => (
                        <option key={String(u.id)} value={String(u.id)}>
                          {String(u.full_name)} ({String(u.employee_code)})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Daily Survey Target
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={newAreaTarget}
                    onChange={(e) => setNewAreaTarget(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Create Survey Area from Map GPS
              </button>
            </form>

            {/* Add Assembly Constituency */}
            <form
              onSubmit={handleCreateConstituency}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3 lg:col-span-2"
            >
              <h3 className="text-sm font-bold text-slate-900">
                Add Assembly Constituency ({manageData.constituencies.length} active)
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={newConstDistrict}
                  onChange={(e) => setNewConstDistrict(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {manageData.districts.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {String(d.name_en)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="number"
                  min={1}
                  max={500}
                  placeholder="AC Number (e.g. 19)"
                  value={newConstAcNum}
                  onChange={(e) => setNewConstAcNum(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Constituency Name (e.g. Amritsar North)"
                  value={newConstName}
                  onChange={(e) => setNewConstName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-indigo-800 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-900"
              >
                Add Constituency
              </button>
            </form>

            {/* Campaign Questionnaire Builder (Add / Delete Questions for Surveyors) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Surveyor Questionnaire Builder (Add / Delete Questions)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Custom questions added here appear immediately on the Surveyor mobile form.
                  </p>
                </div>
                <select
                  value={qCampaignId}
                  onChange={(e) => setQCampaignId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                >
                  {manageData.campaigns.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {String(c.title_en)}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const selectedCamp = manageData.campaigns.find(
                  (c) => String(c.id) === qCampaignId
                );
                const parsedQ = selectedCamp?.questionnaire_json
                  ? (JSON.parse(String(selectedCamp.questionnaire_json)) as {
                      customQuestions?: Array<{
                        id: string;
                        labelEn: string;
                        type: string;
                        options?: string[];
                        required?: boolean;
                      }>;
                    })
                  : {};
                const customList = parsedQ.customQuestions || [];
                return (
                  <div className="space-y-2">
                    {customList.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500">
                        No custom questions added yet for this campaign. Core survey fields remain active.
                      </div>
                    ) : (
                      customList.map((q) => (
                        <div
                          key={q.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {q.labelEn}
                              {q.required && (
                                <span className="ml-1.5 text-[10px] font-bold text-rose-700">
                                  *Required
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              Type: <span className="font-mono">{q.type}</span>
                              {q.options && q.options.length > 0
                                ? ` • Options: ${q.options.join(", ")}`
                                : ""}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(qCampaignId, q.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                );
              })()}

              <form onSubmit={handleAddQuestion} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    New Question Text
                  </label>
                  <input
                    required
                    placeholder="e.g. How satisfied are you with local road repairs?"
                    value={newQLabel}
                    onChange={(e) => setNewQLabel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Answer Type
                  </label>
                  <select
                    value={newQType}
                    onChange={(e) =>
                      setNewQType(e.target.value as "SINGLE_CHOICE" | "YES_NO" | "TEXT")
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="SINGLE_CHOICE">Single Choice</option>
                    <option value="YES_NO">Yes / No</option>
                    <option value="TEXT">Short Text</option>
                  </select>
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-2">
                    <input
                      type="checkbox"
                      checked={newQRequired}
                      onChange={(e) => setNewQRequired(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    Required
                  </label>
                  <button
                    type="submit"
                    className="ml-auto rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    Add Question
                  </button>
                </div>
                {newQType === "SINGLE_CHOICE" && (
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Options (comma-separated)
                    </label>
                    <input
                      required
                      value={newQOptions}
                      onChange={(e) => setNewQOptions(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </form>
            </div>

            {/* Task Allocation & Assignments */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 lg:col-span-2">
              <h3 className="text-sm font-bold text-slate-900">
                Workforce Task Allocation &amp; Status ({manageData.assignments.length})
              </h3>
              <form
                onSubmit={handleCreateAssignment}
                className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5"
              >
                <select
                  value={assignSurveyorId}
                  onChange={(e) => setAssignSurveyorId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {manageData.users
                    .filter((u) => u.role === "SURVEYOR")
                    .map((u) => (
                      <option key={String(u.id)} value={String(u.id)}>
                        {String(u.full_name)} ({String(u.employee_code)})
                      </option>
                    ))}
                </select>
                <select
                  value={assignCampaignId}
                  onChange={(e) => setAssignCampaignId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {manageData.campaigns.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {String(c.title_en)}
                    </option>
                  ))}
                </select>
                <select
                  value={assignAreaId}
                  onChange={(e) => setAssignAreaId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {manageData.areas.map((a) => (
                    <option key={String(a.id)} value={String(a.id)}>
                      {String(a.name_en)} ({String(a.code)})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={assignTarget}
                  onChange={(e) => setAssignTarget(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  Assign Task
                </button>
              </form>

              <div className="grid gap-2 md:grid-cols-2">
                {manageData.assignments.map((asgn) => (
                  <div
                    key={String(asgn.id)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {String(asgn.surveyor_name)} • {String(asgn.area_name)}
                      </div>
                      <div className="text-slate-500">
                        {String(asgn.campaign_title)} • Target: {String(asgn.target_surveys)} •{" "}
                        {String(asgn.assigned_date)}
                      </div>
                    </div>
                    <select
                      value={String(asgn.status)}
                      onChange={(e) =>
                        handleUpdateAssignmentStatus(
                          String(asgn.id),
                          e.target.value as "ASSIGNED" | "IN_PROGRESS" | "COMPLETED"
                        )
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
                    >
                      <option value="ASSIGNED">ASSIGNED</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="COMPLETED">COMPLETED</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
              <h3 className="text-sm font-bold text-slate-900">
                Active Campaigns, Areas & Authorized Accounts
              </h3>
              <div className="mt-3 space-y-2">
                <div className="text-xs font-semibold uppercase text-slate-500">
                  Campaigns ({manageData.campaigns.length})
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {manageData.campaigns.map((c) => (
                    <div
                      key={String(c.id)}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{String(c.title_en)}</div>
                        <div className="text-slate-500">
                          {String(c.code)} • {String(c.start_date)} to {String(c.end_date)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-900">
                          {String(c.election_type || "VIDHAN_SABHA")}
                        </span>
                        <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                          {String(c.status)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase text-slate-500">
                    Survey Areas ({manageData.areas.length})
                  </div>
                  {manageData.areas.map((a) => (
                    <div
                      key={String(a.id)}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                    >
                      <div className="font-semibold text-slate-900">{String(a.name_en)}</div>
                      <div className="text-slate-500">
                        {String(a.district_name)} • {String(a.constituency_name)} ({String(a.code)})
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase text-slate-500">
                    Authorized Users ({manageData.users.length})
                  </div>
                  {manageData.users.map((u) => (
                    <div
                      key={String(u.id)}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{String(u.full_name)}</div>
                        <div className="text-slate-500">
                          {String(u.employee_code)} • {String(u.email)}
                        </div>
                      </div>
                      <span className="rounded bg-blue-100 px-2 py-0.5 font-semibold text-blue-900">
                        {String(u.role)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 5: Audit Logs */}
        {tab === "audit" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">Immutable Security Audit Logs</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Target</th>
                    <th className="py-2 pr-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => (
                    <tr key={String(l.id)}>
                      <td className="py-2 pr-3 text-slate-500">
                        {(() => {
                          const raw = String(l.created_at);
                          const iso = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
                          return new Date(iso).toLocaleString();
                        })()}
                      </td>
                      <td className="py-2 pr-3 font-medium">
                        {String(l.actor_name || "Anonymous")} ({String(l.actor_role || "NONE")})
                      </td>
                      <td className="py-2 pr-3 font-mono font-semibold text-blue-900">
                        {String(l.action)}
                      </td>
                      <td className="py-2 pr-3">
                        {String(l.target_type || "")} {String(l.target_id || "")}
                      </td>
                      <td className="max-w-xs break-all whitespace-normal py-2 pr-3 font-mono text-[11px] text-slate-600">
                        {JSON.stringify(l.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 6: Privacy & Data Retention */}
        {tab === "retention" && retention && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-900" />
              <h2 className="text-base font-bold text-slate-900">
                Data Retention, Encryption & GPS Purge Controls
              </h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Precise GPS Retention</div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  {retention.policy.gps_retention_days} Days
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Records Holding Precise GPS</div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  {retention.stats.surveysWithPreciseGps} / {retention.stats.totalSurveys}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Anonymized Records</div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  {retention.stats.anonymizedSurveys}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePurgeExpiredGps}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
            >
              <Trash2 className="h-4 w-4" />
              Purge Expired Precise GPS Coordinates Now
            </button>
          </section>
        )}

        {/* TAB 7: Field Support Tickets (Structured Issue Review, No Chatbot) */}
        {tab === "tickets" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Field Support Tickets ({ticketsData.length})
              </h2>
              <p className="text-xs text-slate-500">
                Structured field issues escalated by surveyors (GPS, boundary, form, or sync).
              </p>
            </div>
            {ticketsData.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                No support tickets logged.
              </div>
            ) : (
              <div className="space-y-3">
                {ticketsData.map((tk) => (
                  <div
                    key={String(tk.id)}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-slate-900">
                          {String(tk.ticket_uid)}
                        </span>{" "}
                        • <span className="font-semibold">{String(tk.subject)}</span>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {String(tk.surveyor_name)} ({String(tk.surveyor_code)}) • Category:{" "}
                          {String(tk.category)}
                          {tk.area_name ? ` • Zone: ${String(tk.area_name)}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            tk.status === "RESOLVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : tk.status === "IN_REVIEW"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {String(tk.status)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTicket(String(tk.id), "IN_REVIEW", "Assigned for review")
                          }
                          className="rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                        >
                          In Review
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTicket(
                              String(tk.id),
                              "RESOLVED",
                              "Resolved by Admin"
                            )
                          }
                          className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                        >
                          Resolve
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 text-slate-700">{String(tk.description)}</p>
                    {Boolean(tk.admin_note) && (
                      <p className="mt-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600">
                        <strong>Admin Note:</strong> {String(tk.admin_note)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Punjab Civic &amp; Election Research Portal &bull; Independent Survey Management &amp; Workforce Tracking
      </footer>
    </div>
  );
}
