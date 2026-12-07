import { z } from "zod";

const origin = z.url().refine((value) => {
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && value.replace(/\/$/, "") === url.origin;
});

const schema = z.object({
  api: origin.default("http://localhost:8000"),
  supabaseUrl: origin.optional(),
  supabaseKey: z.string().refine((key) => key.startsWith("sb_publishable_") || key.startsWith("eyJ")).optional(),
}).refine((value) => Boolean(value.supabaseUrl) === Boolean(value.supabaseKey));

const rawKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined;

// Legacy JWT keys must identify the anon role before they enter the client config.
const parsed = schema.safeParse({
  api: process.env.NEXT_PUBLIC_API_BASE_URL || undefined,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
  supabaseKey: rawKey,
});
if (!parsed.success) throw new Error("Check the public SHIFT environment configuration.");
if (rawKey?.startsWith("eyJ")) {
  const payload = rawKey.split(".")[1];
  const role = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).role;
  if (role !== "anon") throw new Error("Use only a Supabase publishable or legacy anon key.");
}

export const env = parsed.data;
