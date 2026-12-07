import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, getHealth } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("getHealth", () => {
  it("fetches and validates process health", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: "ok", service: "shift-api" }));
    vi.stubGlobal("fetch", fetch);
    await expect(getHealth()).resolves.toEqual({ status: "ok", service: "shift-api" });
    expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/health");
  });

  it("uses the structured request identifier without disclosing provider details", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
      { error: { request_id: "fixture-id", message: "private error" } }, { status: 503 },
    )));
    await expect(getHealth()).rejects.toMatchObject({
      name: "ApiError", requestId: "fixture-id", message: "The SHIFT API returned an error.",
    });
  });

  it("rejects a successful HTTP response with an invalid contract", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: "ok" })));
    await expect(getHealth()).rejects.toThrow(ApiError);
  });

  it("handles a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(getHealth()).rejects.toThrow("Could not reach the SHIFT API.");
  });
});
