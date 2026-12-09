import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase";

const uuid = "[0-9a-fA-F-]{36}";
const allowed = {
  GET: new RegExp(`^(job-analyses/${uuid}|coursework/${uuid}|challenges/${uuid}/(status|brief)|experience-cursor|matches|peer/overview|peer/discovery/status|attempts/${uuid}/(draft|experience|report|review-coaching))$`),
  POST: new RegExp(`^(peer/discovery/(preferences|browse|preview|send|decision|report)|peer/(profile|project|invite|join|revoke|queue|cancel|connection|exchange|message|useful|abuse-report|task|confirm|submission|pitch|growth-report|share-report|report-links|revoke-report|interview-history|interview|transcribe|asset-list|asset-link|asset-delete|asset-visibility|upload/(project|task)/${uuid})|job-analyses|coursework/(text|upload)|matches|challenges|challenges/${uuid}/attempts|experience-cursor|attempts/${uuid}/(reasoning|assessment|review(/submit)?|(deliverable|handover)/(save|submit)))$`),
};

function error(status: number, message: string) {
  return NextResponse.json({ error: { message } }, { status, headers: { "Cache-Control": "no-store" } });
}

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const path = (await context.params).path.join("/");
  const method = request.method as keyof typeof allowed;
  if (!allowed[method].test(path)) return error(404, "The workflow route does not exist.");
  if (method === "POST" && request.headers.get("origin") !== request.nextUrl.origin) {
    return error(403, "This submission must come from the SHIFT workspace.");
  }
  const supabase = await supabaseServer();
  const session = await supabase?.auth.getSession();
  // FastAPI verifies the bearer token against Supabase before any data access.
  const token = session?.data.session?.access_token;
  if (!token) return error(401, "Sign in to continue.");
  const url = new URL(`/api/v1/${path}`, env.api);
  if (path.startsWith("peer/upload/")) {
    for (const key of ["name", "shared", "consent"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value !== null) url.searchParams.set(key, value);
    }
  }
  if (path === "coursework/upload") url.searchParams.set("title", request.nextUrl.searchParams.get("title") ?? "");
  if (path === "challenges" && request.nextUrl.searchParams.get("retry") === "true") {
    url.searchParams.set("retry", "true");
  }
  if (path === "matches") {
    if (method === "GET") {
      for (const key of ["job_id", "coursework_id"]) {
        url.searchParams.set(key, request.nextUrl.searchParams.get(key) ?? "");
      }
    } else if (request.nextUrl.searchParams.get("refresh") === "true") {
      url.searchParams.set("refresh", "true");
    }
  }
  const options: RequestInit & { duplex?: "half" } = {
    method, redirect: "error", cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": request.headers.get("content-type") ?? "application/json",
    },
    signal: request.signal,
  };
  if (method === "POST" && request.body) {
    options.body = request.body;
    options.duplex = "half";
  }
  try {
    const upstream = await fetch(url, options);
    const headers = new Headers({ "Content-Type": upstream.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" });
    const requestId = upstream.headers.get("X-Request-ID");
    if (requestId) headers.set("X-Request-ID", requestId);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return error(502, "Could not reach the workflow API. Try again.");
  }
}

export const GET = forward;
export const POST = forward;
