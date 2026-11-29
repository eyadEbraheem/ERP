'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtNumber, toDateInput, toNumber } from '@/lib/format';
import type { Material, Party } from '@/lib/types';
import { Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui';
import { Pager } from '@/components/ui/table';

type ColType = 'text' | 'date' | 'datetime' | 'qty' | 'money' | 'cost' | 'number' | 'percent';

interface ReportMeta {
  key: string;
  title: string;
  description: string;
  filters: string[];
}

interface Report extends ReportMeta {
  columns: { key: string; label: string; type: ColType }[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
  summary?: { label: string; value: string | number; type: ColType; tone?: 'income' | 'expense' }[];
}

function fmt(v: unknown, type: ColType): string {
  if (v === null || v === undefined || v === '') return '';
  switch (type) {
    case 'date':
      return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? fmtDate(v) : String(v);
    case 'datetime':
      return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? fmtDateTime(v) : String(v);
    case 'qty':
      return fmtNumber(v as string, 3);
    case 'money':
      return fmtNumber(v as string, 2);
    case 'cost':
      return fmtNumber(v as string, 2);
    case 'number':
      return fmtNumber(v as string, 2);
    case 'percent':
      return `${fmtNumber(v as string, 2)}%`;
    default:
      return String(v);
  }
}

const isNum = (t: ColType) => t !== 'text' && t !== 'date' && t !== 'datetime';
const PAGE = 100;

function ReportsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const can = useCan();
  const list = useApi<ReportMeta[]>('/reports');
  const key = params.get('r') ?? 'profit';
  const filters = {
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    materialId: params.get('materialId') ?? '',
    materialType: params.get('materialType') ?? '',
    supplierId: params.get('supplierId') ?? '',
    customerId: params.get('customerId') ?? '',
    machineId: params.get('machineId') ?? '',
    type: params.get('type') ?? '',
    source: params.get('source') ?? '',
  };
  const query = qs(filters);
  const report = useApi<Report>(`/reports/${key}${query}`);
  const materials = useApi<{ items: Material[] }>('/materials?active=all');
  const suppliers = useApi<{ items: Party[] }>('/suppliers?active=all');
  const customers = useApi<{ items: Party[] }>('/customers?active=all');
  const machines = useApi<{ id: string; name: string }[]>('/processing/machines');
  const general = useApi<{ factoryName: string }>('/settings/general');
  const [page, setPage] = useState(1);
  const [printing, setPrinting] = useState(false);

  useEffect(() => setPage(1), [key, query]);

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`/reports?${next.toString()}`, { scroll: false });
  };

  const meta = list.data?.find((r) => r.key === key);
  const has = (f: string) => meta?.filters.includes(f);

  // نص الفلاتر للطباعة والتصدير، بنفس الأسماء يلي على الشاشة
  const filterText = useMemo(() => {
    const parts: string[] = [];
    if (filters.from || filters.to) parts.push(`الفترة: ${filters.from ? fmtDate(filters.from + 'T00:00') : 'البداية'} ← ${filters.to ? fmtDate(filters.to + 'T00:00') : 'اليوم'}`);
    else if (has('period')) parts.push('كل الفترات');
    const name = (list: { id: string; name: string }[] | null | undefined, id: string) => list?.find((x) => x.id === id)?.name;
    if (filters.materialId) parts.push(`المادة: ${name(materials.data?.items, filters.materialId)}`);
    if (filters.supplierId) parts.push(`المورد: ${name(suppliers.data?.items, filters.supplierId)}`);
    if (filters.customerId) parts.push(`الزبون: ${name(customers.data?.items, filters.customerId)}`);
    if (filters.machineId) parts.push(`الآلة: ${name(machines.data, filters.machineId)}`);
    if (filters.type) parts.push(`النوع: ${{ SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' }[filters.type]}`);
    if (filters.source) parts.push(filters.source === 'FACTORY' ? 'للمعمل فقط' : 'خدمات الزبائن فقط');
    if (filters.materialType) parts.push(`نوع المادة: ${{ RAW: 'خام', PROCESSED: 'معالجة', FINAL: 'منتج نهائي' }[filters.materialType]}`);
    return parts.join(' · ') || 'بدون فلاتر';
  }, [query, materials.data, suppliers.data, customers.data, machines.data, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  const quick = (kind: 'today' | 'month' | 'year' | 'all') => {
    const t = new Date();
    if (kind === 'all') return set({ from: '', to: '' });
    const from = kind === 'today' ? t : kind === 'month' ? new Date(t.getFullYear(), t.getMonth(), 1) : new Date(t.getFullYear(), 0, 1);
    set({ from: toDateInput(from), to: toDateInput(t) });
  };

  const print = () => {
    setPrinting(true);
    setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 100);
  };

  const r = report.data;
  const rows = r ? (printing ? r.rows : r.rows.slice((page - 1) * PAGE, page * PAGE)) : [];

  return (
    <div className="print-landscape">
      <div className="no-print">
      <PageHeader
        title="التقارير"
        subtitle="كل الأرقام من السجلات الفعلية. العمليات الملغاة والمعدّلة مستبعدة."
        actions={
          r && (
            <>
              {can('reports.export') && (
                <a
                  href={`/api/reports/${key}/export.xlsx${qs({ ...filters, filterText })}`}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-income px-4 text-sm font-semibold text-white shadow-sm hover:opacity-90"
                >
                  <FileSpreadsheet className="size-4" />
                  تصدير Excel
                </a>
              )}
              <Button variant="secondary" icon={<Printer className="size-4" />} onClick={print}>
                طباعة / PDF
              </Button>
            </>
          )
        }
      />
      </div>

      <div className="grid gap-6 xl:grid-cols-[18rem_1fr] print:block">
        <aside className="no-print">
          <Card title="قائمة التقارير">
            {!list.data ? (
              <Spinner />
            ) : (
              <nav className="-m-2 space-y-0.5">
                {list.data.map((x) => (
                  <button
                    key={x.key}
                    onClick={() => set({ r: x.key })}
                    className={cx('block w-full rounded-lg px-3 py-2 text-start text-sm', x.key === key ? 'bg-blue-50 font-bold text-primary' : 'hover:bg-slate-50')}
                  >
                    {x.title}
                  </button>
                ))}
              </nav>
            )}
          </Card>
        </aside>

        <div className="min-w-0 space-y-4">
          {meta && (
            <Card>
              <div className="no-print">
                <h2 className="text-lg font-bold">{meta.title}</h2>
                <p className="mb-4 text-sm text-muted">{meta.description}</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {has('period') && (
                    <>
                      <Field label="من تاريخ">
                        <Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
                      </Field>
                      <Field label="لتاريخ">
                        <Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
                      </Field>
                    </>
                  )}
                  {has('material') && (
                    <Field label="المادة">
                      <Select value={filters.materialId} onChange={(e) => set({ materialId: e.target.value })}>
                        <option value="">كل المواد</option>
                        {(materials.data?.items ?? []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {has('materialType') && (
                    <Field label="نوع المادة">
                      <Select value={filters.materialType} onChange={(e) => set({ materialType: e.target.value })}>
                        <option value="">الكل</option>
                        <option value="RAW">خام</option>
                        <option value="PROCESSED">معالجة</option>
                        <option value="FINAL">منتج نهائي</option>
                      </Select>
                    </Field>
                  )}
                  {has('supplier') && (
                    <Field label="المورد">
                      <Select value={filters.supplierId} onChange={(e) => set({ supplierId: e.target.value })}>
                        <option value="">الكل</option>
                        {(suppliers.data?.items ?? []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {has('customer') && (
                    <Field label="الزبون">
                      <Select value={filters.customerId} onChange={(e) => set({ customerId: e.target.value })}>
                        <option value="">الكل</option>
                        {(customers.data?.items ?? []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {has('processType') && (
                    <Field label="نوع العملية">
                      <Select value={filters.type} onChange={(e) => set({ type: e.target.value })}>
                        <option value="">الكل</option>
                        <option value="SCREENING">غربلة</option>
                        <option value="GRINDING">جرش</option>
                        <option value="MIXING">خلط</option>
                      </Select>
                    </Field>
                  )}
                  {has('source') && (
                    <Field label="لمين">
                      <Select value={filters.source} onChange={(e) => set({ source: e.target.value })}>
                        <option value="">الكل</option>
                        <option value="FACTORY">المعمل</option>
                        <option value="CUSTOMER">خدمات الزبائن</option>
                      </Select>
                    </Field>
                  )}
                  {has('machine') && (
                    <Field label="الآلة">
                      <Select value={filters.machineId} onChange={(e) => set({ machineId: e.target.value })}>
                        <option value="">الكل</option>
                        {(machines.data ?? []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                </div>
                {has('period') && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(
                      [
                        ['today', 'اليوم'],
                        ['month', 'هالشهر'],
                        ['year', 'هالسنة'],
                        ['all', 'كل الفترات'],
                      ] as const
                    ).map(([k, l]) => (
                      <Button key={k} size="sm" variant="secondary" onClick={() => quick(k)}>
                        {l}
                      </Button>
                    ))}
                  </div>
                )}
              </div>

              {/* رأس الطباعة */}
              <div className="hidden print:block">
                <h1 className="text-xl font-extrabold">
                  {general.data?.factoryName ?? 'معمل الأعلاف'} — {meta.title}
                </h1>
                <p className="mb-3 text-sm">
                  {filterText} · تاريخ الطباعة {fmtDateTime(new Date())}
                </p>
              </div>
            </Card>
          )}

          {report.error ? (
            <ErrorBox message={report.error} onRetry={report.reload} />
          ) : !r ? (
            <Spinner />
          ) : (
            <>
              {r.summary && (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {r.summary.map((s) => (
                    <div key={s.label} className="rounded-xl border border-line bg-white p-4 shadow-sm">
                      <div className="text-xs text-muted">{s.label}</div>
                      <div className={cx('num mt-1 text-start text-lg font-extrabold', s.tone === 'income' && 'text-income', s.tone === 'expense' && 'text-expense')}>
                        {fmt(s.value, s.type)}
                        {s.type === 'money' && <span className="text-xs font-semibold"> ل.س</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Card>
                {r.rows.length === 0 ? (
                  <EmptyState title="ما في بيانات بهالفلاتر" />
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-lg border border-line print:overflow-visible">
                      <table className="w-full min-w-max text-sm print:min-w-0 print:text-[10px]">
                        <thead className="bg-slate-50 text-xs text-muted">
                          <tr>
                            {r.columns.map((c) => (
                              <th key={c.key} className={cx('whitespace-nowrap px-3 py-2 font-semibold print:px-1', isNum(c.type) ? 'text-end' : 'text-start')}>
                                {c.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row, i) => (
                            <tr key={i} className="border-t border-line">
                              {r.columns.map((c) => {
                                const v = row[c.key];
                                const neg = isNum(c.type) && toNumber(v as string) < 0;
                                return (
                                  <td
                                    key={c.key}
                                    className={cx(
                                      'px-3 py-2 print:px-1 print:py-0.5',
                                      isNum(c.type) ? 'num text-end' : '',
                                      neg && 'text-expense',
                                      String(row.item ?? '').startsWith('=') && 'font-bold',
                                    )}
                                  >
                                    {fmt(v, c.type)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                        {r.totals && (
                          <tfoot>
                            <tr className="border-t-2 border-line bg-slate-50 font-bold">
                              {r.columns.map((c) => (
                                <td key={c.key} className={cx('px-3 py-2 print:px-1', isNum(c.type) ? 'num text-end' : '')}>
                                  {r.totals![c.key] === undefined ? '' : fmt(r.totals![c.key], isNum(c.type) ? c.type : 'text')}
                                </td>
                              ))}
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                    {!printing && r.rows.length > PAGE && <Pager page={page} pages={Math.ceil(r.rows.length / PAGE)} total={r.rows.length} onPage={setPage} />}
                    <p className="mt-2 text-xs text-muted">الكميات بالكيلو، والمبالغ بالليرة السورية.</p>
                  </>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ReportsInner />
    </Suspense>
  );
}
