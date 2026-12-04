import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { writeAuditLog } from "@/lib/db";
import { insertVerifiedSurvey, SurveyCreateSchema } from "@/lib/survey-service";

const SyncBatchSchema = z.object({
  surveys: z.array(SurveyCreateSchema).min(1).max(100),
});

export async function POST(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = SyncBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sync batch", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const results = [];
  for (const item of parsed.data.surveys) {
    try {
      const res = await insertVerifiedSurvey({
        input: item,
        surveyorId: auth.session.userId,
      });
      results.push({ ok: true, ...res });
    } catch (err) {
      results.push({
        ok: false,
        surveyUid: item.surveyUid,
        error: err instanceof Error ? err.message : "Sync error",
      });
    }
  }

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "OFFLINE_BATCH_SYNCED",
    targetType: "survey_batch",
    targetId: String(results.length),
    details: {
      total: results.length,
      created: results.filter((r) => "status" in r && r.status === "created").length,
      duplicates: results.filter((r) => "status" in r && r.status === "duplicate").length,
    },
    ipAddress: ip,
  });

  return NextResponse.json({ results });
}
