import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { AxiosError } from "axios";
import { describe, expect, it, vi } from "vitest";

import { createApiClient, onLoggedOut } from "./api-client";
import { ApiError } from "./api-error";
import { authTokens } from "./auth-tokens";

type Handler = (config: InternalAxiosRequestConfig) => { status: number; data?: unknown } | "network";

/** Axios adapter that answers from a function and records every request. */
function fakeAdapter(handler: Handler) {
  const calls: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config);
    const answer = handler(config);
    if (answer === "network") throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const response = {
      data: answer.data ?? {},
      status: answer.status,
      statusText: "",
      headers: {},
      config,
    } as AxiosResponse;
    if (answer.status >= 400) {
      throw new AxiosError(`HTTP ${answer.status}`, "ERR_BAD_RESPONSE", config, undefined, response);
    }
    return response;
  };
  return { adapter, calls };
}

function clientWith(handler: Handler) {
  const client = createApiClient("/api");
  const fake = fakeAdapter(handler);
  client.defaults.adapter = fake.adapter;
  return { client, calls: fake.calls };
}

describe("api client", () => {
  it("uses the configured base URL and sends the access token", async () => {
    authTokens.set("access-1", "refresh-1");
    const { client, calls } = clientWith(() => ({ status: 200, data: { ok: true } }));
    const { data } = await client.get("/stats/");
    expect(data).toEqual({ ok: true });
    expect(calls[0].baseURL).toBe("/api");
    expect(calls[0].headers.get("Authorization")).toBe("Bearer access-1");
  });

  it("refreshes an expired token once and repeats the request", async () => {
    authTokens.set("old", "refresh-1");
    const { client, calls } = clientWith((config) => {
      if (config.url === "/auth/token/refresh/")
        return { status: 200, data: { access: "new", refresh: "refresh-2" } };
      return config.headers.get("Authorization") === "Bearer new"
        ? { status: 200, data: "ok" }
        : { status: 401 };
    });
    const { data } = await client.get("/uploads/");
    expect(data).toBe("ok");
    expect(calls.map((c) => c.url)).toEqual(["/uploads/", "/auth/token/refresh/", "/uploads/"]);
    expect(authTokens.access()).toBe("new");
    expect(authTokens.refresh()).toBe("refresh-2");
  });

  it("logs out when the refresh token is rejected", async () => {
    authTokens.set("old", "bad-refresh");
    const listener = vi.fn();
    const stop = onLoggedOut(listener);
    const { client } = clientWith(() => ({
      status: 401,
      data: { code: "token_not_valid", detail: "expired" },
    }));
    await expect(client.get("/uploads/")).rejects.toMatchObject({ status: 401, code: "token_not_valid" });
    expect(listener).toHaveBeenCalledOnce();
    expect(authTokens.access()).toBeNull();
    stop();
  });

  it("shares one token renewal between simultaneous unauthorized requests", async () => {
    authTokens.set("old", "refresh");
    const { client, calls } = clientWith((config) => {
      if (config.url === "/auth/token/refresh/") return { status: 200, data: { access: "new" } };
      return config.headers.get("Authorization") === "Bearer new" ? { status: 200 } : { status: 401 };
    });
    await Promise.all([client.get("/uploads/"), client.get("/stats/")]);
    expect(calls.filter(({ url }) => url === "/auth/token/refresh/")).toHaveLength(1);
    for (const url of ["/uploads/", "/stats/"]) {
      expect(
        calls.filter((call) => call.url === url).map((call) => call.headers.get("Authorization")),
      ).toEqual(["Bearer old", "Bearer new"]);
    }
  });

  it("turns backend errors into ApiError with the stable code", async () => {
    const { client } = clientWith(() => ({
      status: 429,
      data: { code: "upload_slots_full", detail: "full", max_concurrent_uploads: 3 },
    }));
    const error = await client.post("/uploads/", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "upload_slots_full",
      data: { max_concurrent_uploads: 3 },
    });
  });

  it("reports a network failure as status 0 (retryable)", async () => {
    const { client } = clientWith(() => "network");
    const error = (await client.get("/stats/").catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(0);
    expect(error.isRetryable).toBe(true);
  });

  it("does not send the token when skipAuth is set", async () => {
    authTokens.set("access-1");
    const { client, calls } = clientWith(() => ({ status: 200 }));
    await client.post("/auth/token/", {}, { skipAuth: true });
    expect(calls[0].headers.get("Authorization")).toBeUndefined();
  });
});
