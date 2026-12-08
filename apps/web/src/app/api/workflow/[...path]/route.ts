import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase";

const uuid = "[0-9a-fA-F-]{36}";
const allowed = {
  GET: new RegExp(`^(job-analyses/${uuid}|coursework/${uuid}|challenges/${uuid}/(status|brief)|experience-cursor|attempts/${uuid}/(draft|experience|report))$`),
  POST: new RegExp(`^(job-analyses|coursework/(text|upload)|matches|challenges|challenges/${uuid}/attempts|experience-cursor|attempts/${uuid}/(reasoning|assessment|review(/submit)?|(deliverable|handover)/(save|submit)))$`),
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
  if (path === "coursework/upload") url.searchParams.set("title", request.nextUrl.searchParams.get("title") ?? "");
  if (path === "challenges" && request.nextUrl.searchParams.get("retry") === "true") {
    url.searchParams.set("retry", "true");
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
    const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
    const requestId = upstream.headers.get("X-Request-ID");
    if (requestId) headers.set("X-Request-ID", requestId);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return error(502, "Could not reach the workflow API. Try again.");
  }
}

export const GET = forward;
export const POST = forward;
