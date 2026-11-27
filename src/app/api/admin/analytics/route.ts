import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const districtId = url.searchParams.get("districtId");
  const constituencyId = url.searchParams.get("constituencyId");
  const verificationStatus = url.searchParams.get("verificationStatus");
  const campaignId = url.searchParams.get("campaignId");

  const where: string[] = [];
  const args: string[] = [];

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

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const db = getDb();

  const totalRow = db
    .prepare(`SELECT COUNT(*) as total FROM surveys s ${whereSql}`)
    .get(...args) as { total: number };

  const verifiedRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM surveys s ${whereSql ? whereSql + " AND" : "WHERE"} s.verification_status = 'VERIFIED'`
    )
    .get(...args) as { cnt: number };

  const flaggedRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM surveys s ${whereSql ? whereSql + " AND" : "WHERE"} s.verification_status != 'VERIFIED'`
    )
    .get(...args) as { cnt: number };

  const undecidedRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM surveys s ${whereSql ? whereSql + " AND" : "WHERE"} (s.preferred_party = 'Undecided' OR s.voting_likelihood = 'Undecided')`
    )
    .get(...args) as { cnt: number };

  const byDistrict = db
    .prepare(
      `SELECT d.name_en as label, COUNT(*) as count
       FROM surveys s JOIN districts d ON d.id = s.district_id
       ${whereSql}
       GROUP BY d.id, d.name_en ORDER BY count DESC`
    )
    .all(...args);

  const byConstituency = db
    .prepare(
      `SELECT ac.name_en as label, COUNT(*) as count
       FROM surveys s JOIN constituencies ac ON ac.id = s.constituency_id
       ${whereSql}
       GROUP BY ac.id, ac.name_en ORDER BY count DESC`
    )
    .all(...args);

  const byAge = db
    .prepare(
      `SELECT s.age_range as label, COUNT(*) as count
       FROM surveys s ${whereSql}
       GROUP BY s.age_range ORDER BY s.age_range ASC`
    )
    .all(...args);

  const byGender = db
    .prepare(
      `SELECT s.gender as label, COUNT(*) as count
       FROM surveys s ${whereSql}
       GROUP BY s.gender ORDER BY count DESC`
    )
    .all(...args);

  const byParty = db
    .prepare(
      `SELECT s.preferred_party as label, COUNT(*) as count
       FROM surveys s ${whereSql}
       GROUP BY s.preferred_party ORDER BY count DESC`
    )
    .all(...args);

  const byVerification = db
    .prepare(
      `SELECT s.verification_status as label, COUNT(*) as count
       FROM surveys s ${whereSql}
       GROUP BY s.verification_status ORDER BY count DESC`
    )
    .all(...args);

  const surveyorProductivity = db
    .prepare(
      `SELECT
        u.id,
        u.employee_code as code,
        u.full_name as name,
        u.work_status as workStatus,
        COUNT(s.id) as totalSurveys,
        SUM(CASE WHEN s.verification_status = 'VERIFIED' THEN 1 ELSE 0 END) as verifiedSurveys,
        SUM(CASE WHEN s.verification_status != 'VERIFIED' THEN 1 ELSE 0 END) as flaggedSurveys
      FROM users u
      LEFT JOIN surveys s ON s.surveyor_id = u.id ${where.length ? "AND " + where.join(" AND ") : ""}
      WHERE u.role = 'SURVEYOR'
      GROUP BY u.id
      ORDER BY totalSurveys DESC`
    )
    .all(...args);

  const issueRows = db
    .prepare(`SELECT s.local_issues_json FROM surveys s ${whereSql}`)
    .all(...args) as Array<{ local_issues_json: string }>;
  const issueMap = new Map<string, number>();
  for (const r of issueRows) {
    const arr = JSON.parse(r.local_issues_json || "[]") as string[];
    for (const iss of arr) {
      issueMap.set(iss, (issueMap.get(iss) || 0) + 1);
    }
  }
  const byIssue = Array.from(issueMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  return NextResponse.json({
    summary: {
      totalSurveys: totalRow.total,
      verifiedSurveys: verifiedRow.cnt,
      flaggedSurveys: flaggedRow.cnt,
      undecidedVoters: undecidedRow.cnt,
      undecidedPct: totalRow.total
        ? Math.round((undecidedRow.cnt / totalRow.total) * 100)
        : 0,
    },
    charts: {
      byDistrict,
      byConstituency,
      byAge,
      byGender,
      byParty,
      byVerification,
      byIssue,
    },
    surveyorProductivity,
  });
}
