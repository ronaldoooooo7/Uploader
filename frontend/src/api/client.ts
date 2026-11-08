// Small fetch wrapper: JWT in localStorage, one automatic token refresh, JSON errors with stable codes.
import type {
  ClientConfig,
  ElasticRecords,
  FileIdentity,
  Me,
  Page,
  PartUrl,
  StartInput,
  Stats,
  StoredPart,
  Upload,
} from "./types";

const ACCESS = "uploader.access";
const REFRESH = "uploader.refresh";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const tokens = {
  access: () => store()?.getItem(ACCESS) ?? null,
  refresh: () => store()?.getItem(REFRESH) ?? null,
  set(access: string, refresh?: string) {
    store()?.setItem(ACCESS, access);
    if (refresh) store()?.setItem(REFRESH, refresh);
  },
  clear() {
    store()?.removeItem(ACCESS);
    store()?.removeItem(REFRESH);
  },
};

const logoutListeners = new Set<() => void>();
export function onLoggedOut(listener: () => void) {
  logoutListeners.add(listener);
  return () => {
    logoutListeners.delete(listener);
  };
}

async function send(method: string, path: string, body?: unknown, token?: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "network_error", "The server cannot be reached. Check your network connection.");
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  let data: Record<string, unknown> = {};
  try {
    data = await response.json();
  } catch {
    // not JSON (e.g. a proxy error page)
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      String(data.code ?? `http_${response.status}`),
      String(data.detail ?? `Request failed (HTTP ${response.status}).`),
      data,
    );
  }
  return data as T;
}

let refreshing: Promise<boolean> | null = null;

async function refreshAccess(): Promise<boolean> {
  const refresh = tokens.refresh();
  if (!refresh) return false;
  refreshing ??= (async () => {
    try {
      const data = await parse<{ access: string; refresh?: string }>(
        await send("POST", "/api/auth/token/refresh/", { refresh }),
      );
      tokens.set(data.access, data.refresh);
      return true;
    } catch (err) {
      return err instanceof ApiError && err.status === 0 ? true : false; // offline: keep tokens
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response = await send(method, path, body, tokens.access());
  if (response.status === 401 && (await refreshAccess())) {
    response = await send(method, path, body, tokens.access());
  }
  if (response.status === 401) {
    tokens.clear();
    logoutListeners.forEach((listener) => listener());
  }
  return parse<T>(response);
}

export const api = {
  async login(username: string, password: string) {
    const data = await parse<{ access: string; refresh: string }>(
      await send("POST", "/api/auth/token/", { username, password }),
    );
    tokens.set(data.access, data.refresh);
  },
  me: () => request<Me>("GET", "/api/auth/me/"),
  uploads: (page: number, pageSize: number) =>
    request<Page<Upload>>("GET", `/api/uploads/?page=${page}&page_size=${pageSize}`),
  updateUpload: (id: string, data: Partial<Pick<Upload, "display_name" | "tags" | "priority">>) =>
    request<Upload>("PATCH", `/api/uploads/${id}/`, data),
  startUpload: (input: StartInput) =>
    request<{ upload: Upload; client_config: ClientConfig }>("POST", "/api/uploads/", input),
  resumeUpload: (id: string, identity: FileIdentity) =>
    request<{ upload: Upload; uploaded_parts: StoredPart[]; client_config: ClientConfig }>(
      "POST",
      `/api/uploads/${id}/resume/`,
      identity,
    ),
  partUrls: async (id: string, partNumbers: number[]) =>
    (await request<{ parts: PartUrl[] }>("POST", `/api/uploads/${id}/parts/`, { part_numbers: partNumbers })).parts,
  progress: async (id: string, uploadedBytes: number) => {
    await request("POST", `/api/uploads/${id}/progress/`, { uploaded_bytes: uploadedBytes });
  },
  complete: async (id: string) => (await request<{ upload: Upload }>("POST", `/api/uploads/${id}/complete/`)).upload,
  stats: () => request<Stats>("GET", "/api/stats/"),
  elasticRecords: (page: number, pageSize: number) =>
    request<ElasticRecords>("GET", `/api/elastic/records/?page=${page}&page_size=${pageSize}`),
};

/** Human message for the errors a user can hit while starting or resuming an upload. */
export function describeError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Something went wrong.";
  switch (err.code) {
    case "upload_slots_full":
      return `You cannot upload right now: ${err.data.max_concurrent_uploads ?? 3} uploads are already running. Please try again later.`;
    case "insufficient_storage":
      return "There is not enough free space in storage for this file.";
    case "file_mismatch":
      return "This is not the same file (name, size or modification time differ). Select the original file.";
    case "upload_expired":
      return "This upload has expired. Please upload the file again.";
    case "validation_error":
      return "Some fields are invalid: " + JSON.stringify(err.data.errors ?? {});
    default:
      return err.message;
  }
}
