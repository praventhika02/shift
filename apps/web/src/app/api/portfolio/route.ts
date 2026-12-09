import { env } from "@/lib/env";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return Response.json({}, { status: 403, headers });
    }
    const { token } = await request.json();
    if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) {
      return Response.json({}, { status: 400, headers });
    }
    const upstream = await fetch(new URL("/api/v1/peer/shared-report", env.api), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    return Response.json(upstream.ok ? await upstream.json() : {}, {
      status: upstream.status,
      headers,
    });
  } catch {
    return Response.json({}, { status: 503, headers });
  }
}
