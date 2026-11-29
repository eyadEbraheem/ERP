'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { errorField, errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtQty, fmtSyp, fmtUsd, STATUS } from '@/lib/format';
import type { Dec, Party } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, Field, InfoRow, Input, PageHeader, Spinner, StatCard, Textarea } from './ui';
import { Modal, useToast } from './ui/overlay';
import { DataTable, type Column } from './ui/table';

type Kind = 'supplier' | 'customer';
const CFG = {
  supplier: { path: '/suppliers', title: 'الموردون', one: 'مورد', perm: 'suppliers' },
  customer: { path: '/customers', title: 'الزبائن', one: 'زبون', perm: 'customers' },
};

interface PartyRow extends Party {
  invoiceCount: number;
  totalPurchases?: Dec;
  totalSales?: Dec;
  serviceCount?: number;
  totalServices?: Dec;
  lastInvoiceAt: string | null;
  balance: Dec;
}

export function PartyList({ kind }: { kind: Kind }) {
  const c = CFG[kind];
  const can = useCan();
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const { data, error, loading, reload } = useApi<{ items: PartyRow[] }>(`${c.path}${showAll ? '?active=all' : ''}`);
  const [edit, setEdit] = useState<Party | null>(null);
  const [adding, setAdding] = useState(false);

  const columns: Column<PartyRow>[] = [
    { key: 'name', header: 'الاسم', sort: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}{!r.active && <span className="ms-2 text-xs text-muted">(موقوف)</span>}</span> },
    { key: 'phone', header: 'الهاتف', render: (r) => <span className="num">{r.phone ?? '—'}</span> },
    { key: 'address', header: 'العنوان', render: (r) => r.address ?? '—' },
    { key: 'count', header: 'الفواتير', align: 'end', sort: (r) => r.invoiceCount, render: (r) => <span className="num">{r.invoiceCount}</span> },
    {
      key: 'total',
      header: kind === 'supplier' ? 'إجمالي المشتريات منه' : 'إجمالي المبيعات له',
      align: 'end',
      sort: (r) => Number(kind === 'supplier' ? r.totalPurchases : r.totalSales),
      render: (r) => <span className="num font-semibold">{fmtSyp(kind === 'supplier' ? r.totalPurchases : r.totalSales)}</span>,
    },
    ...(kind === 'customer'
      ? [{ key: 'svc', header: 'الخدمات', align: 'end' as const, render: (r: PartyRow) => <span className="num">{fmtSyp(r.totalServices)}</span> }]
      : []),
    {
      key: 'balance',
      header: kind === 'supplier' ? 'المتبقي له' : 'المتبقي عليه',
      align: 'end',
      sort: (r) => Number(r.balance),
      render: (r) => (Number(r.balance) > 0 ? <span className="num font-semibold text-warn">{fmtSyp(r.balance)}</span> : <span className="text-muted">—</span>),
    },
    { key: 'last', header: 'آخر فاتورة', sort: (r) => r.lastInvoiceAt ?? '', render: (r) => <span className="text-muted">{fmtDate(r.lastInvoiceAt)}</span> },
    ...(can(`${c.perm}.edit`)
      ? [
          {
            key: 'edit',
            header: '',
            render: (r: PartyRow) => (
              <Button
                variant="ghost"
                size="sm"
                icon={<Pencil className="size-4" />}
                aria-label="تعديل"
                onClick={(e) => {
                  e.stopPropagation();
                  setEdit(r);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title={c.title}
        actions={
          can(`${c.perm}.create`) && (
            <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              إضافة {c.one}
            </Button>
          )
        }
      />
      <Card>
        {error ? (
          <ErrorBox message={error} onRetry={reload} />
        ) : loading && !data ? (
          <Spinner />
        ) : (
          <DataTable
            rows={data?.items ?? []}
            columns={columns}
            rowKey={(r) => r.id}
            search={(r) => `${r.name} ${r.phone ?? ''} ${r.address ?? ''}`}
            searchPlaceholder="بحث بالاسم أو الهاتف"
            onRowClick={(r) => router.push(`${c.path}/${r.id}`)}
            toolbar={
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                عرض الموقوفين
              </label>
            }
          />
        )}
      </Card>
      <PartyModal kind={kind} open={adding || !!edit} party={edit} onClose={() => (setAdding(false), setEdit(null))} onSaved={reload} />
    </div>
  );
}

export function PartyModal({ kind, open, party, onClose, onSaved }: { kind: Kind; open: boolean; party: Party | null; onClose: () => void; onSaved: () => void }) {
  const c = CFG[kind];
  const toast = useToast();
  const [form, setForm] = useState({ name: '', phone: '', address: '', notes: '', active: true });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  useEffect(() => {
    if (open) {
      setErr(null);
      setForm({ name: party?.name ?? '', phone: party?.phone ?? '', address: party?.address ?? '', notes: party?.notes ?? '', active: party?.active ?? true });
    }
  }, [open, party]);

  const save = async () => {
    setSaving(true);
    try {
      if (party) await api.patch(`${c.path}/${party.id}`, form);
      else await api.post(c.path, form);
      toast.success('انحفظ');
      onSaved();
      onClose();
    } catch (e) {
      setErr({ field: errorField(e), message: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={party ? `تعديل «${party.name}»` : `إضافة ${c.one}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button onClick={save} loading={saving}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="الاسم" required error={err?.field === 'name' ? err.message : null} className="sm:col-span-2">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </Field>
        <Field label="رقم الهاتف">
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} dir="ltr" />
        </Field>
        <Field label="العنوان">
          <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </Field>
        <Field label="ملاحظات" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        {party && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            فعّال
          </label>
        )}
        {err && !err.field && <div className="rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense sm:col-span-2">{err.message}</div>}
      </div>
    </Modal>
  );
}

interface PartyDetailData extends Party {
  summary: Record<string, Dec | number>;
  materials: { materialId: string; name?: string; quantityKg: Dec; amount: Dec }[];
  invoices: { id: string; refNo: string; occurredAt: string; subtotal: Dec; status: string; lines: { quantityKg: Dec; material: { name: string } }[] }[];
  operations?: { id: string; refNo: string; type: string; occurredAt: string; inputQtyKg: Dec; serviceFee: Dec | null; billTotal: Dec | null; paidTotal: Dec; status: string }[];
}

export function PartyDetail({ kind, id }: { kind: Kind; id: string }) {
  const c = CFG[kind];
  const can = useCan();
  const { data: p, error, loading, reload } = useApi<PartyDetailData>(`${c.path}/${id}`);
  const [edit, setEdit] = useState(false);
  if (loading && !p) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!p) return null;
  const invBase = kind === 'supplier' ? '/purchases' : '/sales';
  const s = p.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title={p.name}
        subtitle={`${c.one}${p.active ? '' : ' · موقوف'}`}
        actions={
          can(`${c.perm}.edit`) && (
            <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>
              تعديل
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="عدد الفواتير" value={String(s.invoiceCount)} />
        <StatCard label={kind === 'supplier' ? 'إجمالي المشتريات' : 'إجمالي المبيعات'} value={fmtSyp(kind === 'supplier' ? s.totalPurchases : s.totalSales)} sub={`بالدولار وقتها ${fmtUsd(s.totalUsd)}`} />
        <StatCard label={kind === 'supplier' ? 'إجمالي المدفوع' : 'إجمالي المقبوض'} value={fmtSyp(kind === 'supplier' ? s.totalPaid : s.totalReceived)} tone={kind === 'supplier' ? 'expense' : 'income'} />
        {kind === 'customer' && <StatCard label="خدمات الغربلة والجرش والخلط" value={fmtSyp(s.totalServices)} sub={`${s.serviceCount} عملية · ${fmtQty(s.serviceQtyKg, 'TON')}`} />}
        {Number(s.balance) > 0 && (
          <StatCard label={kind === 'supplier' ? 'المتبقي للمورد' : 'المتبقي على الزبون'} value={fmtSyp(s.balance)} tone="warn" />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="البيانات">
          <InfoRow label="الهاتف">
            <span className="num">{p.phone ?? '—'}</span>
          </InfoRow>
          <InfoRow label="العنوان">{p.address ?? '—'}</InfoRow>
          {p.notes && <InfoRow label="ملاحظات">{p.notes}</InfoRow>}
        </Card>
        <Card title="الكميات حسب المادة" className="lg:col-span-2">
          {p.materials.length === 0 ? (
            <p className="text-sm text-muted">ما في تعاملات لسا.</p>
          ) : (
            <div className="space-y-1 text-sm">
              {p.materials.map((m) => (
                <div key={m.materialId} className="flex justify-between border-b border-line/70 py-1.5">
                  <Link href={`/inventory/${m.materialId}`} className="font-semibold hover:underline">
                    {m.name}
                  </Link>
                  <span className="num">
                    {fmtQty(m.quantityKg, 'TON')} · {fmtSyp(m.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title={kind === 'supplier' ? 'فواتير الشراء' : 'فواتير المبيع'}>
        <DataTable
          rows={p.invoices}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'ref',
              header: 'الرقم',
              render: (r) => (
                <Link href={`${invBase}/${r.id}`} className="num font-semibold hover:underline">
                  {r.refNo}
                </Link>
              ),
            },
            { key: 'date', header: 'التاريخ', render: (r) => fmtDateTime(r.occurredAt) },
            { key: 'mat', header: 'المواد', render: (r) => r.lines.map((l) => `${l.material.name} ${fmtQty(l.quantityKg)}`).join('، ') },
            { key: 'total', header: 'القيمة', align: 'end', render: (r) => <span className="num">{fmtSyp(r.subtotal)}</span> },
            { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'ACTIVE' ? 'income' : 'warn'}>{STATUS[r.status]}</Badge> },
          ]}
        />
      </Card>

      {kind === 'customer' && p.operations && p.operations.length > 0 && (
        <Card title="عمليات الخدمات">
          <DataTable
            rows={p.operations}
            rowKey={(r) => r.id}
            columns={[
              {
                key: 'ref',
                header: 'الرقم',
                render: (r) => (
                  <Link href={`${r.type === 'SCREENING' ? '/screening' : '/grinding'}/${r.id}`} className="num font-semibold hover:underline">
                    {r.refNo}
                  </Link>
                ),
              },
              { key: 'type', header: 'الخدمة', render: (r) => ({ SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' })[r.type] },
              { key: 'date', header: 'التاريخ', render: (r) => fmtDateTime(r.occurredAt) },
              { key: 'qty', header: 'الكمية', align: 'end', render: (r) => <span className="num">{fmtQty(r.inputQtyKg)}</span> },
              { key: 'fee', header: 'الفاتورة', align: 'end', render: (r) => <span className="num">{fmtSyp(r.billTotal)}</span> },
              { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'ACTIVE' ? 'income' : 'warn'}>{STATUS[r.status]}</Badge> },
            ]}
          />
        </Card>
      )}

      <PartyModal kind={kind} open={edit} party={p} onClose={() => setEdit(false)} onSaved={reload} />
    </div>
  );
}
