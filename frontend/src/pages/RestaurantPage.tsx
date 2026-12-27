import React, { useMemo, useState } from 'react';
import { CheckCircle2, PackageCheck, Search, UtensilsCrossed, XCircle } from 'lucide-react';
import { RoleGate } from '../components/RoleGate';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Input,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { api, ApiClientError } from '../lib/api';
import type { OrderStatus, OrderView } from '../lib/types';
import { formatInr, formatTime, isValidUuid, shortId } from '../lib/utils';

export function RestaurantPage() {
  return (
    <RoleGate allowed={['RESTAURANT']} portalName="Restaurant Portal">
      <RestaurantWorkspace />
    </RoleGate>
  );
}

function RestaurantWorkspace() {
  const { session, orders, recordOrder, addTimelineEvent } = useApp();
  const token = session!.token;
  const restaurantId = session!.id;

  const [lookupId, setLookupId] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const restaurantOrders = useMemo(
    () =>
      Object.values(orders)
        .filter((o) => o.restaurant_id === restaurantId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [orders, restaurantId],
  );

  const activeOrder: OrderView | null =
    (selectedId && orders[selectedId]) || restaurantOrders[0] || null;

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!isValidUuid(lookupId)) {
      setError('Enter a valid order UUID.');
      return;
    }
    setLoading(true);
    try {
      const order = await api.getOrder(token, lookupId.trim(), 'RESTAURANT');
      recordOrder(order);
      setSelectedId(order.id);
      setLookupId('');
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Unable to fetch order.');
    } finally {
      setLoading(false);
    }
  };

  const refreshOrder = async (orderId: string) => {
    setError(null);
    setLoading(true);
    try {
      const updated = await api.getOrder(token, orderId, 'RESTAURANT');
      recordOrder(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Refresh failed.');
    } finally {
      setLoading(false);
    }
  };

  const transition = async (orderId: string, status: OrderStatus) => {
    setError(null);
    setFeedback(null);
    setLoading(true);
    try {
      const updated = await api.updateOrderStatus(token, orderId, status, 'RESTAURANT');
      recordOrder(updated);
      setFeedback(
        status === 'READY'
          ? `Order ${shortId(orderId)} marked READY — ORDER_READY outbox event and dispatch job committed atomically.`
          : `Order ${shortId(orderId)} transitioned to ${status}.`,
      );
      addTimelineEvent(`RESTAURANT_${status}`, `Order ${shortId(orderId)}`, orderId);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.status === 429 && err.retryAfterSeconds !== null
            ? `${err.message} (Retry in ${err.retryAfterSeconds}s)`
            : `${err.code}: ${err.message}`
          : 'Transition failed.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Restaurant Portal</h1>
          <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
            Kitchen <span className="font-mono">{shortId(restaurantId)}</span> · Accept paid orders, mark READY to trigger async dispatch, or cancel when permitted.
          </p>
        </div>
        <form onSubmit={handleLookup} className="flex items-center gap-2">
          <Input
            placeholder="Lookup order UUID…"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            className="w-56 sm:w-72 font-mono text-xs"
          />
          <Button type="submit" size="sm" disabled={loading}>
            <Search className="h-3.5 w-3.5" />
            Lookup
          </Button>
        </form>
      </div>

      <Alert tone="info" title="Authorized session-scoped view">
        The backend does not expose a global incoming-order list endpoint. Orders placed in this browser session appear below, or look up any authorized order by UUID.
      </Alert>

      {error && <Alert tone="error">{error}</Alert>}
      {feedback && <Alert tone="success">{feedback}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Card>
            <CardHeader title={`Orders (${restaurantOrders.length})`} description="Accessible orders in this session" />
            <CardContent className="space-y-2">
              {restaurantOrders.length === 0 ? (
                <EmptyState
                  icon={<UtensilsCrossed className="h-5 w-5" />}
                  title="No kitchen orders yet"
                  description="Place an order via the Customer Portal or Demo Flow, or look up an order UUID above."
                />
              ) : (
                restaurantOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedId(o.id)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                      activeOrder?.id === o.id
                        ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-700/15'
                        : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium">{shortId(o.id)}</span>
                      <OrderStatusBadge status={o.status} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <PaymentStatusBadge status={o.payment_status} />
                      <span className="text-xs text-[var(--text-subtle)]">{formatInr(o.total)}</span>
                    </div>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-7">
          {!activeOrder ? (
            <Card>
              <CardContent className="py-16">
                <EmptyState
                  icon={<PackageCheck className="h-5 w-5" />}
                  title="Select an order"
                  description="Payment status and permitted kitchen transitions appear here."
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader
                title={<code className="font-mono text-xs">{activeOrder.id}</code>}
                description={`Updated ${formatTime(activeOrder.updated_at)} · Customer ${shortId(activeOrder.customer_id)}`}
                action={
                  <Button size="sm" variant="outline" disabled={loading} onClick={() => void refreshOrder(activeOrder.id)}>
                    Refresh
                  </Button>
                }
              />
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  <OrderStatusBadge status={activeOrder.status} />
                  <PaymentStatusBadge status={activeOrder.payment_status} />
                  <span className="ml-auto text-sm font-semibold">{formatInr(activeOrder.total)}</span>
                </div>

                {activeOrder.status === 'PLACED' && activeOrder.payment_status !== 'SUCCEEDED' && (
                  <Alert tone="warning" title="Payment required before acceptance">
                    The backend rejects <code>PLACED → ACCEPTED</code> with HTTP 409 until a verified HMAC-signed payment webhook succeeds.
                  </Alert>
                )}

                <div className="grid gap-2.5 sm:grid-cols-3">
                  <Button
                    disabled={
                      loading ||
                      activeOrder.status !== 'PLACED' ||
                      activeOrder.payment_status !== 'SUCCEEDED'
                    }
                    onClick={() => void transition(activeOrder.id, 'ACCEPTED')}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Accept Order
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={loading || activeOrder.status !== 'ACCEPTED'}
                    onClick={() => void transition(activeOrder.id, 'READY')}
                  >
                    <PackageCheck className="h-4 w-4" />
                    Mark READY
                  </Button>
                  <Button
                    variant="danger"
                    disabled={
                      loading ||
                      (activeOrder.status !== 'PLACED' && activeOrder.status !== 'ACCEPTED')
                    }
                    onClick={() => void transition(activeOrder.id, 'CANCELLED')}
                  >
                    <XCircle className="h-4 w-4" />
                    Cancel
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/50 p-4 text-xs">
                  <div>
                    <p className="text-[var(--text-subtle)]">Assigned Rider</p>
                    <p className="mt-0.5 font-mono">{activeOrder.rider_id ?? 'Unassigned'}</p>
                  </div>
                  <div>
                    <p className="text-[var(--text-subtle)]">Delivery Coordinates</p>
                    <p className="mt-0.5 font-mono">
                      {activeOrder.delivery_lat.toFixed(4)}, {activeOrder.delivery_lng.toFixed(4)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
