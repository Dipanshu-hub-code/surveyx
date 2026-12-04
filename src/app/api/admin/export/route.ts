import { NextResponse } from "next/server";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

export async function POST(req: Request) {
  const auth = await requireRole(["ADMIN"]);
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
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const url = new URL(req.url);
  const districtId = url.searchParams.get("districtId")?.trim() || "";
  const constituencyId = url.searchParams.get("constituencyId")?.trim() || "";
  const verificationStatus = url.searchParams.get("verificationStatus")?.trim() || "";
  const dateFrom = url.searchParams.get("dateFrom")?.trim() || "";
  const dateTo = url.searchParams.get("dateTo")?.trim() || "";
  const ageRange = url.searchParams.get("ageRange")?.trim() || "";
  const gender = url.searchParams.get("gender")?.trim() || "";
  const areaType = url.searchParams.get("areaType")?.trim() || "";
  const source = url.searchParams.get("source")?.trim() || "";
  const search = url.searchParams.get("search")?.trim().toLowerCase() || "";
  const exportType = url.searchParams.get("type")?.trim() || "records";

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
  const rowsRaw = await db.all<Record<string, unknown>>(
    `SELECT
      s.survey_uid, s.collected_at, d.name_en as district, ac.name_en as constituency,
      ac.ac_number, ar.name_en as area, ar.area_type, s.age_range, s.gender, s.occupation,
      s.voting_likelihood, s.preferred_party, s.previous_party, s.local_issues_json,
      s.verification_status, u.employee_code as surveyor_code
    FROM surveys s
    JOIN districts d ON d.id = s.district_id
    JOIN constituencies ac ON ac.id = s.constituency_id
    JOIN survey_areas ar ON ar.id = s.survey_area_id
    JOIN users u ON u.id = s.surveyor_id
    ${whereSql}
    ORDER BY s.collected_at DESC`,
    ...args
  );

  const rows = search
    ? rowsRaw.filter((r) =>
        [
          r.survey_uid,
          r.district,
          r.constituency,
          r.area,
          r.preferred_party,
          r.occupation,
          r.age_range,
          r.gender,
          r.verification_status,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search)
      )
    : rowsRaw;

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "DATA_EXPORTED",
    targetType: "survey_export",
    targetId: exportType === "summary" ? "SUMMARY_CSV" : "CSV",
    details: { format: exportType === "summary" ? "SUMMARY_CSV" : "CSV", recordCount: rows.length },
    ipAddress: ip,
  });

  const escapeCsv = (val: unknown) => {
    const s = String(val ?? "").replace(/"/g, '""');
    return `"${s}"`;
  };

  if (exportType === "summary") {
    const total = rows.length;
    const partyCounts = new Map<string, number>();
    const districtCounts = new Map<string, number>();
    const issueCounts = new Map<string, number>();
    let urban = 0;
    let rural = 0;

    for (const r of rows) {
      const p = String(r.preferred_party || "Undecided");
      partyCounts.set(p, (partyCounts.get(p) || 0) + 1);
      const d = String(r.district || "Unknown");
      districtCounts.set(d, (districtCounts.get(d) || 0) + 1);
      if (r.area_type === "RURAL_VILLAGE") rural += 1;
      else urban += 1;
      const issues = JSON.parse(String(r.local_issues_json || "[]")) as string[];
      for (const iss of issues) {
        issueCounts.set(iss, (issueCounts.get(iss) || 0) + 1);
      }
    }

    const lines: string[] = [
      ["Section", "Category", "Responses", "Share (%)"].map(escapeCsv).join(","),
      ["Overview", "Total Filtered Responses", total, "100%"].map(escapeCsv).join(","),
      [
        "Urban vs Rural",
        "Urban",
        urban,
        total ? `${Math.round((urban / total) * 1000) / 10}%` : "0%",
      ]
        .map(escapeCsv)
        .join(","),
      [
        "Urban vs Rural",
        "Rural",
        rural,
        total ? `${Math.round((rural / total) * 1000) / 10}%` : "0%",
      ]
        .map(escapeCsv)
        .join(","),
      ...Array.from(partyCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) =>
          ["Party Support", k, v, total ? `${Math.round((v / total) * 1000) / 10}%` : "0%"]
            .map(escapeCsv)
            .join(",")
        ),
      ...Array.from(districtCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) =>
          ["District Distribution", k, v, total ? `${Math.round((v / total) * 1000) / 10}%` : "0%"]
            .map(escapeCsv)
            .join(",")
        ),
      ...Array.from(issueCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) =>
          ["Key Issues", k, v, total ? `${Math.round((v / total) * 1000) / 10}%` : "0%"]
            .map(escapeCsv)
            .join(",")
        ),
    ];

    return new NextResponse("\uFEFF" + lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="punjab-analytics-summary-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  // PII-safe filtered records export (no personal names, no raw GPS coordinates, no private feedback)
  const headers = [
    "Survey ID",
    "Collected At",
    "District",
    "Constituency",
    "Assigned Area",
    "Area Type",
    "Age Range",
    "Gender",
    "Occupation",
    "Voting Likelihood",
    "Preferred Party",
    "Previous Party",
    "Local Issues",
    "Verification Status",
    "Surveyor Code",
  ];

  const csvLines = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) =>
      [
        r.survey_uid,
        r.collected_at,
        r.district,
        `AC-${r.ac_number} ${r.constituency}`,
        r.area,
        r.area_type === "RURAL_VILLAGE" ? "Rural" : "Urban",
        r.age_range,
        r.gender,
        r.occupation,
        r.voting_likelihood,
        r.preferred_party,
        r.previous_party || "",
        JSON.parse(String(r.local_issues_json || "[]")).join("; "),
        r.verification_status,
        r.surveyor_code,
      ]
        .map(escapeCsv)
        .join(",")
    ),
  ];

  return new NextResponse("\uFEFF" + csvLines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="punjab-survey-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
