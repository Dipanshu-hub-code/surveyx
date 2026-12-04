import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET() {
  try {
    const db = await getDb();
    const districts = Number(
      (await db.get<{ c: number | string }>("SELECT COUNT(*) as c FROM districts"))?.c ?? 0
    );
    const constituencies = Number(
      (await db.get<{ c: number | string }>("SELECT COUNT(*) as c FROM constituencies"))?.c ?? 0
    );
    const activeCampaigns = Number(
      (
        await db.get<{ c: number | string }>(
          "SELECT COUNT(*) as c FROM campaigns WHERE status = 'ACTIVE'"
        )
      )?.c ?? 0
    );
    const totalSurveys = Number(
      (await db.get<{ c: number | string }>("SELECT COUNT(*) as c FROM surveys"))?.c ?? 0
    );

    return NextResponse.json({
      status: "ok",
      database: db.mode === "postgres" ? "postgresql (connected)" : "sqlite (connected)",
      environment: process.env.NODE_ENV || "development",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
      stats: {
        districts,
        constituencies,
        activeCampaigns,
        totalSurveys,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        database: "disconnected",
        error: err instanceof Error ? err.message : "Health check failed",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
