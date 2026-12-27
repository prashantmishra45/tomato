import { describe, expect, it, vi } from 'vitest';
import { createSseParser, streamOrderTracking } from './sse';

function futureJwt(): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: '11111111-1111-1111-1111-111111111111', role: 'CUSTOMER', exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${header}.${payload}.sig`;
}

function expiredJwt(): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: '11111111-1111-1111-1111-111111111111', role: 'CUSTOMER', exp: Math.floor(Date.now() / 1000) - 60 }));
  return `${header}.${payload}.sig`;
}

describe('SSE parser', () => {
  it('reassembles fragmented CRLF/LF frames and ignores heartbeat comments', () => {
    const events: { event: string; data: string }[] = [];
    const parser = createSseParser((e) => events.push(e));

    parser.feed(': keep-alive\n\nevent: snap');
    parser.feed('shot\r\ndata: {"status":"READY",');
    parser.feed('"eta_seconds":120}\r\n\r\n');
    parser.feed('event: terminal\ndata: {"status":"DELIVERED"}\n\n');
    parser.flush();

    expect(events).toEqual([
      { event: 'snapshot', data: '{"status":"READY","eta_seconds":120}' },
      { event: 'terminal', data: '{"status":"DELIVERED"}' },
    ]);
  });

  it('stops cleanly on terminal event and does not reconnect', async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: terminal\ndata: {"order_id":"o1","status":"DELIVERED","payment_status":"SUCCEEDED","tracking_updated_at":"2026-12-27T00:00:00Z"}\n\n'),
            );
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const states: string[] = [];
    const snapshots: string[] = [];
    const ctl = new AbortController();

    await streamOrderTracking({
      orderId: 'o1',
      token: futureJwt(),
      signal: ctl.signal,
      onState: (s) => states.push(s),
      onSnapshot: (snap) => snapshots.push(snap.status),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshots).toEqual(['DELIVERED']);
    expect(states.at(-1)).toBe('terminal');
    vi.unstubAllGlobals();
  });

  it('refuses to connect when JWT is already expired', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const states: string[] = [];
    await streamOrderTracking({
      orderId: 'o1',
      token: expiredJwt(),
      signal: new AbortController().signal,
      onState: (s) => states.push(s),
      onSnapshot: () => {},
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(states).toEqual(['expired']);
    vi.unstubAllGlobals();
  });
});
