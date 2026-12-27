import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  LocateFixed,
  Navigation,
  Package,
  Power,
  RefreshCw,
} from 'lucide-react';
import { RoleGate } from '../components/RoleGate';
import { TrackingMap, type MapMarker } from '../components/TrackingMap';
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
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { api, ApiClientError } from '../lib/api';
import { DEFAULT_CENTER, DEFAULT_DELIVERY } from '../lib/data';
import type { OrderView, PendingOffer } from '../lib/types';
import { formatTime, shortId } from '../lib/utils';

export function RiderPage() {
  return (
    <RoleGate allowed={['RIDER']} portalName="Rider Portal">
      <RiderWorkspace />
    </RoleGate>
  );
}

function RiderWorkspace() {
  const {
    session,
    demoSession,
    orders,
    recordOrder,
    riderPoints,
    recordRiderPoint,
    addTimelineEvent,
  } = useApp();
  const token = session!.token;
  const riderId = session!.id;

  const demoActor = demoSession?.riders.find((r) => r.id === riderId);
  const lastKnown = riderPoints[riderId];

  const [lat, setLat] = useState(String(lastKnown?.lat ?? DEFAULT_CENTER.lat));
  const [lng, setLng] = useState(String(lastKnown?.lng ?? DEFAULT_CENTER.lng));
  const [onlineMode, setOnlineMode] = useState(false);
  const [simulateMove, setSimulateMove] = useState(false);
  const [lastHeartbeat, setLastHeartbeat] = useState<string | null>(lastKnown?.lastSeen ?? null);
  const [offers, setOffers] = useState<PendingOffer[]>([]);
  const [offerFirstSeen, setOfferFirstSeen] = useState<Record<string, number>>({});
  const [nowTick, setNowTick] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const simStepRef = useRef(0);
  const coordsRef = useRef({ lat: Number(lat), lng: Number(lng) });
  coordsRef.current = { lat: Number(lat), lng: Number(lng) };

  const assignedOrders = useMemo<OrderView[]>(
    () =>
      Object.values(orders)
        .filter((o) => o.rider_id === riderId)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    [orders, riderId],
  );

  const sendPing = useCallback(
    async (nextLat: number, nextLng: number) => {
      try {
        const res = await api.pingLocation(token, riderId, nextLat, nextLng);
        setLastHeartbeat(res.last_seen);
        recordRiderPoint({
          riderId,
          lat: res.lat,
          lng: res.lng,
          online: res.online,
          lastSeen: res.last_seen,
        });
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.status === 429 && err.retryAfterSeconds !== null
              ? `${err.message} (Retry in ${err.retryAfterSeconds}s)`
              : `${err.code}: ${err.message}`
            : 'Location ping failed.',
        );
      }
    },
    [token, riderId, recordRiderPoint],
  );

  const pollOffers = useCallback(async () => {
    try {
      const res = await api.getOffers(token, riderId);
      setOffers(res.offers);
      setOfferFirstSeen((prev) => {
        const next: Record<string, number> = {};
        const now = Date.now();
        for (const o of res.offers) {
          next[o.offer_id] = prev[o.offer_id] ?? now;
        }
        return next;
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 429) {
        setError(`${err.message}${err.retryAfterSeconds ? ` (Retry in ${err.retryAfterSeconds}s)` : ''}`);
      }
    }
  }, [token, riderId]);

  // Automatic 5s heartbeat ping + offer polling only while onlineMode is active
  useEffect(() => {
    if (!onlineMode) return;
    void sendPing(coordsRef.current.lat, coordsRef.current.lng);
    void pollOffers();

    const pingTimer = setInterval(() => {
      let nextLat = coordsRef.current.lat;
      let nextLng = coordsRef.current.lng;
      if (simulateMove) {
        simStepRef.current += 1;
        // Move gradually toward default delivery coordinates (clearly labeled simulation)
        const targetLat = DEFAULT_DELIVERY.lat;
        const targetLng = DEFAULT_DELIVERY.lng;
        nextLat = nextLat + (targetLat - nextLat) * 0.25;
        nextLng = nextLng + (targetLng - nextLng) * 0.25;
        setLat(nextLat.toFixed(6));
        setLng(nextLng.toFixed(6));
      }
      void sendPing(nextLat, nextLng);
    }, 5000);

    const offerTimer = setInterval(() => {
      void pollOffers();
    }, 2500);

    return () => {
      clearInterval(pingTimer);
      clearInterval(offerTimer);
    };
  }, [onlineMode, simulateMove, sendPing, pollOffers]);

  useEffect(() => {
    if (offers.length === 0) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [offers.length]);

  const useBrowserGeo = () => {
    if (!navigator.geolocation) {
      setError('Browser geolocation is unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        setLat(String(nextLat));
        setLng(String(nextLng));
        setSimulateMove(false);
        void sendPing(nextLat, nextLng);
      },
      () => setError('Geolocation permission denied. Use manual coordinates or GPS simulation.'),
      { timeout: 8000 },
    );
  };

  const handleAccept = async (offer: PendingOffer) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const assignment = await api.acceptOffer(token, riderId, offer.offer_id);
      const order = await api.getOrder(token, assignment.order_id, 'RIDER');
      recordOrder(order);
      setOffers((prev) => prev.filter((o) => o.offer_id !== offer.offer_id));
      setFeedback(`Accepted offer! Assigned to order ${shortId(order.id)}.`);
      addTimelineEvent('OFFER_ACCEPTED', `Rider ${shortId(riderId)} → Order ${shortId(order.id)}`, order.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : 'Offer acceptance failed (may be expired or already assigned).',
      );
      void pollOffers();
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (orderId: string, nextStatus: 'PICKED_UP' | 'DELIVERED') => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.updateOrderStatus(token, orderId, nextStatus, 'RIDER');
      recordOrder(updated);
      setFeedback(
        nextStatus === 'DELIVERED'
          ? `Order ${shortId(orderId)} delivered and rider slot released atomically.`
          : `Order ${shortId(orderId)} marked PICKED_UP.`,
      );
      addTimelineEvent(`RIDER_${nextStatus}`, `Order ${shortId(orderId)}`, orderId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Transition failed.');
    } finally {
      setBusy(false);
    }
  };

  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    const curLat = Number(lat);
    const curLng = Number(lng);
    if (Number.isFinite(curLat) && Number.isFinite(curLng)) {
      list.push({
        id: riderId,
        lat: curLat,
        lng: curLng,
        label: `You (${onlineMode ? 'online' : 'paused'})`,
        kind: onlineMode ? 'rider' : 'offline',
      });
    }
    const active = assignedOrders.find((o) => o.status === 'READY' || o.status === 'PICKED_UP');
    if (active) {
      list.push({
        id: 'delivery',
        lat: active.delivery_lat,
        lng: active.delivery_lng,
        label: `Delivery (${shortId(active.id)})`,
        kind: 'delivery',
      });
    }
    return list;
  }, [lat, lng, riderId, onlineMode, assignedOrders]);

  const activeCount = assignedOrders.filter(
    (o) => o.status === 'READY' || o.status === 'PICKED_UP',
  ).length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rider Portal</h1>
          <p className="mt-0.5 text-sm text-[var(--text-subtle)]">
            Rider <span className="font-mono">{shortId(riderId)}</span>
            {demoActor?.capacity ? ` · Configured capacity: ${demoActor.capacity}` : ''}
            {` · Session active: ${activeCount}`}
          </p>
        </div>
        <Button
          variant={onlineMode ? 'danger' : 'primary'}
          onClick={() => setOnlineMode((v) => !v)}
        >
          <Power className="h-4 w-4" />
          {onlineMode ? 'Stop Pings (Go Offline)' : 'Go Online (5s Pings)'}
        </Button>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {feedback && <Alert tone="success">{feedback}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-5">
          <Card>
            <CardHeader
              title="Location & Heartbeat"
              description="Redis GEO updates via POST /api/riders/{id}/location. Offline cutoff is 60s."
              action={
                <Badge tone={onlineMode ? 'green' : 'neutral'}>
                  {onlineMode ? 'Pinging every 5s' : 'Paused'}
                </Badge>
              }
            />
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Latitude">
                  <Input
                    type="number"
                    step="any"
                    min={-85.05112878}
                    max={85.05112878}
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                  />
                </Field>
                <Field label="Longitude">
                  <Input
                    type="number"
                    step="any"
                    min={-180}
                    max={180}
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => void sendPing(Number(lat), Number(lng))}>
                  <Navigation className="h-3.5 w-3.5" />
                  Send Ping Now
                </Button>
                <Button size="sm" variant="outline" onClick={useBrowserGeo}>
                  <LocateFixed className="h-3.5 w-3.5" />
                  Browser GPS
                </Button>
                <Button
                  size="sm"
                  variant={simulateMove ? 'primary' : 'outline'}
                  onClick={() => setSimulateMove((v) => !v)}
                >
                  {simulateMove ? 'Simulation: ON' : 'Simulate Movement'}
                </Button>
              </div>

              {simulateMove && (
                <Alert tone="warning" title="GPS simulation mode active">
                  Coordinates drift toward the demo delivery point every 5 seconds while online. Disable to stop simulated movement.
                </Alert>
              )}

              <p className="text-xs text-[var(--text-subtle)]">
                Last server heartbeat (Redis TIME):{' '}
                <span className="font-mono text-[var(--text)]">{formatTime(lastHeartbeat)}</span>
              </p>

              <TrackingMap markers={markers} height="240px" showLines={assignedOrders.length > 0} />
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-6 space-y-5">
          <Card>
            <CardHeader
              title={`Pending Offers (${offers.length})`}
              description="Offer expiry is enforced server-side (30s default)."
              action={
                <Button size="sm" variant="ghost" onClick={() => void pollOffers()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Poll
                </Button>
              }
            />
            <CardContent className="space-y-2.5">
              {offers.length === 0 ? (
                <EmptyState
                  icon={<Bike className="h-5 w-5" />}
                  title="No pending offers"
                  description={
                    onlineMode
                      ? 'Polling every 2.5s for nearest-rider dispatch offers…'
                      : 'Go online above to receive dispatch offers.'
                  }
                />
              ) : (
                offers.map((offer) => {
                  const elapsedSec = Math.floor(
                    (nowTick - (offerFirstSeen[offer.offer_id] ?? nowTick)) / 1000,
                  );
                  const approxRemaining = Math.max(0, 30 - elapsedSec);
                  return (
                    <div
                      key={offer.offer_id}
                      className="rounded-xl border border-brand-200 bg-brand-50/40 dark:border-brand-700/40 dark:bg-brand-700/10 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          Order <code className="font-mono">{shortId(offer.order_id)}</code>
                        </span>
                        <Badge tone="amber">~{approxRemaining}s approx.</Badge>
                      </div>
                      <p className="text-[11px] text-[var(--text-subtle)]">
                        Offer <code className="font-mono">{shortId(offer.offer_id)}</code> · Timer is approximate from first poll (API omits exact <code>expires_at</code>).
                      </p>
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={busy}
                        onClick={() => void handleAccept(offer)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Accept Offer
                      </Button>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title={`Assigned Orders (${assignedOrders.length})`}
              description="Accepted during this session."
            />
            <CardContent className="space-y-2.5">
              {assignedOrders.length === 0 ? (
                <EmptyState
                  icon={<Package className="h-5 w-5" />}
                  title="No assigned orders"
                  description="Accepted offers appear here with pickup and delivery controls."
                />
              ) : (
                assignedOrders.map((o) => (
                  <div key={o.id} className="rounded-lg border border-[var(--border)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs font-medium">{shortId(o.id)}</code>
                      <OrderStatusBadge status={o.status} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy || o.status !== 'READY'}
                        onClick={() => void handleTransition(o.id, 'PICKED_UP')}
                      >
                        Pick Up
                      </Button>
                      <Button
                        size="sm"
                        disabled={busy || o.status !== 'PICKED_UP'}
                        onClick={() => void handleTransition(o.id, 'DELIVERED')}
                      >
                        Deliver
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
