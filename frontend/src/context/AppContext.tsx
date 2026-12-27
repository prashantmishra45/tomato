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

const STORAGE_SESSION = 'tl_session_v1';
const STORAGE_THEME = 'tl_theme_v1';
const STORAGE_DEMO = 'tl_demo_v1';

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

  const [session, setSessionState] = useState<Session | null>(() => {
    const saved = readJson<Session>(STORAGE_SESSION);
    if (saved && saved.token && !isJwtExpired(saved.token)) return saved;
    writeSessionJson(STORAGE_SESSION, null);
    return null;
  });
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [demoSession, setDemoSessionState] = useState<DemoSession | null>(() =>
    readJson<DemoSession>(STORAGE_DEMO),
  );
  const [orders, setOrders] = useState<Record<string, OrderView>>({});
  const [riderPoints, setRiderPoints] = useState<Record<string, RiderTrackPoint>>({});
  const [timelineEvents, setTimelineEvents] = useState<
    { id: string; timestamp: string; label: string; detail: string; orderId?: string }[]
  >([]);
  const [operationLog, setOperationLog] = useState<OperationLogEntry[]>([]);
  const [healthStatus, setHealthStatus] = useState<'UP' | 'DOWN' | 'CHECKING' | 'UNREACHABLE'>(
    'CHECKING',
  );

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

  const setSession = useCallback((next: Session | null) => {
    setSessionState(next);
    setAuthNotice(null);
    writeSessionJson(STORAGE_SESSION, next);
  }, []);

  const logout = useCallback((notice?: string) => {
    setSessionState(null);
    writeSessionJson(STORAGE_SESSION, null);
    setAuthNotice(notice ?? null);
  }, []);

  const setDemoSession = useCallback((demo: DemoSession | null) => {
    setDemoSessionState(demo);
    writeSessionJson(STORAGE_DEMO, demo);
  }, []);

  const switchDemoActor = useCallback(
    (role: Role, actor: EvalActor) => {
      if (isJwtExpired(actor.token)) {
        setAuthNotice('This demo actor token has expired. Provision a fresh demo session.');
        return;
      }
      setSession({ id: actor.id, role, token: actor.token });
    },
    [setSession],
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
            writeSessionJson(STORAGE_SESSION, null);
            setAuthNotice('Your session expired or was rejected (HTTP 401). Please sign in again.');
            return null;
          }
          return current;
        });
      },
    });
  }, []);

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
