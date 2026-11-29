'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtQty, fmtSyp, fmtUsd, STATUS, toNumber } from '@/lib/format';
import type { Dec, Paged, Party } from '@/lib/types';
import { Badge, Card, ErrorBox, Field, Input, LinkButton, PageHeader, Select, Spinner, cx } from './ui';
import { ServerTable, type Column } from './ui/table';

interface Row {
  id: string;
  refNo: string;
  occurredAt: string;
  status: string;
  subtotal: Dec;
  wages: Dec | null;
  usdEquivalent: Dec;
  exchangeRate: Dec;
  paidTotal: Dec;
  margin?: Dec;
  supplier?: { id: string; name: string };
  customer?: { id: string; name: string };
  lines: { quantityKg: Dec; material: { name: string } }[];
}

export function InvoiceList({ kind }: { kind: 'purchase' | 'sale' }) {
  const router = useRouter();
  const can = useCan();
  const isPurchase = kind === 'purchase';
  const base = isPurchase ? '/purchases' : '/sales';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('occurredAt');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');

  const parties = useApi<{ items: Party[] }>(isPurchase ? '/suppliers?active=all' : '/customers?active=all');
  const rate = useApi<{ current: { rate: Dec } | null }>('/settings/exchange-rate');
  const path = `${base}${qs({ q: search, from, to, status, page, pageSize: 25, sort, dir, [isPurchase ? 'supplierId' : 'customerId']: party })}`;
  const { data, error, loading, reload } = useApi<Paged<Row> & { totals: Record<string, Dec | null> }>(path);
  const currentRate = toNumber(rate.data?.current?.rate);

  const columns: Column<Row>[] = [
    { key: 'refNo', header: 'رقم الفاتورة', sort: () => 0, render: (r) => <span className="num font-semibold">{r.refNo}</span> },
    { key: 'occurredAt', header: 'التاريخ', sort: () => 0, render: (r) => <span className="text-muted">{fmtDateTime(r.occurredAt)}</span> },
    { key: 'party', header: isPurchase ? 'المورد' : 'الزبون', render: (r) => (isPurchase ? r.supplier?.name : r.customer?.name) },
    {
      key: 'materials',
      header: 'المواد',
      render: (r) => (
        <span className="text-xs">
          {r.lines.map((l, i) => (
            <span key={i} className="me-2 inline-block">
              {l.material.name} <span className="num text-muted">{fmtQty(l.quantityKg)}</span>
            </span>
          ))}
        </span>
      ),
    },
    { key: 'subtotal', header: 'القيمة', align: 'end', sort: () => 0, render: (r) => <span className="num font-semibold">{fmtSyp(r.subtotal)}</span> },
    {
      key: 'usd',
      header: 'بالدولار وقتها',
      align: 'end',
      render: (r) => (
        <span className="num" title={`سعر الصرف ${toNumber(r.exchangeRate).toLocaleString('en-US')}`}>
          {fmtUsd(r.usdEquivalent)}
          {currentRate > 0 && <span className="block text-xs text-muted">حالياً {fmtUsd(toNumber(r.subtotal) / currentRate)}</span>}
        </span>
      ),
    },
    ...(!isPurchase
      ? [
          {
            key: 'margin',
            header: 'الربح',
            align: 'end' as const,
            sort: () => 0,
            render: (r: Row) => <span className={cx('num font-semibold', toNumber(r.margin) < 0 ? 'text-expense' : 'text-income')}>{fmtSyp(r.margin)}</span>,
          },
        ]
      : []),
    {
      key: 'remaining',
      header: 'المتبقي',
      align: 'end',
      render: (r) => {
        const rem = toNumber(r.subtotal) - toNumber(r.paidTotal);
        return r.status === 'ACTIVE' && rem > 0.001 ? <span className="num font-semibold text-warn">{fmtSyp(rem)}</span> : <span className="text-muted">—</span>;
      },
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => <Badge tone={r.status === 'ACTIVE' ? 'income' : r.status === 'REPLACED' ? 'warn' : 'expense'}>{STATUS[r.status]}</Badge>,
    },
  ];

  return (
    <div>
      <PageHeader
        title={isPurchase ? 'المشتريات' : 'المبيعات'}
        subtitle={isPurchase ? 'فواتير الشراء من الموردين' : 'فواتير البيع للزبائن'}
        actions={
          can(`${isPurchase ? 'purchases' : 'sales'}.create`) && (
            <LinkButton href={`${base}/new`} variant={isPurchase ? 'primary' : 'success'} icon={<Plus className="size-4" />}>
              {isPurchase ? 'فاتورة شراء جديدة' : 'فاتورة مبيع جديدة'}
            </LinkButton>
          )
        }
      />

      <Card>
        <form
          className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q);
            setPage(1);
          }}
        >
          <Field label="بحث" className="lg:col-span-2">
            <div className="relative">
              <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setSearch(q)} placeholder="رقم الفاتورة، الاسم، الملاحظات" className="ps-9" />
            </div>
          </Field>
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
          </Field>
          <Field label="لتاريخ">
            <Input type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
          </Field>
          <Field label={isPurchase ? 'المورد' : 'الزبون'}>
            <Select value={party} onChange={(e) => (setParty(e.target.value), setPage(1))}>
              <option value="">الكل</option>
              {(parties.data?.items ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="الحالة">
            <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
              <option value="ACTIVE">الفعّالة</option>
              <option value="CANCELLED">الملغاة</option>
              <option value="REPLACED">المعدّلة</option>
              <option value="ALL">الكل</option>
            </Select>
          </Field>
        </form>

        {data && (
          <div className="mb-4 flex flex-wrap gap-x-8 gap-y-2 rounded-lg bg-slate-50 px-4 py-3 text-sm">
            <span>
              عدد الفواتير: <b className="num">{data.total}</b>
            </span>
            <span>
              الإجمالي: <b className="num">{fmtSyp(data.totals.subtotal)}</b>
            </span>
            <span>
              بالدولار وقتها: <b className="num">{fmtUsd(data.totals.usdEquivalent)}</b>
            </span>
            <span>
              أجور العمال: <b className="num">{fmtSyp(data.totals.wages)}</b>
            </span>
            {!isPurchase && (
              <span>
                الربح: <b className={cx('num', toNumber(data.totals.margin) < 0 ? 'text-expense' : 'text-income')}>{fmtSyp(data.totals.margin)}</b>
              </span>
            )}
          </div>
        )}

        {error ? (
          <ErrorBox message={error} onRetry={reload} />
        ) : loading && !data ? (
          <Spinner />
        ) : (
          <ServerTable
            rows={data?.items ?? []}
            columns={columns}
            rowKey={(r) => r.id}
            page={page}
            pageSize={25}
            total={data?.total ?? 0}
            onPage={setPage}
            sortKey={sort}
            dir={dir}
            onSort={(k) => {
              if (k === sort) setDir(dir === 'asc' ? 'desc' : 'asc');
              else {
                setSort(k);
                setDir('desc');
              }
            }}
            onRowClick={(r) => router.push(`${base}/${r.id}`)}
            rowClassName={(r) => (r.status !== 'ACTIVE' ? 'opacity-60' : undefined)}
          />
        )}
      </Card>
    </div>
  );
}
