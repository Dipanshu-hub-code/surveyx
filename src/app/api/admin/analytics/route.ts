import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";

interface SurveyAnalyticsRow {
  id: string;
  survey_uid: string;
  campaign_id: string;
  district_id: string;
  district_name: string;
  constituency_id: string;
  constituency_name: string;
  ac_number: number;
  area_name: string;
  area_type: string;
  village_or_ward: string;
  age_range: string;
  gender: string;
  occupation: string;
  education_level: string | null;
  voting_likelihood: string;
  preferred_party: string;
  previous_party: string | null;
  local_issues_json: string;
  custom_answers_json: string;
  verification_status: string;
  is_anonymized: number;
  collected_at: string;
  surveyor_code: string;
}

const CANDIDATE_BENCHMARKS: Record<string, string> = {
  "AAP (Aam Aadmi Party)": "AAP Constituency Nominee",
  "INC (Indian National Congress)": "INC Constituency Nominee",
  "SAD (Shiromani Akali Dal)": "SAD Constituency Nominee",
  "BJP (Bharatiya Janata Party)": "BJP Constituency Nominee",
  "Independent / Other": "Independent / Regional Candidate",
  Undecided: "Undecided / No Candidate Selected",
};

export async function GET(req: Request) {
  // Strict Admin-Only Access Control
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const districtId = url.searchParams.get("districtId")?.trim() || "";
  const constituencyId = url.searchParams.get("constituencyId")?.trim() || "";
  const verificationStatus = url.searchParams.get("verificationStatus")?.trim() || "";
  const campaignId = url.searchParams.get("campaignId")?.trim() || "";
  const dateFrom = url.searchParams.get("dateFrom")?.trim() || "";
  const dateTo = url.searchParams.get("dateTo")?.trim() || "";
  const ageRange = url.searchParams.get("ageRange")?.trim() || "";
  const gender = url.searchParams.get("gender")?.trim() || "";
  const areaType = url.searchParams.get("areaType")?.trim() || "";
  const source = url.searchParams.get("source")?.trim() || "";
  const search = url.searchParams.get("search")?.trim().toLowerCase() || "";
  const sortBy = url.searchParams.get("sortBy")?.trim() || "collected_at";
  const sortDir = url.searchParams.get("sortDir")?.trim() === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize") || 10)));

  const where: string[] = [];
  const args: unknown[] = [];

  if (districtId) {
    where.push("s.district_id = ?");
    args.push(districtId);
  }
  if (constituencyId) {
    where.push("s.constituency_id = ?");
    args.push(constituencyId);
  }
  if (verificationStatus) {
    where.push("s.verification_status = ?");
    args.push(verificationStatus);
  }
  if (campaignId) {
    where.push("s.campaign_id = ?");
    args.push(campaignId);
  }
  if (dateFrom) {
    where.push("s.collected_at >= ?");
    args.push(`${dateFrom}T00:00:00.000Z`);
  }
  if (dateTo) {
    where.push("s.collected_at <= ?");
    args.push(`${dateTo}T23:59:59.999Z`);
  }
  if (ageRange) {
    where.push("s.age_range = ?");
    args.push(ageRange);
  }
  if (gender) {
    where.push("s.gender = ?");
    args.push(gender);
  }
  if (areaType) {
    where.push("ar.area_type = ?");
    args.push(areaType);
  }
  if (source === "VERIFIED_FIELD") {
    where.push("s.verification_status = 'VERIFIED'");
  } else if (source === "FLAGGED_FIELD") {
    where.push("s.verification_status != 'VERIFIED'");
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const db = await getDb();

  const allFilteredRows = await db.all<SurveyAnalyticsRow>(
    `SELECT
      s.id,
      s.survey_uid,
      s.campaign_id,
      s.district_id,
      d.name_en as district_name,
      s.constituency_id,
      ac.name_en as constituency_name,
      ac.ac_number as ac_number,
      ar.name_en as area_name,
      ar.area_type as area_type,
      s.village_or_ward,
      s.age_range,
      s.gender,
      s.occupation,
      s.education_level,
      s.voting_likelihood,
      s.preferred_party,
      s.previous_party,
      s.local_issues_json,
      s.custom_answers_json,
      s.verification_status,
      s.is_anonymized,
      s.collected_at,
      u.employee_code as surveyor_code
    FROM surveys s
    JOIN districts d ON d.id = s.district_id
    JOIN constituencies ac ON ac.id = s.constituency_id
    JOIN survey_areas ar ON ar.id = s.survey_area_id
    JOIN users u ON u.id = s.surveyor_id
    ${whereSql}
    ORDER BY s.collected_at DESC`,
    ...args
  );

  // Time windows (based on current UTC/server date)
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfWeek = new Date(startOfToday.getTime() - 6 * 86400_000);
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  let todayCount = 0;
  let weekCount = 0;
  let monthCount = 0;
  let verifiedSurveys = 0;
  let flaggedSurveys = 0;
  let completedCount = 0;
  let incompleteCount = 0;
  let undecidedVoters = 0;

  const districtMap = new Map<string, number>();
  const constituencyMap = new Map<
    string,
    { label: string; count: number; partyCounts: Map<string, number> }
  >();
  const ageMap = new Map<string, number>();
  const genderMap = new Map<string, number>();
  const partyMap = new Map<string, number>();
  const candidateMap = new Map<string, { label: string; party: string; count: number }>();
  const verificationMap = new Map<string, number>();
  const issueMap = new Map<string, number>();
  const urbanRuralMap = new Map<
    string,
    { label: string; count: number; partyCounts: Map<string, number> }
  >();
  const ageByPartyMap = new Map<string, Map<string, number>>();
  const genderByPartyMap = new Map<string, Map<string, number>>();
  const dailyMap = new Map<string, { total: number; verified: number }>();

  for (const r of allFilteredRows) {
    const dt = new Date(r.collected_at);
    if (!Number.isNaN(dt.getTime())) {
      if (dt >= startOfToday) todayCount += 1;
      if (dt >= startOfWeek) weekCount += 1;
      if (dt >= startOfMonth) monthCount += 1;
      const dayKey = dt.toISOString().slice(0, 10);
      const dayEntry = dailyMap.get(dayKey) || { total: 0, verified: 0 };
      dayEntry.total += 1;
      if (r.verification_status === "VERIFIED") dayEntry.verified += 1;
      dailyMap.set(dayKey, dayEntry);
    }

    if (r.verification_status === "VERIFIED") verifiedSurveys += 1;
    else flaggedSurveys += 1;

    const issues = JSON.parse(r.local_issues_json || "[]") as string[];
    const isComplete =
      Boolean(r.preferred_party) &&
      Boolean(r.voting_likelihood) &&
      Boolean(r.age_range) &&
      Boolean(r.gender) &&
      issues.length > 0 &&
      r.verification_status === "VERIFIED";

    if (isComplete) completedCount += 1;
    else incompleteCount += 1;

    if (r.preferred_party === "Undecided" || r.voting_likelihood === "Undecided") {
      undecidedVoters += 1;
    }

    districtMap.set(r.district_name, (districtMap.get(r.district_name) || 0) + 1);

    const constLabel = `AC-${r.ac_number} ${r.constituency_name}`;
    const constEntry = constituencyMap.get(constLabel) || {
      label: constLabel,
      count: 0,
      partyCounts: new Map<string, number>(),
    };
    constEntry.count += 1;
    constEntry.partyCounts.set(
      r.preferred_party,
      (constEntry.partyCounts.get(r.preferred_party) || 0) + 1
    );
    constituencyMap.set(constLabel, constEntry);

    ageMap.set(r.age_range, (ageMap.get(r.age_range) || 0) + 1);
    genderMap.set(r.gender, (genderMap.get(r.gender) || 0) + 1);
    partyMap.set(r.preferred_party, (partyMap.get(r.preferred_party) || 0) + 1);
    verificationMap.set(
      r.verification_status,
      (verificationMap.get(r.verification_status) || 0) + 1
    );

    const customAnswers = JSON.parse(r.custom_answers_json || "{}") as Record<string, string>;
    const candidateName =
      customAnswers.candidate_preference ||
      customAnswers.preferred_candidate ||
      CANDIDATE_BENCHMARKS[r.preferred_party] ||
      `${r.preferred_party} Candidate`;
    const candKey = `${candidateName}__${r.preferred_party}`;
    const candEntry = candidateMap.get(candKey) || {
      label: candidateName,
      party: r.preferred_party,
      count: 0,
    };
    candEntry.count += 1;
    candidateMap.set(candKey, candEntry);

    const areaLabel = r.area_type === "RURAL_VILLAGE" ? "Rural" : "Urban";
    const urEntry = urbanRuralMap.get(areaLabel) || {
      label: areaLabel,
      count: 0,
      partyCounts: new Map<string, number>(),
    };
    urEntry.count += 1;
    urEntry.partyCounts.set(r.preferred_party, (urEntry.partyCounts.get(r.preferred_party) || 0) + 1);
    urbanRuralMap.set(areaLabel, urEntry);

    const ageParties = ageByPartyMap.get(r.age_range) || new Map<string, number>();
    ageParties.set(r.preferred_party, (ageParties.get(r.preferred_party) || 0) + 1);
    ageByPartyMap.set(r.age_range, ageParties);

    const genParties = genderByPartyMap.get(r.gender) || new Map<string, number>();
    genParties.set(r.preferred_party, (genParties.get(r.preferred_party) || 0) + 1);
    genderByPartyMap.set(r.gender, genParties);

    for (const iss of issues) {
      issueMap.set(iss, (issueMap.get(iss) || 0) + 1);
    }
  }

  const totalSurveys = allFilteredRows.length;
  const pct = (count: number) => (totalSurveys ? Math.round((count / totalSurveys) * 1000) / 10 : 0);

  const mapToSortedChart = (m: Map<string, number>, asc = false) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count, pct: pct(count) }))
      .sort((a, b) => (asc ? a.label.localeCompare(b.label) : b.count - a.count));

  const byParty = mapToSortedChart(partyMap);
  const byDistrict = mapToSortedChart(districtMap);
  const byAge = mapToSortedChart(ageMap, true);
  const byGender = mapToSortedChart(genderMap);
  const byVerification = mapToSortedChart(verificationMap);
  const byIssue = mapToSortedChart(issueMap);

  const byConstituency = Array.from(constituencyMap.values())
    .map((c) => {
      const topPartyEntry = Array.from(c.partyCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      return {
        label: c.label,
        count: c.count,
        pct: pct(c.count),
        topParty: topPartyEntry ? topPartyEntry[0] : "N/A",
        topPartyPct: topPartyEntry ? Math.round((topPartyEntry[1] / c.count) * 100) : 0,
      };
    })
    .sort((a, b) => b.count - a.count);

  const byCandidate = Array.from(candidateMap.values())
    .map((c) => ({
      label: c.label,
      party: c.party,
      count: c.count,
      pct: pct(c.count),
    }))
    .sort((a, b) => b.count - a.count);

  const urbanVsRural = ["Urban", "Rural"].map((key) => {
    const entry = urbanRuralMap.get(key);
    const count = entry?.count ?? 0;
    const topPartyEntry = entry
      ? Array.from(entry.partyCounts.entries()).sort((a, b) => b[1] - a[1])[0]
      : undefined;
    return {
      label: key,
      count,
      pct: pct(count),
      topParty: topPartyEntry ? topPartyEntry[0] : "N/A",
    };
  });

  const toCrossTab = (sourceMap: Map<string, Map<string, number>>, orderKeys?: string[]) => {
    const keys = orderKeys
      ? orderKeys.filter((k) => sourceMap.has(k))
      : Array.from(sourceMap.keys()).sort();
    return keys.map((segment) => {
      const partyCounts = sourceMap.get(segment)!;
      const segmentTotal = Array.from(partyCounts.values()).reduce((a, b) => a + b, 0);
      const breakdown = Array.from(partyCounts.entries())
        .map(([party, count]) => ({
          party,
          count,
          pct: segmentTotal ? Math.round((count / segmentTotal) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count);
      return { segment, total: segmentTotal, breakdown };
    });
  };

  const ageByParty = toCrossTab(ageByPartyMap, ["18-25", "26-35", "36-45", "46-60", "60+"]);
  const genderByParty = toCrossTab(genderByPartyMap);

  const dailyTrend = Array.from(dailyMap.entries())
    .map(([date, val]) => ({ date, count: val.total, verifiedCount: val.verified }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Surveyor productivity (scoped by same non-search filters)
  const prodRows = await db.all<{
    id: string;
    code: string;
    name: string;
    workStatus: string;
    totalSurveys: number | string;
    verifiedSurveys: number | string | null;
    flaggedSurveys: number | string | null;
  }>(
    `SELECT
      u.id,
      u.employee_code as code,
      u.full_name as name,
      u.work_status as "workStatus",
      COUNT(s.id) as "totalSurveys",
      SUM(CASE WHEN s.verification_status = 'VERIFIED' THEN 1 ELSE 0 END) as "verifiedSurveys",
      SUM(CASE WHEN s.verification_status != 'VERIFIED' THEN 1 ELSE 0 END) as "flaggedSurveys"
    FROM users u
    LEFT JOIN surveys s ON s.surveyor_id = u.id
    LEFT JOIN survey_areas ar ON ar.id = s.survey_area_id
    WHERE u.role = 'SURVEYOR'
    ${where.length ? "AND " + where.join(" AND ") : ""}
    GROUP BY u.id, u.employee_code, u.full_name, u.work_status
    ORDER BY "totalSurveys" DESC`,
    ...args
  );

  const surveyorProductivity = prodRows.map((p) => ({
    ...p,
    totalSurveys: Number(p.totalSurveys ?? 0),
    verifiedSurveys: Number(p.verifiedSurveys ?? 0),
    flaggedSurveys: Number(p.flaggedSurveys ?? 0),
  }));

  // PII-safe recent submissions & searchable/sortable/paginated responses
  const toSafeRecord = (r: SurveyAnalyticsRow) => ({
    id: r.id,
    surveyUid: r.survey_uid,
    collectedAt: r.collected_at,
    districtName: r.district_name,
    constituencyName: `AC-${r.ac_number} ${r.constituency_name}`,
    areaName: r.area_name,
    areaType: r.area_type === "RURAL_VILLAGE" ? "Rural" : "Urban",
    ageRange: r.age_range,
    gender: r.gender,
    occupation: r.occupation,
    votingLikelihood: r.voting_likelihood,
    preferredParty: r.preferred_party,
    localIssues: JSON.parse(r.local_issues_json || "[]") as string[],
    verificationStatus: r.verification_status,
    surveyorCode: r.surveyor_code,
  });

  const recentSubmissions = allFilteredRows.slice(0, 8).map(toSafeRecord);

  const searchedRows = search
    ? allFilteredRows.filter((r) => {
        const hay = [
          r.survey_uid,
          r.district_name,
          r.constituency_name,
          r.area_name,
          r.preferred_party,
          r.occupation,
          r.age_range,
          r.gender,
          r.verification_status,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(search);
      })
    : allFilteredRows;

  const sortedRows = [...searchedRows].sort((a, b) => {
    let valA = "";
    let valB = "";
    switch (sortBy) {
      case "district":
        valA = a.district_name;
        valB = b.district_name;
        break;
      case "constituency":
        valA = a.constituency_name;
        valB = b.constituency_name;
        break;
      case "party":
        valA = a.preferred_party;
        valB = b.preferred_party;
        break;
      case "age_range":
        valA = a.age_range;
        valB = b.age_range;
        break;
      case "verification_status":
        valA = a.verification_status;
        valB = b.verification_status;
        break;
      default:
        valA = a.collected_at;
        valB = b.collected_at;
        break;
    }
    const cmp = valA.localeCompare(valB);
    return sortDir === "asc" ? cmp : -cmp;
  });

  const totalMatching = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedItems = sortedRows.slice(startIdx, startIdx + pageSize).map(toSafeRecord);

  return NextResponse.json({
    summary: {
      totalSurveys,
      todayCount,
      weekCount,
      monthCount,
      completedCount,
      incompleteCount,
      verifiedSurveys,
      flaggedSurveys,
      undecidedVoters,
      undecidedPct: totalSurveys ? Math.round((undecidedVoters / totalSurveys) * 1000) / 10 : 0,
    },
    charts: {
      byDistrict,
      byConstituency,
      byAge,
      byGender,
      byParty,
      byCandidate,
      urbanVsRural,
      ageByParty,
      genderByParty,
      byVerification,
      byIssue,
      dailyTrend,
    },
    recentSubmissions,
    paginatedResponses: {
      items: paginatedItems,
      total: totalMatching,
      page: safePage,
      pageSize,
      totalPages,
    },
    surveyorProductivity,
  });
}
