/**
 * Cliente de la API. El access token (15 min) vive solo en memoria; el refresh va en una cookie
 * httpOnly que el navegador envía a /api/v1/auth. Nunca se guarda un token en localStorage.
 */
import type { ApiError } from '@dental/shared';

let siteKey = '';
export function chooseSite(site: string) {
  if (siteKey) sessionStorage.setItem(siteKey, site);
}
function savedSite() {
  return siteKey ? sessionStorage.getItem(siteKey) : null;
}
let accessToken: string | null = null;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
  siteKey = '';
  if (t)
    try {
      const claims = JSON.parse(atob(t.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.mid) siteKey = 'dental.site.' + claims.mid;
    } catch {
      /* Unusable token will be rejected by the API. */
    }
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {
    super(body.message);
  }
}

async function raw<T>(path: string, init: RequestInit = {}, binary = false): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(accessToken && savedSite() ? { 'X-Site-Id': savedSite()! } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  if (res.ok && binary) return (await res.blob()) as T;
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok)
    throw new HttpError(
      res.status,
      body ?? { code: 'NETWORK', message: 'No hay conexión con el servidor.', requestId: '' },
    );
  return body as T;
}

/** Reintenta una vez tras refrescar si el access token venció. */
export async function api<T>(path: string, init: RequestInit = {}, binary = false): Promise<T> {
  if (path === '/auth/login' && logoutRequest) await logoutRequest.catch(() => undefined);
  try {
    return await raw<T>(path, init, binary);
  } catch (e) {
    if (
      path === '/auth/me' &&
      e instanceof HttpError &&
      e.body.code === 'SITE_FORBIDDEN' &&
      savedSite()
    ) {
      sessionStorage.removeItem(siteKey);
      return raw<T>(path, init, binary);
    }
    if (e instanceof HttpError && e.status === 401 && path !== '/auth/refresh' && (await refresh()))
      return raw<T>(path, init, binary);
    throw e;
  }
}

export type Session = {
  accessToken: string;
  mfaPending: boolean;
  clinic: { id: string; name: string };
  role: string;
};

// Share concurrent refreshes: rotating the same cookie twice revokes its session family.
const logoutMarker = 'dental.logout-pending';
let logoutPending = false;
try {
  logoutPending = localStorage.getItem(logoutMarker) === 'true';
} catch {
  /* session still has a memory fallback */
}
let logoutRequest: Promise<void> | null = null;
export function finishLogout() {
  if (logoutRequest) return logoutRequest;
  logoutPending = true;
  try {
    localStorage.setItem(logoutMarker, 'true');
  } catch {
    /* session still has a memory fallback */
  }
  logoutRequest = raw('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(5000) })
    .then(() => allowNewSession())
    .finally(() => {
      logoutRequest = null;
    });
  return logoutRequest;
}
export function allowNewSession() {
  logoutPending = false;
  try {
    localStorage.removeItem(logoutMarker);
  } catch {
    /* persistence optional */
  }
}
export let refreshUnavailable = false;
let refreshRequest: Promise<Session | null> | null = null;
export function refresh(): Promise<Session | null> {
  if (refreshRequest) return refreshRequest;
  if (logoutPending)
    return finishLogout()
      .catch(() => undefined)
      .then(() => null);
  refreshRequest = raw<Session>('/auth/refresh', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
  })
    .then((s) => {
      refreshUnavailable = false;
      setAccessToken(s.accessToken);
      return s;
    })
    .catch((e: unknown) => {
      refreshUnavailable = !(e instanceof HttpError) || e.status >= 500;
      setAccessToken(null);
      return null;
    })
    .finally(() => {
      refreshRequest = null;
    });
  return refreshRequest;
}
