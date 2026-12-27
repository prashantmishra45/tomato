import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bike,
  Bot,
  Cpu,
  ExternalLink,
  Layers,
  LayoutDashboard,
  Lock,
  Radio,
  ShieldCheck,
  ShoppingBag,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { GITHUB_REPO_URL, PRODUCTION_BENCHMARK } from '../lib/data';
import { Badge, Button, Card, CardContent } from '../components/ui';

const PORTALS = [
  {
    to: '/customer',
    title: 'Customer Portal',
    description: 'Idempotent order creation, mock catalog, live SSE rider tracking map, dynamic ETA, and grounded AI support.',
    icon: ShoppingBag,
    badge: 'CUSTOMER',
  },
  {
    to: '/restaurant',
    title: 'Restaurant Portal',
    description: 'Authorized order lookup, payment-gated acceptance, preparation workflow, READY dispatch trigger, and cancellation.',
    icon: UtensilsCrossed,
    badge: 'RESTAURANT',
  },
  {
    to: '/rider',
    title: 'Rider Portal',
    description: 'Mobile-first GPS heartbeat pings (manual, browser geo, or simulation), offer polling, atomic accept, pickup & delivery.',
    icon: Bike,
    badge: 'RIDER',
  },
  {
    to: '/ops',
    title: 'Operations Command',
    description: 'Live health, session-scoped order lifecycle visualization, authorized rider movement map, and API operation log.',
    icon: LayoutDashboard,
    badge: 'OPS',
  },
];

const CAPABILITIES = [
  {
    icon: Zap,
    title: 'Asynchronous Dispatch',
    text: 'READY commits status, history, outbox event, and dispatch job atomically. Redis Streams workers recover abandoned jobs via XAUTOCLAIM.',
  },
  {
    icon: Lock,
    title: 'Strict Lock Ordering',
    text: 'orders → riders → dispatch_offers → assignments. Pending unexpired offers and active slots share capacity under the rider row lock.',
  },
  {
    icon: Radio,
    title: 'Owner-Authorized SSE',
    text: 'Fetch-based ReadableStream tracking with post-commit Redis Pub/Sub invalidations, periodic reconciliation, and bounded backpressure.',
  },
  {
    icon: ShieldCheck,
    title: 'Raw-Body HMAC Webhooks',
    text: 'Constant-time HMAC-SHA256 verification over timestamp + raw bytes before JSON parsing, with replay deduplication in PostgreSQL.',
  },
  {
    icon: Bot,
    title: 'Grounded AI Support',
    text: 'Groq tool calling bound to owner-checked snapshots (4 tools, 64 KiB cap, 512 tokens) with deterministic template rendering and fallback.',
  },
  {
    icon: Layers,
    title: 'Batching, Surge & Rate Limits',
    text: 'Configurable 2-order route-compatible batching, surge-weighted capacity scoring, and atomic Redis Lua rate limiting including invalid JWTs.',
  },
];

export function LandingPage() {
  const { healthStatus } = useApp();

  return (
    <div className="animate-fade-in">
      {/* Hero */}
      <section className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">AccioJob India AI Open Round 2</Badge>
                <Badge tone={healthStatus === 'UP' ? 'green' : healthStatus === 'CHECKING' ? 'neutral' : 'red'}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      healthStatus === 'UP' ? 'bg-emerald-500' : healthStatus === 'CHECKING' ? 'bg-stone-400 animate-pulse' : 'bg-red-500'
                    }`}
                  />
                  Live backend: {healthStatus}
                </Badge>
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)] sm:text-5xl leading-[1.12]">
                Real-time dispatch & delivery logistics, engineered for correctness.
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-[var(--text-muted)]">
                Tomato Live is a Java 21 Spring Boot modular monolith backed by PostgreSQL 16 and Redis 7.
                Explore idempotent orders, HMAC-signed payment webhooks, nearest-rider dispatch, live SSE
                tracking, and Groq-powered grounded support on a single production-verified backend.
              </p>
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  <Link to="/demo">
                    <Button size="lg">
                      Launch End-to-End Demo
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link to="/engineering">
                    <Button size="lg" variant="outline">
                      <Activity className="h-4 w-4" />
                      Production Benchmarks
                    </Button>
                  </Link>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <a
                    href="/docs"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                  >
                    Swagger /docs
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                  >
                    GitHub Repository
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {/* Verified Production Snapshot Card */}
            <div className="lg:col-span-5">
              <Card className="overflow-hidden border-[var(--border-strong)]">
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-muted)] px-5 py-3">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Historical Production Benchmark
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-subtle)]">
                    rev {PRODUCTION_BENCHMARK.revision.slice(0, 7)}
                  </span>
                </div>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3">
                      <p className="text-[11px] text-[var(--text-subtle)]">300 Orders Completed</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {PRODUCTION_BENCHMARK.completionSeconds}s
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Target: &lt; 120s submission
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3">
                      <p className="text-[11px] text-[var(--text-subtle)]">Throughput</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {PRODUCTION_BENCHMARK.throughputOrdersPerSec}/s
                      </p>
                      <p className="text-[11px] text-[var(--text-subtle)]">100 riders · 1,700 pings</p>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3">
                      <p className="text-[11px] text-[var(--text-subtle)]">READY → Offer p95</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {PRODUCTION_BENCHMARK.readyToOfferMs.p95} ms
                      </p>
                      <p className="text-[11px] text-[var(--text-subtle)]">
                        p50: {PRODUCTION_BENCHMARK.readyToOfferMs.p50} ms
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3">
                      <p className="text-[11px] text-[var(--text-subtle)]">Invariant Violations</p>
                      <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        0
                      </p>
                      <p className="text-[11px] text-[var(--text-subtle)]">
                        {PRODUCTION_BENCHMARK.backendTestsPassed} backend tests passed
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-subtle)]">
                    Recorded on Azure Ubuntu VM (2 vCPU, 4 GiB RAM). These are historical benchmark
                    results, not live fleet telemetry.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Role Portals */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Role-based portals</h2>
            <p className="mt-1 text-sm text-[var(--text-subtle)]">
              Every portal enforces server-side JWT roles and resource ownership.
            </p>
          </div>
          <Link to="/architecture" className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-200">
            <Cpu className="h-3.5 w-3.5" />
            Explore System Architecture
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PORTALS.map(({ to, title, description, icon: Icon, badge }) => (
            <Link key={to} to={to} className="group">
              <Card className="h-full p-5 transition-colors group-hover:border-brand-500/60">
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-700/20 dark:text-brand-200">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <Badge tone="neutral">{badge}</Badge>
                </div>
                <h3 className="mt-4 text-sm font-semibold text-[var(--text)] group-hover:text-brand-600 dark:group-hover:text-brand-200">
                  {title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-subtle)]">
                  {description}
                </p>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-200">
                  Open <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      {/* Engineering Capabilities */}
      <section className="border-t border-[var(--border)] bg-[var(--surface-muted)]/40">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 className="text-xl font-semibold tracking-tight">Built on verifiable backend guarantees</h2>
          <p className="mt-1 text-sm text-[var(--text-subtle)]">
            No fabricated metrics, no hidden fallbacks — every capability maps directly to live endpoints.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map(({ icon: Icon, title, text }) => (
              <Card key={title} className="p-5">
                <Icon className="h-4.5 w-4.5 text-brand-500" />
                <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-subtle)]">{text}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
