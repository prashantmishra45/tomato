import { useState } from 'react';
import {
  Bot,
  Database,
  Globe,
  Lock,
  Radio,
  Server,
  Shield,
  Zap,
} from 'lucide-react';
import { Badge, Card, CardContent, CardHeader } from '../components/ui';

interface ArchNode {
  id: string;
  title: string;
  subtitle: string;
  layer: 'Edge' | 'API' | 'Storage' | 'Async' | 'AI';
  icon: typeof Globe;
  path: string;
  summary: string;
  guarantees: string[];
}

const NODES: ArchNode[] = [
  {
    id: 'spa',
    title: 'React + TypeScript SPA',
    subtitle: 'Same-origin static bundle',
    layer: 'Edge',
    icon: Globe,
    path: 'frontend/src/',
    summary: 'Built with Vite and Tailwind CSS, served as static files by Caddy on the same origin to eliminate wildcard CORS.',
    guarantees: [
      'Uses fetch() + ReadableStream for authenticated SSE (native EventSource cannot send Bearer headers).',
      'Never holds PAYMENT_WEBHOOK_SECRET or GROQ_API_KEY in client code.',
      'Handles 401 expiry, 429 Retry-After, and strict role-based routing.',
    ],
  },
  {
    id: 'caddy',
    title: 'Caddy HTTPS Ingress',
    subtitle: 'TLS termination & SSE flush',
    layer: 'Edge',
    icon: Shield,
    path: 'Caddyfile',
    summary: 'Single public entrypoint on ports 80/443 with automatic HTTPS certificates and fixed edge IP 172.29.77.2.',
    guarantees: [
      'Strips spoofable Forwarded, X-Forwarded-Port, and X-Real-IP headers.',
      'Routes /api/*, /docs, /swagger-ui/*, /v3/api-docs*, and /actuator/health to Spring Boot.',
      'Flushes text/event-stream responses immediately without buffering.',
    ],
  },
  {
    id: 'api',
    title: 'Spring Boot 3.5 Modular Monolith',
    subtitle: 'Java 21 · Security · Rate Limit',
    layer: 'API',
    icon: Server,
    path: 'src/main/java/com/tomatolive/',
    summary: 'Stateless HS256 JWT authentication, BCrypt password hashes, role/ownership checks, and raw-body HMAC webhook verification.',
    guarantees: [
      'RateLimitFilter runs atomic Redis Lua fixed-window checks (600 default / 60 ping / 30 auth / 20 support).',
      'Invalid/forged Bearer JWT failures are throttled inside the unauthorized entry point without weakening JWT checks.',
      'Payment webhooks verify HMAC-SHA256 over timestamp + raw bytes BEFORE JSON parsing.',
    ],
  },
  {
    id: 'pg',
    title: 'PostgreSQL 16 + Flyway V1–V5',
    subtitle: 'Durable source of truth',
    layer: 'Storage',
    icon: Database,
    path: 'src/main/resources/db/migration/',
    summary: 'Owns users, profiles, orders, history, payments, webhook_events, outbox_events, dispatch_jobs, dispatch_offers, and assignments.',
    guarantees: [
      'Order creation uses READ COMMITTED INSERT…ON CONFLICT + separate winner read.',
      'READY commits status, history, unique ORDER_READY outbox row, and dispatch job atomically.',
      'Partial unique indexes enforce one PENDING offer per order and unique active/historical assignments.',
    ],
  },
  {
    id: 'streams',
    title: 'Redis 7 Streams & Dispatch Relay',
    subtitle: 'At-least-once durable queue',
    layer: 'Async',
    icon: Zap,
    path: 'src/main/java/com/tomatolive/dispatch/',
    summary: 'DispatchRelay publishes outbox events via FOR UPDATE SKIP LOCKED to tomato:dispatch:jobs (max 4,096 entries) and re-enqueues due WAITING jobs.',
    guarantees: [
      'Relays lock ONLY one outbox or job row — never acquire business locks.',
      'Workers reclaim abandoned pending messages via XAUTOCLAIM after 60s.',
      'AOF enabled (appendfsync everysec) with maxmemory-policy noeviction.',
    ],
  },
  {
    id: 'locks',
    title: 'Assignment, Locking & Bonuses',
    subtitle: 'Strict lock order + batching + surge',
    layer: 'Async',
    icon: Lock,
    path: 'src/main/java/com/tomatolive/dispatch/',
    summary: 'Strict lock sequence: orders → riders → dispatch_offers → assignments. Materialized CTE checks offer deadline using DB clock_timestamp().',
    guarantees: [
      'Batched advisory pendingCounts() skips saturated riders before locking (p99 9.54s → 1.43s in dense pickup).',
      'RouteBatchPolicy checks compatibility & 2-order ceiling across active assignments AND pending reservations.',
      'SurgePolicy weights free capacity by capacityWeightKm × multiplier when demand/supply ≥ threshold.',
    ],
  },
  {
    id: 'geo',
    title: 'Redis 7 GEO & Heartbeats',
    subtitle: 'Atomic Lua presence store',
    layer: 'Storage',
    icon: Radio,
    path: 'src/main/resources/redis/',
    summary: 'Both tomato:location:{riders}:geo and :heartbeat share the {riders} hash slot and update atomically using Redis server TIME.',
    guarantees: [
      'ping.lua clamps small backward clock steps (≤ 5s) so heartbeats remain monotonic while letting corrupt far-future scores recover.',
      '60s offline cutoff is enforced on read independent of bounded 256-member cleanup sweeps.',
      'Seed coordinates never establish online presence.',
    ],
  },
  {
    id: 'ai',
    title: 'SSE Tracking & Grounded Groq AI',
    subtitle: 'Pub/Sub + scoped tool calling',
    layer: 'AI',
    icon: Bot,
    path: 'src/main/java/com/tomatolive/ai/',
    summary: 'Post-commit Redis Pub/Sub invalidations trigger owner-checked SSE snapshots with 5s reconciliation. Support runs bounded Groq tool calling.',
    guarantees: [
      'On-demand SSE delivery pool isolates stalled clients (8-permit refresh gate released before writes).',
      'Groq receives only allowlisted empty-arg tools bound to the owner-checked snapshot (no exact coordinates or IDs).',
      '64 KiB body cap, 4 concurrent calls, 512 tokens, deterministic template rendering, and FallbackProvider on error.',
    ],
  },
];

export function ArchitecturePage() {
  const [selectedId, setSelectedId] = useState<string>('locks');
  const selected = NODES.find((n) => n.id === selectedId) ?? NODES[0]!;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div>
        <Badge tone="brand" className="mb-1">Accurate to Deployed Implementation</Badge>
        <h1 className="text-2xl font-semibold tracking-tight">Architecture Explorer</h1>
        <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
          Click any component to inspect its exact responsibility, concurrency guarantees, and source path.
        </p>
      </div>

      {/* Flow Strip */}
      <Card>
        <CardContent className="overflow-x-auto">
          <div className="flex items-center gap-2 min-w-max py-2 text-xs">
            {['React SPA', 'Caddy HTTPS', 'Spring Boot API', 'PostgreSQL Outbox', 'Redis Streams', 'Dispatch Workers', 'Redis Pub/Sub → SSE', 'Groq AI'].map((step, i, arr) => (
              <div key={step} className="flex items-center gap-2">
                <span className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3 py-1.5 font-medium">
                  {step}
                </span>
                {i < arr.length - 1 && <span className="text-brand-500 font-bold">→</span>}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 grid gap-3 sm:grid-cols-2">
          {NODES.map((node) => {
            const Icon = node.icon;
            const active = node.id === selected.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedId(node.id)}
                className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-700/15 shadow-xs'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      active
                        ? 'bg-brand-500 text-white'
                        : 'bg-[var(--surface-muted)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <Badge tone={active ? 'brand' : 'neutral'}>{node.layer}</Badge>
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">{node.title}</h3>
                <p className="mt-0.5 text-xs text-[var(--text-subtle)]">{node.subtitle}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-5">
          <Card className="sticky top-20">
            <CardHeader
              title={selected.title}
              description={selected.subtitle}
              action={<Badge tone="brand">{selected.layer}</Badge>}
            />
            <CardContent className="space-y-4 text-sm">
              <p className="leading-relaxed text-[var(--text-muted)]">{selected.summary}</p>
              <div>
                <p className="text-xs font-semibold text-[var(--text)] mb-2">
                  Concurrency, security &amp; recovery guarantees
                </p>
                <ul className="space-y-2 text-xs text-[var(--text-muted)] list-disc pl-4 leading-relaxed">
                  {selected.guarantees.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </div>
              <div className="border-t border-[var(--border)] pt-3">
                <p className="text-[11px] text-[var(--text-subtle)]">Source path</p>
                <code className="mt-1 block rounded bg-[var(--surface-muted)] px-2.5 py-1.5 font-mono text-xs border border-[var(--border)]">
                  {selected.path}
                </code>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
