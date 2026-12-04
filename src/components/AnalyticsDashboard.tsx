"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpDown,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  MapPin,
  PieChart,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  LiveSurveyMap,
  MapAreaPolygon,
  MapSurveyorMarker,
  MapSurveyPoint,
} from "@/components/LiveSurveyMap";

export interface ChartItem {
  label: string;
  count: number;
  pct?: number;
}

export interface ConstituencyChartItem extends ChartItem {
  topParty: string;
  topPartyPct: number;
}

export interface CandidateChartItem extends ChartItem {
  party: string;
}

export interface UrbanRuralItem {
  label: string;
  count: number;
  pct: number;
  topParty: string;
}

export interface CrossTabSegment {
  segment: string;
  total: number;
  breakdown: Array<{ party: string; count: number; pct: number }>;
}

export interface SafeSurveyRecord {
  id: string;
  surveyUid: string;
  collectedAt: string;
  districtName: string;
  constituencyName: string;
  areaName: string;
  areaType: string;
  ageRange: string;
  gender: string;
  occupation: string;
  votingLikelihood: string;
  preferredParty: string;
  localIssues: string[];
  verificationStatus: string;
  surveyorCode: string;
}

export interface FullAnalyticsResponse {
  summary: {
    totalSurveys: number;
    todayCount: number;
    weekCount: number;
    monthCount: number;
    completedCount: number;
    incompleteCount: number;
    verifiedSurveys: number;
    flaggedSurveys: number;
    undecidedVoters: number;
    undecidedPct: number;
  };
  charts: {
    byDistrict: ChartItem[];
    byConstituency: ConstituencyChartItem[];
    byAge: ChartItem[];
    byGender: ChartItem[];
    byParty: ChartItem[];
    byCandidate: CandidateChartItem[];
    urbanVsRural: UrbanRuralItem[];
    ageByParty: CrossTabSegment[];
    genderByParty: CrossTabSegment[];
    byVerification: ChartItem[];
    byIssue: ChartItem[];
    dailyTrend: Array<{ date: string; count: number; verifiedCount: number }>;
  };
  recentSubmissions: SafeSurveyRecord[];
  paginatedResponses: {
    items: SafeSurveyRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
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

interface FilterOption {
  id: string;
  name_en: string;
  district_id?: string;
  ac_number?: number;
}

interface AnalyticsDashboardProps {
  districts: FilterOption[];
  constituencies: FilterOption[];
  mapData?: {
    surveyors: MapSurveyorMarker[];
    areas: MapAreaPolygon[];
    surveyPoints: MapSurveyPoint[];
  } | null;
  onUnauthorized?: (status: number) => void;
}

const PARTY_COLORS: Record<string, string> = {
  "AAP (Aam Aadmi Party)": "#0284c7",
  "INC (Indian National Congress)": "#2563eb",
  "SAD (Shiromani Akali Dal)": "#f59e0b",
  "BJP (Bharatiya Janata Party)": "#ea580c",
  "Independent / Other": "#8b5cf6",
  Undecided: "#64748b",
};

const FALLBACK_COLORS = ["#0284c7", "#10b981", "#f59e0b", "#ea580c", "#8b5cf6", "#64748b"];

function getPartyColor(party: string, idx = 0): string {
  return PARTY_COLORS[party] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

function InteractiveDonutChart({ items }: { items: ChartItem[] }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = items.reduce((s, i) => s + i.count, 0);

  if (total === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
        No party preference data for current filters.
      </div>
    );
  }

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  const activeItem = items.find((i) => i.label === hovered) || items[0];

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative h-44 w-44 shrink-0">
        <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label="Party support donut chart">
          {items.map((item, idx) => {
            const fraction = item.count / total;
            const dash = fraction * circumference;
            const gap = circumference - dash;
            const offset = -cumulative * circumference;
            cumulative += fraction;
            const color = getPartyColor(item.label, idx);
            const isHovered = hovered === item.label;
            return (
              <circle
                key={item.label}
                cx="90"
                cy="90"
                r={radius}
                fill="transparent"
                stroke={color}
                strokeWidth={isHovered ? 24 : 20}
                strokeDasharray={`${dash} ${gap}`}
                strokeDashoffset={offset}
                className="cursor-pointer transition-all duration-200"
                onMouseEnter={() => setHovered(item.label)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className="text-xl font-bold text-slate-900">
            {activeItem?.pct ?? Math.round((activeItem.count / total) * 100)}%
          </span>
          <span className="line-clamp-2 text-[10px] font-medium text-slate-500">
            {activeItem.label.split(" (")[0]}
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2">
        {items.map((item, idx) => {
          const pct = item.pct ?? Math.round((item.count / total) * 1000) / 10;
          return (
            <div
              key={item.label}
              onMouseEnter={() => setHovered(item.label)}
              onMouseLeave={() => setHovered(null)}
              className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                hovered === item.label ? "bg-slate-100" : "hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: getPartyColor(item.label, idx) }}
                />
                <span className="truncate font-medium text-slate-800">{item.label}</span>
              </div>
              <div className="ml-2 shrink-0 font-semibold text-slate-900">
                {item.count} <span className="text-slate-500">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DailyTrendLineChart({
  data,
}: {
  data: Array<{ date: string; count: number; verifiedCount: number }>;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
        No submission timeline data for current filters.
      </div>
    );
  }

  const width = 520;
  const height = 190;
  const padX = 34;
  const padY = 22;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxVal = Math.max(1, ...data.map((d) => d.count));

  const points = data.map((d, idx) => {
    const x =
      data.length === 1 ? padX + innerW / 2 : padX + (idx / (data.length - 1)) * innerW;
    const yTotal = padY + innerH - (d.count / maxVal) * innerH;
    const yVerified = padY + innerH - (d.verifiedCount / maxVal) * innerH;
    return { ...d, x, yTotal, yVerified };
  });

  const totalLine = points.map((p) => `${p.x},${p.yTotal}`).join(" ");
  const verifiedLine = points.map((p) => `${p.x},${p.yVerified}`).join(" ");
  const areaPath =
    points.length > 0
      ? `M ${points[0].x},${padY + innerH} L ${points.map((p) => `${p.x},${p.yTotal}`).join(" L ")} L ${points[points.length - 1].x},${padY + innerH} Z`
      : "";

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
            Total Responses
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            GPS Verified
          </span>
        </div>
        {activePoint && (
          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
            {activePoint.date}: {activePoint.count} total ({activePoint.verifiedCount} verified)
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full overflow-visible"
        role="img"
        aria-label="Daily survey response trend chart"
      >
        {[0, 0.5, 1].map((step) => {
          const y = padY + innerH * (1 - step);
          const val = Math.round(maxVal * step);
          return (
            <g key={step}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="currentColor"
                className="text-slate-200"
                strokeDasharray="3 3"
              />
              <text
                x={padX - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px]"
              >
                {val}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="#0284c7" fillOpacity="0.12" />}

        {points.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={totalLine}
            />
            <polyline
              fill="none"
              stroke="#10b981"
              strokeWidth="2"
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={verifiedLine}
            />
          </>
        )}

        {points.map((p, idx) => (
          <g
            key={p.date}
            className="cursor-pointer"
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <circle cx={p.x} cy={p.yTotal} r={hoverIdx === idx ? 5.5 : 3.5} fill="#0284c7" />
            <circle cx={p.x} cy={p.yVerified} r={hoverIdx === idx ? 4.5 : 2.5} fill="#10b981" />
            {(idx === 0 || idx === points.length - 1 || points.length <= 7 || idx % 2 === 0) && (
              <text
                x={p.x}
                y={height - 4}
                textAnchor="middle"
                className="fill-slate-500 text-[9px]"
              >
                {p.date.slice(5)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function HorizontalBarCard({
  title,
  subtitle,
  items,
  barColor = "bg-sky-600",
  emptyText = "No data for current filter.",
}: {
  title: string;
  subtitle?: string;
  items: ChartItem[];
  barColor?: string;
  emptyText?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
      <div className="mt-4 space-y-2.5 max-h-72 overflow-y-auto pr-1">
        {items.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">{emptyText}</p>
        ) : (
          items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-slate-700">{item.label}</span>
                <span className="shrink-0 font-semibold text-slate-900">
                  {item.count}
                  {item.pct !== undefined ? ` (${item.pct}%)` : ""}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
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

export function AnalyticsDashboard({
  districts,
  constituencies,
  mapData,
  onUnauthorized,
}: AnalyticsDashboardProps) {
  // Filter states
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [constituencyId, setConstituencyId] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [gender, setGender] = useState("");
  const [areaType, setAreaType] = useState("");
  const [source, setSource] = useState("");
  const [verificationStatus, setVerificationStatus] = useState("");

  // Table search/sort/pagination
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState("collected_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // UI states
  const [demoTab, setDemoTab] = useState<"age" | "gender">("age");
  const [showMap, setShowMap] = useState(false);
  const [data, setData] = useState<FullAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const filterParams = useMemo(() => {
    const params = new URLSearchParams();
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (districtId) params.set("districtId", districtId);
    if (constituencyId) params.set("constituencyId", constituencyId);
    if (ageRange) params.set("ageRange", ageRange);
    if (gender) params.set("gender", gender);
    if (areaType) params.set("areaType", areaType);
    if (source) params.set("source", source);
    if (verificationStatus) params.set("verificationStatus", verificationStatus);
    if (debouncedSearch) params.set("search", debouncedSearch);
    return params;
  }, [
    dateFrom,
    dateTo,
    districtId,
    constituencyId,
    ageRange,
    gender,
    areaType,
    source,
    verificationStatus,
    debouncedSearch,
  ]);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams(filterParams);
      params.set("sortBy", sortBy);
      params.set("sortDir", sortDir);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));

      const res = await fetch(`/api/admin/analytics?${params.toString()}`);
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized(res.status);
        setError(res.status === 401 ? "Session expired. Please sign in." : "Unauthorized Access.");
        setLoading(false);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load analytics data.");
      }
      const json = (await res.json()) as FullAnalyticsResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics.");
    } finally {
      setLoading(false);
    }
  }, [filterParams, sortBy, sortDir, page, pageSize, onUnauthorized]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  function applyDatePreset(days: number | null) {
    if (days === null) {
      setDateFrom("");
      setDateTo("");
      setPage(1);
      return;
    }
    const end = new Date();
    const start = new Date(Date.now() - days * 86400_000);
    setDateFrom(start.toISOString().slice(0, 10));
    setDateTo(end.toISOString().slice(0, 10));
    setPage(1);
  }

  function clearAllFilters() {
    setDateFrom("");
    setDateTo("");
    setDistrictId("");
    setConstituencyId("");
    setAgeRange("");
    setGender("");
    setAreaType("");
    setSource("");
    setVerificationStatus("");
    setSearch("");
    setPage(1);
  }

  function toggleSort(column: string) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir("desc");
    }
    setPage(1);
  }

  async function handleExportExcelWorkbook() {
    if (!data) return;
    const XLSX = await import("xlsx");

    const wb = XLSX.utils.book_new();

    const summaryRows = [
      { Metric: "Total Filtered Responses", Value: data.summary.totalSurveys },
      { Metric: "Responses Today", Value: data.summary.todayCount },
      { Metric: "Responses This Week", Value: data.summary.weekCount },
      { Metric: "Responses This Month", Value: data.summary.monthCount },
      { Metric: "Completed Surveys", Value: data.summary.completedCount },
      { Metric: "Incomplete / Flagged Surveys", Value: data.summary.incompleteCount },
      { Metric: "GPS Verified", Value: data.summary.verifiedSurveys },
      { Metric: "Undecided Voters", Value: `${data.summary.undecidedVoters} (${data.summary.undecidedPct}%)` },
      ...data.charts.byParty.map((p) => ({
        Metric: `Party Support: ${p.label}`,
        Value: `${p.count} (${p.pct ?? 0}%)`,
      })),
      ...data.charts.byIssue.map((i) => ({
        Metric: `Issue: ${i.label}`,
        Value: `${i.count} (${i.pct ?? 0}%)`,
      })),
    ];

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, "Analytics Summary");

    const responseRows = data.paginatedResponses.items.map((r) => ({
      "Survey ID": r.surveyUid,
      "Collected At": r.collectedAt,
      District: r.districtName,
      Constituency: r.constituencyName,
      "Area Type": r.areaType,
      "Age Range": r.ageRange,
      Gender: r.gender,
      Occupation: r.occupation,
      "Voting Likelihood": r.votingLikelihood,
      "Preferred Party": r.preferredParty,
      "Key Issues": r.localIssues.join("; "),
      "Verification Status": r.verificationStatus,
      "Surveyor Code": r.surveyorCode,
    }));

    const wsRecords = XLSX.utils.json_to_sheet(responseRows);
    XLSX.utils.book_append_sheet(wb, wsRecords, "Filtered Responses");

    XLSX.writeFile(wb, `punjab-election-analytics-${new Date().toISOString().slice(0, 10)}.xlsx`);

    await fetch("/api/admin/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "XLSX_ANALYTICS",
        districtId,
        constituencyId,
        verificationStatus,
        recordCount: data.paginatedResponses.total,
      }),
    });
  }

  const hasActiveFilters = Boolean(
    dateFrom ||
      dateTo ||
      districtId ||
      constituencyId ||
      ageRange ||
      gender ||
      areaType ||
      source ||
      verificationStatus ||
      search
  );

  const filteredConstituencies = constituencies.filter(
    (c) => !districtId || String(c.district_id) === districtId
  );

  const exportQuery = filterParams.toString();

  return (
    <div className="space-y-6">
      {/* Header & Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 sm:text-lg">
            <BarChart3 className="h-5 w-5 text-sky-600" />
            Punjab Election Survey — Admin Analytics Dashboard
          </h2>
          <p className="text-xs text-slate-500">
            Real-time aggregated voter insights across Punjab districts & constituencies (PII protected)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <a
            href={`/api/admin/export?${exportQuery}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV (Responses)
          </a>
          <a
            href={`/api/admin/export?type=summary&${exportQuery}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50/60 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
          >
            <Download className="h-3.5 w-3.5" />
            CSV (Summary)
          </a>
          <button
            type="button"
            onClick={handleExportExcelWorkbook}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel Report (.xlsx)
          </button>
        </div>
      </div>

      {/* Dynamic Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
            <Filter className="h-3.5 w-3.5 text-sky-600" />
            Dynamic Analytics Filters
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyDatePreset(null)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                !dateFrom && !dateTo
                  ? "bg-sky-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All Time
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset(0)}
              className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset(7)}
              className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset(30)}
              className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              Last 30 Days
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <X className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-8">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              From Date
            </label>
            <input
              type="date"
              aria-label="From Date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              To Date
            </label>
            <input
              type="date"
              aria-label="To Date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              District
            </label>
            <select
              aria-label="Filter by District"
              value={districtId}
              onChange={(e) => {
                setDistrictId(e.target.value);
                setConstituencyId("");
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Districts ({districts.length})</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name_en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              Constituency
            </label>
            <select
              aria-label="Filter by Constituency"
              value={constituencyId}
              onChange={(e) => {
                setConstituencyId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All ({filteredConstituencies.length})</option>
              {filteredConstituencies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ac_number ? `AC-${c.ac_number} ` : ""}
                  {c.name_en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              Age Group
            </label>
            <select
              aria-label="Filter by Age Group"
              value={ageRange}
              onChange={(e) => {
                setAgeRange(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Ages</option>
              {["18-25", "26-35", "36-45", "46-60", "60+"].map((a) => (
                <option key={a} value={a}>
                  {a} yrs
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              Gender
            </label>
            <select
              aria-label="Filter by Gender"
              value={gender}
              onChange={(e) => {
                setGender(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Genders</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Non-binary / Other">Non-binary / Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              Area Type
            </label>
            <select
              aria-label="Filter by Urban or Rural"
              value={areaType}
              onChange={(e) => {
                setAreaType(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Urban & Rural</option>
              <option value="URBAN_WARD">Urban Wards</option>
              <option value="RURAL_VILLAGE">Rural Villages</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
              Survey Source
            </label>
            <select
              aria-label="Filter by Survey Source"
              value={source || verificationStatus}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "VERIFIED_FIELD" || v === "FLAGGED_FIELD") {
                  setSource(v);
                  setVerificationStatus("");
                } else {
                  setSource("");
                  setVerificationStatus(v);
                }
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Field Sources</option>
              <option value="VERIFIED_FIELD">Verified Field App</option>
              <option value="FLAGGED_FIELD">Flagged Submissions</option>
              <option value="OUTSIDE_ZONE">Outside Zone Only</option>
              <option value="LOW_ACCURACY">Low GPS Accuracy</option>
            </select>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
          <button
            type="button"
            onClick={fetchAnalytics}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="h-3 w-24 rounded bg-slate-200" />
              <div className="mt-4 h-7 w-16 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      )}

      {/* Main Analytics Content */}
      {data && (
        <>
          {/* Section 1: Survey Overview KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Total Responses</span>
                <Users className="h-4 w-4 text-sky-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">
                {data.summary.totalSurveys}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Filtered dataset total
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Today / Week / Month</span>
                <Calendar className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">{data.summary.todayCount}</span>
                <span className="text-xs text-slate-500">today</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                Week: <b>{data.summary.weekCount}</b> • Month: <b>{data.summary.monthCount}</b>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-emerald-800">
                <span>Completed vs Incomplete</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-900">
                {data.summary.completedCount}{" "}
                <span className="text-sm font-medium text-emerald-800">
                  / {data.summary.incompleteCount} inc.
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-emerald-200/70">
                <div
                  className="h-full bg-emerald-600"
                  style={{
                    width: `${
                      data.summary.totalSurveys
                        ? Math.round((data.summary.completedCount / data.summary.totalSurveys) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-sky-800">
                <span>GPS Verified Rate</span>
                <MapPin className="h-4 w-4 text-sky-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-sky-900">
                {data.summary.totalSurveys
                  ? Math.round((data.summary.verifiedSurveys / data.summary.totalSurveys) * 100)
                  : 0}
                %
              </div>
              <div className="mt-1 text-[11px] text-sky-800">
                {data.summary.verifiedSurveys} verified • {data.summary.flaggedSurveys} flagged
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-amber-800">
                <span>Undecided Voters</span>
                <Clock className="h-4 w-4 text-amber-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-amber-900">
                {data.summary.undecidedPct}%
              </div>
              <div className="mt-1 text-[11px] text-amber-800">
                {data.summary.undecidedVoters} swing / undecided voters
              </div>
            </div>
          </div>

          {/* Empty State if 0 results */}
          {data.summary.totalSurveys === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <BarChart3 className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-sm font-bold text-slate-900">
                Insufficient Data for Selected Filters
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                No survey responses match your current date range, demographic, or geographic filters.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-4 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Section 2: Interactive Primary Visualizations (Donut + Line Trend) */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <PieChart className="h-4 w-4 text-sky-600" />
                        Party-Wise Support Share
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Hover slices or legend rows to inspect party vote share
                      </p>
                    </div>
                  </div>
                  <InteractiveDonutChart items={data.charts.byParty} />
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-4">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <TrendingUp className="h-4 w-4 text-emerald-600" />
                      Daily Submission Trend
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Total survey volume vs GPS-verified responses over time
                    </p>
                  </div>
                  <DailyTrendLineChart data={data.charts.dailyTrend} />
                </div>
              </div>

              {/* Section 3: Urban vs Rural + Candidate Support + Key Voter Issues */}
              <div className="grid gap-5 lg:grid-cols-3">
                {/* Urban vs Rural Comparison */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">
                    Urban vs Rural Response Comparison
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Ward vs Village survey distribution & leading party
                  </p>
                  <div className="mt-4 space-y-4">
                    {data.charts.urbanVsRural.map((ur) => (
                      <div key={ur.label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-900">{ur.label} Areas</span>
                          <span className="font-semibold text-sky-700">
                            {ur.count} ({ur.pct}%)
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full ${
                              ur.label === "Urban" ? "bg-sky-600" : "bg-emerald-600"
                            }`}
                            style={{ width: `${ur.pct}%` }}
                          />
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-600">
                          Leading Party: <b className="text-slate-800">{ur.topParty}</b>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Candidate-wise Support */}
                <HorizontalBarCard
                  title="Candidate-Wise Support"
                  subtitle="Support share across constituency candidates"
                  items={data.charts.byCandidate}
                  barColor="bg-indigo-600"
                />

                {/* Key Voter Issues */}
                <HorizontalBarCard
                  title="Key Voter Issues"
                  subtitle="Employment, Farming & MSP, Inflation, Healthcare, Law"
                  items={data.charts.byIssue}
                  barColor="bg-emerald-600"
                />
              </div>

              {/* Section 4: District & Constituency Insights */}
              <div className="grid gap-5 lg:grid-cols-2">
                <HorizontalBarCard
                  title="District-Wise Response Distribution"
                  subtitle="Survey coverage across Punjab districts"
                  items={data.charts.byDistrict}
                  barColor="bg-sky-600"
                />

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">
                    Constituency-Wise Voting Preference
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Response volume and leading party in each Vidhan Sabha seat
                  </p>
                  <div className="mt-3 max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Constituency</th>
                          <th className="py-2 pr-3">Responses</th>
                          <th className="py-2 pr-3">Leading Party</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.charts.byConstituency.map((c) => (
                          <tr key={c.label}>
                            <td className="py-2 pr-3 font-medium text-slate-900">{c.label}</td>
                            <td className="py-2 pr-3 font-semibold text-slate-700">
                              {c.count} ({c.pct ?? 0}%)
                            </td>
                            <td className="py-2 pr-3">
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                                {c.topParty.split(" (")[0]} ({c.topPartyPct}%)
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Section 5: Age-Group & Gender Voting Trends */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Demographic Voting Trends (Age Group & Gender)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Party preference breakdown across respondent age brackets and gender
                    </p>
                  </div>
                  <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setDemoTab("age")}
                      className={`rounded-md px-3 py-1 font-semibold transition ${
                        demoTab === "age"
                          ? "bg-sky-600 text-white"
                          : "text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      By Age Group
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoTab("gender")}
                      className={`rounded-md px-3 py-1 font-semibold transition ${
                        demoTab === "gender"
                          ? "bg-sky-600 text-white"
                          : "text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      By Gender
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {(demoTab === "age" ? data.charts.ageByParty : data.charts.genderByParty).map(
                    (seg) => (
                      <div key={seg.segment} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">{seg.segment}</span>
                          <span className="text-slate-500">{seg.total} responses</span>
                        </div>
                        <div className="flex h-5 w-full overflow-hidden rounded-lg bg-slate-100">
                          {seg.breakdown.map((b, idx) => (
                            <div
                              key={b.party}
                              title={`${b.party}: ${b.count} (${b.pct}%)`}
                              className="flex items-center justify-center text-[10px] font-bold text-white transition-all"
                              style={{
                                width: `${b.pct}%`,
                                backgroundColor: getPartyColor(b.party, idx),
                              }}
                            >
                              {b.pct >= 14 ? `${b.pct}%` : ""}
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                          {seg.breakdown.map((b, idx) => (
                            <span key={b.party} className="inline-flex items-center gap-1">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: getPartyColor(b.party, idx) }}
                              />
                              {b.party.split(" (")[0]}: <b>{b.pct}%</b>
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* Optional Toggleable Geospatial Map inside Analytics */}
              {mapData && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Punjab Constituency & Survey Density Map
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Official Survey of India boundary overlay with verified vs flagged pins
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMap((v) => !v)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {showMap ? "Hide Map" : "Show Interactive Map"}
                    </button>
                  </div>
                  {showMap && (
                    <div className="mt-4">
                      <LiveSurveyMap
                        mode="admin"
                        areas={mapData.areas}
                        surveyors={mapData.surveyors}
                        surveyPoints={mapData.surveyPoints}
                        heightClass="h-[420px]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Recent Submissions & Surveyor Productivity */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Recent Survey Submissions</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Latest anonymized field entries (no personal identifiers shown)
                  </p>
                  <div className="mt-3 space-y-2.5">
                    {data.recentSubmissions.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-mono font-semibold text-slate-900">
                            {r.surveyUid}{" "}
                            <span className="font-sans font-normal text-slate-500">
                              • {r.districtName} ({r.areaType})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {r.constituencyName} • {r.ageRange}, {r.gender} •{" "}
                            <b>{r.preferredParty.split(" (")[0]}</b>
                          </div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              r.verificationStatus === "VERIFIED"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {r.verificationStatus}
                          </span>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {new Date(r.collectedAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Surveyor Productivity</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Field enumerator output & verification ratio
                  </p>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Code</th>
                          <th className="py-2 pr-3">Surveyor</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">Total</th>
                          <th className="py-2 pr-3">Verified</th>
                          <th className="py-2 pr-3">Flagged</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.surveyorProductivity.map((sp) => (
                          <tr key={sp.id}>
                            <td className="py-2 pr-3 font-mono">{sp.code}</td>
                            <td className="py-2 pr-3 font-semibold text-slate-900">{sp.name}</td>
                            <td className="py-2 pr-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  sp.workStatus === "ACTIVE"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {sp.workStatus}
                              </span>
                            </td>
                            <td className="py-2 pr-3 font-bold">{sp.totalSurveys}</td>
                            <td className="py-2 pr-3 text-emerald-700">{sp.verifiedSurveys}</td>
                            <td className="py-2 pr-3 text-rose-700">{sp.flaggedSurveys}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Section 6: Data Management — Search, Filter, Sort, Paginate */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Survey Response Explorer (PII Protected)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Search, sort, and paginate {data.paginatedResponses.total} matching records
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search ID, district, party..."
                    aria-label="Search survey responses"
                    className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Survey ID</th>
                    <th className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("collected_at")}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      >
                        Date <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("district")}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      >
                        District & Seat <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("age_range")}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      >
                        Demographics <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("party")}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      >
                        Party Preference <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="py-2 pr-3">Key Issues</th>
                    <th className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("verification_status")}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      >
                        Status <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.paginatedResponses.items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No survey responses match your search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    data.paginatedResponses.items.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                          {r.surveyUid}
                          <div className="text-[10px] font-normal text-slate-400">
                            {r.surveyorCode}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {new Date(r.collectedAt).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900">{r.districtName}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.constituencyName} • {r.areaType}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div>
                            {r.ageRange} • {r.gender}
                          </div>
                          <div className="text-[11px] text-slate-500">{r.occupation}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {r.preferredParty}
                          <div className="text-[11px] font-normal text-slate-500">
                            {r.votingLikelihood}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-[11px] text-slate-600">
                          {r.localIssues.join(", ")}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              r.verificationStatus === "VERIFIED"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {r.verificationStatus}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Page <b>{data.paginatedResponses.page}</b> of{" "}
                <b>{data.paginatedResponses.totalPages}</b> ({data.paginatedResponses.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={data.paginatedResponses.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={data.paginatedResponses.page >= data.paginatedResponses.totalPages}
                  onClick={() =>
                    setPage((p) => Math.min(data.paginatedResponses.totalPages, p + 1))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
