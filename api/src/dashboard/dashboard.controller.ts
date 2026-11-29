import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from '../cash/cash.service';
import { Can } from '../auth/decorators';
import { money, ZERO } from '../common/decimal';
import { Prisma } from '../generated/prisma/client';
import { describeMovement, movementInclude } from '../masters/materials.service';

function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** لوحة التحكم (نسخة المرحلة 1). اللوحة الكاملة بالمرحلة 4. */
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cash: CashService,
  ) {}

  /** بيانات الرسوم البيانية */
  @Get('charts')
  @Can('dashboard.view')
  async charts() {
    const today = startOfDay();
    const d30 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    const m12 = new Date(today.getFullYear(), today.getMonth() - 11, 1);
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    type Row = { d: Date; v: Prisma.Decimal | null };
    const [pur, sal, stockIn, stockOut, mPur, mSal, mSvc, svcType] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('day', "occurredAt") d, SUM(subtotal) v FROM "PurchaseInvoice" WHERE status='ACTIVE' AND "occurredAt" >= ${d30} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('day', "occurredAt") d, SUM(subtotal) v FROM "SalesInvoice" WHERE status='ACTIVE' AND "occurredAt" >= ${d30} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('day', "occurredAt") d, SUM("quantityKg") v FROM "StockMovement" WHERE "quantityKg" > 0 AND "reversesId" IS NULL AND "occurredAt" >= ${d30} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('day', "occurredAt") d, -SUM("quantityKg") v FROM "StockMovement" WHERE "quantityKg" < 0 AND "reversesId" IS NULL AND "occurredAt" >= ${d30} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "occurredAt") d, SUM(subtotal) v FROM "PurchaseInvoice" WHERE status='ACTIVE' AND "occurredAt" >= ${m12} GROUP BY 1`,
      this.prisma.$queryRaw<(Row & { m: Prisma.Decimal | null })[]>`SELECT date_trunc('month', "occurredAt") d, SUM(subtotal) v, SUM(margin) m FROM "SalesInvoice" WHERE status='ACTIVE' AND "occurredAt" >= ${m12} GROUP BY 1`,
      this.prisma.$queryRaw<(Row & { b: Prisma.Decimal | null })[]>`SELECT date_trunc('month', "occurredAt") d, SUM("serviceProfit") v, SUM("billTotal") b FROM "ProcessingOperation" WHERE status='ACTIVE' AND source='CUSTOMER' AND "occurredAt" >= ${m12} GROUP BY 1`,
      this.prisma.processingOperation.groupBy({
        by: ['type'],
        where: { status: 'ACTIVE', source: 'CUSTOMER', occurredAt: { gte: new Date(today.getFullYear(), today.getMonth(), 1) } },
        _sum: { billTotal: true, serviceProfit: true },
      }),
    ]);
    const at = (rows: Row[], k: string) => {
      const r = rows.find((x) => key(new Date(x.d)) === k);
      return r?.v ? Number(r.v) : 0;
    };
    const daily = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date(d30.getFullYear(), d30.getMonth(), d30.getDate() + i);
      const k = key(d);
      daily.push({ date: k, purchases: at(pur, k), sales: at(sal, k), stockIn: at(stockIn, k), stockOut: at(stockOut, k) });
    }
    const monthly = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(m12.getFullYear(), m12.getMonth() + i, 1);
      const k = key(d);
      const s = mSal.find((x) => key(new Date(x.d)) === k);
      const v = mSvc.find((x) => key(new Date(x.d)) === k);
      monthly.push({
        month: k.slice(0, 7),
        purchases: at(mPur, k),
        sales: s?.v ? Number(s.v) : 0,
        salesMargin: s?.m ? Number(s.m) : 0,
        servicesRevenue: v?.b ? Number(v.b) : 0,
        servicesProfit: v?.v ? Number(v.v) : 0,
      });
    }
    const label: Record<string, string> = { SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' };
    return {
      daily,
      monthly,
      servicesByType: (['SCREENING', 'GRINDING', 'MIXING'] as const).map((t) => {
        const x = svcType.find((y) => y.type === t);
        return { type: label[t], revenue: Number(x?._sum.billTotal ?? 0), profit: Number(x?._sum.serviceProfit ?? 0) };
      }),
    };
  }

  @Get('summary')
  @Can('dashboard.view')
  async summary() {
    const today = startOfDay();
    const month = new Date(today.getFullYear(), today.getMonth(), 1);
    const active = { status: 'ACTIVE' as const };

    const [purToday, salToday, purQtyToday, salQtyToday, salMonth, materials, recent, topPurchased, topSold, wagesToday] =
      await Promise.all([
        this.prisma.purchaseInvoice.aggregate({ where: { ...active, occurredAt: { gte: today } }, _sum: { subtotal: true }, _count: true }),
        this.prisma.salesInvoice.aggregate({ where: { ...active, occurredAt: { gte: today } }, _sum: { subtotal: true, margin: true }, _count: true }),
        this.prisma.purchaseLine.aggregate({ where: { invoice: { ...active, occurredAt: { gte: today } } }, _sum: { quantityKg: true } }),
        this.prisma.salesLine.aggregate({ where: { invoice: { ...active, occurredAt: { gte: today } } }, _sum: { quantityKg: true } }),
        this.prisma.salesInvoice.aggregate({ where: { ...active, occurredAt: { gte: month } }, _sum: { subtotal: true, margin: true, cogsTotal: true } }),
        this.prisma.material.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
        this.prisma.stockMovement.findMany({ orderBy: [{ createdAt: 'desc' }, { seq: 'desc' }], take: 10, include: movementInclude }),
        this.prisma.purchaseLine.groupBy({
          by: ['materialId'],
          where: { invoice: { ...active, occurredAt: { gte: month } } },
          _sum: { quantityKg: true },
          orderBy: { _sum: { quantityKg: 'desc' } },
          take: 5,
        }),
        this.prisma.salesLine.groupBy({
          by: ['materialId'],
          where: { invoice: { ...active, occurredAt: { gte: month } } },
          _sum: { quantityKg: true },
          orderBy: { _sum: { quantityKg: 'desc' } },
          take: 5,
        }),
        this.prisma.wageEntry.aggregate({ where: { voided: false, occurredAt: { gte: today } }, _sum: { amount: true } }),
      ]);

    // التصنيع هالشهر حسب النوع (مواد المعمل)
    const processing = await this.prisma.processingOperation.groupBy({
      by: ['type'],
      where: { status: 'ACTIVE', source: 'FACTORY', occurredAt: { gte: month } },
      _sum: { inputQtyKg: true, outputQtyKg: true, lossQtyKg: true, productionCost: true, wagesTotal: true, operatingTotal: true, durationMinutes: true },
      _count: true,
    });

    const [wagesMonth, dieselToday, services] = await Promise.all([
      this.prisma.wageEntry.aggregate({ where: { voided: false, occurredAt: { gte: month } }, _sum: { amount: true } }),
      this.prisma.operatingCost.aggregate({ where: { voided: false, kind: 'DIESEL', occurredAt: { gte: today } }, _sum: { amount: true, quantity: true } }),
      this.prisma.processingOperation.groupBy({
        by: ['type'],
        where: { status: 'ACTIVE', source: 'CUSTOMER', occurredAt: { gte: month } },
        _sum: { billTotal: true, serviceProfit: true, wagesTotal: true, operatingTotal: true },
        _count: true,
      }),
    ]);

    const name = (id: string) => materials.find((m) => m.id === id)?.name ?? '—';
    let stockValue = ZERO;
    for (const m of materials) if (m.currentQtyKg.gt(0)) stockValue = stockValue.add(money(m.currentQtyKg.mul(m.avgCostPerKg)));

    return {
      cashBalance: await this.cash.balance(),
      today: {
        purchases: purToday._sum.subtotal ?? ZERO,
        purchaseCount: purToday._count,
        purchasedKg: purQtyToday._sum.quantityKg ?? ZERO,
        sales: salToday._sum.subtotal ?? ZERO,
        saleCount: salToday._count,
        soldKg: salQtyToday._sum.quantityKg ?? ZERO,
        salesMargin: salToday._sum.margin ?? ZERO,
        wages: wagesToday._sum.amount ?? ZERO,
      },
      month: {
        sales: salMonth._sum.subtotal ?? ZERO,
        cogs: salMonth._sum.cogsTotal ?? ZERO,
        salesMargin: salMonth._sum.margin ?? ZERO,
      },
      stock: {
        materialCount: materials.length,
        stockValue,
        materials: materials.map((m) => ({
          id: m.id,
          name: m.name,
          type: m.type,
          displayUnit: m.displayUnit,
          currentQtyKg: m.currentQtyKg,
          minStockKg: m.minStockKg,
          isLow: m.minStockKg.gt(0) && m.currentQtyKg.lte(m.minStockKg),
          isNegative: m.currentQtyKg.lt(0),
        })),
      },
      topPurchased: topPurchased.map((t) => ({ materialId: t.materialId, name: name(t.materialId), quantityKg: t._sum.quantityKg ?? ZERO })),
      topSold: topSold.map((t) => ({ materialId: t.materialId, name: name(t.materialId), quantityKg: t._sum.quantityKg ?? ZERO })),
      recentMovements: recent.map(describeMovement),
      processing: processing.map((p) => ({ type: p.type, count: p._count, ...p._sum })),
      wagesMonth: wagesMonth._sum.amount ?? ZERO,
      dieselToday: { amount: dieselToday._sum.amount ?? ZERO, liters: dieselToday._sum.quantity ?? ZERO },
      services: services.map((x) => ({ type: x.type, count: x._count, ...x._sum })),
    };
  }
}
