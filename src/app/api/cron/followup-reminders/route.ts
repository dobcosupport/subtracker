import { timingSafeEqual } from "node:crypto";
import { AdminApiError, createAdminClient, jsonError } from "@/lib/server-admin";
import { processFollowupReminders } from "@/lib/server-followup-reminder-delivery";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const secret = process.env.FOLLOWUP_REMINDER_SECRET;
    if (!secret || secret.length < 32) throw new AdminApiError("Follow-Up reminder trigger authentication is not configured.", 503);
    const expected = Buffer.from(`Bearer ${secret}`);
    const actual = Buffer.from(request.headers.get("authorization") ?? "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new AdminApiError("Unauthorized reminder trigger.", 401);
    const result = await processFollowupReminders(createAdminClient());
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}