import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  StatCard,
} from '../components/ui';
import {
  DENSE_PICKUP_COMPARISON,
  DENSE_PICKUP_RESOURCES,
  LATENCY_SERIES,
  LOCAL_WORKLOAD_COMPARISON,
  PRODUCTION_BENCHMARK,
  TARGET_SUBMISSION_SECONDS,
} from '../lib/data';

const INVARIANT_ROWS = [
  ['HTTP errors', PRODUCTION_BENCHMARK.errors],
  ['Duplicate assignments', PRODUCTION_BENCHMARK.duplicateAssignments],
  ['Rider capacity violations', PRODUCTION_BENCHMARK.capacityViolations],
  ['Pending + active reservation violations', PRODUCTION_BENCHMARK.reservationViolations],
  ['Accepted expired offers', PRODUCTION_BENCHMARK.expiredAcceptances],
  ['Unreleased assignments after delivery', PRODUCTION_BENCHMARK.unreleasedAssignments],
  ['Stranded dispatch jobs', PRODUCTION_BENCHMARK.strandedOrders],
  ['Sampled PostgreSQL lock waiters', PRODUCTION_BENCHMARK.sampledDbLockWaiters],
] as const;

export function EngineeringPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <Badge tone="brand">Historical Benchmark Evidence</Badge>
            <Badge tone="neutral" className="font-mono">
              rev {PRODUCTION_BENCHMARK.revision.slice(0, 7)}
            </Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Engineering Performance Dashboard</h1>
          <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
            {PRODUCTION_BENCHMARK.environment} · Verified production run + separate local dense-pickup optimization.
          </p>
        </div>
      </div>

      <Alert tone="warning" title="Historical evidence — not live telemetry">
        {PRODUCTION_BENCHMARK.note} No official competition scores are claimed.
      </Alert>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Submission Duration"
          value={`${PRODUCTION_BENCHMARK.submissionSeconds}s`}
          sublabel={`Target ≤ ${TARGET_SUBMISSION_SECONDS}s (37.7% headroom)`}
        />
        <StatCard
          label="Completion Duration"
          value={`${PRODUCTION_BENCHMARK.completionSeconds}s`}
          sublabel={`${PRODUCTION_BENCHMARK.orders} orders · ${PRODUCTION_BENCHMARK.riders} riders`}
        />
        <StatCard
          label="Throughput"
          value={`${PRODUCTION_BENCHMARK.throughputOrdersPerSec}/s`}
          sublabel={`${PRODUCTION_BENCHMARK.locationPings.toLocaleString()} GPS pings`}
        />
        <StatCard
          label="Terminal SSE p95"
          value={`${PRODUCTION_BENCHMARK.terminalSseP95Ms} ms`}
          sublabel={`ETA smoke: ${PRODUCTION_BENCHMARK.etaSmoke.beforeSec}s → ${PRODUCTION_BENCHMARK.etaSmoke.afterSec}s`}
        />
      </div>

      {/* Production Latency + Submission vs 120s Target */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Azure Production Dispatch Latency (ms)"
            description="300 orders, 100 riders, all 3 bonuses enabled (RATE_LIMIT_DEFAULT_MAX=600)."
          />
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={LATENCY_SERIES} margin={{ top: 18, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="stage" tick={{ fontSize: 12, fill: 'var(--text-subtle)' }} />
                <YAxis
                  width={62}
                  tickFormatter={(v: number) => `${v}ms`}
                  tick={{ fontSize: 11, fill: 'var(--text-subtle)' }}
                />
                <Tooltip
                  formatter={(v) => [`${v} ms`, undefined]}
                  contentStyle={{
                    background: 'var(--surface)',
                    borderColor: 'var(--border)',
                    fontSize: 12,
                    borderRadius: 8,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="p50" name="p50" fill="#059669" radius={[5, 5, 0, 0]} />
                <Bar dataKey="p95" name="p95" fill="#d97706" radius={[5, 5, 0, 0]} />
                <Bar dataKey="p99" name="p99" fill="#e03a24" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Workload Duration vs 120s Target (s)"
            description="Comparison across local Compose workloads and the live Azure production run."
          />
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={LOCAL_WORKLOAD_COMPARISON} margin={{ top: 18, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="run" tick={{ fontSize: 10, fill: 'var(--text-subtle)' }} />
                <YAxis
                  width={44}
                  domain={[0, 140]}
                  tickFormatter={(v: number) => `${v}s`}
                  tick={{ fontSize: 11, fill: 'var(--text-subtle)' }}
                />
                <Tooltip
                  formatter={(v) => [`${v} s`, undefined]}
                  contentStyle={{
                    background: 'var(--surface)',
                    borderColor: 'var(--border)',
                    fontSize: 12,
                    borderRadius: 8,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine
                  y={120}
                  stroke="#e03a24"
                  strokeDasharray="6 4"
                  label={{ value: '120s limit', fill: '#e03a24', fontSize: 11, position: 'insideTopRight' }}
                />
                <Bar dataKey="submitSec" name="Submit (s)" fill="#0284c7" radius={[5, 5, 0, 0]} />
                <Bar dataKey="completeSec" name="Complete (s)" fill="#059669" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Dense Pickup Optimization (Local Phase 6) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Dense-Pickup Optimization — Latency (Local)"
            description="Batched advisory pending-offer filter (200 riders, 25 burst orders). p99: 9.54s → 1.43s (6.69× faster)."
          />
          <CardContent className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={DENSE_PICKUP_COMPARISON} margin={{ top: 18, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="metric" tick={{ fontSize: 10, fill: 'var(--text-subtle)' }} />
                <YAxis
                  width={68}
                  tickFormatter={(v: number) => `${v}ms`}
                  tick={{ fontSize: 10, fill: 'var(--text-subtle)' }}
                />
                <Tooltip
                  formatter={(v) => [`${v} ms`, undefined]}
                  contentStyle={{
                    background: 'var(--surface)',
                    borderColor: 'var(--border)',
                    fontSize: 12,
                    borderRadius: 8,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="before" name="Before" fill="#a8a29e" radius={[5, 5, 0, 0]} />
                <Bar dataKey="after" name="After (commit 34a0cf5)" fill="#e03a24" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Dense-Pickup Optimization — Store Operations (Local)"
            description="PostgreSQL transactions −84.4% (2,010 → 313) · Redis commands −92.6% (6,714 → 499)."
          />
          <CardContent className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={DENSE_PICKUP_RESOURCES} margin={{ top: 18, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="metric" tick={{ fontSize: 12, fill: 'var(--text-subtle)' }} />
                <YAxis width={50} tick={{ fontSize: 11, fill: 'var(--text-subtle)' }} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    borderColor: 'var(--border)',
                    fontSize: 12,
                    borderRadius: 8,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="before" name="Before" fill="#a8a29e" radius={[5, 5, 0, 0]} />
                <Bar dataKey="after" name="After (commit 34a0cf5)" fill="#059669" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Invariant Audit & Additional Evidence */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Production Invariant Audit
                </span>
              }
              description="Verified via scripts/phase6-audit.sql after all 300 Azure deliveries completed."
            />
            <CardContent className="p-0">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-[var(--border)]">
                  {INVARIANT_ROWS.map(([label, value]) => (
                    <tr key={label}>
                      <td className="px-5 py-2.5 text-[var(--text-muted)]">{label}</td>
                      <td className="px-5 py-2.5 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card className="h-full">
            <CardHeader
              title="Additional Verified Evidence"
              description="Separating production smoke checks from local test suites."
            />
            <CardContent className="space-y-3 text-xs text-[var(--text-muted)]">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  <strong>Backend suite:</strong> {PRODUCTION_BENCHMARK.backendTestsPassed} automated tests passed on Java 21 + Testcontainers PostgreSQL 16 &amp; Redis 7 (0 failures, 0 errors, 0 skips).
                </p>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  <strong>Production persistence:</strong> PostgreSQL retained 300 released assignments after complete container recreation. Redis AOF is enabled (without claiming every individual Redis record survived).
                </p>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  <strong>Live Groq tool calling:</strong> Production smoke executed a real Groq tool exchange (<code>calls=1</code>), returning <code>RIDER_EN_ROUTE_TO_PICKUP</code>.
                </p>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  <strong>Separate local proofs:</strong> Mid-run worker <code>docker kill</code> recovery, simultaneous 2-order batching (<code>active_assignments=2</code>), and surge-aware multi-slot ranking verified on isolated local Compose.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
