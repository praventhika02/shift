import { z } from "zod";
import { env } from "./env";

const health = z.object({ status: z.literal("ok"), service: z.literal("shift-api") });
const apiError = z.object({ error: z.object({ request_id: z.string() }) });

export class ApiError extends Error {
  constructor(message: string, readonly requestId?: string) {
    super(message);
    this.name = "ApiError";
  }
}

export async function getHealth(signal?: AbortSignal) {
  let response: Response;
  const timeout = AbortSignal.timeout(6000);
  try {
    response = await fetch(new URL("/api/v1/health", env.api), {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Could not reach the SHIFT API.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = apiError.safeParse(body);
    throw new ApiError("The SHIFT API returned an error.", error.data?.error.request_id);
  }
  const result = health.safeParse(body);
  if (!result.success) throw new ApiError("The SHIFT API returned an unexpected response.");
  return result.data;
}
