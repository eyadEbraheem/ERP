import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from './cash.service';
import { Can } from '../auth/decorators';
import { listQuery } from '../common/validate';
import { ZERO } from '../common/decimal';
import { Prisma } from '../generated/prisma/client';

@Controller('cash')
export class CashController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cash: CashService,
  ) {}

  /** ملخص الصندوق: الرصيد الحالي + المقبوض والمدفوع لكل فئة بالفترة */
  @Get('summary')
  @Can('cash.view')
  async summary(@Query() query: Record<string, unknown>) {
    const f = listQuery(query);
    const rows = await this.prisma.cashTransaction.groupBy({
      by: ['category', 'direction'],
      where: f.from || f.to ? { occurredAt: { gte: f.from, lte: f.to } } : undefined,
      _sum: { amount: true },
    });
    // صافي كل فئة (الحركات العكسية بنفس الفئة واتجاه معاكس)
    const byCategory: Record<string, { in: Prisma.Decimal; out: Prisma.Decimal }> = {};
    let totalIn = ZERO;
    let totalOut = ZERO;
    for (const r of rows) {
      const c = (byCategory[r.category] ??= { in: ZERO, out: ZERO });
      const v = r._sum.amount ?? ZERO;
      if (r.direction === 'IN') {
        c.in = c.in.add(v);
        totalIn = totalIn.add(v);
      } else {
        c.out = c.out.add(v);
        totalOut = totalOut.add(v);
      }
    }
    return { balance: await this.cash.balance(), periodIn: totalIn, periodOut: totalOut, byCategory };
  }

  @Get('transactions')
  @Can('cash.view')
  async transactions(@Query() query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.CashTransactionWhereInput = {
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      category: typeof query.category === 'string' && query.category ? (query.category as Prisma.CashTransactionWhereInput['category']) : undefined,
      direction: query.direction === 'IN' || query.direction === 'OUT' ? query.direction : undefined,
      description: f.q ? { contains: f.q, mode: 'insensitive' } : undefined,
    };
    const [items, total] = await Promise.all([
      this.prisma.cashTransaction.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }],
        skip: f.skip,
        take: f.pageSize,
        include: {
          payment: { select: { purchaseInvoiceId: true, salesInvoiceId: true, operationId: true } },
          wageEntry: { select: { purchaseInvoiceId: true, salesInvoiceId: true, operationId: true } },
        },
      }),
      this.prisma.cashTransaction.count({ where }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize };
  }
}
