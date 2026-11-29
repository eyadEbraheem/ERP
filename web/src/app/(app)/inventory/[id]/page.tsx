'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtCostKgTon, fmtDateTime, fmtQty, fmtSyp, MATERIAL_TYPES, toNumber } from '@/lib/format';
import type { Material } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, InfoRow, PageHeader, Spinner, StatCard } from '@/components/ui';
import { MovementsTable } from '@/components/MovementsTable';
import { MaterialModal } from '@/components/MaterialModal';

export default function MaterialPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const { data: m, error, loading, reload } = useApi<Material>(`/materials/${id}`);
  const [edit, setEdit] = useState(false);

  if (loading && !m) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!m) return null;
  const u = m.displayUnit;
  const canCost = can('materials.view_cost');

  return (
    <div className="space-y-6">
      <PageHeader
        title={m.name}
        subtitle={
          <span className="flex items-center gap-2">
            <Badge>{MATERIAL_TYPES[m.type]}</Badge>
            {!m.active && <Badge tone="expense">موقوفة</Badge>}
            <span>آخر حركة: {fmtDateTime(m.lastMovementAt)}</span>
          </span>
        }
        actions={
          can('materials.edit') && (
            <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>
              تعديل
            </Button>
          )
        }
      />

      {m.isNegative && (
        <div className="rounded-xl border border-expense/40 bg-expense-soft p-4 text-sm text-expense">
          الكمية سالبة بسبب تعديل أو إلغاء عملية. راجع سجل الحركات تحت، أو اعمل جرد لتصحيح الكمية.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="الكمية الحالية"
          value={fmtQty(m.currentQtyKg, u)}
          sub={u === 'TON' ? fmtQty(m.currentQtyKg) : fmtQty(m.currentQtyKg, 'TON')}
          tone={m.isNegative ? 'expense' : m.isLow ? 'warn' : 'neutral'}
        />
        {canCost && <StatCard label="متوسط التكلفة" value={`${toNumber(m.avgCostPerKg).toLocaleString('en-US', { maximumFractionDigits: 2 })} ل.س/كغ`} sub={fmtCostKgTon(m.avgCostPerKg)} />}
        {canCost && <StatCard label="قيمة الكمية الموجودة" value={fmtSyp(m.stockValue)} tone="primary" />}
        <StatCard label="حد التنبيه" value={toNumber(m.minStockKg) > 0 ? fmtQty(m.minStockKg, u) : 'بدون'} tone={m.isLow ? 'warn' : 'neutral'} />
      </div>

      <Card title="ملخص الكميات">
        <div className="grid gap-x-10 sm:grid-cols-2">
          <div>
            <InfoRow label="رصيد افتتاحي">{fmtQty(m.totals.openingKg, u)}</InfoRow>
            <InfoRow label="إجمالي المشترى">{fmtQty(m.totals.purchasedKg, u)}</InfoRow>
            <InfoRow label="إجمالي الناتج من التصنيع">{fmtQty(m.totals.producedKg, u)}</InfoRow>
          </div>
          <div>
            <InfoRow label="إجمالي المباع">{fmtQty(m.totals.soldKg, u)}</InfoRow>
            <InfoRow label="إجمالي المستهلك بالتصنيع">{fmtQty(m.totals.consumedKg, u)}</InfoRow>
            <InfoRow label="تسويات الجرد">{fmtQty(m.totals.adjustedKg, u)}</InfoRow>
            <InfoRow label="إجمالي الفاقد">{fmtQty(m.totals.lossKg, u)}</InfoRow>
          </div>
        </div>
      </Card>

      <Card title="سجل حركات المادة">
        <MovementsTable materialId={m.id} showCost={canCost} />
      </Card>

      <MaterialModal open={edit} material={m} onClose={() => setEdit(false)} onSaved={reload} />
    </div>
  );
}
