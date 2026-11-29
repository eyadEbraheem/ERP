import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from '../cash/cash.service';
import { Can } from '../auth/decorators';
import { money, ZERO } from '../common/decimal';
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
