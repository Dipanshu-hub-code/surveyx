"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ClipboardList,
  CloudOff,
  Compass,
  LifeBuoy,
  MapPin,
  Navigation,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Wifi,
  WifiOff,
} from "lucide-react";
import { LiveSurveyMap, MapAreaPolygon } from "@/components/LiveSurveyMap";
import { PortalHeader } from "@/components/PortalHeader";
import { isPointInPolygon } from "@/lib/geo";
import { Lang, t } from "@/lib/i18n";
import {
  enqueueOfflineRoutePoint,
  enqueueOfflineSurvey,
  getOfflineQueue,
  getOfflineRouteQueue,
  OfflineSurveyPayload,
  removeSyncedRoutePoints,
  removeSyncedSurveys,
} from "@/lib/offline-queue";

interface AssignmentItem {
  assignment_id: string;
  assignment_status?: string;
  assigned_date: string;
  target_surveys: number;
  completed_count: number;
  campaign_id: string;
  campaign_title_en: string;
  campaign_title_pa: string;
  campaign_title_hi: string;
  area_id: string;
  area_code: string;
  area_name_en: string;
  area_name_pa: string;
  area_name_hi: string;
  village_or_ward: string;
  constituency_id: string;
  constituency_name_en: string;
  district_id: string;
  district_name_en: string;
  center_lat: number;
  center_lng: number;
  boundary: MapAreaPolygon["boundary"];
  questionnaire?: {
    customQuestions?: Array<{
      id: string;
      labelEn: string;
      type: "SINGLE_CHOICE" | "YES_NO" | "TEXT";
      options?: string[];
      required?: boolean;
    }>;
  };
}

const ISSUES = [
  "Employment",
  "Farming & MSP",
  "Education",
  "Healthcare",
  "Roads & Transport",
  "Safety & Law",
  "Inflation",
];

const PARTIES = [
  "AAP (Aam Aadmi Party)",
  "INC (Indian National Congress)",
  "SAD (Shiromani Akali Dal)",
  "BJP (Bharatiya Janata Party)",
  "Independent / Other",
  "Undecided",
];

export default function SurveyorPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [tab, setTab] = useState<"zones" | "form" | "queue" | "tickets">("zones");
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [ticketCategory, setTicketCategory] = useState("GPS_SIGNAL");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");
  const [user, setUser] = useState<{
    id: string;
    fullName: string;
    role: string;
    employeeCode: string;
    workStatus: string;
  } | null>(null);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [recentSurveys, setRecentSurveys] = useState<Array<Record<string, unknown>>>([]);
  const [selectedAreaId, setSelectedAreaId] = useState<string>("");

  // Fieldwork & GPS state
  const [fieldworkActive, setFieldworkActive] = useState(false);
  const [fieldworkConsent, setFieldworkConsent] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [isSimulatedGps, setIsSimulatedGps] = useState(false);
  const [insideZone, setInsideZone] = useState<boolean | null>(null);
  const [statusMsg, setStatusMsg] = useState("");

  // Connectivity & Offline queue
  const [isOnline, setIsOnline] = useState(true);
  const [queue, setQueue] = useState<OfflineSurveyPayload[]>([]);
  const [routeQueueCount, setRouteQueueCount] = useState(0);
  const [routeRecordedCount, setRouteRecordedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  // Survey form state
  const [surveyUid, setSurveyUid] = useState(() => `PB-2026-${Math.floor(10000 + Math.random() * 89999)}`);
  const [villageOrWard, setVillageOrWard] = useState("");
  const [ageRange, setAgeRange] = useState("26-35");
  const [gender, setGender] = useState("Female");
  const [occupation, setOccupation] = useState("Farmer / Agriculture");
  const [educationLevel, setEducationLevel] = useState("Secondary / Senior Secondary");
  const [householdBand, setHouseholdBand] = useState("4-5 members");
  const [votingLikelihood, setVotingLikelihood] = useState("Definitely will vote");
  const [preferredParty, setPreferredParty] = useState("Undecided");
  const [previousParty, setPreviousParty] = useState("");
  const [localIssues, setLocalIssues] = useState<string[]>(["Employment"]);
  const [feedback, setFeedback] = useState("");
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [surveyorConsent, setSurveyorConsent] = useState(false);
  const [respondentConsent, setRespondentConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const meRes = await fetch("/api/auth/me");
    if (!meRes.ok) {
      router.push("/login");
      return;
    }
    const meData = await meRes.json();
    setUser(meData.user);
    const isActive = meData.user.workStatus === "ACTIVE";
    setFieldworkActive(isActive);
    if (isActive) {
      setFieldworkConsent(true);
    }

    const [wsRes, tktRes] = await Promise.all([
      fetch("/api/surveyor/workspace"),
      fetch("/api/tickets"),
    ]);
    if (wsRes.ok) {
      const ws = await wsRes.json();
      setAssignments(ws.assignments || []);
      setRecentSurveys(ws.recentOwnSurveys || []);
      if (ws.assignments?.length > 0 && !selectedAreaId) {
        setSelectedAreaId(ws.assignments[0].area_id);
        setVillageOrWard(ws.assignments[0].village_or_ward);
      }
    }
    if (tktRes.ok) {
      setTickets((await tktRes.json()).tickets || []);
    }
  }, [router, selectedAreaId]);

  useEffect(() => {
    loadWorkspace();
    getOfflineQueue().then(setQueue);

    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [loadWorkspace]);

  const activeAssignment = useMemo(
    () => assignments.find((a) => a.area_id === selectedAreaId) || assignments[0],
    [assignments, selectedAreaId]
  );

  const flushRouteQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    const pending = await getOfflineRouteQueue();
    if (pending.length === 0) return;
    try {
      const res = await fetch("/api/surveyor/route-track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentConfirmed: true, points: pending }),
      });
      if (res.ok) {
        const data = await res.json();
        const remaining = await removeSyncedRoutePoints(data.acceptedUids || []);
        setRouteQueueCount(remaining);
      }
    } catch {
      // Keep in encrypted queue until connectivity returns
    }
  }, []);

  const recordRouteBreadcrumb = useCallback(
    async (pt: { lat: number; lng: number; acc?: number; speed?: number | null }) => {
      if (!fieldworkConsent || !activeAssignment) return;
      const item = {
        pointUid: `RP-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        assignmentId: activeAssignment.assignment_id,
        surveyAreaId: activeAssignment.area_id,
        latitude: pt.lat,
        longitude: pt.lng,
        accuracyMeters: pt.acc ?? 15,
        speedMps: pt.speed ?? null,
        recordedAt: new Date().toISOString(),
      };
      setRouteRecordedCount((c) => c + 1);
      if (!navigator.onLine) {
        setRouteQueueCount(await enqueueOfflineRoutePoint(item));
        return;
      }
      try {
        const res = await fetch("/api/surveyor/route-track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ consentConfirmed: true, points: [item] }),
        });
        if (!res.ok) {
          setRouteQueueCount(await enqueueOfflineRoutePoint(item));
        }
      } catch {
        setRouteQueueCount(await enqueueOfflineRoutePoint(item));
      }
    },
    [activeAssignment, fieldworkConsent]
  );

  useEffect(() => {
    getOfflineRouteQueue().then((rq) => setRouteQueueCount(rq.length));
  }, []);

  useEffect(() => {
    if (isOnline && fieldworkConsent) {
      flushRouteQueue();
    }
  }, [isOnline, fieldworkConsent, flushRouteQueue]);

  // Consent-gated 30s route tracking interval during active fieldwork only
  useEffect(() => {
    if (!fieldworkActive || !fieldworkConsent || !activeAssignment) return;

    const captureStep = () => {
      if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            recordRouteBreadcrumb({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              acc: pos.coords.accuracy,
              speed: pos.coords.speed,
            });
          },
          () => {
            if (gps && !isSimulatedGps) {
              recordRouteBreadcrumb({ lat: gps.lat, lng: gps.lng, acc: gps.acc });
            }
          },
          { enableHighAccuracy: true, timeout: 6000 }
        );
      }
    };

    const timer = setInterval(captureStep, 30_000);
    return () => clearInterval(timer);
  }, [fieldworkActive, fieldworkConsent, activeAssignment, gps, isSimulatedGps, recordRouteBreadcrumb]);

  function captureBrowserGps(simulateOutside = false) {
    setStatusMsg("");
    if (!activeAssignment) return;

    if (simulateOutside) {
      const lat = activeAssignment.center_lat + 0.035;
      const lng = activeAssignment.center_lng + 0.035;
      setGps({ lat, lng, acc: 18 });
      setIsSimulatedGps(true);
      setInsideZone(isPointInPolygon({ lat, lng }, activeAssignment.boundary));
      setStatusMsg("Simulated outside-zone GPS for survey form testing (excluded from live route path).");
      return;
    }

    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const pt = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
          const inZone = isPointInPolygon(pt, activeAssignment.boundary);
          setGps({ ...pt, acc: Math.round(pos.coords.accuracy) });
          setIsSimulatedGps(false);
          setInsideZone(inZone);
          setStatusMsg(
            `GPS captured: ${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)} (${inZone ? "Inside Assigned Zone" : "Outside Assigned Zone"}).`
          );
        },
        () => {
          // Fallback to assigned area center for desktop demo if browser denies/lacks GPS
          const pt = {
            lat: activeAssignment.center_lat,
            lng: activeAssignment.center_lng,
          };
          setGps({ ...pt, acc: 14 });
          setIsSimulatedGps(false);
          setInsideZone(true);
          setStatusMsg("Device GPS unavailable; using assigned zone reference point for demo.");
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    }
  }

  async function toggleFieldwork(start: boolean) {
    setStatusMsg("");
    if (start) {
      if (!fieldworkConsent) {
        setStatusMsg("Please confirm fieldwork GPS consent before starting.");
        return;
      }
      const pt = gps || (activeAssignment ? { lat: activeAssignment.center_lat, lng: activeAssignment.center_lng, acc: 15 } : null);
      if (!pt) return;

      const res = await fetch("/api/surveyor/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "START_FIELDWORK",
          consentConfirmed: true,
          surveyAreaId: activeAssignment?.area_id,
          latitude: pt.lat,
          longitude: pt.lng,
          accuracyMeters: pt.acc,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setFieldworkActive(true);
        setGps(pt);
        setInsideZone(data.insideZone);
        setStatusMsg("Fieldwork started. Location & route tracking active during duty.");
        recordRouteBreadcrumb({ lat: pt.lat, lng: pt.lng, acc: pt.acc });
      }
    } else {
      const res = await fetch("/api/surveyor/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "STOP_FIELDWORK", consentConfirmed: false }),
      });
      if (res.ok) {
        setFieldworkActive(false);
        setStatusMsg("Fieldwork stopped. Location tracking is paused.");
      }
    }
  }

  function toggleIssue(issue: string) {
    setLocalIssues((prev) =>
      prev.includes(issue) ? prev.filter((i) => i !== issue) : [...prev, issue]
    );
  }

  async function handleSurveySubmit(forceOffline = false) {
    setStatusMsg("");
    if (!activeAssignment) return;
    if (!surveyorConsent || !respondentConsent) {
      setStatusMsg("Both surveyor and respondent consent confirmations are required.");
      return;
    }
    if (!gps) {
      setStatusMsg("Please capture GPS coordinates after obtaining consent.");
      return;
    }
    if (localIssues.length === 0) {
      setStatusMsg("Please select at least one key local issue.");
      return;
    }
    const customQs = activeAssignment.questionnaire?.customQuestions || [];
    for (const cq of customQs) {
      if (cq.required && !customAnswers[cq.id]?.trim()) {
        setStatusMsg(`Please answer required question: "${cq.labelEn}"`);
        return;
      }
    }

    const payload: OfflineSurveyPayload = {
      surveyUid,
      campaignId: activeAssignment.campaign_id,
      surveyAreaId: activeAssignment.area_id,
      villageOrWard: villageOrWard || activeAssignment.village_or_ward,
      ageRange,
      gender,
      occupation,
      educationLevel,
      householdBand,
      votingLikelihood,
      preferredParty,
      previousParty: previousParty || undefined,
      localIssues,
      feedback: feedback.trim() || undefined,
      customAnswers,
      surveyorConsent: true,
      respondentConsent: true,
      latitude: gps.lat,
      longitude: gps.lng,
      accuracyMeters: gps.acc,
      collectedAt: new Date().toISOString(),
    };

    setSubmitting(true);
    try {
      if (forceOffline || !isOnline) {
        await enqueueOfflineSurvey(payload);
        setQueue(await getOfflineQueue());
        setStatusMsg(`Saved ${surveyUid} to AES-GCM encrypted offline queue.`);
        resetForm();
        return;
      }

      const res = await fetch("/api/surveys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error || "Failed to submit survey");
        return;
      }
      setStatusMsg(
        `Survey ${data.surveyUid} submitted (${data.verificationStatus}).`
      );
      resetForm();
      loadWorkspace();
    } catch {
      await enqueueOfflineSurvey(payload);
      setQueue(await getOfflineQueue());
      setStatusMsg(`Network unreachable; saved ${surveyUid} to encrypted offline queue.`);
      resetForm();
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setSurveyUid(`PB-2026-${Math.floor(10000 + Math.random() * 89999)}`);
    setFeedback("");
    setPreviousParty("");
    setLocalIssues(["Employment"]);
    setCustomAnswers({});
    setRespondentConsent(false);
  }

  async function handleSyncQueue() {
    if (!isOnline) return;
    setSyncing(true);
    setStatusMsg("");
    try {
      await flushRouteQueue();
      if (queue.length === 0) {
        setStatusMsg("Synced pending route points.");
        return;
      }
      const res = await fetch("/api/surveys/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surveys: queue }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.results)) {
        const syncedUids = data.results
          .filter((r: { ok: boolean }) => r.ok)
          .map((r: { surveyUid: string }) => r.surveyUid);
        await removeSyncedSurveys(syncedUids);
        setQueue(await getOfflineQueue());
        setStatusMsg(`Synced ${syncedUids.length} survey(s) securely.`);
        loadWorkspace();
      }
    } finally {
      setSyncing(false);
    }
  }

  async function handleCompleteTask(assignmentId: string) {
    const res = await fetch("/api/surveyor/workspace", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId, status: "COMPLETED" }),
    });
    if (res.ok) {
      setStatusMsg("Assigned task marked as COMPLETED.");
      loadWorkspace();
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: ticketCategory,
        subject: ticketSubject,
        description: ticketDesc,
        surveyAreaId: activeAssignment?.area_id,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setTicketSubject("");
      setTicketDesc("");
      setStatusMsg(`Field support ticket ${data.ticketUid} submitted.`);
      loadWorkspace();
    } else {
      setStatusMsg(data.error || "Failed to submit ticket");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <PortalHeader
        lang={lang}
        onLangChange={setLang}
        user={user}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-3xl px-4 py-5 space-y-4">
        <h1 className="sr-only">Field Surveyor Workspace</h1>
        {/* Connectivity & Fieldwork Control Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  isOnline
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-amber-50 text-amber-800 border border-amber-200"
                }`}
              >
                {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {isOnline ? t(lang, "online") : t(lang, "offline")}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  fieldworkActive
                    ? "bg-blue-50 text-blue-900 border border-blue-200"
                    : "bg-slate-100 text-slate-700 border border-slate-200"
                }`}
              >
                <Navigation className="h-3.5 w-3.5" />
                {fieldworkActive ? t(lang, "fieldworkActive") : t(lang, "fieldworkOff")}
              </span>
              {fieldworkActive && (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-900">
                  Route Path: 30s ({routeRecordedCount} pts
                  {routeQueueCount > 0 ? ` • ${routeQueueCount} queued` : ""})
                </span>
              )}
            </div>

            {queue.length > 0 && (
              <button
                type="button"
                onClick={handleSyncQueue}
                disabled={!isOnline || syncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                {t(lang, "syncNow")} ({queue.length})
              </button>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={fieldworkConsent}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setFieldworkConsent(checked);
                  if (!checked && fieldworkActive) {
                    toggleFieldwork(false);
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-900"
              />
              <span>{t(lang, "surveyorConsentText")}</span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              {!fieldworkActive ? (
                <button
                  type="button"
                  onClick={() => toggleFieldwork(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Play className="h-3.5 w-3.5" />
                  {t(lang, "startFieldwork")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => toggleFieldwork(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  <Square className="h-3.5 w-3.5" />
                  {t(lang, "stopFieldwork")}
                </button>
              )}
              <button
                type="button"
                onClick={() => captureBrowserGps(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Compass className="h-3.5 w-3.5 text-blue-800" />
                {t(lang, "captureGps")}
              </button>
              <button
                type="button"
                onClick={() => captureBrowserGps(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Test Outside-Zone GPS
              </button>
            </div>
            {gps && (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <span className="font-mono text-slate-600">
                  {gps.lat.toFixed(5)}, {gps.lng.toFixed(5)} (±{gps.acc}m)
                </span>
                <span
                  className={`font-semibold ${
                    insideZone ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {insideZone ? t(lang, "insideZone") : t(lang, "outsideZone")}
                </span>
              </div>
            )}
          </div>

          {statusMsg && (
            <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-900">
              {statusMsg}
            </div>
          )}
        </section>

        {/* Mobile Tab Switcher */}
        <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setTab("zones")}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              tab === "zones" ? "bg-sky-600 text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span className="truncate">{t(lang, "assignedAreas")}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("form")}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              tab === "form" ? "bg-sky-600 text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span className="truncate">{t(lang, "newSurvey")}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("queue")}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              tab === "queue" ? "bg-sky-600 text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <CloudOff className="h-3.5 w-3.5" />
            <span className="truncate">Queue ({queue.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("tickets")}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              tab === "tickets" ? "bg-sky-600 text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <LifeBuoy className="h-3.5 w-3.5" />
            <span className="truncate">Issues ({tickets.length})</span>
          </button>
        </div>

        {/* TAB 1: Assigned Zones & Own Zone Map */}
        {tab === "zones" && (
          <section className="space-y-4">
            {assignments.map((a) => (
              <div
                key={a.assignment_id}
                onClick={() => {
                  setSelectedAreaId(a.area_id);
                  setVillageOrWard(a.village_or_ward);
                }}
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  activeAssignment?.area_id === a.area_id
                    ? "border-blue-700 bg-blue-50/40 shadow-xs"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase text-blue-800">
                      {a.district_name_en} • {a.constituency_name_en}
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {lang === "pa"
                        ? a.area_name_pa
                        : lang === "hi"
                          ? a.area_name_hi
                          : a.area_name_en}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Code: {a.area_code} • {a.campaign_title_en}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <div className="rounded-lg bg-white px-3 py-1.5 text-right border border-slate-200">
                      <div className="text-sm font-bold text-slate-900">
                        {a.completed_count} / {a.target_surveys}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Target • {a.assignment_status}
                      </div>
                    </div>
                    {a.assignment_status !== "COMPLETED" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCompleteTask(a.assignment_id);
                        }}
                        className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Mark Task Completed
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {activeAssignment && (
              <LiveSurveyMap
                mode="surveyor"
                areas={[
                  {
                    id: activeAssignment.area_id,
                    code: activeAssignment.area_code,
                    name_en: activeAssignment.area_name_en,
                    center_lat: activeAssignment.center_lat,
                    center_lng: activeAssignment.center_lng,
                    boundary: activeAssignment.boundary,
                  },
                ]}
                selfLocation={
                  gps && insideZone !== null
                    ? { lat: gps.lat, lng: gps.lng, insideZone }
                    : null
                }
                heightClass="h-[320px]"
              />
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-bold text-slate-900">Your Recent Submissions</h3>
              <div className="mt-3 space-y-2">
                {recentSurveys.slice(0, 6).map((s) => (
                  <div
                    key={String(s.survey_uid)}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-900">
                        {String(s.survey_uid)}
                      </span>{" "}
                      • {String(s.village_or_ward)}
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        s.verification_status === "VERIFIED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {String(s.verification_status)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 2: Mobile-First Survey Form */}
        {tab === "form" && activeAssignment && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">{t(lang, "newSurvey")}</h2>
                <p className="text-xs text-slate-500">
                  {t(lang, "surveyId")}: <span className="font-mono font-semibold">{surveyUid}</span>
                </p>
              </div>
              <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-900">
                {activeAssignment.area_code}
              </span>
            </div>

            {/* Consent Gate */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <ShieldAlert className="h-4 w-4 text-amber-700" />
                {t(lang, "consentTitle")}
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={surveyorConsent}
                  onChange={(e) => setSurveyorConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>{t(lang, "surveyorConsentText")}</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={respondentConsent}
                  onChange={(e) => setRespondentConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>{t(lang, "respondentConsentText")}</span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "district")} / {t(lang, "constituency")}
                </label>
                <input
                  type="text"
                  disabled
                  value={`${activeAssignment.district_name_en} — ${activeAssignment.constituency_name_en}`}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="survey-village-ward"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {t(lang, "villageWard")}
                </label>
                <input
                  id="survey-village-ward"
                  type="text"
                  required
                  value={villageOrWard}
                  onChange={(e) => setVillageOrWard(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "ageRange")}
                </label>
                <select
                  value={ageRange}
                  onChange={(e) => setAgeRange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {["18-25", "26-35", "36-45", "46-60", "60+"].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "gender")}
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {["Female", "Male", "Non-binary / Other", "Prefer not to say"].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "occupation")}
                </label>
                <select
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {[
                    "Farmer / Agriculture",
                    "Small Business",
                    "Salaried / Govt",
                    "Student",
                    "Homemaker",
                    "Daily Wage / Trade",
                  ].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Education (Optional)
                </label>
                <select
                  value={educationLevel}
                  onChange={(e) => setEducationLevel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Primary / Middle">Primary / Middle</option>
                  <option value="Secondary / Senior Secondary">Secondary / Senior Secondary</option>
                  <option value="Graduate / Post-Graduate">Graduate / Post-Graduate</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Household Size Band (Optional)
                </label>
                <select
                  value={householdBand}
                  onChange={(e) => setHouseholdBand(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="1-2 members">1-2 members</option>
                  <option value="2-3 members">2-3 members</option>
                  <option value="4-5 members">4-5 members</option>
                  <option value="6+ members">6+ members</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "votingLikelihood")}
                </label>
                <select
                  value={votingLikelihood}
                  onChange={(e) => setVotingLikelihood(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {[
                    "Definitely will vote",
                    "Likely to vote",
                    "Undecided",
                    "Unlikely to vote",
                  ].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, "preferredParty")}
                </label>
                <select
                  value={preferredParty}
                  onChange={(e) => setPreferredParty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {PARTIES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {t(lang, "previousParty")}
              </label>
              <select
                value={previousParty}
                onChange={(e) => setPreviousParty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Prefer not to say / Skip</option>
                {PARTIES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {t(lang, "localIssues")}
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                {ISSUES.map((issue) => {
                  const selected = localIssues.includes(issue);
                  return (
                    <button
                      key={issue}
                      type="button"
                      onClick={() => toggleIssue(issue)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium border transition ${
                        selected
                          ? "border-blue-900 bg-sky-600 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {issue}
                    </button>
                  );
                })}
              </div>
            </div>

            {(activeAssignment.questionnaire?.customQuestions || []).length > 0 && (
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
                <div className="text-xs font-bold text-blue-950">
                  Campaign-Specific Questions
                </div>
                {(activeAssignment.questionnaire?.customQuestions || []).map((cq) => (
                  <div key={cq.id}>
                    <label className="block text-xs font-semibold text-slate-800">
                      {cq.labelEn}
                      {cq.required && <span className="ml-1 text-rose-700">*</span>}
                    </label>
                    {cq.type === "TEXT" ? (
                      <input
                        type="text"
                        value={customAnswers[cq.id] || ""}
                        onChange={(e) =>
                          setCustomAnswers((prev) => ({ ...prev, [cq.id]: e.target.value }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    ) : (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {(cq.options || ["Yes", "No", "No Opinion"]).map((opt) => {
                          const active = customAnswers[cq.id] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setCustomAnswers((prev) => ({ ...prev, [cq.id]: opt }))
                              }
                              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                                active
                                  ? "border-blue-900 bg-sky-600 text-white"
                                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {t(lang, "feedback")}
              </label>
              <textarea
                rows={3}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Do not enter respondent names, phone numbers, or house numbers."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSurveySubmit(false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {t(lang, "submitSurvey")}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSurveySubmit(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <CloudOff className="h-4 w-4" />
                {t(lang, "saveOffline")}
              </button>
            </div>
          </section>
        )}

        {/* TAB 3: Encrypted Offline Queue */}
        {tab === "queue" && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  AES-GCM Encrypted Offline Queue
                </h2>
                <p className="text-xs text-slate-500">
                  Pending surveys are encrypted at rest on this device until synced.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncQueue}
                disabled={queue.length === 0 || !isOnline || syncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                {t(lang, "syncNow")}
              </button>
            </div>

            {queue.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                No pending offline surveys.
              </div>
            ) : (
              <div className="space-y-2">
                {queue.map((q) => (
                  <div
                    key={q.surveyUid}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-slate-900">{q.surveyUid}</div>
                      <div className="text-slate-600">
                        {q.villageOrWard} • {q.ageRange} • {q.gender}
                      </div>
                    </div>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                      Encrypted Pending
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: Field Support Tickets (Structured Issue Reporting, No Chatbot) */}
        {tab === "tickets" && (
          <section className="space-y-4">
            <form
              onSubmit={handleCreateTicket}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
            >
              <h2 className="text-base font-bold text-slate-900">Report Field Support Issue</h2>
              <p className="text-xs text-slate-500">
                Log GPS, zone boundary, or device sync issues for Admin review.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="GPS_SIGNAL">GPS Signal / Accuracy Issue</option>
                  <option value="ZONE_BOUNDARY">Zone Boundary / Road Detour</option>
                  <option value="FORM_ISSUE">Questionnaire / Form Issue</option>
                  <option value="DEVICE_SYNC">Offline Sync Issue</option>
                  <option value="OTHER">Other Field Issue</option>
                </select>
                <input
                  required
                  placeholder="Short Subject"
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <textarea
                required
                rows={3}
                placeholder="Describe the field issue (do not include respondent PII)."
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
              >
                Submit Support Ticket
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Your Submitted Tickets</h3>
              {tickets.length === 0 ? (
                <p className="text-xs text-slate-500">No field support tickets submitted yet.</p>
              ) : (
                tickets.map((tk) => (
                  <div
                    key={String(tk.id)}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {String(tk.ticket_uid)} • {String(tk.subject)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          tk.status === "RESOLVED"
                            ? "bg-emerald-100 text-emerald-800"
                            : tk.status === "IN_REVIEW"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-sky-100 text-sky-800"
                        }`}
                      >
                        {String(tk.status)}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{String(tk.description)}</p>
                    {Boolean(tk.admin_note) && (
                      <p className="mt-1 rounded bg-white px-2 py-1 text-[11px] text-slate-700 border border-slate-200">
                        <strong>Admin Note:</strong> {String(tk.admin_note)}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white py-3 text-center text-xs text-slate-500">
        Punjab Civic &amp; Election Research Portal &bull; Authorized Fieldwork &amp; Route Verification
      </footer>
    </div>
  );
}
