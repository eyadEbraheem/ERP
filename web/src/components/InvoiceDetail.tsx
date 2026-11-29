'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Pencil, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp, fmtUsd, MOVEMENT_TYPES, STATUS, toNumber, UNITS } from '@/lib/format';
import type { Dec, SaveResult, Unit } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, InfoRow, LinkButton, PageHeader, Spinner, cx } from './ui';
import { ConfirmDialog, useToast } from './ui/overlay';
import { PaymentsCard } from './PaymentsCard';

interface Detail {
  id: string;
  refNo: string;
  occurredAt: string;
  createdAt: string;
  status: string;
  subtotal: Dec;
  wages: Dec | null;
  exchangeRate: Dec;
  usdEquivalent: Dec;
  paidTotal: Dec;
  cogsTotal?: Dec;
  margin?: Dec;
  marginPct?: Dec;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdByName: string | null;
  cancelledByName: string | null;
  supplier?: { id: string; name: string; phone: string | null };
  customer?: { id: string; name: string; phone: string | null };
  replaces: { id: string; refNo: string } | null;
  replacedBy: { id: string; refNo: string } | null;
  lines: {
    id: string;
    lineNo: number;
    material: { id: string; name: string };
    quantityKg: Dec;
    displayUnit: Unit;
    unitPrice: Dec;
    lineTotal: Dec;
    wageShare?: Dec;
    unitCostPerKg: Dec;
    costTotal?: Dec;
    margin?: Dec;
  }[];
  payments: { id: string; amount: Dec; paidAt: string; voided: boolean; notes: string | null }[];
  movements: { id: string; type: string; reversesId: string | null; quantityKg: Dec; unitCostPerKg: Dec; occurredAt: string; createdAt: string; material: { name: string } }[];
}

export function InvoiceDetail({ kind, id }: { kind: 'purchase' | 'sale'; id: string }) {
  const router = useRouter();
  const toast = useToast();
  const can = useCan();
  const isPurchase = kind === 'purchase';
  const base = isPurchase ? '/purchases' : '/sales';
  const mod = isPurchase ? 'purchases' : 'sales';
  const { data: inv, error, loading, reload } = useApi<Detail>(`${base}/${id}`);
  const rate = useApi<{ current: { rate: Dec; enteredAt: string } | null }>('/settings/exchange-rate');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading && !inv) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!inv) return null;

  const party = isPurchase ? inv.supplier : inv.customer;
  const current = rate.data?.current;
  const currentUsd = current && toNumber(current.rate) > 0 ? toNumber(inv.subtotal) / toNumber(current.rate) : null;

  const cancel = async (reason: string) => {
    setBusy(true);
    try {
      const r = await api.post<SaveResult>(`${base}/${id}/cancel`, { reason });
      toast.success(`انلغت الفاتورة ${inv.refNo}`);
      if (r.negativeStock.length) toast.warn(`تنبيه: صارت كمية سالبة: ${r.negativeStock.map((n) => `${n.name} (${fmtQty(n.quantityKg)})`).join('، ')}`);
      setConfirm(false);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${isPurchase ? 'فاتورة شراء' : 'فاتورة مبيع'} ${inv.refNo}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={inv.status === 'ACTIVE' ? 'income' : inv.status === 'REPLACED' ? 'warn' : 'expense'}>{STATUS[inv.status]}</Badge>
            <span>{fmtDateTime(inv.occurredAt)}</span>
          </span>
        }
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
              طباعة
            </Button>
            {inv.status === 'ACTIVE' && can(`${mod}.edit`) && (
              <LinkButton href={`${base}/new?replace=${inv.id}`} variant="secondary" icon={<Pencil className="size-4" />}>
                تعديل
              </LinkButton>
            )}
            {inv.status === 'ACTIVE' && can(`${mod}.cancel`) && (
              <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setConfirm(true)}>
                إلغاء
              </Button>
            )}
          </>
        }
      />

      {(inv.replaces || inv.replacedBy || inv.status === 'CANCELLED') && (
        <div className="space-y-1 rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm text-warn">
          {inv.replaces && (
            <div>
              هالفاتورة تعديل للفاتورة{' '}
              <Link href={`${base}/${inv.replaces.id}`} className="num font-bold underline">
                {inv.replaces.refNo}
              </Link>
            </div>
          )}
          {inv.replacedBy && (
            <div>
              انعدّلت هالفاتورة، والنسخة الجديدة{' '}
              <Link href={`${base}/${inv.replacedBy.id}`} className="num font-bold underline">
                {inv.replacedBy.refNo}
              </Link>
            </div>
          )}
          {inv.status !== 'ACTIVE' && (
            <div>
              {inv.status === 'CANCELLED' ? 'انلغت' : 'انعدّلت'} بتاريخ {fmtDateTime(inv.cancelledAt)} من {inv.cancelledByName ?? '—'}
              {inv.cancelReason && ` — السبب: ${inv.cancelReason}`}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="المعلومات">
          <InfoRow label={isPurchase ? 'المورد' : 'الزبون'}>
            {party ? (
              <Link href={`${isPurchase ? '/suppliers' : '/customers'}/${party.id}`} className="hover:underline">
                {party.name}
              </Link>
            ) : (
              '—'
            )}
          </InfoRow>
          <InfoRow label="أنشأها">{inv.createdByName ?? '—'}</InfoRow>
          <InfoRow label="وقت الإدخال">{fmtDateTime(inv.createdAt)}</InfoRow>
          {inv.notes && <InfoRow label="ملاحظات">{inv.notes}</InfoRow>}
        </Card>

        <Card title="القيمة والدولار">
          <InfoRow label="قيمة الفاتورة">
            <span className="num text-lg">{fmtSyp(inv.subtotal)}</span>
          </InfoRow>
          <InfoRow label="سعر الصرف وقت الفاتورة">
            <span className="num">{fmtNumber(inv.exchangeRate)} ل.س</span>
          </InfoRow>
          <InfoRow label="المقابل بالدولار وقتها">
            <span className="num">{fmtUsd(inv.usdEquivalent)}</span>
          </InfoRow>
          {currentUsd !== null && (
            <InfoRow label={`القيمة التقديرية حالياً (${fmtNumber(current?.rate)})`}>
              <span className="num text-muted">{fmtUsd(currentUsd)}</span>
            </InfoRow>
          )}
        </Card>

        <Card title={isPurchase ? 'الدفع والأجور' : 'الربح والقبض'}>
          {!isPurchase && (
            <>
              <InfoRow label="تكلفة البضاعة المباعة">
                <span className="num">{fmtSyp(inv.cogsTotal)}</span>
              </InfoRow>
              <InfoRow label="أجور العمال">
                <span className="num">{fmtSyp(inv.wages)}</span>
              </InfoRow>
              <InfoRow label="هامش الربح">
                <span className={cx('num text-lg', toNumber(inv.margin) < 0 ? 'text-expense' : 'text-income')}>
                  {fmtSyp(inv.margin)} <span className="text-xs">({fmtNumber(inv.marginPct)}%)</span>
                </span>
              </InfoRow>
            </>
          )}
          {isPurchase && (
            <InfoRow label="أجور العمال">
              <span className="num">{inv.wages === null ? 'ما في' : fmtSyp(inv.wages)}</span>
            </InfoRow>
          )}
        </Card>
      </div>

      <PaymentsCard
        kind={isPurchase ? 'purchase' : 'sale'}
        docId={inv.id}
        total={inv.subtotal}
        paidTotal={inv.paidTotal}
        payments={inv.payments}
        active={inv.status === 'ACTIVE'}
        onChange={reload}
      />

      <Card title="المواد">
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-max text-sm">
            <thead className="bg-slate-50 text-xs text-muted">
              <tr>
                <th className="px-3 py-2 text-start">#</th>
                <th className="px-3 py-2 text-start">المادة</th>
                <th className="px-3 py-2 text-end">الكمية</th>
                <th className="px-3 py-2 text-end">سعر الوحدة</th>
                <th className="px-3 py-2 text-end">الإجمالي</th>
                {isPurchase ? (
                  <>
                    <th className="px-3 py-2 text-end">حصّة الأجور</th>
                    <th className="px-3 py-2 text-end">تكلفة الكيلو</th>
                  </>
                ) : (
                  <>
                    <th className="px-3 py-2 text-end">تكلفة الكيلو</th>
                    <th className="px-3 py-2 text-end">تكلفة الكمية</th>
                    <th className="px-3 py-2 text-end">الربح</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id} className="border-t border-line">
                  <td className="px-3 py-2 text-muted">{l.lineNo}</td>
                  <td className="px-3 py-2 font-semibold">
                    <Link href={`/inventory/${l.material.id}`} className="hover:underline">
                      {l.material.name}
                    </Link>
                  </td>
                  <td className="num px-3 py-2 text-end">{fmtQty(l.quantityKg, l.displayUnit)}</td>
                  <td className="num px-3 py-2 text-end">
                    {fmtSyp(l.unitPrice)} / {UNITS[l.displayUnit]}
                  </td>
                  <td className="num px-3 py-2 text-end font-semibold">{fmtSyp(l.lineTotal)}</td>
                  {isPurchase ? (
                    <>
                      <td className="num px-3 py-2 text-end">{fmtSyp(l.wageShare)}</td>
                      <td className="num px-3 py-2 text-end">{fmtNumber(l.unitCostPerKg, 2)}</td>
                    </>
                  ) : (
                    <>
                      <td className="num px-3 py-2 text-end">{fmtNumber(l.unitCostPerKg, 2)}</td>
                      <td className="num px-3 py-2 text-end">{fmtSyp(l.costTotal)}</td>
                      <td className={cx('num px-3 py-2 text-end font-semibold', toNumber(l.margin) < 0 ? 'text-expense' : 'text-income')}>
                        {fmtSyp(l.margin)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="حركات المخزون المرتبطة">
        <ul className="space-y-1 text-sm">
          {inv.movements.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3">
              <Badge tone={m.reversesId ? 'warn' : toNumber(m.quantityKg) > 0 ? 'income' : 'expense'}>
                {m.reversesId ? 'عكس ' : ''}
                {MOVEMENT_TYPES[m.type]}
              </Badge>
              <span className="font-semibold">{m.material.name}</span>
              <span className={cx('num', toNumber(m.quantityKg) < 0 ? 'text-expense' : 'text-income')}>{fmtQty(m.quantityKg)}</span>
              <span className="num text-muted">بتكلفة {fmtNumber(m.unitCostPerKg, 2)} ل.س/كغ</span>
              <span className="text-xs text-muted">انسجّلت {fmtDateTime(m.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>

      <ConfirmDialog
        open={confirm}
        title="إلغاء الفاتورة"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء الفاتورة"
        onClose={() => setConfirm(false)}
        onConfirm={cancel}
        message={
          <>
            رح تنعمل حركات عكسية للمخزون والصندوق بنفس تاريخ الفاتورة، والتكاليف والأرباح بعدها بتنحسب من جديد. الفاتورة بتضل محفوظة كـ «ملغاة».
            {isPurchase && <div className="mt-2 font-semibold text-warn">إذا انباعت كمية من هالمواد، ممكن يصير المخزون سالب.</div>}
          </>
        }
      />
      <div className="no-print">
        <Button variant="ghost" onClick={() => router.push(base)}>
          ← رجوع للقائمة
        </Button>
      </div>
    </div>
  );
}
