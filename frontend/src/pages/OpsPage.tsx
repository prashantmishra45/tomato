import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Clock,
  LayoutDashboard,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { TrackingMap, type MapMarker } from '../components/TrackingMap';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  RoleBadge,
  StatCard,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { PRODUCTION_BENCHMARK } from '../lib/data';
import type { OrderStatus } from '../lib/types';
import { formatTime, shortId } from '../lib/utils';

const STATUSES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'READY',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED',
];

export function OpsPage() {
  const {
    healthStatus,
    refreshHealth,
    orders,
    riderPoints,
    demoSession,
    switchDemoActor,
    timelineEvents,
    operationLog,
    clearOperationLog,
  } = useApp();

  const orderList = useMemo(() => Object.values(orders), [orders]);
  const riderList = useMemo(() => Object.values(riderPoints), [riderPoints]);

  const statusDistribution = useMemo(() => {
    const counts = new Map<OrderStatus, number>();
    for (const s of STATUSES) counts.set(s, 0);
    for (const o of orderList) counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
    return STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }));
  }, [orderList]);

  const mapMarkers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    for (const r of riderList) {
      list.push({
        id: r.riderId,
        lat: r.lat,
        lng: r.lng,
        label: `Rider ${shortId(r.riderId)} (${r.online ? 'online' : 'offline'})`,
        kind: r.online ? 'rider' : 'offline',
      });
    }
    for (const o of orderList) {
      list.push({
        id: `d-${o.id}`,
        lat: o.delivery_lat,
        lng: o.delivery_lng,
        label: `Order ${shortId(o.id)} (${o.status})`,
        kind: 'delivery',
      });
    }
    if (demoSession?.near) {
      list.push({
        id: 'demo-pickup',
        lat: demoSession.near.lat,
        lng: demoSession.near.lng,
        label: 'Demo pickup zone',
        kind: 'restaurant',
      });
    }
    return list;
  }, [riderList, orderList, demoSession]);

  const errorOps = operationLog.filter((op) => op.status >= 400 || op.status === 0).length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Operations Command Center</h1>
          <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
            Live session telemetry from authorized API calls — strictly separated from historical benchmark evidence.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void refreshHealth()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Check Health
          </Button>
          <Link to="/demo">
            <Button size="sm">Open Demo Flow</Button>
          </Link>
        </div>
      </div>

      <Alert tone="info" title="Scope honesty: session-scoped live data">
        The backend intentionally exposes no public global fleet discovery endpoint. Counters, map pins, and timelines below reflect only orders, riders, and API operations authorized in this browser session. Historical production benchmarks ({PRODUCTION_BENCHMARK.orders} orders / {PRODUCTION_BENCHMARK.riders} riders at rev <code>{PRODUCTION_BENCHMARK.revision.slice(0, 7)}</code>) live on the{' '}
        <Link to="/engineering" className="underline font-medium">Performance Dashboard</Link>.
      </Alert>

      {/* Live KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Live API Health"
          value={
            <span
              className={
                healthStatus === 'UP'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }
            >
              {healthStatus}
            </span>
          }
          sublabel="GET /actuator/health"
          icon={<Activity className="h-4 w-4" />}
        />
        <StatCard
          label="Session Orders"
          value={orderList.length}
          sublabel="Authorized in browser session"
          icon={<LayoutDashboard className="h-4 w-4" />}
        />
        <StatCard
          label="Tracked Riders"
          value={riderList.length}
          sublabel={`${riderList.filter((r) => r.online).length} online (authorized pings/SSE)`}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Session API Calls"
          value={operationLog.length}
          sublabel={`${errorOps} non-2xx responses`}
          icon={<Clock className="h-4 w-4" />}
        />
      </div>

      {/* Map + Distribution */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title="Authorized Movement Map"
              description="Displays rider positions from your authenticated pings or owner-authorized SSE snapshots."
            />
            <CardContent>
              <TrackingMap markers={mapMarkers} height="340px" />
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card className="h-full">
            <CardHeader
              title="Session Order Status Distribution"
              description="Accessible orders grouped by lifecycle state."
            />
            <CardContent>
              {orderList.length === 0 ? (
                <EmptyState
                  icon={<LayoutDashboard className="h-5 w-5" />}
                  title="No session orders yet"
                  description="Provision demo actors and run the end-to-end flow to visualize live transitions."
                  action={
                    <Link to="/demo">
                      <Button size="sm">Start Demo Flow</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statusDistribution} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="status" tick={{ fontSize: 10, fill: 'var(--text-subtle)' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-subtle)' }} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--surface)',
                          borderColor: 'var(--border)',
                          fontSize: 12,
                          borderRadius: 8,
                        }}
                      />
                      <Bar dataKey="count" fill="#e03a24" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Active Demo Actors + Event Timeline */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Card>
            <CardHeader
              title="Active Demo Actors"
              description="Switch between isolated legitimate demo actor JWTs."
            />
            <CardContent className="space-y-2">
              {!demoSession ? (
                <EmptyState
                  icon={<Users className="h-5 w-5" />}
                  title="No demo session provisioned"
                  description="Use the Demo Flow page to mint a small isolated set of actors via POST /api/eval/actors."
                />
              ) : (
                <div className="space-y-2">
                  {[
                    ...demoSession.customers.map((a, i) => ({ role: 'CUSTOMER' as const, actor: a, label: `Customer #${i + 1}` })),
                    ...demoSession.restaurants.map((a, i) => ({ role: 'RESTAURANT' as const, actor: a, label: `Restaurant #${i + 1}` })),
                    ...demoSession.riders.map((a, i) => ({ role: 'RIDER' as const, actor: a, label: `Rider #${i + 1} (cap ${a.capacity ?? '?'})` })),
                  ].map(({ role, actor, label }) => (
                    <div
                      key={actor.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <RoleBadge role={role} />
                          <span className="font-medium">{label}</span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[var(--text-subtle)] truncate">
                          {actor.id}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => switchDemoActor(role, actor)}>
                        Use
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title="Dispatch & Tracking Timeline"
              description="Events observed in this browser session (most recent first)."
            />
            <CardContent className="max-h-72 overflow-y-auto space-y-2">
              {timelineEvents.length === 0 ? (
                <p className="text-xs text-[var(--text-subtle)] py-6 text-center">
                  No session events recorded yet.
                </p>
              ) : (
                timelineEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <Badge tone="brand" className="text-[10px]">
                        {ev.label}
                      </Badge>
                      <p className="mt-1 text-[var(--text-muted)]">{ev.detail}</p>
                    </div>
                    <span className="font-mono text-[10px] text-[var(--text-subtle)] shrink-0">
                      {formatTime(ev.timestamp)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Recent API Operations Log */}
      <Card>
        <CardHeader
          title="Recent API Operations (Metadata Only)"
          description="Tokens, headers, and payloads are intentionally never logged."
          action={
            <Button size="sm" variant="ghost" onClick={clearOperationLog}>
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          }
        />
        <CardContent className="overflow-x-auto p-0">
          {operationLog.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--text-subtle)]">
              No API calls captured yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-subtle)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Time</th>
                  <th className="px-4 py-2.5 font-medium">Role</th>
                  <th className="px-4 py-2.5 font-medium">Request</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {operationLog.slice(0, 25).map((op) => (
                  <tr key={op.id} className="hover:bg-[var(--surface-muted)]/40">
                    <td className="px-4 py-2 font-mono text-[11px] text-[var(--text-subtle)] whitespace-nowrap">
                      {formatTime(op.timestamp)}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Badge tone="neutral" className="text-[10px]">
                        {op.role}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px]">
                      <span className="font-semibold text-[var(--text)]">{op.method}</span>{' '}
                      <span className="text-[var(--text-muted)]">{op.path}</span>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Badge
                        tone={op.status >= 200 && op.status < 300 ? 'green' : op.status === 429 ? 'amber' : 'red'}
                        className="font-mono text-[10px]"
                      >
                        {op.status || 'ERR'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-[11px] text-[var(--text-subtle)] whitespace-nowrap">
                      {op.durationMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
