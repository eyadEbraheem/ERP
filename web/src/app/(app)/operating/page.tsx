'use client';

import Link from 'next/link';
import { useState } from 'react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp } from '@/lib/format';
import { fmtDuration, PROCESS_LABEL, processBase, type ProcessType } from '@/lib/processing';
import type { Dec } from '@/lib/types';
import { Badge, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, StatCard, cx } from '@/components/ui';
import { DataTable } from '@/components/ui/table';

interface Bucket {
  wages: Dec;
  diesel: Dec;
  dieselLiters: Dec;
  other: Dec;
  minutes: number;
  count: number;
}

interface Summary {
  total: Bucket & { grand: Dec };
  invoiceWages: { purchases: Dec; sales: Dec };
  byMachine: (Bucket & { id: string; name: string })[];
  byDay: (Bucket & { period: string })[];
  byMonth: (Bucket & { period: string })[];
  operations: {
    id: string;
    refNo: string;
    type: ProcessType;
    source: string;
    customer: string | null;
    machine: string;
    occurredAt: string;
    durationMinutes: number;
    inputQtyKg: Dec;
    wages: Dec;
    diesel: Dec;
    dieselLiters: Dec;
    other: Dec;
    total: Dec;
  }[];
}

const sumOf = (b: Bucket) => Number(b.wages) + Number(b.diesel) + Number(b.other);

/** تكاليف التشغيل لكل عملية ولكل آلة ولكل يوم وشهر */
export default function OperatingPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState('');
  const [view, setView] = useState<'machine' | 'day' | 'month' | 'ops'>('machine');
  const { data, error, loading, reload } = useApi<Summary>(`/operating/summary${qs({ from, to, source })}`);

  const bucketCols = (first: { key: string; header: string; render: (r: Bucket & { period?: string; name?: string }) => React.ReactNode }) => [
    first,
    { key: 'count', header: 'العمليات', align: 'end' as const, render: (r: Bucket) => <span className="num">{r.count}</span> },
    { key: 'hours', header: 'ساعات التشغيل', align: 'end' as const, render: (r: Bucket) => <span className="num">{fmtNumber(r.minutes / 60, 1)}</span> },
    { key: 'wages', header: 'أجور العمال', align: 'end' as const, render: (r: Bucket) => <span className="num">{fmtSyp(r.wages)}</span> },
    {
      key: 'diesel',
      header: 'المازوت',
      align: 'end' as const,
      render: (r: Bucket) => (
        <span className="num">
          {fmtSyp(r.diesel)} <span className="text-xs text-muted">({fmtNumber(r.dieselLiters, 1)} ل)</span>
        </span>
      ),
    },
    { key: 'other', header: 'تكاليف تانية', align: 'end' as const, render: (r: Bucket) => <span className="num">{fmtSyp(r.other)}</span> },
    { key: 'total', header: 'المجموع', align: 'end' as const, render: (r: Bucket) => <span className="num font-bold">{fmtSyp(sumOf(r))}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="تكاليف التشغيل" subtitle="أجور العمال والمازوت والمواد التشغيلية لعمليات الغربلة والجرش والخلط" />

      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="لتاريخ">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="العمليات">
            <Select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">الكل</option>
              <option value="FACTORY">التصنيع للمعمل</option>
              <option value="CUSTOMER">خدمات الزبائن</option>
            </Select>
          </Field>
        </div>
      </Card>

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
            <StatCard label="إجمالي تكاليف التشغيل" value={fmtSyp(data.total.grand)} tone="expense" sub={`${data.total.count} عملية`} />
            <StatCard label="أجور العمال" value={fmtSyp(data.total.wages)} />
            <StatCard label="المازوت" value={fmtSyp(data.total.diesel)} sub={`${fmtNumber(data.total.dieselLiters, 1)} ليتر`} />
            <StatCard label="ساعات التشغيل" value={fmtNumber(data.total.minutes / 60, 1)} />
            <StatCard label="أجور الفواتير" value={fmtSyp(Number(data.invoiceWages.purchases) + Number(data.invoiceWages.sales))} sub={`شراء ${fmtSyp(data.invoiceWages.purchases)} · مبيع ${fmtSyp(data.invoiceWages.sales)}`} />
          </div>

          <Card
            title="التفصيل"
            actions={
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
                {(
                  [
                    ['machine', 'حسب الآلة'],
                    ['day', 'حسب اليوم'],
                    ['month', 'حسب الشهر'],
                    ['ops', 'حسب العملية'],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} onClick={() => setView(k)} className={cx('rounded-md px-3 py-1.5 font-semibold', view === k ? 'bg-white shadow-sm' : 'text-muted')}>
                    {l}
                  </button>
                ))}
              </div>
            }
          >
            {view === 'machine' && (
              <DataTable rows={data.byMachine} rowKey={(r) => r.id} columns={bucketCols({ key: 'name', header: 'الآلة', render: (r) => <span className="font-semibold">{r.name}</span> })} />
            )}
            {view === 'day' && <DataTable rows={data.byDay} rowKey={(r) => r.period} columns={bucketCols({ key: 'p', header: 'اليوم', render: (r) => <span className="num">{r.period}</span> })} />}
            {view === 'month' && <DataTable rows={data.byMonth} rowKey={(r) => r.period} columns={bucketCols({ key: 'p', header: 'الشهر', render: (r) => <span className="num">{r.period}</span> })} />}
            {view === 'ops' && (
              <DataTable
                rows={data.operations}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: 'ref',
                    header: 'العملية',
                    render: (r) => (
                      <Link href={`${processBase(r.type)}/${r.id}`} className="hover:underline">
                        <span className="num font-semibold">{r.refNo}</span> <span className="text-muted">{PROCESS_LABEL[r.type]}</span>
                      </Link>
                    ),
                  },
                  { key: 'date', header: 'التاريخ', render: (r) => <span className="text-muted">{fmtDateTime(r.occurredAt)}</span> },
                  { key: 'for', header: 'لمين', render: (r) => (r.customer ? <Badge tone="primary">{r.customer}</Badge> : <span className="text-muted">المعمل</span>) },
                  { key: 'm', header: 'الآلة', render: (r) => r.machine },
                  { key: 'q', header: 'الكمية', align: 'end', render: (r) => <span className="num">{fmtQty(r.inputQtyKg)}</span> },
                  { key: 'h', header: 'التشغيل', render: (r) => <span className="text-muted">{fmtDuration(r.durationMinutes)}</span> },
                  { key: 'w', header: 'أجور', align: 'end', render: (r) => <span className="num">{fmtSyp(r.wages)}</span> },
                  { key: 'd', header: 'مازوت', align: 'end', render: (r) => <span className="num">{fmtSyp(r.diesel)}</span> },
                  { key: 'o', header: 'تانية', align: 'end', render: (r) => <span className="num">{fmtSyp(r.other)}</span> },
                  { key: 't', header: 'المجموع', align: 'end', render: (r) => <span className="num font-bold">{fmtSyp(r.total)}</span> },
                ]}
              />
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
