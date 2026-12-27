import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiClientError, parseRetryAfter, setApiHooks } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
  setApiHooks({});
});

describe('API client', () => {
  it('parses Retry-After seconds on HTTP 429', async () => {
    expect(parseRetryAfter('17')).toBe(17);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 429, error: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '12' },
        }),
      ),
    );

    await expect(api.getOffers('tok', 'rider-1')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 429,
      retryAfterSeconds: 12,
    });
  });

  it('fires onUnauthorized without logging tokens in operation metadata', async () => {
    const onUnauthorized = vi.fn();
    const ops: unknown[] = [];
    setApiHooks({ onUnauthorized, onOperation: (e) => ops.push(e) });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 401, error: 'UNAUTHORIZED', message: 'Expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    try {
      await api.me('super-secret-jwt-value', 'CUSTOMER');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
    }
    expect(onUnauthorized).toHaveBeenCalledWith('super-secret-jwt-value');
    expect(JSON.stringify(ops)).not.toContain('super-secret-jwt-value');
  });

  it('sends Idempotency-Key header on order creation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: 'o1', status: 'PLACED', total: 500, payment_status: 'PENDING' }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await api.createOrder('tok', 'idem-key-123', {
      restaurant_id: 'r1',
      delivery_lat: 23.35,
      delivery_lng: 85.32,
      total: 500,
    });

    const callInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = callInit.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('idem-key-123');
    expect(headers['Authorization']).toBe('Bearer tok');
  });
});
