import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api, ApiClientError } from '../lib/api';
import { DEFAULT_CENTER } from '../lib/data';
import type { Role } from '../lib/types';
import { Alert, Button, Card, CardContent, CardHeader, Field, Input } from '../components/ui';

const ROLE_HOME: Record<Role, string> = {
  CUSTOMER: '/customer',
  RESTAURANT: '/restaurant',
  RIDER: '/rider',
  ADMIN: '/ops',
};

export function AuthPage() {
  const [params] = useSearchParams();
  const initialRole = params.get('role');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Exclude<Role, 'ADMIN'>>(
    initialRole === 'RESTAURANT' || initialRole === 'RIDER' ? initialRole : 'CUSTOMER',
  );
  const [capacity, setCapacity] = useState('2');
  const [lat, setLat] = useState(String(DEFAULT_CENTER.lat));
  const [lng, setLng] = useState(String(DEFAULT_CENTER.lng));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const { setSession, authNotice } = useApp();
  const navigate = useNavigate();

  const utf8Length = (value: string) => new TextEncoder().encode(value).length;

  const validateForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errs.email = 'Email address is required.';
    } else if (trimmedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errs.email = 'Enter a valid email address (max 254 characters).';
    }

    if (!password) {
      errs.password = 'Password is required.';
    } else if (mode === 'register' && password.length < 10) {
      errs.password = 'Password must be at least 10 characters.';
    } else if (utf8Length(password) > 72) {
      errs.password = 'Password must not exceed 72 UTF-8 bytes.';
    }

    if (mode === 'register' && role === 'RIDER') {
      const cap = Number(capacity);
      if (!capacity.trim() || !Number.isInteger(cap) || cap < 1 || cap > 20) {
        errs.capacity = 'Capacity must be a whole number from 1 to 20.';
      }
    }

    if (mode === 'register' && role === 'RESTAURANT') {
      const parsedLat = Number(lat);
      const parsedLng = Number(lng);
      if (!lat.trim() || !Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
        errs.lat = 'Latitude must be between -90 and 90.';
      }
      if (!lng.trim() || !Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
        errs.lng = 'Longitude must be between -180 and 180.';
      }
    }
    return errs;
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setPassword('');
    setError(null);
    setFieldErrors({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const session =
        mode === 'login'
          ? await api.login(email.trim(), password)
          : await api.register({
              email: email.trim(),
              password,
              role,
              ...(role === 'RIDER' ? { capacity: Number(capacity) } : {}),
              ...(role === 'RESTAURANT' ? { lat: Number(lat), lng: Number(lng) } : {}),
            });
      setSession(session);
      navigate(ROLE_HOME[session.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(
          err.status === 429 && err.retryAfterSeconds !== null
            ? `${err.message} (Retry after ${err.retryAfterSeconds}s)`
            : `${err.code}: ${err.message}`,
        );
      } else {
        setError('Unable to reach authentication server.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 animate-fade-in">
      <Card>
        <CardHeader
          title={mode === 'login' ? 'Sign in to Tomato Live' : 'Create an account'}
          description={
            mode === 'login'
              ? 'Authenticate with any CUSTOMER, RESTAURANT, RIDER, or existing ADMIN account.'
              : 'Public registration supports CUSTOMER, RESTAURANT, and RIDER roles only.'
          }
        />
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-muted)] p-1 border border-[var(--border)]">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-md py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                mode === 'login'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-subtle)] hover:text-[var(--text)]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-md py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                mode === 'register'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-subtle)] hover:text-[var(--text)]'
              }`}
            >
              Register
            </button>
          </div>

          {authNotice && <Alert tone="warning">{authNotice}</Alert>}
          {error && <Alert tone="error">{error}</Alert>}

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <Field label="Email address *" error={fieldErrors.email}>
              <Input
                type="email"
                required
                aria-invalid={Boolean(fieldErrors.email)}
                maxLength={254}
                autoComplete="email"
                placeholder="you@example.org"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
                }}
              />
            </Field>
            <Field
              label="Password *"
              hint={mode === 'register' ? '10–72 characters (max 72 UTF-8 bytes).' : undefined}
              error={fieldErrors.password}
            >
              <Input
                type="password"
                required
                aria-invalid={Boolean(fieldErrors.password)}
                minLength={mode === 'register' ? 10 : 1}
                maxLength={72}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
                }}
              />
            </Field>

            {mode === 'register' && (
              <>
                <Field label="Account role *">
                  <select
                    required
                    value={role}
                    onChange={(e) => {
                      setRole(e.target.value as Exclude<Role, 'ADMIN'>);
                      setFieldErrors({});
                    }}
                    className="h-9.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  >
                    <option value="CUSTOMER">CUSTOMER — Place orders, track & ask AI support</option>
                    <option value="RESTAURANT">RESTAURANT — Accept paid orders & mark READY</option>
                    <option value="RIDER">RIDER — Ping GPS, accept offers & deliver</option>
                  </select>
                </Field>

                {role === 'RIDER' && (
                  <Field
                    label="Rider capacity (1–20) *"
                    hint="Maximum simultaneous active + pending orders."
                    error={fieldErrors.capacity}
                  >
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      required
                      aria-invalid={Boolean(fieldErrors.capacity)}
                      value={capacity}
                      onChange={(e) => {
                        setCapacity(e.target.value);
                        if (fieldErrors.capacity) setFieldErrors((p) => ({ ...p, capacity: '' }));
                      }}
                    />
                  </Field>
                )}

                {role === 'RESTAURANT' && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Pickup Latitude *" error={fieldErrors.lat}>
                      <Input
                        type="number"
                        step="any"
                        min={-90}
                        max={90}
                        required
                        aria-invalid={Boolean(fieldErrors.lat)}
                        value={lat}
                        onChange={(e) => {
                          setLat(e.target.value);
                          if (fieldErrors.lat) setFieldErrors((p) => ({ ...p, lat: '' }));
                        }}
                      />
                    </Field>
                    <Field label="Pickup Longitude *" error={fieldErrors.lng}>
                      <Input
                        type="number"
                        step="any"
                        min={-180}
                        max={180}
                        required
                        aria-invalid={Boolean(fieldErrors.lng)}
                        value={lng}
                        onChange={(e) => {
                          setLng(e.target.value);
                          if (fieldErrors.lng) setFieldErrors((p) => ({ ...p, lng: '' }));
                        }}
                      />
                    </Field>
                  </div>
                )}
              </>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading
                ? 'Submitting…'
                : mode === 'login'
                  ? 'Sign in'
                  : `Register as ${role}`}
            </Button>
          </form>

          <p className="flex items-center gap-1.5 pt-2 text-[11px] text-[var(--text-subtle)] border-t border-[var(--border)]">
            <Lock className="h-3 w-3 shrink-0" />
            JWTs are stored only in session storage (never in URLs or logs). Public ADMIN registration is blocked server-side.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
