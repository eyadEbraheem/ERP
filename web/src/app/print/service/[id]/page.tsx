'use client';

import { useParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { fmtDateTime, fmtQty, fmtSyp, toNumber } from '@/lib/format';
import { PROCESS_LABEL, type ProcessType } from '@/lib/processing';
import type { Dec, Unit } from '@/lib/types';
import { Button, ErrorBox, Spinner } from '@/components/ui';

interface Op {
  refNo: string;
  type: ProcessType;
  status: string;
  occurredAt: string;
  customer: { name: string } | null;
  billTotal: Dec | null;
  paidTotal: Dec;
  notes: string | null;
  inputs: { id: string; quantityKg: Dec; displayUnit: Unit; pricePerTon: Dec | null; serviceFee: Dec | null; customerMaterialName: string | null }[];
  charges: { id: string; description: string; amount: Dec }[];
}

/** فاتورة خدمة الزبون للطباعة (بدون القائمة الجانبية) */
export default function PrintServicePage() {
  const { id } = useParams<{ id: string }>();
  const { data: op, error, loading } = useApi<Op>(`/processing/${id}`);
  const general = useApi<{ factoryName: string }>('/settings/general');
  if (loading) return <Spinner />;
  if (error || !op) return <ErrorBox message={error ?? 'غير موجودة'} />;
  const remaining = toNumber(op.billTotal) - toNumber(op.paidTotal);

  return (
    <div className="mx-auto max-w-3xl bg-white p-8 text-sm print:p-0">
      <div className="no-print mb-6 flex justify-between">
        <Button variant="secondary" onClick={() => history.back()}>
          ← رجوع
        </Button>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          طباعة
        </Button>
      </div>
      <header className="mb-6 flex items-start justify-between border-b-2 border-ink pb-4">
        <div>
          <h1 className="text-2xl font-extrabold">{general.data?.factoryName ?? 'معمل الأعلاف'}</h1>
          <p className="text-muted">فاتورة خدمة {PROCESS_LABEL[op.type]}</p>
        </div>
        <div className="text-end">
          <div className="num text-lg font-bold">{op.refNo}</div>
          <div>{fmtDateTime(op.occurredAt)}</div>
          {op.status !== 'ACTIVE' && <div className="font-bold text-expense">{op.status === 'CANCELLED' ? 'ملغاة' : 'معدّلة'}</div>}
        </div>
      </header>
      <p className="mb-4 text-base">
        السيد/ة: <b>{op.customer?.name}</b>
      </p>
      <table className="mb-4 w-full border border-ink/30">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-ink/30 px-3 py-2 text-start">البيان</th>
            <th className="border border-ink/30 px-3 py-2 text-end">الكمية</th>
            <th className="border border-ink/30 px-3 py-2 text-end">سعر الطن</th>
            <th className="border border-ink/30 px-3 py-2 text-end">المبلغ</th>
          </tr>
        </thead>
        <tbody>
          {op.inputs.map((i) => (
            <tr key={i.id}>
              <td className="border border-ink/30 px-3 py-2">
                {PROCESS_LABEL[op.type]} {i.customerMaterialName}
              </td>
              <td className="num border border-ink/30 px-3 py-2 text-end">{fmtQty(i.quantityKg, i.displayUnit)}</td>
              <td className="num border border-ink/30 px-3 py-2 text-end">{fmtSyp(i.pricePerTon)}</td>
              <td className="num border border-ink/30 px-3 py-2 text-end">{fmtSyp(i.serviceFee)}</td>
            </tr>
          ))}
          {op.charges.map((c) => (
            <tr key={c.id}>
              <td className="border border-ink/30 px-3 py-2" colSpan={3}>
                {c.description}
              </td>
              <td className="num border border-ink/30 px-3 py-2 text-end">{fmtSyp(c.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-100 font-bold">
            <td className="border border-ink/30 px-3 py-2" colSpan={3}>
              الإجمالي
            </td>
            <td className="num border border-ink/30 px-3 py-2 text-end text-base">{fmtSyp(op.billTotal)}</td>
          </tr>
          <tr>
            <td className="border border-ink/30 px-3 py-2" colSpan={3}>
              المقبوض
            </td>
            <td className="num border border-ink/30 px-3 py-2 text-end">{fmtSyp(op.paidTotal)}</td>
          </tr>
          {remaining > 0.001 && (
            <tr className="font-bold">
              <td className="border border-ink/30 px-3 py-2" colSpan={3}>
                المتبقي
              </td>
              <td className="num border border-ink/30 px-3 py-2 text-end">{fmtSyp(remaining)}</td>
            </tr>
          )}
        </tfoot>
      </table>
      {op.notes && <p className="mb-4">ملاحظات: {op.notes}</p>}
      <div className="mt-16 flex justify-between text-muted">
        <span>توقيع المعمل: ..................</span>
        <span>توقيع الزبون: ..................</span>
      </div>
    </div>
  );
}
