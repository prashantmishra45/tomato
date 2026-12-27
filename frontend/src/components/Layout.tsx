import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bike,
  Cpu,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Play,
  ShoppingBag,
  Sun,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn, shortId } from '../lib/utils';
import { Badge, Button, RoleBadge } from './ui';

const NAV_ITEMS = [
  { to: '/customer', label: 'Customer', icon: ShoppingBag },
  { to: '/restaurant', label: 'Restaurant', icon: UtensilsCrossed },
  { to: '/rider', label: 'Rider', icon: Bike },
  { to: '/ops', label: 'Operations', icon: LayoutDashboard },
  { to: '/engineering', label: 'Performance', icon: Activity },
  { to: '/architecture', label: 'Architecture', icon: Cpu },
  { to: '/demo', label: 'Demo Flow', icon: Play },
];

export function TomatoLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight text-[var(--text)]">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500 text-white shadow-xs">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.3">
          <circle cx="12" cy="13.5" r="7.5" fill="currentColor" fillOpacity="0.18" />
          <path d="M12 6c0-2 1.5-3.2 3-3.2M12 6c0-1.5-1.2-2.6-2.5-2.6" strokeLinecap="round" />
          <path d="M8.5 13.5h2.2l1.2-2.5 1.7 5 1.2-2.5h1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {!compact && (
        <span className="text-[15px]">
          Tomato <span className="text-brand-500">Live</span>
        </span>
      )}
    </span>
  );
}

export function HealthPill() {
  const { healthStatus } = useApp();
  if (healthStatus === 'UP') {
    return (
      <Badge tone="green" className="font-mono text-[11px]">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        API UP
      </Badge>
    );
  }
  if (healthStatus === 'CHECKING') {
    return (
      <Badge tone="neutral" className="font-mono text-[11px]">
        <span className="h-1.5 w-1.5 rounded-full bg-stone-400 animate-pulse" />
        Checking…
      </Badge>
    );
  }
  return (
    <Badge tone="red" className="font-mono text-[11px]">
      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
      {healthStatus === 'DOWN' ? 'API DOWN' : 'API Offline'}
    </Badge>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme, session, logout } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex items-center gap-3 xl:gap-4 min-w-0">
            <Link to="/" className="shrink-0" onClick={() => setMobileOpen(false)}>
              <TomatoLogo />
            </Link>
            <nav className="hidden xl:flex items-center gap-0.5 min-w-0" aria-label="Main navigation">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                      isActive
                        ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-200'
                        : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]',
                    )
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block shrink-0">
              <HealthPill />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {session ? (
              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <RoleBadge role={session.role} />
                <span
                  className="font-mono text-[11px] text-[var(--text-subtle)] hidden 2xl:inline"
                  title={session.id}
                >
                  {shortId(session.id)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    logout();
                    navigate('/');
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </Button>
              </div>
            ) : (
              <Link to="/auth" className="hidden sm:inline-flex shrink-0">
                <Button size="sm" variant="primary">
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in
                </Button>
              </Link>
            )}

            <button
              type="button"
              className="xl:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] cursor-pointer"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="xl:hidden border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
              <HealthPill />
              {session ? (
                <div className="flex items-center gap-2">
                  <RoleBadge role={session.role} />
                  <span className="font-mono text-[11px] text-[var(--text-subtle)] hidden sm:inline">
                    {shortId(session.id)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      logout();
                      setMobileOpen(false);
                      navigate('/');
                    }}
                  >
                    Sign out
                  </Button>
                </div>
              ) : (
                <Link to="/auth" onClick={() => setMobileOpen(false)}>
                  <Button size="sm">Sign in</Button>
                </Link>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium',
                      isActive
                        ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-200'
                        : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)]',
                    )
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </NavLink>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface)] mt-12">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-6 text-xs text-[var(--text-subtle)]">
          <div className="flex items-center gap-3">
            <TomatoLogo compact />
            <span>Tomato Live · AccioJob India AI Open Round 2</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a href="/docs" target="_blank" rel="noreferrer" className="hover:text-[var(--text)]">
              Swagger API Docs
            </a>
            <a
              href="https://github.com/prashantmishra45/tomato"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--text)]"
            >
              GitHub Repository
            </a>
            <Link to="/engineering" className="hover:text-[var(--text)]">
              Benchmarks
            </Link>
            <Link to="/architecture" className="hover:text-[var(--text)]">
              Architecture
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
