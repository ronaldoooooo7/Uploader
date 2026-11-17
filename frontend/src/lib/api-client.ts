// The single pre-configured HTTP client for the backend (bulletproof-react API layer).
// Base URL comes from config (VITE_API_URL) - no endpoint host is hard-coded anywhere.
import Axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";

import { env } from "@/config/env";

import { toApiError } from "./api-error";
import { authTokens } from "./auth-tokens";

declare module "axios" {
  interface AxiosRequestConfig {
    /** Do not send the access token and do not try a refresh (login / refresh calls). */
    skipAuth?: boolean;
    /** Internal: the request was already retried after a token refresh. */
    _retried?: boolean;
  }
}

const loggedOutListeners = new Set<() => void>();

/** Called when the session cannot be renewed; the app sends the user to the login page. */
export function onLoggedOut(listener: () => void): () => void {
  loggedOutListeners.add(listener);
  return () => {
    loggedOutListeners.delete(listener);
  };
}

export function createApiClient(baseURL: string = env.API_URL): AxiosInstance {
  const client = Axios.create({ baseURL, headers: { Accept: "application/json" } });
  let refreshing: Promise<boolean> | null = null;

  const refreshAccessToken = (): Promise<boolean> => {
    const refresh = authTokens.refresh();
    if (!refresh) return Promise.resolve(false);
    refreshing ??= client
      .post<{ access: string; refresh?: string }>("/auth/token/refresh/", { refresh }, { skipAuth: true })
      .then(({ data }) => {
        if (authTokens.refresh() !== refresh) return false;
        authTokens.set(data.access, data.refresh);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

  client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const token = authTokens.access();
    if (token && !config.skipAuth) config.headers.set("Authorization", `Bearer ${token}`);
    return config;
  });

  client.interceptors.response.use(undefined, async (error: AxiosError) => {
    const config = error.config;
    if (error.response?.status === 401 && config && !config.skipAuth) {
      if (!config._retried && (await refreshAccessToken())) {
        return client.request({ ...config, _retried: true });
      }
      authTokens.clear();
      loggedOutListeners.forEach((listener) => listener());
    }
    return Promise.reject(toApiError(error));
  });

  return client;
}

export const api = createApiClient();

/** Separate client for presigned MinIO URLs: absolute URLs, no auth header, no refresh. */
export const storageClient = Axios.create();
