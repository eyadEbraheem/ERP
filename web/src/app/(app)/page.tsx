'use client';

import Link from 'next/link';
import { Blend, Boxes, Filter, HardHat, Receipt, ShoppingCart, TrendingUp, TriangleAlert, Wallet, Warehouse } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { fmtDateTime, fmtQty, fmtSyp, MATERIAL_TYPES, MOVEMENT_TYPES, toNumber } from '@/lib/format';
import type { Dec, Movement, Unit } from '@/lib/types';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, PageHeader, Spinner, StatCard, cx } from '@/components/ui';
import { MovementSource } from '@/components/MovementSource';
import { Bars, TimeLines } from '@/components/Charts';

interface ChartsData {
  daily: { date: string; purchases: number; sales: number; stockIn: number; stockOut: number }[];
  monthly: { month: string; purchases: number; sales: number; salesMargin: number; servicesRevenue: number; servicesProfit: number }[];
  servicesByType: { type: string; revenue: number; profit: number }[];
}

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const dayFmt = (k: string) => `${Number(k.slice(8, 10))}/${Number(k.slice(5, 7))}`;
const monthFmt = (k: string) => MONTHS[Number(k.slice(5, 7)) - 1] ?? k;

interface Summary {
  cashBalance: Dec;
  today: { purchases: Dec; purchaseCount: number; purchasedKg: Dec; sales: Dec; saleCount: number; soldKg: Dec; salesMargin: Dec; wages: Dec };
  month: { sales: Dec; cogs: Dec; salesMargin: Dec };
  stock: {
    materialCount: number;
    stockValue: Dec;
    materials: { id: string; name: string; type: string; displayUnit: Unit; currentQtyKg: Dec; minStockKg: Dec; isLow: boolean; isNegative: boolean }[];
  };
  topPurchased: { materialId: string; name: string; quantityKg: Dec }[];
  topSold: { materialId: string; name: string; quantityKg: Dec }[];
  recentMovements: Movement[];
  wagesMonth: Dec;
  dieselToday: { amount: Dec; liters: Dec };
  services: { type: 'SCREENING' | 'GRINDING' | 'MIXING'; count: number; billTotal: Dec | null; serviceProfit: Dec | null }[];
  processing: { type: 'SCREENING' | 'GRINDING' | 'MIXING'; count: number; inputQtyKg: Dec | null; outputQtyKg: Dec | null; lossQtyKg: Dec | null; productionCost: Dec | null; wagesTotal: Dec | null; operatingTotal: Dec | null; durationMinutes: number | null }[];
}

export default function DashboardPage() {
  const { data, error, loading, reload } = useApi<Summary>('/dashboard/summary');
  const charts = useApi<ChartsData>('/dashboard/charts');

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  const alerts = data.stock.materials.filter((m) => m.isLow || m.isNegative);
  const marginPct = toNumber(data.month.sales) > 0 ? (toNumber(data.month.salesMargin) / toNumber(data.month.sales)) * 100 : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="لوحة التحكم"
        subtitle="الوضع الحالي للمعمل"
        actions={
          <>
            <LinkButton href="/purchases/new" icon={<ShoppingCart className="size-4" />}>
              فاتورة شراء
            </LinkButton>
            <LinkButton href="/sales/new" variant="success" icon={<Receipt className="size-4" />}>
              فاتورة مبيع
            </LinkButton>
            <LinkButton href="/screening/new" variant="secondary" icon={<Filter className="size-4" />}>
              غربلة
            </LinkButton>
            <LinkButton href="/grinding/new" variant="secondary" icon={<Blend className="size-4" />}>
              جرش أو خلط
            </LinkButton>
            <LinkButton href="/wages" variant="secondary" icon={<HardHat className="size-4" />}>
              كشف أجور العمال
            </LinkButton>
            <LinkButton href="/inventory" variant="secondary" icon={<Boxes className="size-4" />}>
              المخزون
            </LinkButton>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="مشتريات اليوم"
          value={fmtSyp(data.today.purchases)}
          sub={`${data.today.purchaseCount} فاتورة · ${fmtQty(data.today.purchasedKg, 'TON')}`}
          icon={<ShoppingCart className="size-5" />}
          tone="expense"
          href="/purchases"
        />
        <StatCard
          label="مبيعات اليوم"
          value={fmtSyp(data.today.sales)}
          sub={`${data.today.saleCount} فاتورة · ${fmtQty(data.today.soldKg, 'TON')} · ربح ${fmtSyp(data.today.salesMargin)}`}
          icon={<Receipt className="size-5" />}
          tone="income"
          href="/sales"
        />
        <StatCard
          label="قيمة المخزون الحالي"
          value={fmtSyp(data.stock.stockValue)}
          sub={`${data.stock.materialCount} مادة`}
          icon={<Warehouse className="size-5" />}
          tone="primary"
          href="/inventory"
        />
        <StatCard
          label="رصيد الصندوق"
          value={fmtSyp(data.cashBalance)}
          sub="بالليرة السورية"
          icon={<Wallet className="size-5" />}
          tone={toNumber(data.cashBalance) < 0 ? 'expense' : 'neutral'}
          href="/cash"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="مبيعات الشهر" value={fmtSyp(data.month.sales)} sub={`تكلفة البضاعة ${fmtSyp(data.month.cogs)}`} icon={<TrendingUp className="size-5" />} />
        <StatCard
          label="ربح المبيعات هالشهر"
          value={fmtSyp(data.month.salesMargin)}
          sub={`هامش ${marginPct.toFixed(1)}%`}
          tone={toNumber(data.month.salesMargin) < 0 ? 'expense' : 'income'}
          icon={<TrendingUp className="size-5" />}
        />
        <StatCard
          label="أجور العمال اليوم"
          value={fmtSyp(data.today.wages)}
          sub={`هالشهر ${fmtSyp(data.wagesMonth)} · مازوت اليوم ${fmtSyp(data.dieselToday.amount)}`}
          icon={<HardHat className="size-5" />}
          tone="warn"
          href="/wages"
        />
      </div>

      {charts.data && (
        <div className="grid gap-6 xl:grid-cols-2">
          <TimeLines
            title="المشتريات والمبيعات اليومية"
            subtitle="آخر 30 يوم، بالليرة"
            rows={charts.data.daily}
            x="date"
            xLabel="اليوم"
            series={[
              { key: 'purchases', label: 'المشتريات' },
              { key: 'sales', label: 'المبيعات' },
            ]}
            unit="ل.س"
            labelFmt={dayFmt}
          />
          <Bars
            title="الأداء الشهري: الربح"
            subtitle="ربح المبيعات وربح الخدمات، آخر 12 شهر"
            rows={charts.data.monthly}
            x="month"
            xLabel="الشهر"
            series={[
              { key: 'salesMargin', label: 'ربح المبيعات' },
              { key: 'servicesProfit', label: 'ربح الخدمات' },
            ]}
            unit="ل.س"
            stacked
            labelFmt={monthFmt}
          />
          <Bars
            title="إيرادات الخدمات حسب النوع"
            subtitle="هالشهر، فواتير الزبائن والربح"
            rows={charts.data.servicesByType}
            x="type"
            xLabel="الخدمة"
            series={[
              { key: 'revenue', label: 'الفواتير' },
              { key: 'profit', label: 'الربح' },
            ]}
            unit="ل.س"
          />
          <Bars
            title="حركة المخزون"
            subtitle="الكميات الداخلة والخارجة، آخر 30 يوم بالكيلو"
            rows={charts.data.daily}
            x="date"
            xLabel="اليوم"
            series={[
              { key: 'stockIn', label: 'داخل' },
              { key: 'stockOut', label: 'خارج' },
            ]}
            unit="كغ"
            labelFmt={dayFmt}
          />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="المخزون" className="xl:col-span-2" actions={<LinkButton href="/inventory" size="sm" variant="secondary">كل المواد</LinkButton>}>
          {data.stock.materials.length === 0 ? (
            <EmptyState title="ما في مواد لسا" hint="ابدأ بإضافة المواد من قسم المخزون" action={<LinkButton href="/inventory">إضافة مادة</LinkButton>} />
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {data.stock.materials.map((m) => (
                <Link
                  key={m.id}
                  href={`/inventory/${m.id}`}
                  className={cx(
                    'flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm hover:bg-slate-50',
                    m.isNegative ? 'border-expense/40 bg-expense-soft' : m.isLow ? 'border-warn/40 bg-warn-soft' : 'border-line',
                  )}
                >
                  <span>
                    <span className="font-semibold">{m.name}</span>
                    <span className="ms-2 text-xs text-muted">{MATERIAL_TYPES[m.type]}</span>
                  </span>
                  <span className={cx('num font-bold', m.isNegative && 'text-expense')}>{fmtQty(m.currentQtyKg, m.displayUnit)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="تنبيهات المخزون">
            {alerts.length === 0 ? (
              <p className="text-sm text-muted">ما في مواد تحت الحد الأدنى.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {alerts.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <TriangleAlert className={cx('size-4', m.isNegative ? 'text-expense' : 'text-warn')} />
                      <Link href={`/inventory/${m.id}`} className="font-semibold hover:underline">
                        {m.name}
                      </Link>
                    </span>
                    <Badge tone={m.isNegative ? 'expense' : 'warn'}>
                      <span className="num">{fmtQty(m.currentQtyKg, m.displayUnit)}</span>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="الأكتر هالشهر">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <TopList title="شراءً" rows={data.topPurchased} />
              <TopList title="مبيعاً" rows={data.topSold} />
            </div>
          </Card>
        </div>
      </div>

      <Card title="ربح خدمات الزبائن هالشهر">
        <div className="grid gap-3 md:grid-cols-3">
          {(['SCREENING', 'GRINDING', 'MIXING'] as const).map((t) => {
            const x = data.services.find((s) => s.type === t);
            return (
              <div key={t} className="flex items-center justify-between rounded-lg border border-line p-4 text-sm">
                <div>
                  <div className="font-bold">{{ SCREENING: 'الغربلة', GRINDING: 'الجرش', MIXING: 'الخلط' }[t]}</div>
                  <div className="text-xs text-muted">
                    {x?.count ?? 0} خدمة · فواتير <span className="num">{fmtSyp(x?.billTotal)}</span>
                  </div>
                </div>
                <div className={cx('num text-lg font-extrabold', toNumber(x?.serviceProfit) < 0 ? 'text-expense' : 'text-income')}>{fmtSyp(x?.serviceProfit)}</div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="التصنيع الداخلي هالشهر">
        <div className="grid gap-3 md:grid-cols-3">
          {(['SCREENING', 'GRINDING', 'MIXING'] as const).map((t) => {
            const p = data.processing.find((x) => x.type === t);
            const label = { SCREENING: 'الغربلة', GRINDING: 'الجرش', MIXING: 'الخلط' }[t];
            return (
              <Link key={t} href={t === 'SCREENING' ? '/screening' : '/grinding'} className="rounded-lg border border-line p-4 text-sm hover:bg-slate-50">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold">{label}</span>
                  <Badge>{p?.count ?? 0} عملية</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-muted">
                  <div>
                    الداخل
                    <div className="num text-sm font-semibold text-ink">{fmtQty(p?.inputQtyKg, 'TON')}</div>
                  </div>
                  <div>
                    الناتج
                    <div className="num text-sm font-semibold text-income">{fmtQty(p?.outputQtyKg, 'TON')}</div>
                  </div>
                  <div>
                    الفاقد
                    <div className="num text-sm font-semibold text-warn">{fmtQty(p?.lossQtyKg)}</div>
                  </div>
                </div>
                <div className="mt-2 text-xs text-muted">
                  أجور ومازوت: <span className="num">{fmtSyp(toNumber(p?.wagesTotal) + toNumber(p?.operatingTotal))}</span> · تشغيل{' '}
                  <span className="num">{((p?.durationMinutes ?? 0) / 60).toFixed(1)}</span> ساعة
                </div>
              </Link>
            );
          })}
        </div>
      </Card>

      <Card title="آخر حركات المخزون" actions={<LinkButton href="/inventory/movements" size="sm" variant="secondary">كل الحركات</LinkButton>}>
        {data.recentMovements.length === 0 ? (
          <EmptyState title="ما في حركات لسا" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <tbody>
                {data.recentMovements.map((m) => (
                  <tr key={m.id} className="border-b border-line last:border-0">
                    <td className="py-2 pe-3 text-muted">{fmtDateTime(m.occurredAt)}</td>
                    <td className="py-2 pe-3 font-semibold">{m.material.name}</td>
                    <td className="py-2 pe-3">
                      <Badge tone={m.isReversal ? 'warn' : toNumber(m.quantityKg) > 0 ? 'income' : 'expense'}>
                        {m.isReversal ? 'عكس ' : ''}
                        {MOVEMENT_TYPES[m.type]}
                      </Badge>
                    </td>
                    <td className={cx('num py-2 pe-3 font-semibold', toNumber(m.quantityKg) < 0 ? 'text-expense' : 'text-income')}>
                      {fmtQty(m.quantityKg)}
                    </td>
                    <td className="py-2">
                      <MovementSource m={m} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function TopList({ title, rows }: { title: string; rows: { materialId: string; name: string; quantityKg: Dec }[] }) {
  return (
    <div>
      <div className="mb-2 text-xs font-semibold text-muted">{title}</div>
      {rows.length === 0 ? (
        <div className="text-muted">—</div>
      ) : (
        <ol className="space-y-1">
          {rows.map((r) => (
            <li key={r.materialId} className="flex justify-between gap-2">
              <span className="truncate">{r.name}</span>
              <span className="num text-muted">{fmtQty(r.quantityKg, 'TON')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
