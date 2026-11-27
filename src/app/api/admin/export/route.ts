import { NextResponse } from "next/server";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = (await req.json().catch(() => ({}))) as {
    format?: string;
    districtId?: string;
    constituencyId?: string;
    verificationStatus?: string;
    recordCount?: number;
  };

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "DATA_EXPORTED",
    targetType: "survey_export",
    targetId: body.format || "CSV",
    details: {
      format: body.format || "CSV",
      districtId: body.districtId || "ALL",
      constituencyId: body.constituencyId || "ALL",
      verificationStatus: body.verificationStatus || "ALL",
      recordCount: body.recordCount ?? 0,
    },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const url = new URL(req.url);
  const districtId = url.searchParams.get("districtId");
  const constituencyId = url.searchParams.get("constituencyId");
  const verificationStatus = url.searchParams.get("verificationStatus");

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
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
        s.survey_uid, s.collected_at, d.name_en as district, ac.name_en as constituency,
        ar.name_en as area, s.village_or_ward, s.age_range, s.gender, s.occupation,
        s.voting_likelihood, s.preferred_party, s.previous_party, s.local_issues_json,
        s.verification_status, s.distance_to_zone_meters, u.employee_code as surveyor_code
      FROM surveys s
      JOIN districts d ON d.id = s.district_id
      JOIN constituencies ac ON ac.id = s.constituency_id
      JOIN survey_areas ar ON ar.id = s.survey_area_id
      JOIN users u ON u.id = s.surveyor_id
      ${whereSql}
      ORDER BY s.collected_at DESC`
    )
    .all(...args) as Array<Record<string, unknown>>;

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "DATA_EXPORTED",
    targetType: "survey_export",
    targetId: "CSV",
    details: { format: "CSV", recordCount: rows.length },
    ipAddress: ip,
  });

  const headers = [
    "Survey ID",
    "Collected At",
    "District",
    "Constituency",
    "Assigned Area",
    "Village/Ward",
    "Age Range",
    "Gender",
    "Occupation",
    "Voting Likelihood",
    "Preferred Party (Demo)",
    "Previous Party",
    "Local Issues",
    "Verification Status",
    "Distance Outside Zone (m)",
    "Surveyor Code",
  ];

  const escapeCsv = (val: unknown) => {
    const s = String(val ?? "").replace(/"/g, '""');
    return `"${s}"`;
  };

  const csvLines = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) =>
      [
        r.survey_uid,
        r.collected_at,
        r.district,
        r.constituency,
        r.area,
        r.village_or_ward,
        r.age_range,
        r.gender,
        r.occupation,
        r.voting_likelihood,
        r.preferred_party,
        r.previous_party || "",
        JSON.parse(String(r.local_issues_json || "[]")).join("; "),
        r.verification_status,
        r.distance_to_zone_meters ?? 0,
        r.surveyor_code,
      ]
        .map(escapeCsv)
        .join(",")
    ),
  ];

  const bom = "\uFEFF";
  return new NextResponse(bom + csvLines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="punjab-survey-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
