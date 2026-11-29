'use client';

import Link from 'next/link';
import { useState } from 'react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { CASH_CATEGORIES, fmtDateTime, fmtSyp, toNumber } from '@/lib/format';
import type { Dec, Paged } from '@/lib/types';
import { Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, StatCard, cx } from '@/components/ui';
import { ServerTable, type Column } from '@/components/ui/table';

interface Tx {
  id: string;
  occurredAt: string;
  direction: 'IN' | 'OUT';
  amount: Dec;
  category: string;
  description: string | null;
  reversesId: string | null;
  payment: { purchaseInvoiceId: string | null; salesInvoiceId: string | null } | null;
  wageEntry: { purchaseInvoiceId: string | null; salesInvoiceId: string | null } | null;
}

interface Summary {
  balance: Dec;
  periodIn: Dec;
  periodOut: Dec;
  byCategory: Record<string, { in: Dec; out: Dec }>;
}

export default function CashPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('');
  const [direction, setDirection] = useState('');
  const [page, setPage] = useState(1);
  const summary = useApi<Summary>(`/cash/summary${qs({ from, to })}`);
  const list = useApi<Paged<Tx>>(`/cash/transactions${qs({ from, to, category, direction, page, pageSize: 50 })}`);

  const link = (t: Tx) => {
    const src = t.payment ?? t.wageEntry;
    if (src?.purchaseInvoiceId) return `/purchases/${src.purchaseInvoiceId}`;
    if (src?.salesInvoiceId) return `/sales/${src.salesInvoiceId}`;
    return null;
  };

  const columns: Column<Tx>[] = [
    { key: 'date', header: 'التاريخ', render: (t) => <span className="text-muted">{fmtDateTime(t.occurredAt)}</span> },
    { key: 'cat', header: 'النوع', render: (t) => CASH_CATEGORIES[t.category] ?? t.category },
    {
      key: 'desc',
      header: 'البيان',
      render: (t) => {
        const href = link(t);
        return href ? (
          <Link href={href} className="hover:underline">
            {t.description}
          </Link>
        ) : (
          t.description
        );
      },
    },
    {
      key: 'in',
      header: 'مقبوض',
      align: 'end',
      render: (t) => (t.direction === 'IN' ? <span className="num font-semibold text-income">{fmtSyp(t.amount)}</span> : null),
    },
    {
      key: 'out',
      header: 'مدفوع',
      align: 'end',
      render: (t) => (t.direction === 'OUT' ? <span className="num font-semibold text-expense">{fmtSyp(t.amount)}</span> : null),
    },
  ];

  const s = summary.data;
  const net = (c: string) => (s?.byCategory[c] ? toNumber(s.byCategory[c].in) - toNumber(s.byCategory[c].out) : 0);

  return (
    <div className="space-y-6">
      <PageHeader title="الصندوق" subtitle="متابعة مبسّطة للمقبوض والمدفوع بالليرة السورية. الرصيد ممكن يكون سالب." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="رصيد الصندوق الحالي" value={fmtSyp(s?.balance)} tone={toNumber(s?.balance) < 0 ? 'expense' : 'primary'} />
        <StatCard label={from || to ? 'المقبوض بالفترة' : 'إجمالي المقبوض'} value={fmtSyp(s?.periodIn)} tone="income" />
        <StatCard label={from || to ? 'المدفوع بالفترة' : 'إجمالي المدفوع'} value={fmtSyp(s?.periodOut)} tone="expense" />
      </div>

      {s && (
        <Card title="حسب النوع (صافي)">
          <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(CASH_CATEGORIES).map(([k, label]) => {
              const v = net(k);
              return (
                <div key={k} className="flex items-center justify-between border-b border-line/70 py-1.5">
                  <span className="text-muted">{label}</span>
                  <span className={cx('num font-semibold', v > 0 ? 'text-income' : v < 0 ? 'text-expense' : 'text-muted')}>{fmtSyp(v)}</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card title="حركات الصندوق">
        <div className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
          </Field>
          <Field label="لتاريخ">
            <Input type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
          </Field>
          <Field label="النوع">
            <Select value={category} onChange={(e) => (setCategory(e.target.value), setPage(1))}>
              <option value="">الكل</option>
              {Object.entries(CASH_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="الاتجاه">
            <Select value={direction} onChange={(e) => (setDirection(e.target.value), setPage(1))}>
              <option value="">الكل</option>
              <option value="IN">مقبوض</option>
              <option value="OUT">مدفوع</option>
            </Select>
          </Field>
        </div>
        {list.error ? (
          <ErrorBox message={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <Spinner />
        ) : (
          <ServerTable
            rows={list.data?.items ?? []}
            columns={columns}
            rowKey={(t) => t.id}
            page={page}
            pageSize={50}
            total={list.data?.total ?? 0}
            onPage={setPage}
            rowClassName={(t) => (t.reversesId ? 'bg-warn-soft/30' : undefined)}
          />
        )}
      </Card>
    </div>
  );
}
