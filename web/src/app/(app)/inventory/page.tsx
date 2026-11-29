'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDate, fmtNumber, fmtQty, fmtSyp, MATERIAL_TYPES, toNumber } from '@/lib/format';
import type { Dec, Material } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, PageHeader, Select, Spinner, StatCard, cx } from '@/components/ui';
import { DataTable, type Column } from '@/components/ui/table';
import { InventoryTabs } from '@/components/InventoryTabs';
import { MaterialModal } from '@/components/MaterialModal';

export default function InventoryPage() {
  const can = useCan();
  const [type, setType] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const { data, error, loading, reload } = useApi<{ items: Material[]; summary: { count: number; low: number; negative: number; stockValue: Dec } }>(
    `/materials?active=${showInactive ? 'all' : 'true'}${type ? `&type=${type}` : ''}`,
  );
  const [edit, setEdit] = useState<Material | null>(null);
  const [adding, setAdding] = useState(false);
  const canCost = can('materials.view_cost');

  const columns: Column<Material>[] = [
    {
      key: 'name',
      header: 'المادة',
      sort: (m) => m.name,
      render: (m) => (
        <Link href={`/inventory/${m.id}`} className="font-semibold hover:underline">
          {m.name}
          {!m.active && <span className="ms-2 text-xs text-muted">(موقوفة)</span>}
        </Link>
      ),
    },
    { key: 'type', header: 'النوع', sort: (m) => m.type, render: (m) => <Badge>{MATERIAL_TYPES[m.type]}</Badge> },
    {
      key: 'qty',
      header: 'الكمية الحالية',
      align: 'end',
      sort: (m) => toNumber(m.currentQtyKg),
      render: (m) => (
        <span className={cx('inline-flex items-center gap-2 font-bold', m.isNegative ? 'text-expense' : m.isLow ? 'text-warn' : '')}>
          {m.isNegative && <Badge tone="expense">سالب</Badge>}
          {!m.isNegative && m.isLow && <Badge tone="warn">منخفض</Badge>}
          <span className="num">{fmtQty(m.currentQtyKg, m.displayUnit)}</span>
        </span>
      ),
    },
    { key: 'purchased', header: 'المشترى', align: 'end', sort: (m) => toNumber(m.totals.purchasedKg), render: (m) => <span className="num">{fmtQty(m.totals.purchasedKg, m.displayUnit)}</span> },
    { key: 'sold', header: 'المباع', align: 'end', sort: (m) => toNumber(m.totals.soldKg), render: (m) => <span className="num">{fmtQty(m.totals.soldKg, m.displayUnit)}</span> },
    { key: 'consumed', header: 'المستهلك بالتصنيع', align: 'end', render: (m) => <span className="num">{fmtQty(m.totals.consumedKg, m.displayUnit)}</span> },
    { key: 'produced', header: 'الناتج من التصنيع', align: 'end', render: (m) => <span className="num">{fmtQty(m.totals.producedKg, m.displayUnit)}</span> },
    { key: 'loss', header: 'الفاقد', align: 'end', render: (m) => <span className="num">{fmtQty(m.totals.lossKg, m.displayUnit)}</span> },
    ...(canCost
      ? [
          {
            key: 'avg',
            header: 'متوسط التكلفة / كغ',
            align: 'end' as const,
            sort: (m: Material) => toNumber(m.avgCostPerKg),
            render: (m: Material) => <span className="num">{fmtNumber(m.avgCostPerKg, 2)}</span>,
          },
          {
            key: 'value',
            header: 'قيمة المخزون',
            align: 'end' as const,
            sort: (m: Material) => toNumber(m.stockValue),
            render: (m: Material) => <span className="num font-semibold">{fmtSyp(m.stockValue)}</span>,
          },
        ]
      : []),
    { key: 'last', header: 'آخر حركة', sort: (m) => m.lastMovementAt ?? '', render: (m) => <span className="text-muted">{fmtDate(m.lastMovementAt)}</span> },
    ...(can('materials.edit')
      ? [
          {
            key: 'edit',
            header: '',
            render: (m: Material) => (
              <Button variant="ghost" size="sm" onClick={() => setEdit(m)} icon={<Pencil className="size-4" />} aria-label="تعديل" />
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title="المخزون والجرد"
        subtitle="كل المواد الخام والمعالجة والمنتجات النهائية"
        actions={
          can('materials.create') && (
            <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              إضافة مادة
            </Button>
          )
        }
      />
      <InventoryTabs />

      {data && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="عدد المواد" value={data.summary.count} />
          {canCost && <StatCard label="قيمة المخزون الحالي" value={fmtSyp(data.summary.stockValue)} tone="primary" />}
          <StatCard label="تحت الحد الأدنى" value={data.summary.low} tone={data.summary.low ? 'warn' : 'neutral'} />
          <StatCard label="كمية سالبة" value={data.summary.negative} tone={data.summary.negative ? 'expense' : 'neutral'} sub="بسبب تعديل أو إلغاء" />
        </div>
      )}

      <Card>
        {error ? (
          <ErrorBox message={error} onRetry={reload} />
        ) : loading && !data ? (
          <Spinner />
        ) : (
          <DataTable
            rows={data?.items ?? []}
            columns={columns}
            rowKey={(m) => m.id}
            search={(m) => m.name}
            searchPlaceholder="ابحث عن مادة"
            pageSize={50}
            rowClassName={(m) => (m.isNegative ? 'bg-expense-soft/50' : m.isLow ? 'bg-warn-soft/50' : undefined)}
            toolbar={
              <>
                <Select value={type} onChange={(e) => setType(e.target.value)} className="w-auto">
                  <option value="">كل الأنواع</option>
                  <option value="RAW">خام</option>
                  <option value="PROCESSED">معالجة</option>
                  <option value="FINAL">منتج نهائي</option>
                </Select>
                <label className="flex items-center gap-2 text-sm text-muted">
                  <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                  عرض الموقوفة
                </label>
              </>
            }
          />
        )}
      </Card>

      <MaterialModal open={adding || !!edit} material={edit} onClose={() => (setAdding(false), setEdit(null))} onSaved={reload} />
    </div>
  );
}
