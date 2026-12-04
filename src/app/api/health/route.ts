import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET() {
  try {
    const db = getDb();
    const districts = (db.prepare("SELECT COUNT(*) as c FROM districts").get() as { c: number }).c;
    const constituencies = (
      db.prepare("SELECT COUNT(*) as c FROM constituencies").get() as { c: number }
    ).c;
    const activeCampaigns = (
      db
        .prepare("SELECT COUNT(*) as c FROM campaigns WHERE status = 'ACTIVE'")
        .get() as { c: number }
    ).c;
    const totalSurveys = (db.prepare("SELECT COUNT(*) as c FROM surveys").get() as { c: number }).c;

    return NextResponse.json({
      status: "ok",
      database: "connected",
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
