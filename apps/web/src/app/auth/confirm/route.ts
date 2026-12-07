import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase";

export async function GET(request: NextRequest) {
  const token_hash = request.nextUrl.searchParams.get("token_hash");
  if (token_hash && request.nextUrl.searchParams.get("type") === "email") {
    const supabase = await supabaseServer();
    const result = await supabase?.auth.verifyOtp({ token_hash, type: "email" });
    if (result?.data.session && !result.error) {
      return NextResponse.redirect(new URL("/dashboard", request.url), { headers: { "Cache-Control": "no-store" } });
    }
  }
  return NextResponse.redirect(new URL("/account?confirmation=failed", request.url), {
    headers: { "Cache-Control": "no-store" },
  });
}
