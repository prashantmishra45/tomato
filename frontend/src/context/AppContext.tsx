import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setApiHooks } from '../lib/api';
import type {
  EvalActor,
  Identity,
  OperationLogEntry,
  OrderView,
  Role,
  Session,
} from '../lib/types';
import { isJwtExpired } from '../lib/utils';

export interface DemoSession {
  createdAt: string;
  near: { lat: number; lng: number };
  riderCapacity: number;
  customers: EvalActor[];
  restaurants: EvalActor[];
  riders: EvalActor[];
}

export interface RiderTrackPoint {
  riderId: string;
  lat: number;
  lng: number;
  online: boolean;
  lastSeen: string;
}

interface AppState {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  session: Session | null;
  authReady: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  setSession: (next: Session | null) => void;
  logout: (notice?: string) => void;
  demoSession: DemoSession | null;
  setDemoSession: (demo: DemoSession | null) => void;
  switchDemoActor: (role: Role, actor: EvalActor) => void;
  orders: Record<string, OrderView>;
  recordOrder: (order: OrderView) => void;
  riderPoints: Record<string, RiderTrackPoint>;
  recordRiderPoint: (point: RiderTrackPoint) => void;
  timelineEvents: { id: string; timestamp: string; label: string; detail: string; orderId?: string }[];
  addTimelineEvent: (label: string, detail: string, orderId?: string) => void;
  operationLog: OperationLogEntry[];
  clearOperationLog: () => void;
  healthStatus: 'UP' | 'DOWN' | 'CHECKING' | 'UNREACHABLE';
  refreshHealth: () => Promise<void>;
}

interface PersistedOpsState {
  orders: Record<string, OrderView>;
  riderPoints: Record<string, RiderTrackPoint>;
  timelineEvents: { id: string; timestamp: string; label: string; detail: string; orderId?: string }[];
  operationLog: OperationLogEntry[];
}

const STORAGE_SESSION = 'tl_session_v1';
const STORAGE_THEME = 'tl_theme_v1';
const STORAGE_DEMO = 'tl_demo_v1';
const STORAGE_OPS_PREFIX = 'tl_ops_v1:';

const EMPTY_OPS: PersistedOpsState = {
  orders: {},
  riderPoints: {},
  timelineEvents: [],
  operationLog: [],
};

const AppContext = createContext<AppState | null>(null);

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeSessionJson(key: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function clearAllOpsStorage() {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(STORAGE_OPS_PREFIX)) toRemove.push(key);
    }
    for (const key of toRemove) sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function demoContainsActor(demo: DemoSession | null, id: string): boolean {
  if (!demo) return false;
  return (
    demo.customers.some((a) => a.id === id) ||
    demo.restaurants.some((a) => a.id === id) ||
    demo.riders.some((a) => a.id === id)
  );
}

function opsScopeKey(session: Session | null, demo: DemoSession | null): string | null {
  if (demo && (!session || demoContainsActor(demo, session.id))) {
    return `${STORAGE_OPS_PREFIX}demo:${demo.createdAt}`;
  }
  if (session) return `${STORAGE_OPS_PREFIX}user:${session.id}`;
  return null;
}

function loadOps(scope: string | null): PersistedOpsState {
  if (!scope) return EMPTY_OPS;
  const parsed = readJson<Partial<PersistedOpsState>>(scope);
  if (!parsed) return EMPTY_OPS;
  return {
    orders: parsed.orders && typeof parsed.orders === 'object' ? parsed.orders : {},
    riderPoints: parsed.riderPoints && typeof parsed.riderPoints === 'object' ? parsed.riderPoints : {},
    timelineEvents: Array.isArray(parsed.timelineEvents) ? parsed.timelineEvents.slice(0, 80) : [],
    operationLog: Array.isArray(parsed.operationLog) ? parsed.operationLog.slice(0, 60) : [],
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME);
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const initialSession = (() => {
    const saved = readJson<Session>(STORAGE_SESSION);
    if (saved && saved.token && !isJwtExpired(saved.token)) return saved;
    writeSessionJson(STORAGE_SESSION, null);
    return null;
  })();

  const initialDemo = (() => {
    const saved = readJson<DemoSession>(STORAGE_DEMO);
    if (!saved) return null;
    if (initialSession && !demoContainsActor(saved, initialSession.id)) {
      writeSessionJson(STORAGE_DEMO, null);
      return null;
    }
    if (!initialSession) {
      writeSessionJson(STORAGE_DEMO, null);
      clearAllOpsStorage();
      return null;
    }
    return saved;
  })();

  const initialScope = opsScopeKey(initialSession, initialDemo);
  const initialOps = loadOps(initialScope);

  const [session, setSessionState] = useState<Session | null>(initialSession);
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [demoSession, setDemoSessionState] = useState<DemoSession | null>(initialDemo);
  const [orders, setOrders] = useState<Record<string, OrderView>>(initialOps.orders);
  const [riderPoints, setRiderPoints] = useState<Record<string, RiderTrackPoint>>(initialOps.riderPoints);
  const [timelineEvents, setTimelineEvents] = useState<
    { id: string; timestamp: string; label: string; detail: string; orderId?: string }[]
  >(initialOps.timelineEvents);
  const [operationLog, setOperationLog] = useState<OperationLogEntry[]>(initialOps.operationLog);
  const [healthStatus, setHealthStatus] = useState<'UP' | 'DOWN' | 'CHECKING' | 'UNREACHABLE'>(
    'CHECKING',
  );

  const activeScope = opsScopeKey(session, demoSession);

  useEffect(() => {
    if (!activeScope) return;
    writeSessionJson(activeScope, {
      orders: Object.fromEntries(Object.entries(orders).slice(-50)),
      riderPoints,
      timelineEvents: timelineEvents.slice(0, 80),
      operationLog: operationLog.slice(0, 60),
    } satisfies PersistedOpsState);
  }, [activeScope, orders, riderPoints, timelineEvents, operationLog]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_THEME, theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const resetOpsState = useCallback(() => {
    setOrders({});
    setRiderPoints({});
    setTimelineEvents([]);
    setOperationLog([]);
  }, []);

  const setSession = useCallback(
    (next: Session | null) => {
      setAuthNotice(null);
      if (!next) {
        setSessionState(null);
        setDemoSessionState(null);
        writeSessionJson(STORAGE_SESSION, null);
        writeSessionJson(STORAGE_DEMO, null);
        clearAllOpsStorage();
        resetOpsState();
        return;
      }

      const belongsToDemo = demoContainsActor(demoSession, next.id);
      if (!belongsToDemo && session?.id !== next.id) {
        // Switching to a different non-demo account must never inherit prior operational data
        setDemoSessionState(null);
        writeSessionJson(STORAGE_DEMO, null);
        clearAllOpsStorage();
        const nextOps = loadOps(`${STORAGE_OPS_PREFIX}user:${next.id}`);
        setOrders(nextOps.orders);
        setRiderPoints(nextOps.riderPoints);
        setTimelineEvents(nextOps.timelineEvents);
        setOperationLog(nextOps.operationLog);
      }

      setSessionState(next);
      writeSessionJson(STORAGE_SESSION, next);
    },
    [demoSession, session?.id, resetOpsState],
  );

  const logout = useCallback(
    (notice?: string) => {
      setSessionState(null);
      setDemoSessionState(null);
      writeSessionJson(STORAGE_SESSION, null);
      writeSessionJson(STORAGE_DEMO, null);
      clearAllOpsStorage();
      resetOpsState();
      setAuthNotice(notice ?? null);
    },
    [resetOpsState],
  );

  const setDemoSession = useCallback(
    (demo: DemoSession | null) => {
      clearAllOpsStorage();
      resetOpsState();
      setDemoSessionState(demo);
      writeSessionJson(STORAGE_DEMO, demo);
    },
    [resetOpsState],
  );

  const switchDemoActor = useCallback(
    (role: Role, actor: EvalActor) => {
      if (isJwtExpired(actor.token)) {
        setAuthNotice('This demo actor token has expired. Provision a fresh demo session.');
        return;
      }
      setAuthNotice(null);
      const next: Session = { id: actor.id, role, token: actor.token };
      setSessionState(next);
      writeSessionJson(STORAGE_SESSION, next);
    },
    [],
  );

  const addTimelineEvent = useCallback((label: string, detail: string, orderId?: string) => {
    setTimelineEvents((prev) => [
      { id: `${Date.now()}-${Math.random()}`, timestamp: new Date().toISOString(), label, detail, orderId },
      ...prev.slice(0, 79),
    ]);
  }, []);

  const recordOrder = useCallback((order: OrderView) => {
    setOrders((prev) => ({ ...prev, [order.id]: order }));
  }, []);

  const recordRiderPoint = useCallback((point: RiderTrackPoint) => {
    setRiderPoints((prev) => ({ ...prev, [point.riderId]: point }));
  }, []);

  const clearOperationLog = useCallback(() => setOperationLog([]), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  useEffect(() => {
    setApiHooks({
      onOperation: (entry) => {
        setOperationLog((prev) => [entry, ...prev.slice(0, 59)]);
      },
      onUnauthorized: (rejectedToken) => {
        setSessionState((current) => {
          if (current && current.token === rejectedToken) {
            setDemoSessionState(null);
            writeSessionJson(STORAGE_SESSION, null);
            writeSessionJson(STORAGE_DEMO, null);
            clearAllOpsStorage();
            resetOpsState();
            setAuthNotice('Your session expired or was rejected (HTTP 401). Please sign in again.');
            return null;
          }
          return current;
        });
      },
    });
  }, [resetOpsState]);

  // Validate persisted session against GET /api/auth/me once on load
  useEffect(() => {
    let active = true;
    const validate = async () => {
      if (!session) {
        if (active) setAuthReady(true);
        return;
      }
      if (isJwtExpired(session.token)) {
        if (active) {
          logout('Your previous session expired. Please sign in again.');
          setAuthReady(true);
        }
        return;
      }
      try {
        const identity: Identity = await api.me(session.token, session.role);
        if (active) {
          if (identity.id !== session.id || identity.role !== session.role) {
            setSession({ id: identity.id, role: identity.role, token: session.token });
          }
          setAuthReady(true);
        }
      } catch {
        if (active) setAuthReady(true);
      }
    };
    void validate();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const res = await api.health();
      setHealthStatus(res.status === 'UP' ? 'UP' : 'DOWN');
    } catch {
      setHealthStatus('UNREACHABLE');
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = setInterval(() => {
      void refreshHealth();
    }, 30000);
    return () => clearInterval(timer);
  }, [refreshHealth]);

  const value = useMemo<AppState>(
    () => ({
      theme,
      toggleTheme,
      session,
      authReady,
      authNotice,
      clearAuthNotice,
      setSession,
      logout,
      demoSession,
      setDemoSession,
      switchDemoActor,
      orders,
      recordOrder,
      riderPoints,
      recordRiderPoint,
      timelineEvents,
      addTimelineEvent,
      operationLog,
      clearOperationLog,
      healthStatus,
      refreshHealth,
    }),
    [
      theme,
      toggleTheme,
      session,
      authReady,
      authNotice,
      clearAuthNotice,
      setSession,
      logout,
      demoSession,
      setDemoSession,
      switchDemoActor,
      orders,
      recordOrder,
      riderPoints,
      recordRiderPoint,
      timelineEvents,
      addTimelineEvent,
      operationLog,
      clearOperationLog,
      healthStatus,
      refreshHealth,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
