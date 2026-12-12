import type { EntryDraft } from "./parse";
import type { Identity, LoginProvider, MfaEntry, SharedOtp, User } from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const REFRESH_KEY = "monifa:refresh-token";
const SESSION_USER_KEY = "monifa:session-user";
let accessToken = "";
let accessUserId: string | null = null;
let sessionChange = 0;
let refreshPending: Promise<User> | undefined;

type Session = { accessToken: string; refreshToken: string; user: User };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfter: number | null) {
    super(code);
  }
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "登录已过期，请重新登录后再试。";
    if (error.status === 429) return "操作过于频繁，请稍后再试。";
    if (error.status === 404) return "条目已不存在，请同步后再试。";
    if (error.code === "duplicate_totp_entry") return "这个验证码已在你的列表中。";
    if (error.code === "invalid_totp_entry") return "请检查密钥和验证码参数。";
    if (error.code === "last_identity") return "请先添加另一种登录方式。";
  }
  if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) {
    return "暂时无法连接时符，请检查网络后重试。";
  }
  return fallback;
}

function responseError(response: Response, code: string) {
  const retryAfter = response.headers.get("Retry-After");
  return new ApiError(response.status, code, retryAfter && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) : null);
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = accessToken;
  const userId = accessUserId;
  if (retry && userId && storedUserId() !== userId) throw new ApiError(401, "session_changed", null);
  const response = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers }
  });
  if (response.status === 401 && retry && localStorage.getItem(REFRESH_KEY)) {
    if (userId && storedUserId() !== userId) throw new ApiError(401, "session_changed", null);
    if (token === accessToken) await refreshSession();
    if (userId && accessUserId !== userId) throw new ApiError(401, "session_changed", null);
    return request<T>(path, init, false);
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw responseError(response, payload.error || "request_failed");
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

function keepSession(session: Session) {
  accessToken = session.accessToken;
  accessUserId = session.user.id;
  localStorage.setItem(SESSION_USER_KEY, session.user.id);
  localStorage.setItem(REFRESH_KEY, session.refreshToken);
  return session.user;
}

export async function exchangeTicket(ticket: string) {
  return keepSession(await request<Session>("/auth/ticket", { method: "POST", body: JSON.stringify({ ticket }) }, false));
}

export function hasSession() {
  return Boolean(localStorage.getItem(REFRESH_KEY));
}

export function storedUserId() {
  return localStorage.getItem(SESSION_USER_KEY);
}

async function refresh() {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  const storedId = storedUserId();
  if (!refreshToken || (accessUserId && storedId !== accessUserId)) throw new ApiError(401, "session_changed", null);
  const version = sessionChange;
  try {
    const session = await request<Session>("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken }) }, false);
    if (version !== sessionChange || localStorage.getItem(REFRESH_KEY) !== refreshToken || (storedId && session.user.id !== storedId)) {
      throw new ApiError(401, "session_changed", null);
    }
    return keepSession(session);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && localStorage.getItem(REFRESH_KEY) === refreshToken) clearSession();
    throw error;
  }
}

export function refreshSession() {
  if (!refreshPending) {
    const pending = navigator.locks ? navigator.locks.request("monifa:refresh", refresh) : refresh();
    refreshPending = pending.finally(() => { refreshPending = undefined; });
  }
  return refreshPending;
}

export function clearSession() {
  sessionChange++;
  accessToken = "";
  accessUserId = null;
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(SESSION_USER_KEY);
}

export async function logout() {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  clearSession();
  if (refreshToken) await request("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken }) }, false).catch(() => undefined);
}

export function authStartUrl(provider: LoginProvider) {
  return `${API_BASE}/auth/${provider}/start`;
}

export async function listEntries(): Promise<{ entries: MfaEntry[]; serverTime: number }> {
  return request("/mfa/entries");
}

export async function createEntry(draft: EntryDraft): Promise<MfaEntry> {
  return request("/mfa/entries", { method: "POST", body: JSON.stringify(draft) });
}

export async function deleteEntry(id: number) {
  return request(`/mfa/entries/${id}`, { method: "DELETE" });
}

export async function renameEntry(id: number, labels: Pick<MfaEntry, "issuer" | "accountName">) {
  return request<MfaEntry>(`/mfa/entries/${id}`, { method: "PATCH", body: JSON.stringify(labels) });
}

export async function createShare(id: number, ttlSeconds: number | null) {
  return request<{ token: string; expiresAt: string | null }>(`/mfa/entries/${id}/share`, {
    method: "POST",
    body: JSON.stringify({ ttlSeconds })
  });
}

export async function revokeShare(id: number) {
  return request(`/mfa/entries/${id}/share`, { method: "DELETE" });
}

export async function getSharedOtp(token: string, signal?: AbortSignal): Promise<SharedOtp> {
  const response = await fetch(`${API_BASE}/shares/${encodeURIComponent(token)}`, {
    headers: { Accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    cache: "no-store",
    referrerPolicy: "no-referrer"
  });
  if (!response.ok) throw responseError(response, response.status === 404 ? "share_not_found" : "request_failed");
  return response.json();
}

export async function unlinkIdentity(provider: Identity["provider"]) {
  return request(`/me/identities/${provider}`, { method: "DELETE" });
}

export async function startIdentityLink(provider: LoginProvider) {
  const result = await request<{ authorizeUrl: string }>(`/auth/${provider}/link`, {
    credentials: provider === "frienden" ? "include" : "omit",
    cache: "no-store"
  });
  window.location.href = result.authorizeUrl;
}

export async function deleteAccount() {
  return request("/me/account", { method: "DELETE", body: JSON.stringify({ confirmation: "DELETE" }) });
}
