import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Can } from '../auth/decorators';
import { listQuery } from '../common/validate';
import { ZERO } from '../common/decimal';
import { Prisma } from '../generated/prisma/client';

interface Bucket {
  wages: Prisma.Decimal;
  diesel: Prisma.Decimal;
  dieselLiters: Prisma.Decimal;
  other: Prisma.Decimal;
  minutes: number;
  count: number;
}

const empty = (): Bucket => ({ wages: ZERO, diesel: ZERO, dieselLiters: ZERO, other: ZERO, minutes: 0, count: 0 });

function day(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * تكاليف التشغيل: الأجور والمازوت والمواد التشغيلية لكل عملية ولكل آلة ولكل يوم وشهر.
 * أجور فواتير الشراء والمبيع بتنعرض لحالها لأنها مو مرتبطة بآلة.
 */
@Controller('operating')
export class OperatingController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  @Can('operating.view')
  async summary(@Query() query: Record<string, unknown>) {
    const f = listQuery(query);
    const range = f.from || f.to ? { gte: f.from, lte: f.to } : undefined;
    const source = query.source === 'FACTORY' || query.source === 'CUSTOMER' ? query.source : undefined;
    const ops = await this.prisma.processingOperation.findMany({
      where: { status: 'ACTIVE', occurredAt: range, source, machineId: typeof query.machineId === 'string' && query.machineId ? query.machineId : undefined },
      orderBy: { occurredAt: 'desc' },
      include: {
        machine: { select: { id: true, name: true } },
        customer: { select: { name: true } },
        operatingCosts: { where: { voided: false } },
      },
    });

    const total = empty();
    const byMachine = new Map<string, Bucket & { name: string }>();
    const byDay = new Map<string, Bucket>();
    const byMonth = new Map<string, Bucket>();
    const add = (b: Bucket, w: Prisma.Decimal, dsl: Prisma.Decimal, l: Prisma.Decimal, o: Prisma.Decimal, m: number) => {
      b.wages = b.wages.add(w);
      b.diesel = b.diesel.add(dsl);
      b.dieselLiters = b.dieselLiters.add(l);
      b.other = b.other.add(o);
      b.minutes += m;
      b.count += 1;
    };

    const operations = ops.map((op) => {
      const diesel = op.operatingCosts.filter((c) => c.kind === 'DIESEL');
      const dieselAmount = diesel.reduce((a, c) => a.add(c.amount), ZERO);
      const liters = diesel.reduce((a, c) => a.add(c.quantity ?? ZERO), ZERO);
      const other = op.operatingCosts.filter((c) => c.kind === 'OTHER').reduce((a, c) => a.add(c.amount), ZERO);
      add(total, op.wagesTotal, dieselAmount, liters, other, op.durationMinutes);
      const mb = byMachine.get(op.machine.id) ?? { ...empty(), name: op.machine.name };
      add(mb, op.wagesTotal, dieselAmount, liters, other, op.durationMinutes);
      byMachine.set(op.machine.id, mb);
      const dk = day(op.occurredAt);
      const db = byDay.get(dk) ?? empty();
      add(db, op.wagesTotal, dieselAmount, liters, other, op.durationMinutes);
      byDay.set(dk, db);
      const mk = dk.slice(0, 7);
      const mm = byMonth.get(mk) ?? empty();
      add(mm, op.wagesTotal, dieselAmount, liters, other, op.durationMinutes);
      byMonth.set(mk, mm);
      return {
        id: op.id,
        refNo: op.refNo,
        type: op.type,
        source: op.source,
        customer: op.customer?.name ?? null,
        machine: op.machine.name,
        occurredAt: op.occurredAt,
        durationMinutes: op.durationMinutes,
        inputQtyKg: op.inputQtyKg,
        wages: op.wagesTotal,
        diesel: dieselAmount,
        dieselLiters: liters,
        other,
        total: op.wagesTotal.add(op.operatingTotal),
      };
    });

    const invoiceWages = await this.prisma.wageEntry.groupBy({
      by: ['purchaseInvoiceId', 'salesInvoiceId'],
      where: { voided: false, operationId: null, occurredAt: range },
      _sum: { amount: true },
    });
    const purchaseWages = invoiceWages.filter((w) => w.purchaseInvoiceId).reduce((a, w) => a.add(w._sum.amount ?? ZERO), ZERO);
    const salesWages = invoiceWages.filter((w) => w.salesInvoiceId).reduce((a, w) => a.add(w._sum.amount ?? ZERO), ZERO);

    return {
      total: { ...total, grand: total.wages.add(total.diesel).add(total.other) },
      invoiceWages: { purchases: purchaseWages, sales: salesWages },
      byMachine: [...byMachine.entries()].map(([id, b]) => ({ id, ...b })),
      byDay: [...byDay.entries()].map(([period, b]) => ({ period, ...b })).sort((a, b) => b.period.localeCompare(a.period)),
      byMonth: [...byMonth.entries()].map(([period, b]) => ({ period, ...b })).sort((a, b) => b.period.localeCompare(a.period)),
      operations: operations.filter((o) => !o.total.isZero()),
    };
  }
}
