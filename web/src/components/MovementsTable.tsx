'use client';

import Link from 'next/link';
import { useState } from 'react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp, MOVEMENT_TYPES, toNumber } from '@/lib/format';
import type { Material, Movement, Paged } from '@/lib/types';
import { Badge, ErrorBox, Field, Input, Select, Spinner, cx } from './ui';
import { ServerTable, type Column } from './ui/table';
import { MovementSource } from './MovementSource';

/** سجل حركات المخزون: لكل المواد أو لمادة وحدة */
export function MovementsTable({ materialId, showCost = true }: { materialId?: string; showCost?: boolean }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [type, setType] = useState('');
  const [mat, setMat] = useState('');
  const [page, setPage] = useState(1);
  const materials = useApi<{ items: Material[] }>(materialId ? null : '/materials?active=all');
  const path = materialId
    ? `/materials/${materialId}/movements${qs({ from, to, type, page, pageSize: 50 })}`
    : `/inventory/movements${qs({ from, to, type, materialId: mat, page, pageSize: 50 })}`;
  const { data, error, loading, reload } = useApi<Paged<Movement>>(path);

  const columns: Column<Movement>[] = [
    { key: 'date', header: 'التاريخ', render: (m) => <span className="text-muted">{fmtDateTime(m.occurredAt)}</span> },
    ...(!materialId
      ? [
          {
            key: 'material',
            header: 'المادة',
            render: (m: Movement) => (
              <Link href={`/inventory/${m.material.id}`} className="font-semibold hover:underline">
                {m.material.name}
              </Link>
            ),
          },
        ]
      : []),
    {
      key: 'type',
      header: 'نوع الحركة',
      render: (m) => (
        <Badge tone={m.isReversal ? 'warn' : toNumber(m.quantityKg) > 0 ? 'income' : 'expense'}>
          {m.isReversal ? 'عكس ' : ''}
          {MOVEMENT_TYPES[m.type]}
        </Badge>
      ),
    },
    {
      key: 'qty',
      header: 'الكمية',
      align: 'end',
      render: (m) => (
        <span className={cx('num font-semibold', toNumber(m.quantityKg) < 0 ? 'text-expense' : 'text-income')}>
          {toNumber(m.quantityKg) > 0 ? '+' : ''}
          {fmtQty(m.quantityKg)}
        </span>
      ),
    },
    ...(showCost
      ? [
          { key: 'cost', header: 'تكلفة الكيلو', align: 'end' as const, render: (m: Movement) => <span className="num">{fmtNumber(m.unitCostPerKg, 2)}</span> },
          { key: 'total', header: 'القيمة', align: 'end' as const, render: (m: Movement) => <span className="num">{fmtSyp(m.totalCost)}</span> },
        ]
      : []),
    {
      key: 'after',
      header: 'الرصيد بعدها',
      align: 'end',
      render: (m) => <span className={cx('num', toNumber(m.qtyAfterKg) < 0 && 'font-bold text-expense')}>{fmtQty(m.qtyAfterKg)}</span>,
    },
    ...(showCost
      ? [{ key: 'avg', header: 'المتوسط بعدها', align: 'end' as const, render: (m: Movement) => <span className="num text-muted">{fmtNumber(m.avgCostAfter, 2)}</span> }]
      : []),
    { key: 'source', header: 'المصدر', render: (m) => <MovementSource m={m} /> },
  ];

  return (
    <div>
      <div className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!materialId && (
          <Field label="المادة">
            <Select value={mat} onChange={(e) => (setMat(e.target.value), setPage(1))}>
              <option value="">كل المواد</option>
              {(materials.data?.items ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="نوع الحركة">
          <Select value={type} onChange={(e) => (setType(e.target.value), setPage(1))}>
            <option value="">الكل</option>
            {Object.entries(MOVEMENT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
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
      </div>
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : (
        <ServerTable
          rows={data?.items ?? []}
          columns={columns}
          rowKey={(m) => m.id}
          page={page}
          pageSize={50}
          total={data?.total ?? 0}
          onPage={setPage}
          rowClassName={(m) => (m.isReversal ? 'bg-warn-soft/30' : undefined)}
        />
      )}
    </div>
  );
}
