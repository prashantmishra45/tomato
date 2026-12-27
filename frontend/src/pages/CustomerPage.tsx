import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  MapPin,
  Radio,
  RefreshCw,
  Send,
  ShoppingBag,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { RoleGate } from '../components/RoleGate';
import { TrackingMap, type MapMarker } from '../components/TrackingMap';
import { WebhookHelper } from '../components/WebhookHelper';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Field,
  Input,
  OrderStatusBadge,
  PaymentStatusBadge,
  StatCard,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { api, ApiClientError } from '../lib/api';
import { DEFAULT_CENTER, DEFAULT_DELIVERY, DEMO_MENU } from '../lib/data';
import { streamOrderTracking, type StreamConnectionState } from '../lib/sse';
import type { OrderView, SupportAnswer, TrackingSnapshot } from '../lib/types';
import {
  formatEta,
  formatInr,
  formatTime,
  isTerminalStatus,
  isValidUuid,
  ORDER_STATUS_LABEL,
  ORDER_STEPS,
  shortId,
  uuid,
} from '../lib/utils';

const SUGGESTED_QUESTIONS = [
  'Where is my order right now?',
  'What is my estimated arrival time?',
  'Why is my order delayed?',
  'Is a rider assigned and online?',
];

export function getSupportHealthBadge(a: Pick<SupportAnswer, 'delay_category' | 'stage_overdue'>): {
  tone: 'green' | 'amber' | 'red' | 'neutral';
  label: string;
} {
  switch (a.delay_category) {
    case 'AWAITING_PAYMENT':
      return { tone: 'amber', label: 'Awaiting payment' };
    case 'CANCELLED':
      return { tone: 'red', label: 'Cancelled' };
    case 'DELIVERED':
      return { tone: 'green', label: 'Completed' };
    case 'DISPATCH_FAILURE':
      return { tone: 'red', label: 'Dispatch issue' };
    case 'RIDER_OFFLINE':
      return { tone: 'amber', label: 'Rider offline' };
    case 'UNKNOWN':
      return { tone: 'neutral', label: 'Status unknown' };
    default:
      return a.stage_overdue
        ? { tone: 'amber', label: 'Stage overdue' }
        : { tone: 'green', label: 'On track' };
  }
}

export function CustomerPage() {
  return (
    <RoleGate allowed={['CUSTOMER']} portalName="Customer Portal">
      <CustomerWorkspace />
    </RoleGate>
  );
}

function CustomerWorkspace() {
  const {
    session,
    demoSession,
    orders,
    recordOrder,
    recordRiderPoint,
    addTimelineEvent,
  } = useApp();
  const token = session!.token;
  const customerId = session!.id;

  const customerOrders = useMemo(
    () =>
      Object.values(orders)
        .filter((o) => o.customer_id === customerId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [orders, customerId],
  );

  // Create order form
  const [restaurantId, setRestaurantId] = useState(demoSession?.restaurants[0]?.id ?? '');
  const [deliveryLat, setDeliveryLat] = useState(String(DEFAULT_DELIVERY.lat));
  const [deliveryLng, setDeliveryLng] = useState(String(DEFAULT_DELIVERY.lng));
  const [total, setTotal] = useState('500.00');
  const [idempotencyKey, setIdempotencyKey] = useState(() => uuid());
  const [selectedMenu, setSelectedMenu] = useState<string[]>(['margherita']);
  const [creating, setCreating] = useState(false);
  const [createResult, setCreateResult] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  // Lookup & active order
  const [lookupId, setLookupId] = useState('');
  const [activeOrderId, setActiveOrderId] = useState<string | null>(customerOrders[0]?.id ?? null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Live SSE tracking
  const [streamState, setStreamState] = useState<StreamConnectionState>('idle');
  const [streamMsg, setStreamMsg] = useState<string | undefined>(undefined);
  const [snapshot, setSnapshot] = useState<TrackingSnapshot | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  // AI Support chat
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<
    { id: string; q: string; a: SupportAnswer }[]
  >([]);

  const activeOrder: OrderView | null = activeOrderId ? orders[activeOrderId] ?? null : null;

  useEffect(() => {
    if (!restaurantId && demoSession?.restaurants[0]?.id) {
      setRestaurantId(demoSession.restaurants[0].id);
    }
  }, [demoSession, restaurantId]);

  const applyDemoItem = (id: string) => {
    const next = selectedMenu.includes(id)
      ? selectedMenu.filter((x) => x !== id)
      : [...selectedMenu, id];
    setSelectedMenu(next);
    const sum = next.reduce((acc, key) => {
      const item = DEMO_MENU.find((m) => m.id === key);
      return acc + (item?.mockPriceInr ?? 0);
    }, 0);
    if (sum > 0) setTotal(sum.toFixed(2));
  };

  const handleCreateOrder = async (e: React.FormEvent, reuseKey = false) => {
    e.preventDefault();
    setCreateError(null);
    setCreateResult(null);
    if (!isValidUuid(restaurantId)) {
      setCreateError('Enter a valid restaurant UUID.');
      return;
    }
    const key = reuseKey ? idempotencyKey : idempotencyKey;
    setCreating(true);
    try {
      const order = await api.createOrder(token, key, {
        restaurant_id: restaurantId.trim(),
        delivery_lat: Number(deliveryLat),
        delivery_lng: Number(deliveryLng),
        total: Number(total),
      });
      recordOrder(order);
      setActiveOrderId(order.id);
      setSnapshot(null);
      setCreateResult(
        `Order ${shortId(order.id)} ready with Idempotency-Key ${key.slice(0, 8)}… (retry reuses this key safely).`,
      );
      addTimelineEvent('ORDER_PLACED', `Order ${shortId(order.id)} · ${formatInr(order.total)}`, order.id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCreateError(
          err.status === 429 && err.retryAfterSeconds !== null
            ? `${err.message} (Retry in ${err.retryAfterSeconds}s)`
            : `${err.code}: ${err.message}`,
        );
      } else {
        setCreateError('Order creation failed.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!isValidUuid(lookupId)) {
      setActionError('Enter a valid order UUID.');
      return;
    }
    setActionLoading(true);
    try {
      const order = await api.getOrder(token, lookupId.trim(), 'CUSTOMER');
      recordOrder(order);
      setActiveOrderId(order.id);
      setSnapshot(null);
      setLookupId('');
    } catch (err) {
      setActionError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Lookup failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const connectStream = useCallback(
    (orderId: string) => {
      streamAbortRef.current?.abort();
      const ctl = new AbortController();
      streamAbortRef.current = ctl;
      setStreamMsg(undefined);

      void streamOrderTracking({
        orderId,
        token,
        signal: ctl.signal,
        onState: (state, msg) => {
          setStreamState(state);
          setStreamMsg(msg);
        },
        onSnapshot: (snap, evtType) => {
          setSnapshot(snap);
          // Keep cached order view synchronized with authoritative tracking facts
          if (orders[orderId]) {
            recordOrder({
              ...orders[orderId],
              status: snap.status,
              payment_status: snap.payment_status,
              rider_id: snap.rider_id,
              updated_at: snap.tracking_updated_at,
            });
          }
          if (snap.rider_id && snap.rider_location && snap.rider_online) {
            recordRiderPoint({
              riderId: snap.rider_id,
              lat: snap.rider_location.lat,
              lng: snap.rider_location.lng,
              online: true,
              lastSeen: snap.rider_last_seen ?? snap.tracking_updated_at,
            });
          }
          addTimelineEvent(
            `SSE_${evtType.toUpperCase()}`,
            `${ORDER_STATUS_LABEL[snap.status]}${snap.eta_seconds != null ? ` · ETA ~${snap.eta_seconds}s` : ''}`,
            orderId,
          );
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token, recordOrder, recordRiderPoint, addTimelineEvent],
  );

  useEffect(() => {
    if (!activeOrderId) {
      streamAbortRef.current?.abort();
      setStreamState('idle');
      return;
    }
    connectStream(activeOrderId);
    return () => {
      streamAbortRef.current?.abort();
    };
  }, [activeOrderId, connectStream]);

  const handleCancel = async () => {
    if (!activeOrder) return;
    setActionError(null);
    setActionLoading(true);
    try {
      const updated = await api.updateOrderStatus(token, activeOrder.id, 'CANCELLED', 'CUSTOMER');
      recordOrder(updated);
      addTimelineEvent('ORDER_CANCELLED', `Cancelled by customer`, updated.id);
    } catch (err) {
      setActionError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Cancel failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAsk = async (qText: string) => {
    if (!activeOrderId || !qText.trim()) return;
    setSupportError(null);
    setAsking(true);
    try {
      const answer = await api.askSupport(token, activeOrderId, qText.trim());
      setChatHistory((prev) => [{ id: uuid(), q: qText.trim(), a: answer }, ...prev]);
      setQuestion('');
      addTimelineEvent('SUPPORT_ASK', `${answer.delay_category}`, activeOrderId);
    } catch (err) {
      setSupportError(
        err instanceof ApiClientError
          ? err.status === 429 && err.retryAfterSeconds !== null
            ? `${err.message} (Retry in ${err.retryAfterSeconds}s)`
            : `${err.code}: ${err.message}`
          : 'Support request failed.',
      );
    } finally {
      setAsking(false);
    }
  };

  const mapMarkers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    if (activeOrder) {
      list.push({
        id: 'delivery',
        lat: activeOrder.delivery_lat,
        lng: activeOrder.delivery_lng,
        label: 'Delivery destination',
        kind: 'delivery',
      });
    }
    if (demoSession?.near) {
      list.push({
        id: 'restaurant',
        lat: demoSession.near.lat,
        lng: demoSession.near.lng,
        label: 'Pickup area (demo seed)',
        kind: 'restaurant',
      });
    }
    if (
      snapshot?.rider_location &&
      snapshot.rider_online &&
      snapshot.status !== 'DELIVERED' &&
      snapshot.status !== 'CANCELLED'
    ) {
      list.push({
        id: 'rider',
        lat: snapshot.rider_location.lat,
        lng: snapshot.rider_location.lng,
        label: `Assigned rider (${shortId(snapshot.rider_id)})`,
        kind: 'rider',
      });
    }
    return list;
  }, [activeOrder, demoSession, snapshot]);

  const currentStatus = snapshot?.status ?? activeOrder?.status;
  const currentPayment = snapshot?.payment_status ?? activeOrder?.payment_status;
  const activeStepIdx = currentStatus ? ORDER_STEPS.indexOf(currentStatus) : -1;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Customer Portal</h1>
          <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
            Account <span className="font-mono">{shortId(customerId)}</span> · Place idempotent orders, track via live SSE, and ask grounded AI support.
          </p>
        </div>
        <form onSubmit={handleLookup} className="flex items-center gap-2">
          <Input
            placeholder="Load order UUID…"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            className="w-52 sm:w-64 font-mono text-xs"
          />
          <Button type="submit" size="sm" variant="outline" disabled={actionLoading}>
            Load
          </Button>
        </form>
      </div>

      {actionError && <Alert tone="error">{actionError}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Create Order + Session Order List */}
        <div className="lg:col-span-5 space-y-6">
          <Card>
            <CardHeader
              title="Create Order"
              description="Demo catalog uses mock client-supplied INR prices (no commercial menu API)."
              action={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setIdempotencyKey(uuid());
                    setCreateResult(null);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  New Key
                </Button>
              }
            />
            <CardContent className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Demo Catalog (Mock Pricing)
                  </span>
                  <Badge tone="neutral">Illustrative</Badge>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DEMO_MENU.map((item) => {
                    const checked = selectedMenu.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => applyDemoItem(item.id)}
                        className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-700/15'
                            : 'border-[var(--border)] bg-[var(--surface-muted)]/40 hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-xs font-medium text-[var(--text)]">{item.name}</span>
                          <span className="text-xs font-mono text-brand-600 dark:text-brand-200 shrink-0">
                            ₹{item.mockPriceInr}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--text-subtle)] line-clamp-1">
                          {item.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={(e) => void handleCreateOrder(e)} className="space-y-3">
                <Field label="Restaurant UUID" hint="Auto-filled from Demo Flow if provisioned.">
                  <Input
                    required
                    value={restaurantId}
                    onChange={(e) => setRestaurantId(e.target.value)}
                    placeholder={DEFAULT_CENTER.lat ? 'f43a17be-...' : ''}
                    className="font-mono text-xs"
                  />
                </Field>
                <div className="grid grid-cols-3 gap-2.5">
                  <Field label="Delivery Lat">
                    <Input
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      required
                      value={deliveryLat}
                      onChange={(e) => setDeliveryLat(e.target.value)}
                    />
                  </Field>
                  <Field label="Delivery Lng">
                    <Input
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      required
                      value={deliveryLng}
                      onChange={(e) => setDeliveryLng(e.target.value)}
                    />
                  </Field>
                  <Field label="Mock Total (₹)">
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={total}
                      onChange={(e) => setTotal(e.target.value)}
                    />
                  </Field>
                </div>
                <Field
                  label="Idempotency-Key"
                  hint="Re-submitting the same payload with this key returns HTTP 200 without duplicating."
                >
                  <Input
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    required
                    maxLength={128}
                    className="font-mono text-xs"
                  />
                </Field>

                {createError && <Alert tone="error">{createError}</Alert>}
                {createResult && <Alert tone="success">{createResult}</Alert>}

                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={creating} className="flex-1">
                    <ShoppingBag className="h-4 w-4" />
                    {creating ? 'Placing…' : 'Place Order'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={creating}
                    onClick={(e) => void handleCreateOrder(e, true)}
                  >
                    Retry Same Key
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title={`Session Orders (${customerOrders.length})`}
              description="Orders created or loaded during this browser session."
            />
            <CardContent className="space-y-2">
              {customerOrders.length === 0 ? (
                <EmptyState
                  icon={<ShoppingBag className="h-5 w-5" />}
                  title="No orders yet"
                  description="Place a new order above or load an existing order UUID."
                />
              ) : (
                customerOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setActiveOrderId(o.id);
                      setSnapshot(null);
                    }}
                    className={`w-full rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                      o.id === activeOrderId
                        ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-700/15'
                        : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium">{shortId(o.id)}</span>
                      <OrderStatusBadge status={o.status} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--text-subtle)]">
                      <span>{formatInr(o.total)}</span>
                      <span>{formatTime(o.created_at)}</span>
                    </div>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Tracking + Timeline + Webhook + AI Support */}
        <div className="lg:col-span-7 space-y-6">
          {!activeOrder ? (
            <Card>
              <CardContent className="py-16">
                <EmptyState
                  icon={<MapPin className="h-5 w-5" />}
                  title="Select or create an order to track"
                  description="Real-time SSE tracking, dynamic ETA, payment instructions, and grounded AI support appear here."
                />
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span>Order</span>
                      <code className="font-mono text-xs bg-[var(--surface-muted)] px-2 py-0.5 rounded border border-[var(--border)]">
                        {activeOrder.id}
                      </code>
                    </span>
                  }
                  description={`Total ${formatInr(activeOrder.total)} (mock pricing) · Updated ${formatTime(snapshot?.tracking_updated_at ?? activeOrder.updated_at)}`}
                  action={
                    <div className="flex flex-wrap items-center gap-1.5">
                      {currentStatus && <OrderStatusBadge status={currentStatus} />}
                      {currentPayment && <PaymentStatusBadge status={currentPayment} />}
                    </div>
                  }
                />
                <CardContent className="space-y-5">
                  {/* Stream Status Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-2">
                      <Radio
                        className={`h-3.5 w-3.5 ${
                          streamState === 'connected'
                            ? 'text-emerald-500 animate-pulse'
                            : streamState === 'terminal'
                              ? 'text-emerald-600'
                              : streamState === 'error' || streamState === 'expired'
                                ? 'text-red-500'
                                : 'text-amber-500'
                        }`}
                      />
                      <span className="font-medium capitalize">SSE: {streamState}</span>
                      {streamMsg && <span className="text-[var(--text-subtle)]">— {streamMsg}</span>}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeOrderId && streamState !== 'connected' && streamState !== 'terminal' && (
                        <Button size="sm" variant="outline" onClick={() => connectStream(activeOrderId)}>
                          Reconnect
                        </Button>
                      )}
                      {currentStatus === 'PLACED' && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={actionLoading}
                          onClick={() => void handleCancel()}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Lifecycle Timeline */}
                  <div className="grid grid-cols-5 gap-1.5" aria-label="Order lifecycle timeline">
                    {ORDER_STEPS.map((step, i) => {
                      const cancelled = currentStatus === 'CANCELLED';
                      const done = !cancelled && activeStepIdx >= i;
                      const current = !cancelled && activeStepIdx === i;
                      return (
                        <div key={step} className="space-y-1.5 text-center">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              cancelled
                                ? 'bg-red-200 dark:bg-red-900/50'
                                : done
                                  ? 'bg-brand-500'
                                  : 'bg-[var(--border)]'
                            }`}
                          />
                          <div
                            className={`text-[10px] sm:text-[11px] font-medium ${
                              current
                                ? 'text-brand-600 dark:text-brand-200'
                                : done
                                  ? 'text-[var(--text)]'
                                  : 'text-[var(--text-subtle)]'
                            }`}
                          >
                            {step.replace('_', ' ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* KPI Row */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard
                      label="ETA (Estimate)"
                      value={<span className="text-base">{formatEta(snapshot?.eta_seconds)}</span>}
                      sublabel="No live traffic"
                      icon={<Clock className="h-3.5 w-3.5" />}
                    />
                    <StatCard
                      label="Rider"
                      value={
                        <span className="text-base">
                          {snapshot?.rider_online === true
                            ? 'Online'
                            : snapshot?.rider_online === false
                              ? 'Offline'
                              : 'Pending'}
                        </span>
                      }
                      sublabel={
                        snapshot?.rider_id ? shortId(snapshot.rider_id) : 'Unassigned'
                      }
                    />
                    <StatCard
                      label="Dispatch State"
                      value={<span className="text-base font-mono">{snapshot?.dispatch_state ?? '—'}</span>}
                      sublabel="From PostgreSQL"
                    />
                    <StatCard
                      label="Distance"
                      value={
                        <span className="text-base tabular-nums">
                          {snapshot?.remaining_distance_km != null
                            ? `${snapshot.remaining_distance_km.toFixed(2)} km`
                            : '—'}
                        </span>
                      }
                      sublabel="Est. route distance"
                    />
                  </div>

                  {/* Map */}
                  <TrackingMap markers={mapMarkers} height="290px" showLines />

                  {currentStatus && isTerminalStatus(currentStatus) && (
                    <Alert tone="success" title={`Order ${currentStatus}`}>
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Live rider coordinates and ETA are intentionally suppressed for terminal orders.
                      </span>
                    </Alert>
                  )}

                  {currentPayment === 'PENDING' && currentStatus === 'PLACED' && (
                    <WebhookHelper orderId={activeOrder.id} total={activeOrder.total} />
                  )}
                </CardContent>
              </Card>

              {/* AI Support Chat */}
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-2">
                      <Bot className="h-4 w-4 text-brand-500" />
                      Grounded AI Support
                    </span>
                  }
                  description="Connected to POST /api/support/ask · Owner-verified facts rendered by backend templates."
                />
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <Button
                        key={q}
                        size="sm"
                        variant="secondary"
                        disabled={asking}
                        onClick={() => void handleAsk(q)}
                      >
                        <Sparkles className="h-3 w-3 text-brand-500" />
                        {q}
                      </Button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAsk(question);
                    }}
                    className="flex gap-2"
                  >
                    <Input
                      placeholder="Ask about your order status, location, ETA, or delay…"
                      value={question}
                      maxLength={1000}
                      onChange={(e) => setQuestion(e.target.value)}
                    />
                    <Button type="submit" disabled={asking || !question.trim()}>
                      <Send className="h-4 w-4" />
                      {asking ? 'Asking…' : 'Ask'}
                    </Button>
                  </form>

                  {supportError && <Alert tone="error">{supportError}</Alert>}

                  {chatHistory.length > 0 && (
                    <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                      {chatHistory.map(({ id, q, a }) => {
                        const healthBadge = getSupportHealthBadge(a);
                        return (
                          <div
                            key={id}
                            className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/50 p-3.5 text-xs"
                          >
                            <p className="font-medium text-[var(--text)]">Q: {q}</p>
                            <p className="leading-relaxed text-[var(--text-muted)]">{a.answer}</p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <Badge tone="neutral">{a.delay_category}</Badge>
                              <Badge tone={healthBadge.tone}>{healthBadge.label}</Badge>
                              {a.eta_seconds !== null && (
                                <Badge tone="neutral">ETA {formatEta(a.eta_seconds)}</Badge>
                              )}
                              {a.remaining_distance_km !== null && (
                                <Badge tone="neutral">{a.remaining_distance_km} km left</Badge>
                              )}
                              <span className="ml-auto font-mono text-[10px] text-[var(--text-subtle)]">
                                Facts as of {formatTime(a.facts_as_of)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
