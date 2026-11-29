'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Ban } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { toLocalInput } from '@/lib/format';
import { Badge, Button, Textarea } from '@/components/ui';
import { ConfirmDialog, Modal, useToast } from '@/components/ui/overlay';
import { NumberInput } from '@/components/NumberInput';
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
  const balances = useApi<{ payableToSuppliers: { count: number; amount: Dec }; receivableFromSales: { count: number; amount: Dec }; receivableFromServices: { count: number; amount: Dec } }>(
    '/payments/balances',
  );
  const can = useCan();
  const [owner, setOwner] = useState<'IN' | 'OUT' | null>(null);
  const [version, setVersion] = useState(0);
  const reloadAll = () => {
    summary.reload();
    list.reload();
    setVersion((v) => v + 1);
  };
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
      <PageHeader
        title="الصندوق"
        subtitle="متابعة مبسّطة للمقبوض والمدفوع بالليرة السورية. الرصيد ممكن يكون سالب."
        actions={
          can('cash.owner') && (
            <>
              <Button variant="success" icon={<ArrowDownToLine className="size-4" />} onClick={() => setOwner('IN')}>
                إيداع صاحب المعمل
              </Button>
              <Button variant="danger" icon={<ArrowUpFromLine className="size-4" />} onClick={() => setOwner('OUT')}>
                سحب صاحب المعمل
              </Button>
            </>
          )
        }
      />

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

      {balances.data &&
        Number(balances.data.payableToSuppliers.amount) + Number(balances.data.receivableFromSales.amount) + Number(balances.data.receivableFromServices.amount) > 0 && (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="مستحق للموردين" value={fmtSyp(balances.data.payableToSuppliers.amount)} sub={`${balances.data.payableToSuppliers.count} فاتورة`} tone="warn" />
            <StatCard label="على الزبائن من المبيعات" value={fmtSyp(balances.data.receivableFromSales.amount)} sub={`${balances.data.receivableFromSales.count} فاتورة`} tone="warn" />
            <StatCard label="على الزبائن من الخدمات" value={fmtSyp(balances.data.receivableFromServices.amount)} sub={`${balances.data.receivableFromServices.count} خدمة`} tone="warn" />
          </div>
        )}

      <OwnerEntries key={version} onChange={reloadAll} />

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
      <OwnerModal direction={owner} onClose={() => setOwner(null)} onSaved={reloadAll} />
    </div>
  );
}

interface OwnerEntry {
  id: string;
  refNo: string;
  direction: 'IN' | 'OUT';
  amount: Dec;
  occurredAt: string;
  notes: string | null;
  status: string;
}

/** إيداعات وسحوبات صاحب المعمل: بتأثّر على الصندوق بس، مو على الربح */
function OwnerEntries({ onChange }: { onChange: () => void }) {
  const can = useCan();
  const toast = useToast();
  const { data, reload } = useApi<{ items: OwnerEntry[]; deposits: Dec; withdrawals: Dec }>('/cash/owner?pageSize=10');
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || data.items.length === 0) return null;
  const cancel = async (reason: string) => {
    setBusy(true);
    try {
      await api.post(`/cash/owner/${cancelId}/cancel`, { reason });
      toast.success('انلغت الحركة');
      setCancelId(null);
      reload();
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="إيداعات وسحوبات صاحب المعمل" actions={<span className="text-sm text-muted">ما بتدخل بالربح ولا بالمصاريف</span>}>
      <div className="mb-3 flex gap-8 text-sm">
        <span>
          الإيداعات: <b className="num text-income">{fmtSyp(data.deposits)}</b>
        </span>
        <span>
          السحوبات: <b className="num text-expense">{fmtSyp(data.withdrawals)}</b>
        </span>
      </div>
      <ul className="space-y-1.5 text-sm">
        {data.items.map((e) => (
          <li key={e.id} className={cx('flex flex-wrap items-center gap-3 border-t border-line/70 pt-1.5', e.status !== 'ACTIVE' && 'opacity-50')}>
            <span className="num font-semibold">{e.refNo}</span>
            <span className="text-muted">{fmtDateTime(e.occurredAt)}</span>
            <Badge tone={e.direction === 'IN' ? 'income' : 'expense'}>{e.direction === 'IN' ? 'إيداع' : 'سحب'}</Badge>
            <span className={cx('num font-semibold', e.direction === 'IN' ? 'text-income' : 'text-expense')}>{fmtSyp(e.amount)}</span>
            {e.notes && <span className="text-muted">{e.notes}</span>}
            {e.status !== 'ACTIVE' ? (
              <Badge>ملغاة</Badge>
            ) : (
              can('cash.owner') && (
                <Button size="sm" variant="ghost" icon={<Ban className="size-3.5" />} onClick={() => setCancelId(e.id)}>
                  إلغاء
                </Button>
              )
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!cancelId}
        title="إلغاء الحركة"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء"
        onClose={() => setCancelId(null)}
        onConfirm={cancel}
        message="بتنعمل حركة صندوق عكسية، والحركة الأصلية بتضل محفوظة كـ «ملغاة»."
      />
    </Card>
  );
}

function OwnerModal({ direction, onClose, onSaved }: { direction: 'IN' | 'OUT' | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [occurredAt, setOccurredAt] = useState(toLocalInput());
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/cash/owner', { direction, amount, occurredAt: new Date(occurredAt).toISOString(), notes });
      toast.success(direction === 'IN' ? 'انسجّل الإيداع' : 'انسجّل السحب');
      setAmount('');
      setNotes('');
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={!!direction}
      onClose={onClose}
      title={direction === 'IN' ? 'إيداع صاحب المعمل' : 'سحب صاحب المعمل'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button variant={direction === 'IN' ? 'success' : 'danger'} onClick={save} loading={busy}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">بيأثّر على رصيد الصندوق بس، وما بيدخل بحساب الربح أو المصاريف.</p>
        <Field label="المبلغ" required>
          <NumberInput value={amount} onValue={setAmount} />
        </Field>
        <Field label="التاريخ">
          <Input type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} max={toLocalInput()} />
        </Field>
        <Field label="ملاحظات">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
