'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Pencil, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp, MOVEMENT_TYPES, STATUS, toNumber } from '@/lib/format';
import { fmtDuration, PROCESS_LABEL, processBase, type ProcessType } from '@/lib/processing';
import type { Dec, SaveResult, Unit } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, InfoRow, LinkButton, PageHeader, Spinner, StatCard, cx } from './ui';
import { ConfirmDialog, useToast } from './ui/overlay';
import { PaymentsCard, type PaymentRow } from './PaymentsCard';
import { Printer as PrintIcon } from 'lucide-react';

interface Detail {
  id: string;
  refNo: string;
  type: ProcessType;
  source: string;
  status: string;
  occurredAt: string;
  createdAt: string;
  durationMinutes: number;
  inputQtyKg: Dec;
  outputQtyKg: Dec;
  lossQtyKg: Dec;
  lossPct: Dec;
  inputCost: Dec;
  wagesTotal: Dec;
  operatingTotal: Dec;
  productionCost: Dec;
  outputCostPerKg: Dec;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdByName: string | null;
  cancelledByName: string | null;
  machine: { name: string };
  customer: { id: string; name: string } | null;
  serviceFee: Dec | null;
  extraCharges: Dec;
  billTotal: Dec | null;
  paidTotal: Dec;
  serviceProfit: Dec | null;
  priceOverridden: boolean;
  charges: { id: string; description: string; amount: Dec }[];
  payments: PaymentRow[];
  outputMaterial: { id: string; name: string; displayUnit: Unit } | null;
  replaces: { id: string; refNo: string } | null;
  replacedBy: { id: string; refNo: string } | null;
  inputs: {
    id: string;
    lineNo: number;
    quantityKg: Dec;
    displayUnit: Unit;
    unitCostPerKg: Dec;
    costTotal: Dec;
    pricePerTon: Dec | null;
    serviceFee: Dec | null;
    customerMaterialName: string | null;
    material: { id: string; name: string } | null;
  }[];
  operatingCosts: { id: string; kind: string; description: string | null; quantity: Dec | null; unitPrice: Dec | null; amount: Dec }[];
  wageRows: { id: string; amount: Dec }[];
  movements: { id: string; type: string; reversesId: string | null; quantityKg: Dec; unitCostPerKg: Dec; createdAt: string; material: { name: string } }[];
}

export function ProcessDetail({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const can = useCan();
  const { data: op, error, loading, reload } = useApi<Detail>(`/processing/${id}`);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading && !op) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!op) return null;
  const base = processBase(op.type);

  const cancel = async (reason: string) => {
    setBusy(true);
    try {
      const r = await api.post<SaveResult>(`/processing/${id}/cancel`, { reason });
      toast.success(`انلغت العملية ${op.refNo}`);
      if (r.negativeStock.length) toast.warn(`تنبيه: صارت كمية سالبة: ${r.negativeStock.map((n) => `${n.name} (${fmtQty(n.quantityKg)})`).join('، ')}`);
      setConfirm(false);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const perKg = toNumber(op.outputCostPerKg);
  const isCustomer = op.source === 'CUSTOMER';
  if (isCustomer) return <CustomerService op={op} reload={reload} onCancel={() => setConfirm(true)} confirm={confirm} setConfirm={setConfirm} cancel={cancel} busy={busy} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`عملية ${PROCESS_LABEL[op.type]} ${op.refNo}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={op.status === 'ACTIVE' ? 'income' : op.status === 'REPLACED' ? 'warn' : 'expense'}>{STATUS[op.status]}</Badge>
            <Badge>{op.source === 'FACTORY' ? 'مخزون المعمل' : 'مواد زبون'}</Badge>
            <span>
              {fmtDateTime(op.occurredAt)} · {op.machine.name}
            </span>
          </span>
        }
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
              طباعة
            </Button>
            {op.status === 'ACTIVE' && can('processing.edit') && (
              <LinkButton href={`${base}/new?replace=${op.id}`} variant="secondary" icon={<Pencil className="size-4" />}>
                تعديل
              </LinkButton>
            )}
            {op.status === 'ACTIVE' && can('processing.cancel') && (
              <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setConfirm(true)}>
                إلغاء
              </Button>
            )}
          </>
        }
      />

      {(op.replaces || op.replacedBy || op.status !== 'ACTIVE') && (
        <div className="space-y-1 rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm text-warn">
          {op.replaces && (
            <div>
              هالعملية تعديل للعملية{' '}
              <Link href={`${base}/${op.replaces.id}`} className="num font-bold underline">
                {op.replaces.refNo}
              </Link>
            </div>
          )}
          {op.replacedBy && (
            <div>
              انعدّلت، والنسخة الجديدة{' '}
              <Link href={`${base}/${op.replacedBy.id}`} className="num font-bold underline">
                {op.replacedBy.refNo}
              </Link>
            </div>
          )}
          {op.status !== 'ACTIVE' && (
            <div>
              {op.status === 'CANCELLED' ? 'انلغت' : 'انعدّلت'} بتاريخ {fmtDateTime(op.cancelledAt)} من {op.cancelledByName ?? '—'}
              {op.cancelReason && ` — السبب: ${op.cancelReason}`}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="الداخل" value={fmtQty(op.inputQtyKg)} />
        <StatCard label="الناتج" value={fmtQty(op.outputQtyKg)} sub={op.outputMaterial?.name} tone="income" />
        <StatCard label="الفاقد" value={fmtQty(op.lossQtyKg)} sub={`${fmtNumber(op.lossPct, 2)}% من الداخل`} tone="warn" />
        <StatCard label="تكلفة كيلو الناتج" value={`${fmtNumber(perKg, 2)} ل.س`} sub={`الطن ${fmtNumber(perKg * 1000, 0)} ل.س`} tone="primary" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="المواد الداخلة" className="lg:col-span-2">
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-max text-sm">
              <thead className="bg-slate-50 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-start">المادة</th>
                  <th className="px-3 py-2 text-end">الكمية</th>
                  <th className="px-3 py-2 text-end">تكلفة الكيلو وقتها</th>
                  <th className="px-3 py-2 text-end">التكلفة</th>
                </tr>
              </thead>
              <tbody>
                {op.inputs.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold">
                      {i.material ? (
                        <Link href={`/inventory/${i.material.id}`} className="hover:underline">
                          {i.material.name}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="num px-3 py-2 text-end">{fmtQty(i.quantityKg, i.displayUnit)}</td>
                    <td className="num px-3 py-2 text-end">{fmtNumber(i.unitCostPerKg, 2)}</td>
                    <td className="num px-3 py-2 text-end font-semibold">{fmtSyp(i.costTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {op.outputMaterial && (
            <p className="mt-3 text-sm">
              الناتج انضاف لمخزون{' '}
              <Link href={`/inventory/${op.outputMaterial.id}`} className="font-bold hover:underline">
                {op.outputMaterial.name}
              </Link>{' '}
              بكمية <b className="num">{fmtQty(op.outputQtyKg, op.outputMaterial.displayUnit)}</b>
            </p>
          )}
        </Card>

        <Card title="حساب تكلفة الإنتاج">
          <InfoRow label="تكلفة المواد الداخلة">
            <span className="num">{fmtSyp(op.inputCost)}</span>
          </InfoRow>
          <InfoRow label="أجور العمال">
            <span className="num">{fmtSyp(op.wagesTotal)}</span>
          </InfoRow>
          {op.operatingCosts.map((c) => (
            <InfoRow key={c.id} label={c.kind === 'DIESEL' ? `مازوت (${fmtNumber(c.quantity, 3)} ليتر × ${fmtNumber(c.unitPrice)})` : (c.description ?? 'تكلفة تشغيل')}>
              <span className="num">{fmtSyp(c.amount)}</span>
            </InfoRow>
          ))}
          <InfoRow label="إجمالي تكلفة الإنتاج">
            <span className="num text-lg">{fmtSyp(op.productionCost)}</span>
          </InfoRow>
          <InfoRow label={`÷ الناتج ${fmtQty(op.outputQtyKg)}`}>
            <span className="num text-lg text-primary">{fmtNumber(perKg, 2)} ل.س/كغ</span>
          </InfoRow>
          <InfoRow label="مدة التشغيل">{fmtDuration(op.durationMinutes)}</InfoRow>
          <InfoRow label="أنشأها">{op.createdByName ?? '—'}</InfoRow>
          {op.notes && <InfoRow label="ملاحظات">{op.notes}</InfoRow>}
        </Card>
      </div>

      <Card title="حركات المخزون المرتبطة">
        <ul className="space-y-1 text-sm">
          {op.movements.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3">
              <Badge tone={m.reversesId ? 'warn' : toNumber(m.quantityKg) > 0 ? 'income' : 'expense'}>
                {m.reversesId ? 'عكس ' : ''}
                {MOVEMENT_TYPES[m.type]}
              </Badge>
              <span className="font-semibold">{m.material.name}</span>
              <span className={cx('num', toNumber(m.quantityKg) < 0 ? 'text-expense' : 'text-income')}>{fmtQty(m.quantityKg)}</span>
              <span className="num text-muted">بتكلفة {fmtNumber(m.unitCostPerKg, 2)} ل.س/كغ</span>
            </li>
          ))}
        </ul>
      </Card>

      <ConfirmDialog
        open={confirm}
        title="إلغاء العملية"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء العملية"
        onClose={() => setConfirm(false)}
        onConfirm={cancel}
        message={
          <>
            المواد الداخلة بترجع للمخزون، والناتج بينشال، والأجور والمازوت بيرجعوا للصندوق. تكلفة كل شي انعمل من الناتج بعدها بتنحسب من جديد.
            <div className="mt-2 font-semibold text-warn">إذا انباع أو انخلط شي من الناتج، ممكن يصير مخزونه سالب.</div>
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

/** عرض خدمة الزبون: الفاتورة والقبض والربح */
function CustomerService({
  op,
  reload,
  onCancel,
  confirm,
  setConfirm,
  cancel,
  busy,
}: {
  op: Detail;
  reload: () => void;
  onCancel: () => void;
  confirm: boolean;
  setConfirm: (v: boolean) => void;
  cancel: (reason: string) => void;
  busy: boolean;
}) {
  const can = useCan();
  const base = processBase(op.type);
  const diesel = op.operatingCosts.filter((c) => c.kind === 'DIESEL');
  return (
    <div className="space-y-6">
      <PageHeader
        title={`خدمة ${PROCESS_LABEL[op.type]} ${op.refNo}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={op.status === 'ACTIVE' ? 'income' : op.status === 'REPLACED' ? 'warn' : 'expense'}>{STATUS[op.status]}</Badge>
            <Badge tone="primary">مواد زبون</Badge>
            <span>
              {fmtDateTime(op.occurredAt)} · {op.machine.name}
            </span>
          </span>
        }
        actions={
          <>
            <LinkButton href={`/print/service/${op.id}`} variant="secondary" icon={<PrintIcon className="size-4" />}>
              طباعة فاتورة الزبون
            </LinkButton>
            {op.status === 'ACTIVE' && can('processing.edit') && (
              <LinkButton href={`${base}/new?replace=${op.id}`} variant="secondary" icon={<Pencil className="size-4" />}>
                تعديل
              </LinkButton>
            )}
            {op.status === 'ACTIVE' && can('processing.cancel') && (
              <Button variant="danger" icon={<Ban className="size-4" />} onClick={onCancel}>
                إلغاء
              </Button>
            )}
          </>
        }
      />
      {op.status !== 'ACTIVE' && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm text-warn">
          {op.status === 'CANCELLED' ? 'انلغت' : 'انعدّلت'} بتاريخ {fmtDateTime(op.cancelledAt)} من {op.cancelledByName ?? '—'}
          {op.cancelReason && ` — السبب: ${op.cancelReason}`}
          {op.replacedBy && (
            <>
              {' '}
              · النسخة الجديدة{' '}
              <Link href={`${base}/${op.replacedBy.id}`} className="num font-bold underline">
                {op.replacedBy.refNo}
              </Link>
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="الزبون" value={op.customer?.name ?? '—'} />
        <StatCard label="فاتورة الزبون" value={fmtSyp(op.billTotal)} tone="income" />
        <StatCard label="أجور ومازوت وتكاليف" value={fmtSyp(toNumber(op.wagesTotal) + toNumber(op.operatingTotal))} tone="expense" />
        <StatCard label="ربح الخدمة" value={fmtSyp(op.serviceProfit)} tone={toNumber(op.serviceProfit) < 0 ? 'expense' : 'income'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="فاتورة الزبون" className="lg:col-span-2">
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-max text-sm">
              <thead className="bg-slate-50 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-start">البيان</th>
                  <th className="px-3 py-2 text-end">الكمية</th>
                  <th className="px-3 py-2 text-end">سعر الطن</th>
                  <th className="px-3 py-2 text-end">المبلغ</th>
                </tr>
              </thead>
              <tbody>
                {op.inputs.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold">
                      {PROCESS_LABEL[op.type]} {i.customerMaterialName ?? i.material?.name}
                    </td>
                    <td className="num px-3 py-2 text-end">{fmtQty(i.quantityKg, i.displayUnit)}</td>
                    <td className="num px-3 py-2 text-end">{fmtSyp(i.pricePerTon)}</td>
                    <td className="num px-3 py-2 text-end font-semibold">{fmtSyp(i.serviceFee)}</td>
                  </tr>
                ))}
                {op.charges.map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <td className="px-3 py-2" colSpan={3}>
                      {c.description}
                    </td>
                    <td className="num px-3 py-2 text-end font-semibold">{fmtSyp(c.amount)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-line bg-slate-50">
                  <td className="px-3 py-2 font-bold" colSpan={3}>
                    الإجمالي
                  </td>
                  <td className="num px-3 py-2 text-end text-base font-extrabold">{fmtSyp(op.billTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {op.priceOverridden && <p className="mt-2 text-xs text-warn">سعر الطن بهالعملية انعدّل يدوياً عن سعر الإعدادات.</p>}
          <p className="mt-3 text-sm text-muted">
            الكمية الداخلة {fmtQty(op.inputQtyKg)} · الناتج {fmtQty(op.outputQtyKg)} · الفاقد {fmtQty(op.lossQtyKg)} · التشغيل {fmtDuration(op.durationMinutes)}
          </p>
        </Card>
        <div className="space-y-6">
          <PaymentsCard kind="service" docId={op.id} total={op.billTotal} paidTotal={op.paidTotal} payments={op.payments} active={op.status === 'ACTIVE'} onChange={reload} />
          <Card title="يلي دفعه المعمل">
            <InfoRow label="أجور العمال">
              <span className="num">{fmtSyp(op.wagesTotal)}</span>
            </InfoRow>
            {diesel.map((c) => (
              <InfoRow key={c.id} label={`مازوت (${fmtNumber(c.quantity, 3)} ليتر × ${fmtNumber(c.unitPrice)})`}>
                <span className="num">{fmtSyp(c.amount)}</span>
              </InfoRow>
            ))}
            {op.operatingCosts
              .filter((c) => c.kind === 'OTHER')
              .map((c) => (
                <InfoRow key={c.id} label={c.description ?? 'تكلفة'}>
                  <span className="num">{fmtSyp(c.amount)}</span>
                </InfoRow>
              ))}
            <InfoRow label="أنشأها">{op.createdByName ?? '—'}</InfoRow>
            {op.notes && <InfoRow label="ملاحظات">{op.notes}</InfoRow>}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        title="إلغاء الخدمة"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء الخدمة"
        onClose={() => setConfirm(false)}
        onConfirm={cancel}
        message="المبلغ المقبوض من الزبون بيرجع من الصندوق، والأجور والمازوت بيرجعوا للصندوق، والعملية بتضل محفوظة كـ «ملغاة»."
      />
    </div>
  );
}
