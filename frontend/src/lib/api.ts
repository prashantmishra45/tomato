import type {
  AssignmentResponse,
  CreateOrderRequest,
  EvalActorsResponse,
  HealthResponse,
  Identity,
  LocationResponse,
  OffersResponse,
  OperationLogEntry,
  OrderStatus,
  OrderView,
  Role,
  Session,
  SupportAnswer,
} from './types';
import { uuid } from './utils';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;

  constructor(status: number, code: string, message: string, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ApiHooks {
  onOperation?: (entry: OperationLogEntry) => void;
  onUnauthorized?: (token: string) => void;
}

let hooks: ApiHooks = {};
export function setApiHooks(next: ApiHooks) {
  hooks = next;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export function resolveApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return null;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  path: string;
  token?: string;
  role?: Role | 'PUBLIC';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  note?: string;
  suppressUnauthorizedHook?: boolean;
}

export async function apiRequest<T>(opts: RequestOptions): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...opts.headers,
  };
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }

  const started = performance.now();
  let status = 0;
  try {
    const res = await fetch(resolveApiUrl(opts.path), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
    status = res.status;

    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const retryAfter = status === 429 ? parseRetryAfter(res.headers.get('Retry-After')) : null;
      const code =
        typeof parsed?.error === 'string'
          ? parsed.error
          : status === 429
            ? 'TOO_MANY_REQUESTS'
            : `HTTP_${status}`;
      const message =
        typeof parsed?.message === 'string'
          ? parsed.message
          : status === 429 && retryAfter !== null
            ? `Rate limit exceeded. Retry in ${retryAfter}s.`
            : res.statusText || `Request failed with status ${status}`;
      if (status === 401 && opts.token && !opts.suppressUnauthorizedHook) {
        hooks.onUnauthorized?.(opts.token);
      }
      throw new ApiClientError(status, code, message, retryAfter);
    }

    return (parsed ?? {}) as T;
  } finally {
    const durationMs = Math.round(performance.now() - started);
    // Log metadata only — never log tokens, request bodies, or secrets.
    hooks.onOperation?.({
      id: uuid(),
      timestamp: new Date().toISOString(),
      method,
      path: opts.path,
      status,
      durationMs,
      role: opts.role ?? 'PUBLIC',
      note: opts.note,
    });
  }
}

export const api = {
  health: (signal?: AbortSignal) =>
    apiRequest<HealthResponse>({ method: 'GET', path: '/actuator/health', signal }),

  register: (
    payload: {
      email: string;
      password: string;
      role: Exclude<Role, 'ADMIN'>;
      capacity?: number;
      lat?: number;
      lng?: number;
    },
    signal?: AbortSignal,
  ) =>
    apiRequest<Session>({
      method: 'POST',
      path: '/api/auth/register',
      body: payload,
      signal,
      note: `Register ${payload.role}`,
    }),

  login: (email: string, password: string, signal?: AbortSignal) =>
    apiRequest<Session>({
      method: 'POST',
      path: '/api/auth/login',
      body: { email, password },
      signal,
      note: 'Login',
    }),

  me: (token: string, role?: Role, signal?: AbortSignal) =>
    apiRequest<Identity>({ method: 'GET', path: '/api/auth/me', token, role, signal }),

  adminMe: (token: string, signal?: AbortSignal) =>
    apiRequest<Identity>({ method: 'GET', path: '/api/admin/me', token, role: 'ADMIN', signal }),

  provisionEvalActors: (
    payload: {
      riders: number;
      restaurants: number;
      customers: number;
      near: { lat: number; lng: number };
      rider_capacity: number;
    },
    signal?: AbortSignal,
  ) =>
    apiRequest<EvalActorsResponse>({
      method: 'POST',
      path: '/api/eval/actors',
      body: payload,
      signal,
      note: `Provision ${payload.customers}C/${payload.restaurants}K/${payload.riders}R`,
    }),

  createOrder: (
    token: string,
    idempotencyKey: string,
    payload: CreateOrderRequest,
    signal?: AbortSignal,
  ) =>
    apiRequest<OrderView>({
      method: 'POST',
      path: '/api/orders',
      token,
      role: 'CUSTOMER',
      body: payload,
      headers: { 'Idempotency-Key': idempotencyKey },
      signal,
      note: `Key ${idempotencyKey.slice(0, 8)}`,
    }),

  getOrder: (token: string, orderId: string, role?: Role, signal?: AbortSignal) =>
    apiRequest<OrderView>({
      method: 'GET',
      path: `/api/orders/${orderId}`,
      token,
      role,
      signal,
    }),

  updateOrderStatus: (
    token: string,
    orderId: string,
    status: OrderStatus,
    role?: Role,
    signal?: AbortSignal,
  ) =>
    apiRequest<OrderView>({
      method: 'POST',
      path: `/api/orders/${orderId}/status`,
      token,
      role,
      body: { status },
      signal,
      note: `Transition → ${status}`,
    }),

  pingLocation: (
    token: string,
    riderId: string,
    lat: number,
    lng: number,
    signal?: AbortSignal,
  ) =>
    apiRequest<LocationResponse>({
      method: 'POST',
      path: `/api/riders/${riderId}/location`,
      token,
      role: 'RIDER',
      body: { lat, lng },
      signal,
      note: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    }),

  getOffers: (token: string, riderId: string, signal?: AbortSignal) =>
    apiRequest<OffersResponse>({
      method: 'GET',
      path: `/api/riders/${riderId}/offers`,
      token,
      role: 'RIDER',
      signal,
    }),

  acceptOffer: (
    token: string,
    riderId: string,
    offerId: string,
    signal?: AbortSignal,
  ) =>
    apiRequest<AssignmentResponse>({
      method: 'POST',
      path: `/api/riders/${riderId}/offers/${offerId}/accept`,
      token,
      role: 'RIDER',
      signal,
      note: `Accept ${offerId.slice(0, 8)}`,
    }),

  askSupport: (token: string, orderId: string, question: string, signal?: AbortSignal) =>
    apiRequest<SupportAnswer>({
      method: 'POST',
      path: '/api/support/ask',
      token,
      role: 'CUSTOMER',
      body: { order_id: orderId, question },
      signal,
      note: 'AI Support query',
    }),
};
