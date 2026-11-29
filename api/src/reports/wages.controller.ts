import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Can } from '../auth/decorators';
import { invalid } from '../common/errors';
import { ZERO } from '../common/decimal';
import { Prisma } from '../generated/prisma/client';

/** عدد أيام الكشوف النشطة (متطلب 3.9) */
export const ACTIVE_DAYS = 5;

function dayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function parseDay(v: unknown): Date {
  if (v === undefined || v === '') return dayStart(new Date());
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) invalid('التاريخ غير صالح', 'date');
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function key(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const TYPE_LABEL: Record<string, string> = { SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' };

/**
 * كشف أجور العمال. الكشف «عرض محسوب» من WageEntry، مو جدول بينحذف:
 * القائمة النشطة = آخر 5 أيام بشرط تاريخ، والأرشيف وأي تاريخ والتقارير بتقرأ من نفس السجلات.
 */
@Controller('wages')
export class WagesController {
  constructor(private readonly prisma: PrismaService) {}

  private async entries(from: Date, to: Date) {
    return this.prisma.wageEntry.findMany({
      where: { voided: false, occurredAt: { gte: from, lt: to } },
      orderBy: { occurredAt: 'asc' },
      include: {
        purchaseInvoice: { select: { id: true, refNo: true, supplier: { select: { name: true } } } },
        salesInvoice: { select: { id: true, refNo: true, customer: { select: { name: true } } } },
        operation: { select: { id: true, refNo: true, type: true, source: true, customer: { select: { name: true } } } },
      },
    });
  }

  /** الكشوف النشطة: آخر 5 أيام (اليوم + 4 قبله)، كل يوم بإجماليه وعدد عملياته */
  @Get('active')
  @Can('wages.view')
  async active() {
    const today = dayStart(new Date());
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (ACTIVE_DAYS - 1));
    const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const rows = await this.prisma.wageEntry.findMany({ where: { voided: false, occurredAt: { gte: from, lt: to } }, select: { occurredAt: true, amount: true } });
    const days = [];
    for (let i = 0; i < ACTIVE_DAYS; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const mine = rows.filter((r) => key(r.occurredAt) === key(d));
      days.push({ date: key(d), total: mine.reduce((a, r) => a.add(r.amount), ZERO), count: mine.length });
    }
    return { activeDays: ACTIVE_DAYS, days };
  }

  /** كشف يوم محدد (أي تاريخ، حتى لو أقدم من 5 أيام) */
  @Get('daily')
  @Can('wages.view')
  async daily(@Query('date') dateStr: string) {
    const d = parseDay(dateStr);
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const rows = await this.entries(d, next);
    const items = rows.map((w) => {
      const p = w.purchaseInvoice;
      const s = w.salesInvoice;
      const o = w.operation;
      return {
        id: w.id,
        occurredAt: w.occurredAt,
        amount: w.amount,
        kind: p ? 'purchase' : s ? 'sale' : (o?.type ?? 'other'),
        label: p ? 'شراء' : s ? 'مبيع' : o ? `${TYPE_LABEL[o.type]}${o.source === 'CUSTOMER' ? ' (خدمة زبون)' : ''}` : '—',
        refNo: p?.refNo ?? s?.refNo ?? o?.refNo ?? '—',
        docId: p?.id ?? s?.id ?? o?.id ?? null,
        party: p?.supplier.name ?? s?.customer.name ?? o?.customer?.name ?? null,
        // الأجور بتنشال من الصندوق فوراً مع العملية (D10)
        paymentStatus: 'مدفوعة',
      };
    });
    const today = dayStart(new Date());
    const ageDays = Math.round((today.getTime() - d.getTime()) / 86_400_000);
    return {
      date: key(d),
      isActive: ageDays >= 0 && ageDays < ACTIVE_DAYS,
      total: items.reduce((a, r) => a.add(r.amount), ZERO),
      count: items.length,
      items,
    };
  }

  /** ملخص شهري لسنة، أو يومي لشهر */
  @Get('summary')
  @Can('wages.view')
  async summary(@Query('year') yearStr: string, @Query('month') monthStr?: string) {
    const year = Number(yearStr) || new Date().getFullYear();
    if (monthStr) {
      const month = Number(monthStr);
      if (!(month >= 1 && month <= 12)) invalid('الشهر غير صالح', 'month');
      const from = new Date(year, month - 1, 1);
      const to = new Date(year, month, 1);
      const rows = await this.prisma.$queryRaw<{ d: Date; total: Prisma.Decimal; n: bigint }[]>`
        SELECT date_trunc('day', "occurredAt") AS d, SUM(amount) AS total, COUNT(*) AS n
        FROM "WageEntry" WHERE NOT voided AND "occurredAt" >= ${from} AND "occurredAt" < ${to}
        GROUP BY 1 ORDER BY 1`;
      return {
        year,
        month,
        total: rows.reduce((a, r) => a.add(r.total), ZERO),
        rows: rows.map((r) => ({ period: key(new Date(r.d)), total: r.total, count: Number(r.n) })),
      };
    }
    const from = new Date(year, 0, 1);
    const to = new Date(year + 1, 0, 1);
    const rows = await this.prisma.$queryRaw<{ m: number; total: Prisma.Decimal; n: bigint }[]>`
      SELECT EXTRACT(MONTH FROM "occurredAt")::int AS m, SUM(amount) AS total, COUNT(*) AS n
      FROM "WageEntry" WHERE NOT voided AND "occurredAt" >= ${from} AND "occurredAt" < ${to}
      GROUP BY 1 ORDER BY 1`;
    return {
      year,
      total: rows.reduce((a, r) => a.add(r.total), ZERO),
      rows: rows.map((r) => ({ period: `${year}-${String(r.m).padStart(2, '0')}`, total: r.total, count: Number(r.n) })),
    };
  }
}
