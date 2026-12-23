import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

export const TOKEN_KEY = "@eventis_jwt";
export const REFRESH_TOKEN_KEY = "@eventis_refresh_token";
let sessionGeneration = 0;
let tokenWrite: Promise<void> = Promise.resolve();

export function getSessionGeneration(): number {
  return sessionGeneration;
}

function queueTokenWrite(write: () => Promise<void>): Promise<void> {
  const pending = tokenWrite.then(write);
  tokenWrite = pending.catch(() => {});
  return pending;
}

function getApiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, "");
  }
  // Android emulator reaches the host machine through 10.0.2.2. Web and iOS simulator use localhost.
  const host = Platform.OS === "android" ? "10.0.2.2" : "localhost";
  return `http://${host}:3000`;
}

export const API_BASE = getApiBase();

/** How long any single HTTP request may take before the client gives up. A read
 * against our own backend normally completes in well under a second; keeping
 * this short means a genuinely unreachable server (e.g. mid-restart) is
 * detected and retried quickly instead of silently sitting on a loading
 * screen for a long time before the first retry even has a chance to run. */
const REQUEST_TIMEOUT_MS = 12_000;
/** Uploads can be several MiB, so give media transfers more time. */
const UPLOAD_TIMEOUT_MS = 90_000;
/** Sending an OTP/code involves a synchronous, retried email-provider call server-side; give it room. */
export const EMAIL_DISPATCH_TIMEOUT_MS = 20_000;

export async function getToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return AsyncStorage.getItem(REFRESH_TOKEN_KEY);
}

export async function setToken(token: string): Promise<void> {
  sessionGeneration += 1;
  await queueTokenWrite(() => AsyncStorage.setItem(TOKEN_KEY, token));
}

export async function setAuthTokens(accessToken: string, refreshToken: string): Promise<void> {
  sessionGeneration += 1;
  await queueTokenWrite(() => AsyncStorage.multiSet([
    [TOKEN_KEY, accessToken],
    [REFRESH_TOKEN_KEY, refreshToken],
  ]));
}

export async function clearToken(): Promise<void> {
  sessionGeneration += 1;
  await queueTokenWrite(() => AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_TOKEN_KEY]));
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface RefreshedTokens {
  accessToken: string;
  refreshToken: string;
}

let refreshInProgress: { generation: number; promise: Promise<string | null> } | null = null;

async function refreshAccessToken(generation: number): Promise<string | null> {
  await tokenWrite;
  const refreshToken = await getRefreshToken();
  if (!refreshToken) return null;
  if (generation !== sessionGeneration) throw new Error("The account session changed.");

  const response = await fetchWithToken(
    "/api/v1/auth/refresh",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    },
    null,
  );
  if (!response.ok) {
    if (response.status === 401) {
      await queueTokenWrite(async () => {
        if (generation === sessionGeneration) {
          sessionGeneration += 1;
          await AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_TOKEN_KEY]);
        }
      });
    }
    throw await toApiError(response);
  }

  const tokens = (await response.json()) as RefreshedTokens;
  await queueTokenWrite(async () => {
    if (generation !== sessionGeneration) throw new Error("The account session changed.");
    await AsyncStorage.multiSet([
      [TOKEN_KEY, tokens.accessToken],
      [REFRESH_TOKEN_KEY, tokens.refreshToken],
    ]);
  });
  return tokens.accessToken;
}

function refreshOnce(): Promise<string | null> {
  const generation = sessionGeneration;
  if (refreshInProgress?.generation !== generation) {
    const promise = refreshAccessToken(generation).finally(() => {
      if (refreshInProgress?.promise === promise) refreshInProgress = null;
    });
    refreshInProgress = { generation, promise };
  }
  return refreshInProgress.promise;
}

export async function refreshSession(): Promise<string> {
  const token = await refreshOnce();
  if (!token) throw new Error("Your session expired. Please sign in again.");
  return token;
}

function isAuthEndpoint(path: string): boolean {
  return [
    "/api/v1/auth/login",
    "/api/v1/auth/email/send-code",
    "/api/v1/auth/email/verify-code",
    "/api/v1/auth/social",
    "/api/v1/auth/signup",
    "/api/v1/auth/signup/send-otp",
    "/api/v1/auth/signup/verify-otp",
    "/api/v1/auth/request-otp",
    "/api/v1/auth/request-pin-reset",
    "/api/v1/auth/reset-pin",
    "/api/v1/auth/verify-otp",
  ].some((endpoint) => path === endpoint);
}

/**
 * POST endpoints that are safe to retry automatically, for one of two
 * reasons:
 *  - The OTP/SMS/email dispatch endpoints: the server enforces its own
 *    resend cooldown and a per-request advisory lock, so a retry can never
 *    trigger a second send — at worst it lands on the existing cooldown and
 *    gets a 429.
 *  - The upload endpoint: at worst a retry leaves one extra, unreferenced
 *    file in storage (nothing user-visible is duplicated — the resulting
 *    upload id is only wired into a profile/payment by a later, separate,
 *    non-retried call), which is a fine trade for not leaving someone stuck
 *    re-uploading a photo on a slow connection.
 * Both cases are safe to retry after a network/timeout failure (an
 * ambiguous case — the server may or may not have gone through) and after a
 * clean 502 (an unambiguous case — the server already exhausted its own
 * internal attempts and is confirming nothing went through). Anything that
 * isn't idempotent this way (verify-code, posting content, etc.) is
 * deliberately left out: a lost response there must surface as an error
 * rather than risk a silent duplicate or a false "invalid code" on retry.
 */
const NETWORK_RETRY_POST_ENDPOINTS = new Set([
  "/api/v1/auth/email/send-code",
  "/api/v1/auth/request-otp",
  "/api/v1/auth/request-pin-reset",
  "/api/v1/auth/signup/send-otp",
  "/api/v1/uploads",
]);

const NETWORK_RETRY_DELAY_MS = 600;

function isNetworkFailure(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || /network|failed to fetch/i.test(error.message))
  );
}

function retriesFor(method: string, path: string): number {
  // Reads are always safe to retry. Kept to 1 extra attempt here (not more):
  // some screens (chat) add their own extra retry round on top of this one,
  // and stacking too many retry layers turns a genuine outage into minutes
  // of a stuck loading screen instead of a quick, clear failure.
  if (method === "GET") return 1;
  if (method === "POST" && NETWORK_RETRY_POST_ENDPOINTS.has(path)) return 1;
  return 0;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function humanizeValidationText(raw: string, fieldHint?: string): string {
  const text = String(raw || "").trim();
  const lower = text.toLowerCase();
  const field = (fieldHint || "").toLowerCase();

  // Never surface raw backend route paths or framework errors (e.g. "Cannot POST /api/v1/me/phone/verification")
  if (
    /^cannot\s+(get|post|put|patch|delete|head|options)\s+\//i.test(text) ||
    /\/api\/v\d+\//i.test(text) ||
    /\b(econnrefused|enoent|sqlstate|prisma|unexpected token <)\b/i.test(text)
  ) {
    return "This service is temporarily unavailable. Please try again later.";
  }

  if (lower.includes("too_small") || lower.includes("too small") || lower.includes("must contain at least") || lower.includes("is too short")) {
    if (field.includes("title") || field.includes("name") || lower.includes("character") || lower.includes("string")) {
      return "Group name must be at least 3 characters.";
    }
    if (field.includes("user") || field.includes("participant") || field.includes("member") || lower.includes("element") || lower.includes("array")) {
      return "Please select at least 1 member to create the group.";
    }
    if (field.includes("desc")) {
      return "Description is too short.";
    }
    return "Input is too short. Please provide at least 3 characters or select members.";
  }
  return text;
}

async function toApiError(response: Response): Promise<ApiError> {
  let message = response.statusText || "Request failed";
  try {
    const body = (await response.json()) as any;
    if (body) {
      // Structured app error codes (e.g. "LIVE_HOST_REQUEST_PENDING") let callers
      // distinguish cases that share an HTTP status instead of string-matching messages.
      const code = typeof body.code === "string" && !body.code.includes("too_small") ? body.code : undefined;

      // 1. Check body.fields (e.g. { title: ["too_small"], userIds: [...] })
      if (body.fields && typeof body.fields === "object") {
        const fieldMsgs: string[] = [];
        for (const [key, val] of Object.entries(body.fields)) {
          if (Array.isArray(val)) {
            for (const item of val) {
              if (typeof item === "string") {
                fieldMsgs.push(humanizeValidationText(item, key));
              } else if (item && typeof item === "object") {
                const itemMsg = (item as any).message || (item as any).code || JSON.stringify(item);
                fieldMsgs.push(humanizeValidationText(String(itemMsg), key));
              }
            }
          } else if (typeof val === "string") {
            fieldMsgs.push(humanizeValidationText(val, key));
          }
        }
        if (fieldMsgs.length > 0) {
          return new ApiError(response.status, fieldMsgs.join(". "), code);
        }
      }

      // 2. Check body.issues or body.errors (Zod / validation issues array)
      const issues = Array.isArray(body.issues) ? body.issues : Array.isArray(body.errors) ? body.errors : null;
      if (issues && issues.length > 0) {
        const issueMsgs: string[] = [];
        for (const issue of issues) {
          if (typeof issue === "string") {
            issueMsgs.push(humanizeValidationText(issue));
          } else if (issue && typeof issue === "object") {
            const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
            const msg = issue.message || issue.code || "Validation error";
            issueMsgs.push(humanizeValidationText(String(msg), path));
          }
        }
        if (issueMsgs.length > 0) {
          return new ApiError(response.status, issueMsgs.join(". "), code);
        }
      }

      // 3. Check body.message
      if (typeof body.message === "string") {
        return new ApiError(response.status, humanizeValidationText(body.message), code);
      } else if (Array.isArray(body.message)) {
        const msgs = body.message
          .map((m: any) => {
            if (typeof m === "string") return humanizeValidationText(m);
            if (m && typeof m === "object") {
              const path = Array.isArray(m.path) ? m.path.join(".") : "";
              return humanizeValidationText(String(m.message || m.code || ""), path);
            }
            return String(m);
          })
          .filter(Boolean);
        if (msgs.length > 0) {
          return new ApiError(response.status, msgs.join(". "), code);
        }
      }

      // 4. Check body.error or body.code
      if (typeof body.error === "string") {
        return new ApiError(response.status, humanizeValidationText(body.error), code);
      }
      if (typeof body.code === "string" && body.code.includes("too_small")) {
        return new ApiError(response.status, humanizeValidationText(body.code), code);
      }
      if (code) {
        return new ApiError(response.status, message, code);
      }
    }
  } catch {
    // Error responses are not guaranteed to contain JSON.
  }
  return new ApiError(response.status, message);
}

async function fetchWithToken(
  path: string,
  options: RequestInit,
  token: string | null,
  timeoutMs = REQUEST_TIMEOUT_MS,
  retries = 0,
): Promise<Response> {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const hasJsonBody = options.body !== undefined && options.body !== null && !isFormData;
  const headers: Record<string, string> = {
    ...(hasJsonBody ? { "Content-Type": "application/json" } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    const isCanceled =
      error instanceof Error &&
      (error.name === "AbortError" ||
        /fetch request has been canceled|aborted/i.test(error.message));
    if (__DEV__ && !isCanceled) {
      // Dev only: shows in the Metro terminal which call failed and why.
      console.warn(`[api] ${options.method ?? "GET"} ${API_BASE}${path} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : error);
    }
    if (retries > 0 && (isNetworkFailure(error) || isCanceled)) {
      await delay(NETWORK_RETRY_DELAY_MS);
      return fetchWithToken(path, options, token, timeoutMs, retries - 1);
    }
    if (isCanceled) {
      throw new Error("The server took too long to respond. Please try again.");
    }
    throw new Error("Can't reach the server. Check your internet connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const retries = retriesFor(options.method ?? "GET", path);
  let token = await getToken();
  let response = await fetchWithToken(path, options, token, timeoutMs, retries);

  if (response.status === 401 && token && !isAuthEndpoint(path)) {
    token = await refreshOnce();
    if (token) response = await fetchWithToken(path, options, token, timeoutMs, retries);
  }

  // A clean 502 on one of the retry-safe endpoints means the server already
  // exhausted its own internal attempts and is confirming nothing was sent —
  // not an ambiguous failure, so one more full attempt is safe here too.
  if (response.status === 502 && retries > 0) {
    await delay(NETWORK_RETRY_DELAY_MS);
    response = await fetchWithToken(path, options, token, timeoutMs, retries);
  }

  if (!response.ok) throw await toApiError(response);
  // Some endpoints (e.g. DELETE) answer 200/204 with an empty body (or chunked empty body);
  // parsing that blindly as JSON would throw even though the request succeeded.
  if (response.status === 204 || response.headers?.get?.("content-length") === "0") return undefined as T;
  if (typeof response.text === "function") {
    const raw = await response.text();
    if (!raw || !raw.trim()) return undefined as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined as T;
    }
  }
  return response.json() as Promise<T>;
}

async function getBlob(path: string): Promise<Blob> {
  let token = await getToken();
  let response = await fetchWithToken(path, {}, token, UPLOAD_TIMEOUT_MS, 1);
  if (response.status === 401 && token) {
    token = await refreshOnce();
    if (token) response = await fetchWithToken(path, {}, token, UPLOAD_TIMEOUT_MS, 1);
  }
  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  getBlob,
  post: <T>(path: string, body?: unknown, timeoutMs?: number, headers?: Record<string, string>) =>
    request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), headers }, timeoutMs),
  /** Multipart upload, e.g. photos. */
  postForm: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form }, UPLOAD_TIMEOUT_MS),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) }),
  patchForm: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "PATCH", body: form }, UPLOAD_TIMEOUT_MS),
  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "DELETE", body: body === undefined ? undefined : JSON.stringify(body) }),
};
