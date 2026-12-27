import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider } from '../context/AppContext';
import { AuthPage } from '../pages/AuthPage';
import { WebhookHelper } from '../components/WebhookHelper';
import { RoleGate } from '../components/RoleGate';

describe('Security & role boundaries', () => {
  it('never exposes ADMIN option in public registration UI', () => {
    render(
      <AppProvider>
        <MemoryRouter>
          <AuthPage />
        </MemoryRouter>
      </AppProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.queryByText(/ADMIN —/)).not.toBeInTheDocument();
  });

  it('never embeds a payment webhook secret in WebhookHelper', () => {
    render(<WebhookHelper orderId="6014cc4b-bee6-47c2-bf35-46c93147199a" total={500} />);
    expect(screen.getByText(/is never exposed to the browser/i)).toBeInTheDocument();
    expect(screen.getByText(/Read-Host "PAYMENT_WEBHOOK_SECRET" -MaskInput/)).toBeInTheDocument();
  });

  it('blocks unauthenticated access in RoleGate', async () => {
    render(
      <AppProvider>
        <MemoryRouter>
          <RoleGate allowed={['RIDER']} portalName="Rider Portal">
            <div>Secret rider controls</div>
          </RoleGate>
        </MemoryRouter>
      </AppProvider>,
    );
    expect(await screen.findByText(/Sign in with a RIDER account/i)).toBeInTheDocument();
    expect(screen.queryByText('Secret rider controls')).not.toBeInTheDocument();
  });
});
