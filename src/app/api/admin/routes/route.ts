import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { haversineDistanceMeters } from "@/lib/geo";

export async function GET(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const isAdmin = auth.session.role === "ADMIN";
  const url = new URL(req.url);
  const surveyorId = url.searchParams.get("surveyorId");
  const assignmentId = url.searchParams.get("assignmentId");
  const date = url.searchParams.get("date");
  const status = url.searchParams.get("status");

  const where: string[] = [];
  const args: string[] = [];

  if (surveyorId) {
    where.push("rp.surveyor_id = ?");
    args.push(surveyorId);
  }
  if (assignmentId) {
    where.push("rp.assignment_id = ?");
    args.push(assignmentId);
  }
  if (date) {
    where.push("substr(rp.recorded_at, 1, 10) = ?");
    args.push(date);
  }
  if (status) {
    if (["ACTIVE", "PAUSED", "OFF_DUTY"].includes(status)) {
      where.push("u.work_status = ?");
      args.push(status);
    } else {
      where.push("sa.status = ?");
      args.push(status);
    }
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT
        rp.*,
        u.full_name as surveyor_name,
        u.employee_code as surveyor_code,
        u.work_status as work_status,
        sa.status as task_status,
        ar.name_en as area_name,
        ar.code as area_code,
        ar.boundary_geojson as area_boundary
      FROM route_points rp
      JOIN users u ON u.id = rp.surveyor_id
      LEFT JOIN surveyor_assignments sa ON sa.id = rp.assignment_id
      LEFT JOIN survey_areas ar ON ar.id = COALESCE(rp.survey_area_id, sa.survey_area_id)
      ${whereSql}
      ORDER BY rp.recorded_at ASC
      LIMIT 3000`
    )
    .all(...args) as Array<Record<string, unknown>>;

  type RouteGroup = {
    routeId: string;
    surveyorId: string;
    surveyorName: string;
    surveyorCode: string;
    workStatus: string;
    assignmentId: string | null;
    taskStatus: string;
    areaName: string;
    areaCode: string;
    areaBoundary: unknown | null;
    date: string;
    points: Array<{
      id: string;
      latitude: number;
      longitude: number;
      accuracyMeters: number | null;
      speedMps: number | null;
      insideAssignedZone: boolean;
      recordedAt: string;
    }>;
  };

  const groups = new Map<string, RouteGroup>();

  for (const r of rows) {
    const recDate = String(r.recorded_at).slice(0, 10);
    const key = `${String(r.surveyor_id)}::${String(r.assignment_id || "ADHOC")}::${recDate}`;
    if (!groups.has(key)) {
      groups.set(key, {
        routeId: key,
        surveyorId: String(r.surveyor_id),
        surveyorName: String(r.surveyor_name),
        surveyorCode: String(r.surveyor_code),
        workStatus: String(r.work_status),
        assignmentId: r.assignment_id ? String(r.assignment_id) : null,
        taskStatus: String(r.task_status || r.work_status),
        areaName: String(r.area_name || "Fieldwork Zone"),
        areaCode: String(r.area_code || "N/A"),
        areaBoundary: r.area_boundary ? JSON.parse(String(r.area_boundary)) : null,
        date: recDate,
        points: [],
      });
    }

    const rawLat = Number(r.latitude);
    const rawLng = Number(r.longitude);

    groups.get(key)!.points.push({
      id: String(r.id),
      latitude: isAdmin ? rawLat : Number(rawLat.toFixed(2)),
      longitude: isAdmin ? rawLng : Number(rawLng.toFixed(2)),
      accuracyMeters: r.accuracy_meters !== null ? Number(r.accuracy_meters) : null,
      speedMps: r.speed_mps !== null ? Number(r.speed_mps) : null,
      insideAssignedZone: r.inside_assigned_zone === 1,
      recordedAt: String(r.recorded_at),
    });
  }

  const routes = Array.from(groups.values())
    .map((g) => {
      let totalDist = 0;
      for (let i = 1; i < g.points.length; i++) {
        totalDist += haversineDistanceMeters(
          { lat: g.points[i - 1].latitude, lng: g.points[i - 1].longitude },
          { lat: g.points[i].latitude, lng: g.points[i].longitude }
        );
      }
      const first = g.points[0];
      const last = g.points[g.points.length - 1];
      const durationSec = Math.max(
        0,
        Math.round(
          (new Date(last.recordedAt).getTime() - new Date(first.recordedAt).getTime()) /
            1000
        )
      );

      return {
        ...g,
        startTime: first.recordedAt,
        endTime: last.recordedAt,
        durationSeconds: durationSec,
        totalDistanceMeters: Math.round(totalDist),
        pointCount: g.points.length,
        lastLocation: {
          latitude: last.latitude,
          longitude: last.longitude,
          recordedAt: last.recordedAt,
        },
      };
    })
    .sort((a, b) => new Date(b.endTime).getTime() - new Date(a.endTime).getTime());

  return NextResponse.json({ routes });
}
