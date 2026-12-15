import { timingSafeEqual } from "node:crypto";
import { AdminApiError, createAdminClient, jsonError } from "@/lib/server-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const secret = process.env.FOLLOWUP_EXPIRATION_SECRET;
    if (!secret || secret.length < 32) throw new AdminApiError("Follow-Up expiration trigger authentication is not configured.", 503);
    const expected = Buffer.from(`Bearer ${secret}`);
    const actual = Buffer.from(request.headers.get("authorization") ?? "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new AdminApiError("Unauthorized expiration trigger.", 401);
    if (process.env.FOLLOWUP_EXPIRATION_ENABLED !== "true") {
      return Response.json({ enabled: false, generated: 0 }, { headers: { "Cache-Control": "no-store" } });
    }
    const { data, error } = await createAdminClient().rpc("generate_expiration_followups");
    if (error || typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
      throw new AdminApiError("Unable to generate expiration Follow-Ups.", 503);
    }
    return Response.json({ enabled: true, generated: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}