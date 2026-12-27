import { resolveApiUrl } from './api';
import type { TrackingSnapshot } from './types';
import { isJwtExpired } from './utils';

export interface ParsedSseEvent {
  event: string;
  data: string;
}

/**
 * Stateful SSE parser supporting fragmented chunks, CRLF/LF delimiters,
 * multi-line data fields, and heartbeat comment frames (`: ...`).
 */
export function createSseParser(onEvent: (evt: ParsedSseEvent) => void) {
  let buffer = '';
  let eventName = 'message';
  let dataLines: string[] = [];

  const dispatch = () => {
    if (dataLines.length > 0) {
      onEvent({ event: eventName, data: dataLines.join('\n') });
    }
    eventName = 'message';
    dataLines = [];
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return; // Keep-alive comment
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') {
      eventName = value || 'message';
    } else if (field === 'data') {
      dataLines.push(value);
    }
  };

  return {
    feed(chunk: string) {
      buffer += chunk;
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        processLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = '';
      }
      dispatch();
    },
  };
}

export type StreamConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'terminal'
  | 'expired'
  | 'error'
  | 'closed';

export interface TrackingStreamOptions {
  orderId: string;
  token: string;
  signal: AbortSignal;
  onState: (state: StreamConnectionState, message?: string) => void;
  onSnapshot: (snapshot: TrackingSnapshot, eventType: string) => void;
  maxRetries?: number;
}

/**
 * Connects to authenticated `GET /api/orders/{id}/track` using fetch() + ReadableStream
 * (native browser EventSource cannot send Authorization: Bearer headers).
 */
export async function streamOrderTracking(opts: TrackingStreamOptions): Promise<void> {
  const maxRetries = opts.maxRetries ?? 5;
  let attempt = 0;

  while (!opts.signal.aborted) {
    if (isJwtExpired(opts.token)) {
      opts.onState('expired', 'Session JWT expired. Sign in again to resume live tracking.');
      return;
    }

    opts.onState(attempt === 0 ? 'connecting' : 'reconnecting');

    let sawTerminal = false;
    try {
      const res = await fetch(resolveApiUrl(`/api/orders/${opts.orderId}/track`), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${opts.token}`,
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
        signal: opts.signal,
      });

      if (res.status === 401) {
        opts.onState('expired', 'Authentication expired or rejected (HTTP 401).');
        return;
      }
      if (res.status === 403 || res.status === 404 || res.status === 429) {
        opts.onState(
          'error',
          res.status === 429
            ? 'SSE connection limit reached (HTTP 429). Close extra tabs and retry.'
            : `Unable to stream order (HTTP ${res.status}).`,
        );
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error(`Stream HTTP ${res.status}`);
      }

      attempt = 0;
      opts.onState('connected');

      const decoder = new TextDecoder();
      const reader = res.body.getReader();
      const parser = createSseParser((evt) => {
        if (evt.event === 'snapshot' || evt.event === 'update' || evt.event === 'terminal') {
          try {
            const snap = JSON.parse(evt.data) as TrackingSnapshot;
            opts.onSnapshot(snap, evt.event);
            if (evt.event === 'terminal' || snap.status === 'DELIVERED' || snap.status === 'CANCELLED') {
              sawTerminal = true;
            }
          } catch {
            // Ignore malformed JSON frames cleanly
          }
        }
      });

      while (!opts.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
        if (sawTerminal) break;
      }
      parser.feed(decoder.decode());
      parser.flush();

      if (sawTerminal) {
        opts.onState('terminal', 'Order reached terminal state. Live stream closed.');
        return;
      }
      if (opts.signal.aborted) {
        opts.onState('closed');
        return;
      }
      // Stream ended before terminal state (e.g. timeout or network drop) -> reconnect
    } catch (err) {
      if (opts.signal.aborted) {
        opts.onState('closed');
        return;
      }
      void err;
    }

    if (attempt >= maxRetries) {
      opts.onState('error', 'Live stream disconnected after repeated retries.');
      return;
    }
    attempt += 1;
    const delayMs = Math.min(10000, 1000 * 2 ** (attempt - 1));
    opts.onState('reconnecting', `Reconnecting in ${Math.round(delayMs / 1000)}s (attempt ${attempt}/${maxRetries})…`);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delayMs);
      opts.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  }
}
