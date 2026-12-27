import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  CheckCircle2,
  Circle,
  Play,
  ShoppingBag,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { WebhookHelper } from '../components/WebhookHelper';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  RoleBadge,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { api, ApiClientError } from '../lib/api';
import { DEFAULT_CENTER, DEFAULT_DELIVERY } from '../lib/data';
import { shortId, uuid } from '../lib/utils';

export function DemoPage() {
  const {
    demoSession,
    setDemoSession,
    switchDemoActor,
    orders,
    recordOrder,
    riderPoints,
    recordRiderPoint,
    addTimelineEvent,
  } = useApp();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [demoOrderId, setDemoOrderId] = useState<string | null>(null);

  const activeOrder = demoOrderId ? orders[demoOrderId] ?? null : Object.values(orders)[0] ?? null;

  const provision = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.provisionEvalActors({
        riders: 2,
        restaurants: 1,
        customers: 1,
        near: DEFAULT_CENTER,
        rider_capacity: 2,
      });
      setDemoSession({
        createdAt: new Date().toISOString(),
        near: DEFAULT_CENTER,
        riderCapacity: 2,
        customers: res.customers,
        restaurants: res.restaurants,
        riders: res.riders,
      });
      if (res.customers[0]) switchDemoActor('CUSTOMER', res.customers[0]);
      setMsg('Provisioned 1 customer, 1 restaurant, and 2 riders (capacity 2). Tokens remain isolated by role.');
      addTimelineEvent('DEMO_PROVISIONED', '1C / 1K / 2R created via /api/eval/actors');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.status === 404
            ? 'POST /api/eval/actors returned 404 (EVAL_ENABLED=false on this backend). Register accounts via /auth instead.'
            : `${err.code}: ${err.message}`
          : 'Provisioning failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const pingRider = async () => {
    const rider = demoSession?.riders[0];
    if (!rider) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.pingLocation(rider.token, rider.id, DEFAULT_CENTER.lat, DEFAULT_CENTER.lng);
      recordRiderPoint({
        riderId: rider.id,
        lat: res.lat,
        lng: res.lng,
        online: res.online,
        lastSeen: res.last_seen,
      });
      setMsg(`Rider ${shortId(rider.id)} is online at ${res.lat.toFixed(4)}, ${res.lng.toFixed(4)}.`);
      addTimelineEvent('DEMO_PING', `Rider ${shortId(rider.id)} online`);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Ping failed.');
    } finally {
      setBusy(false);
    }
  };

  const placeDemoOrder = async () => {
    const customer = demoSession?.customers[0];
    const kitchen = demoSession?.restaurants[0];
    if (!customer || !kitchen) return;
    setBusy(true);
    setError(null);
    try {
      const key = uuid();
      const order = await api.createOrder(customer.token, key, {
        restaurant_id: kitchen.id,
        delivery_lat: DEFAULT_DELIVERY.lat,
        delivery_lng: DEFAULT_DELIVERY.lng,
        total: 500,
      });
      recordOrder(order);
      setDemoOrderId(order.id);
      switchDemoActor('CUSTOMER', customer);
      setMsg(`Created order ${shortId(order.id)} (₹500.00 mock total). Complete signed webhook payment below.`);
      addTimelineEvent('DEMO_ORDER_PLACED', `Order ${shortId(order.id)}`, order.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Order create failed.');
    } finally {
      setBusy(false);
    }
  };

  const refreshDemoOrder = async () => {
    const customer = demoSession?.customers[0];
    if (!customer || !activeOrder) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.getOrder(customer.token, activeOrder.id, 'CUSTOMER');
      recordOrder(updated);
      setMsg(`Refreshed order: status=${updated.status}, payment=${updated.payment_status}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Refresh failed.');
    } finally {
      setBusy(false);
    }
  };

  const hasActors = Boolean(demoSession);
  const hasPing = Boolean(demoSession?.riders[0] && riderPoints[demoSession.riders[0].id]?.online);
  const hasOrder = Boolean(activeOrder);
  const isPaid = activeOrder?.payment_status === 'SUCCEEDED';
  const isAccepted = activeOrder && ['ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED'].includes(activeOrder.status);
  const isReady = activeOrder && ['READY', 'PICKED_UP', 'DELIVERED'].includes(activeOrder.status);
  const hasRider = Boolean(activeOrder?.rider_id);
  const isPickedUp = activeOrder && ['PICKED_UP', 'DELIVERED'].includes(activeOrder.status);
  const isDelivered = activeOrder?.status === 'DELIVERED';

  const steps = [
    { done: hasActors, label: '1. Provision isolated demo actors (POST /api/eval/actors)' },
    { done: hasPing, label: '2. Send rider GPS heartbeat (POST /api/riders/{id}/location)' },
    { done: hasOrder, label: '3. Customer creates order with Idempotency-Key (POST /api/orders)' },
    { done: isPaid, label: '4. Complete HMAC-signed payment webhook via CLI (never signed in browser)' },
    { done: isAccepted, label: '5. Restaurant accepts paid order (PLACED → ACCEPTED)' },
    { done: isReady, label: '6. Restaurant marks READY (commits outbox + dispatch job)' },
    { done: hasRider, label: '7–8. Backend dispatches offer; Rider accepts atomically' },
    { done: isPickedUp, label: '9–13. Live SSE tracking, movement ETA, AI support & Rider pickup' },
    { done: isDelivered, label: '14–15. Rider delivers; Customer receives terminal SSE DELIVERED & EOF' },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div>
        <Badge tone="brand" className="mb-1">Guided Evaluator Workflow</Badge>
        <h1 className="text-2xl font-semibold tracking-tight">End-to-End Demo Flow</h1>
        <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
          Run the complete 15-step delivery lifecycle using real authenticated backend APIs and explicit role switching.
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {msg && <Alert tone="success">{msg}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Controls */}
        <div className="lg:col-span-7 space-y-5">
          <Card>
            <CardHeader
              title="Quick Actions (Steps 1–3)"
              description="Each button calls the real backend API directly with the matching actor JWT."
            />
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void provision()}>
                  <Users className="h-4 w-4" />
                  1. Provision Demo Actors
                </Button>
                <Button variant="secondary" disabled={busy || !hasActors} onClick={() => void pingRider()}>
                  <Bike className="h-4 w-4" />
                  2. Ping Rider GPS
                </Button>
                <Button variant="outline" disabled={busy || !hasActors} onClick={() => void placeDemoOrder()}>
                  <ShoppingBag className="h-4 w-4" />
                  3. Place ₹500 Order
                </Button>
              </div>

              {activeOrder && (
                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      Active Order: <code className="font-mono font-semibold">{activeOrder.id}</code>
                    </span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void refreshDemoOrder()}>
                      Refresh Status
                    </Button>
                  </div>
                  {activeOrder.payment_status === 'PENDING' && (
                    <WebhookHelper orderId={activeOrder.id} total={activeOrder.total} />
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {demoSession && (
            <Card>
              <CardHeader
                title="Switch Role Session (Zero Auth Bypass)"
                description="Explicitly switches the active bearer JWT between your provisioned demo actors."
              />
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {demoSession.customers.map((customer, i) => (
                  <Link
                    key={customer.id}
                    to="/customer"
                    onClick={() => switchDemoActor('CUSTOMER', customer)}
                    className="rounded-lg border border-[var(--border)] p-3 hover:border-brand-500 transition-colors"
                  >
                    <RoleBadge role="CUSTOMER" />
                    <p className="mt-2 text-xs font-semibold flex items-center gap-1">
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {demoSession.customers.length > 1 ? `Customer #${i + 1}` : 'Customer'}
                      <ArrowRight className="h-3 w-3 ml-auto" />
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                      {shortId(customer.id)}
                    </p>
                  </Link>
                ))}
                {demoSession.restaurants.map((restaurant, i) => (
                  <Link
                    key={restaurant.id}
                    to="/restaurant"
                    onClick={() => switchDemoActor('RESTAURANT', restaurant)}
                    className="rounded-lg border border-[var(--border)] p-3 hover:border-brand-500 transition-colors"
                  >
                    <RoleBadge role="RESTAURANT" />
                    <p className="mt-2 text-xs font-semibold flex items-center gap-1">
                      <UtensilsCrossed className="h-3.5 w-3.5" />
                      {demoSession.restaurants.length > 1 ? `Restaurant #${i + 1}` : 'Restaurant'}
                      <ArrowRight className="h-3 w-3 ml-auto" />
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                      {shortId(restaurant.id)}
                    </p>
                  </Link>
                ))}
                {demoSession.riders.map((rider, i) => (
                  <Link
                    key={rider.id}
                    to="/rider"
                    onClick={() => switchDemoActor('RIDER', rider)}
                    className="rounded-lg border border-[var(--border)] p-3 hover:border-brand-500 transition-colors"
                  >
                    <RoleBadge role="RIDER" />
                    <p className="mt-2 text-xs font-semibold flex items-center gap-1">
                      <Bike className="h-3.5 w-3.5" /> Rider #{i + 1}
                      <ArrowRight className="h-3 w-3 ml-auto" />
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                      {shortId(rider.id)} · cap {rider.capacity ?? demoSession.riderCapacity}
                    </p>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Checklist */}
        <div className="lg:col-span-5">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <Play className="h-4 w-4 text-brand-500" />
                  Lifecycle Checklist
                </span>
              }
              description="Updates live from observed backend responses."
            />
            <CardContent className="space-y-2.5">
              {steps.map((s) => (
                <div key={s.label} className="flex items-start gap-2.5 text-xs">
                  {s.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="h-4 w-4 text-[var(--border-strong)] shrink-0 mt-0.5" />
                  )}
                  <span className={s.done ? 'text-[var(--text)] font-medium' : 'text-[var(--text-subtle)]'}>
                    {s.label}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
