import { ApiError, isApiError } from "./api/errors";
import type { Page } from "./types";

export { ApiError, errorMessage, isApiError, scopeDenialReason } from "./api/errors";

const SESSION_EXPIRED_EVENT = "tradex:session-expired";
const LINKED_NETWORK_CHANGED_EVENT = "tradex:linked-network-changed";
let sessionGeneration = 0;

/** Old requests may reject their callers, but cannot control a newer session. */
export function advanceSessionGeneration(): void {
  sessionGeneration += 1;
}

const MAX_TIMER_MS = 2_147_483_647;

const configuredBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();

if (process.env.NODE_ENV === "production" && !configuredBase) {
  // A production bundle that silently points at localhost cannot reach the API
  // and could be steered at a local service; fail at build time instead.
  throw new Error("NEXT_PUBLIC_API_BASE_URL must be set for production builds");
}

export const API_BASE_URL = (
  configuredBase && configuredBase.length > 0 ? configuredBase : "http://localhost:8080"
).replace(/\/+$/, "");

/**
 * Resolves a server-relative asset path (e.g. an approved icon) against the
 * API origin. Anything that is not a plain `/path` is refused, so a value like
 * `@other.host/x` or `//other.host/x` cannot turn into a request elsewhere.
 */
export function apiAssetUrl(path: string | null | undefined): string | null {
  // Instrument icons are the only server-relative asset this client renders.
  // Only an opaque ID is valid: URL normalization must not turn dot segments,
  // encoded separators or a backslash into a different authenticated API GET.
  if (!path || !/^\/api\/v1\/market\/icons\/[A-Za-z0-9_-]+$/.test(path)) return null;
  return `${API_BASE_URL}${path}`;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const target = `${name}=`;
  for (const cookie of document.cookie.split(";")) {
    const part = cookie.trimStart();
    if (!part.startsWith(target)) continue;
    try {
      return decodeURIComponent(part.slice(target.length));
    } catch {
      // A malformed cookie must not break every mutating request.
      return null;
    }
  }
  return null;
}

export function csrfToken(): string | null {
  return readCookie("tradex_csrf");
}

function newIdempotencyKey(): string {
  // randomUUID needs a secure context; getRandomValues does not, and both are
  // unpredictable, unlike Math.random.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: Method;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    request_id?: string;
    details?: Record<string, unknown>;
  };
}

type StepUpHandler = () => Promise<void>;

const STEP_UP_PATH = "/api/v1/auth/step-up/";
let stepUpHandler: StepUpHandler | null = null;
let pendingStepUp: Promise<void> | null = null;

/**
 * Installs the passkey re-authentication run when the server answers
 * STEP_UP_REQUIRED. The refused request is then sent once more: the server
 * checks step-up before claiming an idempotency key, so the retry keeps its key.
 */
export function configureStepUp(handler: StepUpHandler | null): () => void {
  stepUpHandler = handler;
  return () => {
    if (stepUpHandler === handler) stepUpHandler = null;
  };
}

/** Concurrent refusals share one passkey prompt. */
function stepUp(handler: StepUpHandler): Promise<void> {
  pendingStepUp ??= handler().finally(() => {
    pendingStepUp = null;
  });
  return pendingStepUp;
}

async function request(
  path: string,
  options: RequestOptions = {},
  encoded?: { body: string | undefined },
): Promise<unknown> {
  const generation = sessionGeneration;
  if (!encoded && options.idempotencyKey) encoded = { body: JSON.stringify(options.body) };
  try {
    return await requestOnce(path, options, encoded);
  } catch (error) {
    const handler = stepUpHandler;
    if (generation !== sessionGeneration || !handler || !isApiError(error, "STEP_UP_REQUIRED") || path.startsWith(STEP_UP_PATH)) throw error;
    try {
      await stepUp(handler);
    } catch (stepUpError) {
      // A declined prompt leaves the original refusal; a server answer wins.
      throw stepUpError instanceof ApiError ? stepUpError : error;
    }
    if (generation !== sessionGeneration) throw error;
    return requestOnce(path, options, encoded);
  }
}

async function requestOnce(path: string, options: RequestOptions, encoded?: { body: string | undefined }): Promise<unknown> {
  const generation = sessionGeneration;
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  const hasBody = options.body !== undefined;
  if (hasBody) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const csrf = csrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;

  const body = encoded ? encoded.body : hasBody ? JSON.stringify(options.body) : undefined;

  const controller = new AbortController();
  const forwardAbort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", forwardAbort, { once: true });
  if (options.signal?.aborted) forwardAbort();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      body,
      signal: controller.signal,
    });
    text = await response.text();
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, "NETWORK_ERROR", "네트워크에 연결하지 못했어요");
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", forwardAbort);
  }

  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = (payload ?? {}) as ErrorEnvelope;
    const code = envelope.error?.code ?? "INTERNAL_ERROR";
    // AUTH_FAILED is a rejected proof (passkey step-up, device-link approval,
    // recovery key), not an ended session; signing out on it would drop a
    // valid session after a cancelled prompt.
    if (generation === sessionGeneration && response.status === 401 && code === "SESSION_INVALID") {
      markSessionExpired();
    }
    if (
      generation === sessionGeneration &&
      response.status === 403 &&
      code === "SESSION_SCOPE_FORBIDDEN" &&
      envelope.error?.details?.reason === "NETWORK_MISMATCH" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event(LINKED_NETWORK_CHANGED_EVENT));
    }
    throw new ApiError(
      response.status,
      code,
      envelope.error?.message ?? "요청을 처리하지 못했어요",
      envelope.error?.request_id ?? "",
      envelope.error?.details,
      retryAfterMilliseconds(response.headers.get("Retry-After")),
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError(response.status, "INVALID_RESPONSE", "서버 응답 형식이 올바르지 않아요");
  }
  const successEnvelope = payload as ErrorEnvelope;
  if (successEnvelope.error) {
    throw new ApiError(
      response.status,
      successEnvelope.error.code ?? "INVALID_RESPONSE",
      successEnvelope.error.message ?? "서버 응답 형식이 올바르지 않아요",
      successEnvelope.error.request_id ?? "",
      successEnvelope.error.details,
    );
  }

  return payload;
}

function retryAfterMilliseconds(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds * 1000) && seconds >= 0) return Math.min(MAX_TIMER_MS, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(MAX_TIMER_MS, Math.max(0, date - Date.now())) : undefined;
}

export function onSessionExpired(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SESSION_EXPIRED_EVENT, handler);
  return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handler);
}

/** A linked session's network binding stopped matching; the whole session is unusable. */
export function onLinkedNetworkChanged(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LINKED_NETWORK_CHANGED_EVENT, handler);
  return () => window.removeEventListener(LINKED_NETWORK_CHANGED_EVENT, handler);
}

/** Notify the authenticated shell that an authenticated transport was rejected. */
export function markSessionExpired(): void {
  advanceSessionGeneration();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

export async function apiData<T>(path: string, options?: RequestOptions): Promise<T> {
  return unwrapData<T>(await request(path, options));
}

function unwrapData<T>(response: unknown): T {
  const payload = response as { data?: T };
  if (!("data" in payload)) {
    throw new ApiError(200, "INVALID_RESPONSE", "서버 응답에 data가 없어요");
  }
  return payload.data as T;
}

export async function apiPage<T>(path: string, options?: RequestOptions): Promise<Page<T>> {
  const payload = (await request(path, options)) as Page<T>;
  const page = payload.page;
  if (!Array.isArray(payload.data) || !page || typeof page.has_more !== "boolean" ||
      !(page.next_cursor === null || typeof page.next_cursor === "string") ||
      (page.has_more && !page.next_cursor)) {
    throw new ApiError(200, "INVALID_RESPONSE", "서버 페이지 응답 형식이 올바르지 않아요");
  }
  return payload;
}

export function postData<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  return apiData<T>(path, { method: "POST", body, idempotencyKey });
}

interface LogicalMutation {
  key: string;
  pending?: Promise<unknown>;
}

const logicalMutationKeys = new Map<string, LogicalMutation>();

/** The form payload and HTTP key must have the same lifetime. */
export function isDefinitiveMutationFailure(error: unknown): boolean {
  return error instanceof ApiError && !error.priorMutationUnresolved &&
    error.status >= 400 && error.status < 500 && error.status !== 408 &&
    error.code !== "IDEMPOTENCY_KEY_REUSED" && error.code !== "IDEMPOTENCY_IN_PROGRESS";
}

/** Retry keys belong to one authenticated session, just like its cached data. */
export function clearIdempotencyKeys(): void {
  logicalMutationKeys.clear();
}

async function idempotentData<T>(method: "POST" | "PATCH", path: string, body: unknown): Promise<T> {
  const encoded = { body: JSON.stringify(body) };
  const signature = `${method}:${path}:${encoded.body}`;
  const existing = logicalMutationKeys.get(signature);
  if (existing?.pending) return existing.pending as Promise<T>;
  // An uncertain response may have committed. Preserve its key until an
  // outcome or session teardown, rather than turn an old retry into a new action.
  const entry: LogicalMutation = existing ?? { key: newIdempotencyKey() };
  logicalMutationKeys.set(signature, entry);

  const pending = request(path, { method, body, idempotencyKey: entry.key }, encoded)
    .then(unwrapData<T>)
    .then((data) => {
      if (logicalMutationKeys.get(signature) === entry) logicalMutationKeys.delete(signature);
      return data;
    }, (error: unknown) => {
      // A refusal before the idempotency lookup says nothing about a previous
      // attempt. All concurrent callers must keep both its key and exact payload.
      if (existing && error instanceof ApiError && [401, 403, 429].includes(error.status)) {
        throw new ApiError(error.status, error.code, error.message, error.requestId,
          error.details, error.retryAfterMs, true);
      }
      if (isDefinitiveMutationFailure(error) && logicalMutationKeys.get(signature) === entry) {
        logicalMutationKeys.delete(signature);
      }
      throw error;
    }).finally(() => { delete entry.pending; });
  entry.pending = pending;
  return pending;
}

export function postIdempotentData<T>(path: string, body: unknown): Promise<T> {
  return idempotentData<T>("POST", path, body);
}

export function patchIdempotentData<T>(path: string, body: unknown): Promise<T> {
  return idempotentData<T>("PATCH", path, body);
}

export function deleteData<T>(path: string): Promise<T> {
  return apiData<T>(path, { method: "DELETE" });
}
