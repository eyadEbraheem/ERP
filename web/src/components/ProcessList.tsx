'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp, STATUS, toNumber } from '@/lib/format';
import { fmtDuration, PROCESS_LABEL, processBase, type ProcessType } from '@/lib/processing';
import type { Dec, Material, Paged } from '@/lib/types';
import { Badge, Card, ErrorBox, Field, Input, LinkButton, PageHeader, Select, Spinner, StatCard } from './ui';
import { ServerTable, type Column } from './ui/table';

interface Row {
  id: string;
  refNo: string;
  type: ProcessType;
  occurredAt: string;
  status: string;
  durationMinutes: number;
  inputQtyKg: Dec;
  outputQtyKg: Dec;
  lossQtyKg: Dec;
  productionCost: Dec;
  outputCostPerKg: Dec;
  wagesTotal: Dec;
  operatingTotal: Dec;
  machine: { name: string };
  source: 'FACTORY' | 'CUSTOMER';
  customer: { id: string; name: string } | null;
  billTotal: Dec | null;
  paidTotal: Dec;
  serviceProfit: Dec | null;
  outputMaterial: { id: string; name: string } | null;
  inputs: { quantityKg: Dec; material: { name: string } | null; customerMaterialName: string | null }[];
}

type Totals = Record<'inputQtyKg' | 'outputQtyKg' | 'lossQtyKg' | 'productionCost' | 'wagesTotal' | 'operatingTotal' | 'billTotal' | 'serviceProfit', Dec | null> & {
  durationMinutes: number | null;
};

export function ProcessList({ types, title, subtitle }: { types: ProcessType[]; title: string; subtitle: string }) {
  const router = useRouter();
  const can = useCan();
  const [type, setType] = useState('');
  const [source, setSource] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [material, setMaterial] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const materials = useApi<{ items: Material[] }>('/materials?active=all');
  const { data, error, loading, reload } = useApi<Paged<Row> & { totals: Totals }>(
    `/processing${qs({ types: type || types.join(','), source, from, to, materialId: material, status, page, pageSize: 25 })}`,
  );
  const base = processBase(types[0]);

  const columns: Column<Row>[] = [
    { key: 'ref', header: 'الرقم', render: (r) => <span className="num font-semibold">{r.refNo}</span> },
    ...(types.length > 1 ? [{ key: 'type', header: 'النوع', render: (r: Row) => <Badge tone="primary">{PROCESS_LABEL[r.type]}</Badge> }] : []),
    { key: 'date', header: 'التاريخ', render: (r) => <span className="text-muted">{fmtDateTime(r.occurredAt)}</span> },
    {
      key: 'src',
      header: 'لمين',
      render: (r) => (r.source === 'CUSTOMER' ? <Badge tone="primary">{r.customer?.name}</Badge> : <span className="text-muted">المعمل</span>),
    },
    {
      key: 'in',
      header: 'الداخل',
      render: (r) => (
        <span className="text-xs">
          {r.inputs.map((i, n) => (
            <span key={n} className="me-2 inline-block">
              {i.material?.name ?? i.customerMaterialName} <span className="num text-muted">{fmtQty(i.quantityKg)}</span>
            </span>
          ))}
        </span>
      ),
    },
    {
      key: 'out',
      header: 'الناتج',
      render: (r) => (
        <span>
          {r.outputMaterial?.name ?? (r.source === 'CUSTOMER' ? 'للزبون' : '')} <span className="num text-muted">{fmtQty(r.outputQtyKg)}</span>
        </span>
      ),
    },
    { key: 'loss', header: 'الفاقد', align: 'end', render: (r) => <span className="num text-warn">{fmtQty(r.lossQtyKg)}</span> },
    { key: 'dur', header: 'التشغيل', render: (r) => <span className="text-muted">{fmtDuration(r.durationMinutes)}</span> },
    {
      key: 'cost',
      header: 'التكلفة / الفاتورة',
      align: 'end',
      render: (r) =>
        r.source === 'CUSTOMER' ? (
          <span className="num font-semibold text-income">{fmtSyp(r.billTotal)}</span>
        ) : (
          <span className="num font-semibold">{fmtSyp(r.productionCost)}</span>
        ),
    },
    {
      key: 'kg',
      header: 'كلفة الكيلو / الربح',
      align: 'end',
      render: (r) =>
        r.source === 'CUSTOMER' ? (
          <span className={toNumber(r.serviceProfit) < 0 ? 'num text-expense' : 'num text-income'}>{fmtSyp(r.serviceProfit)}</span>
        ) : (
          <span className="num">{fmtNumber(r.outputCostPerKg, 2)}</span>
        ),
    },
    { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'ACTIVE' ? 'income' : r.status === 'REPLACED' ? 'warn' : 'expense'}>{STATUS[r.status]}</Badge> },
  ];

  const t = data?.totals;
  const lossPct = t && toNumber(t.inputQtyKg) > 0 ? (toNumber(t.lossQtyKg) / toNumber(t.inputQtyKg)) * 100 : 0;

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          can('processing.create') &&
          <>
            {types.map((ty) => (
              <LinkButton key={ty} href={`${base}/new?type=${ty}`} icon={<Plus className="size-4" />} variant={ty === 'MIXING' ? 'secondary' : 'primary'}>
                {PROCESS_LABEL[ty]} للمعمل
              </LinkButton>
            ))}
            <LinkButton href={`${base}/new?type=${types[0]}&source=CUSTOMER`} icon={<Plus className="size-4" />} variant="success">
              خدمة لزبون
            </LinkButton>
          </>
        }
      />

      {t && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
          <StatCard label="الكمية الداخلة" value={fmtQty(t.inputQtyKg, 'TON')} sub={`${data?.total ?? 0} عملية`} />
          <StatCard label="الكمية الناتجة" value={fmtQty(t.outputQtyKg, 'TON')} tone="income" />
          <StatCard label="الفاقد" value={fmtQty(t.lossQtyKg)} sub={`${fmtNumber(lossPct, 1)}% من الداخل`} tone="warn" />
          <StatCard label="ساعات التشغيل" value={fmtNumber((t.durationMinutes ?? 0) / 60, 1)} />
          <StatCard
            label="أجور ومازوت وتشغيل"
            value={fmtSyp(toNumber(t.wagesTotal) + toNumber(t.operatingTotal))}
            sub={toNumber(t.billTotal) > 0 ? `فواتير الزبائن ${fmtSyp(t.billTotal)} · ربح ${fmtSyp(t.serviceProfit)}` : undefined}
            tone="expense"
          />
        </div>
      )}

      <Card>
        <div className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {types.length > 1 && (
            <Field label="النوع">
              <Select value={type} onChange={(e) => (setType(e.target.value), setPage(1))}>
                <option value="">الكل</option>
                {types.map((ty) => (
                  <option key={ty} value={ty}>
                    {PROCESS_LABEL[ty]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="لمين">
            <Select value={source} onChange={(e) => (setSource(e.target.value), setPage(1))}>
              <option value="">الكل</option>
              <option value="FACTORY">المعمل</option>
              <option value="CUSTOMER">خدمات الزبائن</option>
            </Select>
          </Field>
          <Field label="المادة">
            <Select value={material} onChange={(e) => (setMaterial(e.target.value), setPage(1))}>
              <option value="">كل المواد</option>
              {(materials.data?.items ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
          </Field>
          <Field label="لتاريخ">
            <Input type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
          </Field>
          <Field label="الحالة">
            <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
              <option value="ACTIVE">الفعّالة</option>
              <option value="CANCELLED">الملغاة</option>
              <option value="REPLACED">المعدّلة</option>
              <option value="ALL">الكل</option>
            </Select>
          </Field>
        </div>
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
            onRowClick={(r) => router.push(`${base}/${r.id}`)}
            rowClassName={(r) => (r.status !== 'ACTIVE' ? 'opacity-60' : undefined)}
          />
        )}
      </Card>
    </div>
  );
}
