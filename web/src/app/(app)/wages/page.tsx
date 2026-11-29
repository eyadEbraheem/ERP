'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CalendarDays, HardHat } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { fmtDateTime, fmtSyp, toDateInput } from '@/lib/format';
import type { Dec } from '@/lib/types';
import { Badge, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui';

interface DayRow {
  date: string;
  total: Dec;
  count: number;
}

interface Daily {
  date: string;
  isActive: boolean;
  total: Dec;
  count: number;
  items: { id: string; occurredAt: string; amount: Dec; kind: string; label: string; refNo: string; docId: string | null; party: string | null; paymentStatus: string }[];
}

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];

function dayLabel(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${WEEKDAYS[date.getDay()]} ${d}/${m}`;
}

function docHref(kind: string, id: string | null) {
  if (!id) return null;
  if (kind === 'purchase') return `/purchases/${id}`;
  if (kind === 'sale') return `/sales/${id}`;
  return kind === 'SCREENING' ? `/screening/${id}` : `/grinding/${id}`;
}

/**
 * كشف أجور العمال: آخر 5 أيام نشطة، وأي تاريخ من الأرشيف، وملخص شهري وسنوي.
 * الكشف بيختفي من القائمة النشطة بعد 5 أيام، بس الأجور الأصلية ما بتنحذف.
 */
export default function WagesPage() {
  const today = toDateInput();
  const [date, setDate] = useState(today);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [month, setMonth] = useState('');
  const active = useApi<{ activeDays: number; days: DayRow[] }>('/wages/active');
  const daily = useApi<Daily>(`/wages/daily?date=${date}`);
  const summary = useApi<{ total: Dec; rows: { period: string; total: Dec; count: number }[] }>(`/wages/summary?year=${year}${month ? `&month=${month}` : ''}`);

  return (
    <div className="space-y-6">
      <PageHeader title="كشف أجور العمال" subtitle="الأجور بتنشال من الصندوق مع كل عملية. الكشوف النشطة آخر 5 أيام، والأقدم بالأرشيف والتقارير." />

      <Card title="الكشوف النشطة">
        {active.error ? (
          <ErrorBox message={active.error} />
        ) : !active.data ? (
          <Spinner />
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {active.data.days.map((d) => (
              <button
                key={d.date}
                onClick={() => setDate(d.date)}
                className={cx(
                  'rounded-xl border p-4 text-start transition',
                  date === d.date ? 'border-primary bg-blue-50' : 'border-line bg-white hover:border-primary/40',
                )}
              >
                <div className="text-sm font-semibold">{d.date === today ? 'اليوم' : dayLabel(d.date)}</div>
                <div className="num mt-1 text-lg font-extrabold">{fmtSyp(d.total)}</div>
                <div className="text-xs text-muted">{d.count} عملية</div>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="flex items-center gap-2">
            <HardHat className="size-5 text-warn" />
            كشف يوم {daily.data ? dayLabel(daily.data.date) : ''}
            {daily.data && !daily.data.isActive && <Badge tone="neutral">من الأرشيف</Badge>}
          </span>
        }
        actions={
          <Field label="" className="w-44">
            <Input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
        }
      >
        {daily.error ? (
          <ErrorBox message={daily.error} />
        ) : !daily.data ? (
          <Spinner />
        ) : daily.data.items.length === 0 ? (
          <EmptyState title="ما في أجور بهاليوم" />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-x-8 gap-y-2 rounded-lg bg-warn-soft px-4 py-3 text-sm">
              <span>
                إجمالي أجور اليوم: <b className="num text-base">{fmtSyp(daily.data.total)}</b>
              </span>
              <span>
                عدد العمليات: <b className="num">{daily.data.count}</b>
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-max text-sm">
                <thead className="bg-slate-50 text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2 text-start">الوقت</th>
                    <th className="px-3 py-2 text-start">نوع العملية</th>
                    <th className="px-3 py-2 text-start">الرقم</th>
                    <th className="px-3 py-2 text-start">الجهة</th>
                    <th className="px-3 py-2 text-end">الأجور</th>
                    <th className="px-3 py-2 text-start">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.data.items.map((w) => {
                    const href = docHref(w.kind, w.docId);
                    return (
                      <tr key={w.id} className="border-t border-line">
                        <td className="px-3 py-2 text-muted">{fmtDateTime(w.occurredAt).slice(11)}</td>
                        <td className="px-3 py-2">{w.label}</td>
                        <td className="px-3 py-2">
                          {href ? (
                            <Link href={href} className="num font-semibold hover:underline">
                              {w.refNo}
                            </Link>
                          ) : (
                            w.refNo
                          )}
                        </td>
                        <td className="px-3 py-2 text-muted">{w.party ?? '—'}</td>
                        <td className="num px-3 py-2 text-end font-semibold">{fmtSyp(w.amount)}</td>
                        <td className="px-3 py-2">
                          <Badge tone="income">{w.paymentStatus}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-line bg-slate-50 font-bold">
                    <td className="px-3 py-2" colSpan={4}>
                      المجموع
                    </td>
                    <td className="num px-3 py-2 text-end">{fmtSyp(daily.data.total)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card
        title={
          <span className="flex items-center gap-2">
            <CalendarDays className="size-5 text-primary" />
            {month ? `أجور ${MONTHS[Number(month) - 1]} ${year} حسب اليوم` : `أجور سنة ${year} حسب الشهر`}
          </span>
        }
        actions={
          <div className="flex gap-2">
            <Select value={month} onChange={(e) => setMonth(e.target.value)} className="w-40">
              <option value="">كل السنة</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
            <Select value={year} onChange={(e) => setYear(e.target.value)} className="w-28">
              {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
        }
      >
        {summary.error ? (
          <ErrorBox message={summary.error} />
        ) : !summary.data ? (
          <Spinner />
        ) : summary.data.rows.length === 0 ? (
          <EmptyState title="ما في أجور بهالفترة" />
        ) : (
          <div className="space-y-1 text-sm">
            {summary.data.rows.map((r) => (
              <button
                key={r.period}
                onClick={() => (month ? setDate(r.period) : setMonth(String(Number(r.period.slice(5)))))}
                className="flex w-full items-center justify-between border-b border-line/70 py-2 text-start hover:bg-slate-50"
              >
                <span>{month ? dayLabel(r.period) : MONTHS[Number(r.period.slice(5)) - 1]}</span>
                <span className="text-xs text-muted">{r.count} عملية</span>
                <span className="num font-semibold">{fmtSyp(r.total)}</span>
              </button>
            ))}
            <div className="flex justify-between pt-3 text-base font-extrabold">
              <span>المجموع</span>
              <span className="num">{fmtSyp(summary.data.total)}</span>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
