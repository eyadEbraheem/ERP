'use client';

import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/**
 * الرسوم البيانية للوحة التحكم (recharts).
 * ألوان الفئات بترتيب ثابت من لوحة الألوان المعتمدة (أزرق، برتقالي)،
 * محور قيم واحد لكل رسم، وتلميح عند المرور، ووسيلة إيضاح لما في أكتر من سلسلة.
 */

export const SERIES = ['#257de0', '#f47230'] as const;
const GRID = '#e3e7ef';
const TEXT_2 = '#667085';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

interface Series {
  key: string;
  label: string;
}

function TooltipBox({ active, label, payload, unit, labelFmt }: { active?: boolean; label?: string; payload?: { name: string; value: number; color: string }[]; unit: string; labelFmt?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg" dir="rtl">
      <div className="mb-1 font-semibold text-ink">{labelFmt ? labelFmt(String(label)) : label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="num font-semibold text-ink">
            {full.format(p.value)} {unit}
          </span>
        </div>
      ))}
    </div>
  );
}

function LegendRow({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap justify-center gap-4 text-xs text-muted" dir="rtl">
      {series.map((s, i) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: SERIES[i] }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

export function ChartFrame({ title, subtitle, children, table }: { title: string; subtitle?: string; children: ReactNode; table?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-5 shadow-sm">
      <header className="mb-3">
        <h3 className="text-base font-bold text-ink">{title}</h3>
        {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      </header>
      <div dir="ltr" className="h-64">
        {children}
      </div>
      {table && (
        <details className="mt-2 text-xs text-muted">
          <summary className="cursor-pointer select-none">عرض كجدول</summary>
          <div className="mt-2 max-h-56 overflow-auto">{table}</div>
        </details>
      )}
    </section>
  );
}

function DataTableView<T extends Record<string, unknown>>({ rows, x, xLabel, series, labelFmt }: { rows: T[]; x: string; xLabel: string; series: Series[]; labelFmt?: (l: string) => string }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-muted">
          <th className="py-1 text-start">{xLabel}</th>
          {series.map((s) => (
            <th key={s.key} className="py-1 text-end">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={String(r[x])} className="border-t border-line/70">
            <td className="py-1">{labelFmt ? labelFmt(String(r[x])) : String(r[x])}</td>
            {series.map((s) => (
              <td key={s.key} className="num py-1 text-end text-ink">
                {full.format(Number(r[s.key] ?? 0))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** خطوط عبر الزمن (سلسلة أو سلسلتين بنفس الوحدة) */
export function TimeLines<T extends Record<string, unknown>>({
  title,
  subtitle,
  rows,
  x,
  xLabel,
  series,
  unit,
  labelFmt,
}: {
  title: string;
  subtitle?: string;
  rows: T[];
  x: string;
  xLabel: string;
  series: Series[];
  unit: string;
  labelFmt?: (l: string) => string;
}) {
  return (
    <ChartFrame title={title} subtitle={subtitle} table={<DataTableView rows={rows} x={x} xLabel={xLabel} series={series} labelFmt={labelFmt} />}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: TEXT_2 }} tickFormatter={labelFmt} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
          <YAxis orientation="right" tick={{ fontSize: 11, fill: TEXT_2 }} tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={48} />
          <Tooltip content={<TooltipBox unit={unit} labelFmt={labelFmt} />} cursor={{ stroke: TEXT_2, strokeDasharray: '3 3' }} />
          <Legend content={<LegendRow series={series} />} />
          {series.map((s, i) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** أعمدة (سلسلة أو سلسلتين متجاورتين، أو مكدّسة) */
export function Bars<T extends Record<string, unknown>>({
  title,
  subtitle,
  rows,
  x,
  xLabel,
  series,
  unit,
  stacked,
  labelFmt,
}: {
  title: string;
  subtitle?: string;
  rows: T[];
  x: string;
  xLabel: string;
  series: Series[];
  unit: string;
  stacked?: boolean;
  labelFmt?: (l: string) => string;
}) {
  return (
    <ChartFrame title={title} subtitle={subtitle} table={<DataTableView rows={rows} x={x} xLabel={xLabel} series={series} labelFmt={labelFmt} />}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: TEXT_2 }} tickFormatter={labelFmt} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={8} />
          <YAxis orientation="right" tick={{ fontSize: 11, fill: TEXT_2 }} tickFormatter={(v: number) => compact.format(v)} tickLine={false} axisLine={false} width={48} />
          <Tooltip content={<TooltipBox unit={unit} labelFmt={labelFmt} />} cursor={{ fill: 'rgba(102,112,133,0.08)' }} />
          <Legend content={<LegendRow series={series} />} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={SERIES[i]}
              stackId={stacked ? 'a' : undefined}
              radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]}
              stroke={stacked ? '#fff' : undefined}
              strokeWidth={stacked ? 2 : 0}
              maxBarSize={28}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
