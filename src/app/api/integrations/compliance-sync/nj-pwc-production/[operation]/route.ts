import { requireRpaKey, jsonError } from "@/lib/server-compliance-sync";
import { POST as searchRequests } from "../../search-requests/route";
import { POST as dailySync } from "../../nj-pwc-daily/route";
import { POST as workerHealth } from "../../worker-health/route";

const productionDatabase = "https://llqbdswpqqalacvaztoy.supabase.co";
type Context = { params: Promise<{ operation: string }> };

function productionGuard(): Response | null {
  if (process.env.VERCEL_ENV !== "production" || process.env.NEXT_PUBLIC_SUPABASE_URL !== productionDatabase) {
    return Response.json({ error: "NJ PWC production environment is not configured." }, { status: 503 });
  }
  return null;
}

export async function GET(request: Request, { params }: Context) {
  const rejected = productionGuard();
  if (rejected) return rejected;
  if ((await params).operation !== "identity") return new Response(null, { status: 404 });
  try {
    const auth = await requireRpaKey(request);
    if (auth instanceof Response) return auth;
    return Response.json({ service: "nj-pwc-production", version: 1 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const rejected = productionGuard();
  if (rejected) return rejected;
  switch ((await params).operation) {
    case "search-requests": return searchRequests(request);
    case "nj-pwc-daily": return dailySync(request);
    case "worker-health": return workerHealth(request);
    default: return new Response(null, { status: 404 });
  }
}
