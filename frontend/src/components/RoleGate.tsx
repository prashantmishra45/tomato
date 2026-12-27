import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { EvalActor, Role } from '../lib/types';
import { shortId } from '../lib/utils';
import { Alert, Button, Card, CardContent, RoleBadge } from './ui';

export function RoleGate({
  allowed,
  portalName,
  children,
}: {
  allowed: Role[];
  portalName: string;
  children: React.ReactNode;
}) {
  const { session, authReady, authNotice, demoSession, switchDemoActor } = useApp();

  if (!authReady) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center text-sm text-[var(--text-subtle)]">
        Verifying session…
      </div>
    );
  }

  if (!session || !allowed.includes(session.role)) {
    const matchingDemoActors: { role: Role; actor: EvalActor }[] = demoSession
      ? allowed.flatMap<{ role: Role; actor: EvalActor }>((role) => {
          if (role === 'CUSTOMER') return demoSession.customers.map((actor) => ({ role, actor }));
          if (role === 'RESTAURANT') return demoSession.restaurants.map((actor) => ({ role, actor }));
          if (role === 'RIDER') return demoSession.riders.map((actor) => ({ role, actor }));
          return [];
        })
      : [];

    return (
      <div className="mx-auto max-w-xl px-4 py-14 sm:px-6 animate-fade-in">
        <Card>
          <CardContent className="space-y-4 py-8 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-brand-500">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[var(--text)]">{portalName}</h1>
              <p className="mt-1 text-sm text-[var(--text-subtle)]">
                {session
                  ? `You are signed in as ${session.role}. This portal requires ${allowed.join(' or ')}.`
                  : `Sign in with a ${allowed.join(' or ')} account to access this portal.`}
              </p>
            </div>

            {authNotice && (
              <Alert tone="warning" className="text-left">
                {authNotice}
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Link to={`/auth?role=${allowed[0] ?? 'CUSTOMER'}`}>
                <Button>Sign in / Register</Button>
              </Link>
              <Link to="/demo">
                <Button variant="outline">Open Demo Flow</Button>
              </Link>
            </div>

            {matchingDemoActors.length > 0 && (
              <div className="border-t border-[var(--border)] pt-4 text-left">
                <p className="mb-2 text-xs font-medium text-[var(--text-subtle)]">
                  Switch to a provisioned demo session actor:
                </p>
                <div className="flex flex-wrap gap-2">
                  {matchingDemoActors.map(({ role, actor }, idx) => (
                    <Button
                      key={actor.id}
                      size="sm"
                      variant="secondary"
                      onClick={() => switchDemoActor(role, actor)}
                    >
                      <RoleBadge role={role} />
                      <span className="font-mono">
                        #{idx + 1} ({shortId(actor.id)})
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
