import { isAxiosError } from "axios";

/** Every backend error is JSON `{code, detail, ...}`; network problems get status 0. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Worth retrying: no answer at all, or a server-side problem. */
  get isRetryable(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError(error)) {
    if (!error.response) {
      return new ApiError(0, "network_error", "The server cannot be reached. Check your network connection.");
    }
    const { status } = error.response;
    const data = (error.response.data ?? {}) as Record<string, unknown>;
    const body = typeof data === "object" && data !== null ? data : {};
    return new ApiError(
      status,
      String(body.code ?? `http_${status}`),
      String(body.detail ?? `Request failed (HTTP ${status}).`),
      body,
    );
  }
  return new ApiError(0, "unknown_error", error instanceof Error ? error.message : "Something went wrong.");
}

/** Message for the user (English only, rule R14). */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : "Something went wrong.";
  switch (error.code) {
    case "upload_slots_full":
      return `You cannot upload right now: ${String(error.data.max_concurrent_uploads ?? 3)} uploads are already running. Please try again later.`;
    case "insufficient_storage":
      return "There is not enough free space in storage for this file.";
    case "file_type_not_allowed": {
      const allowed = Array.isArray(error.data.allowed)
        ? error.data.allowed.map((e) => `.${e}`).join(", ")
        : "";
      return allowed
        ? `Files of this type are not accepted. Accepted: ${allowed}.`
        : "Files of this type are not accepted.";
    }
    case "file_mismatch":
      return "This is not the same file (name, size or modification time differ). Select the original file.";
    case "upload_expired":
      return "This upload has expired. Please upload the file again.";
    case "validation_error":
      return "Some fields are invalid: " + JSON.stringify(error.data.errors ?? {});
    default:
      return error.message;
  }
}
