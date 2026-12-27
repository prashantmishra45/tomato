import React from 'react';
import { cn, ORDER_STATUS_LABEL } from '../lib/utils';
import type { OrderStatus, PaymentStatus, Role } from '../lib/types';

export function Button({
  className,
  variant = 'primary',
  size = 'md',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const variants = {
    primary: 'bg-brand-500 text-white hover:bg-brand-600 focus-visible:ring-brand-500 shadow-xs',
    secondary:
      'bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)] hover:border-[var(--border-strong)]',
    outline:
      'bg-transparent text-[var(--text)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)]',
    ghost: 'bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]',
    danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500',
  };
  const sizes = {
    sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
    md: 'h-9.5 px-4 text-sm gap-2 rounded-lg',
    lg: 'h-11 px-5 text-sm gap-2 rounded-xl',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center font-medium transition-colors cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
        'disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4',
        className,
      )}
    >
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-[var(--text-subtle)]">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardContent({ className, children }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)}>{children}</div>;
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'brand' | 'green' | 'amber' | 'blue' | 'red';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-[var(--surface-muted)] text-[var(--text-muted)] border-[var(--border)]',
    brand: 'bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-700/20 dark:text-brand-200 dark:border-brand-700/40',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/25 dark:text-emerald-300 dark:border-emerald-800/50',
    amber: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-900/25 dark:text-amber-300 dark:border-amber-800/50',
    blue: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/25 dark:text-sky-300 dark:border-sky-800/50',
    red: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/25 dark:text-red-300 dark:border-red-800/50',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const tone: Record<OrderStatus, 'neutral' | 'brand' | 'green' | 'amber' | 'blue' | 'red'> = {
    PLACED: 'neutral',
    ACCEPTED: 'blue',
    READY: 'amber',
    PICKED_UP: 'brand',
    DELIVERED: 'green',
    CANCELLED: 'red',
  };
  return <Badge tone={tone[status]}>{ORDER_STATUS_LABEL[status]}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <Badge tone={status === 'SUCCEEDED' ? 'green' : 'amber'}>
      Payment: {status === 'SUCCEEDED' ? 'Verified' : 'Pending'}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const tone: Record<Role, 'brand' | 'blue' | 'amber' | 'neutral'> = {
    CUSTOMER: 'brand',
    RESTAURANT: 'amber',
    RIDER: 'blue',
    ADMIN: 'neutral',
  };
  return <Badge tone={tone[role]}>{role}</Badge>;
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-9.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]',
        'placeholder:text-[var(--text-subtle)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20',
        'disabled:opacity-60 disabled:bg-[var(--surface-muted)]',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]',
        'placeholder:text-[var(--text-subtle)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20',
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-[var(--text-muted)]">{label}</span>
      {children}
      {error ? (
        <span className="block text-xs text-red-600 dark:text-red-400">{error}</span>
      ) : (
        hint && <span className="block text-xs text-[var(--text-subtle)]">{hint}</span>
      )}
    </label>
  );
}

export function Alert({
  tone = 'neutral',
  title,
  children,
  className,
}: {
  tone?: 'neutral' | 'error' | 'success' | 'warning' | 'info';
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]',
    error: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
    warning: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
    info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed', tones[tone], className)}
    >
      {title && <p className="font-semibold mb-0.5">{title}</p>}
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  sublabel?: string;
  icon?: React.ReactNode;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-subtle)]">{label}</span>
        {icon && <span className="text-[var(--text-subtle)]">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text)] tabular-nums">
        {value}
      </div>
      {sublabel && <p className="mt-1 text-xs text-[var(--text-subtle)]">{sublabel}</p>}
    </Card>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)]/50 px-6 py-10 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-subtle)]">
        {icon}
      </div>
      <h4 className="text-sm font-semibold text-[var(--text)]">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-[var(--text-subtle)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
