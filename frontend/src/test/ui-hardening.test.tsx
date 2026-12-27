import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider, useApp } from '../context/AppContext';
import { AuthPage } from '../pages/AuthPage';
import { getSupportHealthBadge } from '../pages/CustomerPage';
import { DemoPage } from '../pages/DemoPage';
import { WebhookHelper } from '../components/WebhookHelper';
import type { OrderView } from '../lib/types';

function makeJwt(sub: string, role: string, expOffsetSec = 3600): string {
  const b64 = (obj: object) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role, exp: Math.floor(Date.now() / 1000) + expOffsetSec })}.sig`;
}

const sampleOrder: OrderView = {
  id: '11111111-1111-1111-1111-111111111111',
  status: 'PLACED',
  total: 500,
  payment_status: 'PENDING',
  customer_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  restaurant_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  delivery_lat: 23.35,
  delivery_lng: 85.32,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  rider_id: null,
};

function SessionHarness() {
  const { session, orders, setSession, recordOrder, logout, setDemoSession } = useApp();
  return (
    <div>
      <span data-testid="session-id">{session?.id ?? 'none'}</span>
      <span data-testid="order-count">{Object.keys(orders).length}</span>
      <button onClick={() => setSession({ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', role: 'CUSTOMER', token: makeJwt('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CUSTOMER') })}>
        LoginA
      </button>
      <button onClick={() => setSession({ id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', role: 'CUSTOMER', token: makeJwt('cccccccc-cccc-cccc-cccc-cccccccccccc', 'CUSTOMER') })}>
        LoginB
      </button>
      <button onClick={() => recordOrder(sampleOrder)}>RecordOrder</button>
      <button onClick={() => logout()}>Logout</button>
      <button
        onClick={() =>
          setDemoSession({
            createdAt: '2026-12-27T07:00:00Z',
            near: { lat: 23.3441, lng: 85.3096 },
            riderCapacity: 2,
            customers: [{ id: 'c1-id', token: makeJwt('c1-id', 'CUSTOMER') }],
            restaurants: [{ id: 'k1-id', token: makeJwt('k1-id', 'RESTAURANT') }],
            riders: [
              { id: 'r1-id', token: makeJwt('r1-id', 'RIDER'), capacity: 2 },
              { id: 'r2-id', token: makeJwt('r2-id', 'RIDER'), capacity: 2 },
            ],
          })
        }
      >
        SeedDemo
      </button>
    </div>
  );
}

describe('Phase 8.1 UI hardening regressions', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('renders WebhookHelper security callout as normal inline prose (not flex row)', () => {
    const { container } = render(
      <WebhookHelper orderId="6014cc4b-bee6-47c2-bf35-46c93147199a" total={500} />,
    );
    const alert = container.querySelector('[role="status"]');
    expect(alert).not.toBeNull();
    expect(alert?.querySelector('span.inline-flex')).toBeNull();
    expect(alert).toHaveTextContent(/PAYMENT_WEBHOOK_SECRET is never exposed to the browser/i);
  });

  it('persists session-scoped ops data across remount, isolates accounts, and clears on logout', () => {
    const { unmount } = render(
      <AppProvider>
        <SessionHarness />
      </AppProvider>,
    );

    act(() => {
      fireEvent.click(screen.getByText('LoginA'));
    });
    act(() => {
      fireEvent.click(screen.getByText('RecordOrder'));
    });
    expect(screen.getByTestId('order-count')).toHaveTextContent('1');

    // Simulate browser refresh (remount with sessionStorage retained)
    unmount();
    const refreshed = render(
      <AppProvider>
        <SessionHarness />
      </AppProvider>,
    );
    expect(screen.getByTestId('session-id')).toHaveTextContent('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
    expect(screen.getByTestId('order-count')).toHaveTextContent('1');

    // Switching to another account must NOT leak Account A's orders
    act(() => {
      fireEvent.click(screen.getByText('LoginB'));
    });
    expect(screen.getByTestId('session-id')).toHaveTextContent('cccccccc-cccc-cccc-cccc-cccccccccccc');
    expect(screen.getByTestId('order-count')).toHaveTextContent('0');

    // Logout must clear session AND remove all tl_ops_v1:* keys
    act(() => {
      fireEvent.click(screen.getByText('Logout'));
    });
    expect(screen.getByTestId('session-id')).toHaveTextContent('none');
    expect(screen.getByTestId('order-count')).toHaveTextContent('0');
    expect(sessionStorage.length).toBe(0);
    refreshed.unmount();
  });

  it('renders both Rider #1 and Rider #2 in DemoPage actor switcher', () => {
    render(
      <AppProvider>
        <MemoryRouter>
          <SessionHarness />
          <DemoPage />
        </MemoryRouter>
      </AppProvider>,
    );
    act(() => {
      fireEvent.click(screen.getByText('SeedDemo'));
    });
    expect(screen.getByText(/Rider #1/)).toBeInTheDocument();
    expect(screen.getByText(/Rider #2/)).toBeInTheDocument();
  });

  it('validates registration fields inline and clears password when toggling mode', () => {
    render(
      <AppProvider>
        <MemoryRouter>
          <AuthPage />
        </MemoryRouter>
      </AppProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    fireEvent.click(screen.getByRole('button', { name: /Register as CUSTOMER/i }));
    expect(screen.getByText(/Email address is required/i)).toBeInTheDocument();
    expect(screen.getByText(/Password is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: 'short@example.org' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /Register as CUSTOMER/i }));
    expect(screen.getByText(/Password must be at least 10 characters/i)).toBeInTheDocument();

    // Switching back to login clears password & errors
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText(/^Password/i)).toHaveValue('');
    expect(screen.queryByText(/Password must be at least 10 characters/i)).not.toBeInTheDocument();

    // Switching back to register validates rider capacity bounds
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    fireEvent.change(screen.getByLabelText(/Account role/i), { target: { value: 'RIDER' } });
    fireEvent.change(screen.getByLabelText(/Rider capacity/i), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: /Register as RIDER/i }));
    expect(screen.getByText(/Capacity must be a whole number from 1 to 20/i)).toBeInTheDocument();
  });

  it('maps AI support health badges accurately without showing On track for non-active states', () => {
    expect(getSupportHealthBadge({ delay_category: 'AWAITING_PAYMENT', stage_overdue: false })).toEqual({
      tone: 'amber',
      label: 'Awaiting payment',
    });
    expect(getSupportHealthBadge({ delay_category: 'CANCELLED', stage_overdue: false })).toEqual({
      tone: 'red',
      label: 'Cancelled',
    });
    expect(getSupportHealthBadge({ delay_category: 'DELIVERED', stage_overdue: false })).toEqual({
      tone: 'green',
      label: 'Completed',
    });
    expect(getSupportHealthBadge({ delay_category: 'DISPATCH_FAILURE', stage_overdue: true })).toEqual({
      tone: 'red',
      label: 'Dispatch issue',
    });
    expect(getSupportHealthBadge({ delay_category: 'RIDER_OFFLINE', stage_overdue: false })).toEqual({
      tone: 'amber',
      label: 'Rider offline',
    });
    expect(getSupportHealthBadge({ delay_category: 'RIDER_EN_ROUTE_TO_PICKUP', stage_overdue: false })).toEqual({
      tone: 'green',
      label: 'On track',
    });
    expect(getSupportHealthBadge({ delay_category: 'FOOD_PREPARATION', stage_overdue: true })).toEqual({
      tone: 'amber',
      label: 'Stage overdue',
    });
  });
});
