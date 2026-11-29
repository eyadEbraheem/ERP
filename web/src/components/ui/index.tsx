'use client';

import Link from 'next/link';
import { LoaderCircle, Inbox } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

// ───── الأزرار ─────

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-dark shadow-sm',
  secondary: 'bg-white text-ink border border-line hover:bg-slate-50',
  danger: 'bg-expense text-white hover:opacity-90 shadow-sm',
  success: 'bg-income text-white hover:opacity-90 shadow-sm',
  ghost: 'text-muted hover:bg-slate-100 hover:text-ink',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  icon?: ReactNode;
  size?: 'sm' | 'md';
}

export function Button({ variant = 'primary', loading, icon, size = 'md', className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        VARIANTS[variant],
        className,
      )}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = 'primary',
  icon,
  children,
  size = 'md',
}: {
  href: string;
  variant?: Variant;
  icon?: ReactNode;
  children: ReactNode;
  size?: 'sm' | 'md';
}) {
  return (
    <Link
      href={href}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        VARIANTS[variant],
      )}
    >
      {icon}
      {children}
    </Link>
  );
}

// ───── حقول الإدخال ─────

const inputBase =
  'w-full rounded-lg border bg-white px-3 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:bg-slate-50';

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input {...rest} className={cx(inputBase, 'h-10', invalid ? 'border-expense' : 'border-line', className)} />;
}

export function Select({ className, invalid, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select {...rest} className={cx(inputBase, 'h-10', invalid ? 'border-expense' : 'border-line', className)}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(inputBase, 'min-h-20 border-line py-2', className)} />;
}

export function Field({
  label,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
        {required && <span className="ms-1 text-expense">*</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-expense">{error}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

// ───── البطاقات والعناوين ─────

export function Card({ children, className, title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('rounded-xl border border-line bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 className="text-base font-bold text-ink">{title}</h2>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type Tone = 'neutral' | 'income' | 'expense' | 'primary' | 'warn';

const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  income: 'bg-income-soft text-income',
  expense: 'bg-expense-soft text-expense',
  primary: 'bg-blue-50 text-primary',
  warn: 'bg-warn-soft text-warn',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone])}>{children}</span>;
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = 'neutral',
  href,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const body = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm text-muted">{label}</div>
        <div
          className={cx(
            'num mt-1 truncate text-start text-xl font-bold',
            tone === 'income' ? 'text-income' : tone === 'expense' ? 'text-expense' : 'text-ink',
          )}
        >
          {value}
        </div>
        {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
      </div>
      {icon && <div className={cx('rounded-lg p-2.5', TONES[tone])}>{icon}</div>}
    </div>
  );
  const cls = 'block rounded-xl border border-line bg-white p-4 shadow-sm';
  return href ? (
    <Link href={href} className={cx(cls, 'transition hover:border-primary/40 hover:shadow')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function Spinner({ label = 'عم يحمّل…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
      <LoaderCircle className="size-5 animate-spin" />
      {label}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <Inbox className="size-10 text-slate-300" />
      <div className="font-semibold text-ink">{title}</div>
      {hint && <div className="max-w-md text-sm text-muted">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-expense/30 bg-expense-soft p-4 text-sm text-expense">
      {message}
      {onRetry && (
        <button onClick={onRetry} className="ms-3 font-semibold underline">
          جرّب كمان مرة
        </button>
      )}
    </div>
  );
}

/** مبلغ ملوّن: أخضر للموجب (مقبوض/ربح) وأحمر للسالب (مدفوع/خسارة) */
export function Amount({ value, children, colored = true }: { value: number; children: ReactNode; colored?: boolean }) {
  return (
    <span className={cx('num', colored && value > 0 && 'text-income', colored && value < 0 && 'text-expense')}>{children}</span>
  );
}

export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line/70 py-2 text-sm last:border-0">
      <span className="text-muted">{label}</span>
      <span className="text-end font-semibold">{children}</span>
    </div>
  );
}
