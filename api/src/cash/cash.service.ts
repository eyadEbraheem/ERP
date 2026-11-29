import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/types';
import { Dec, money, ZERO } from '../common/decimal';
import { CashCategory, CashDirection, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface NewCash {
  direction: CashDirection;
  amount: Dec;
  category: CashCategory;
  occurredAt: Date;
  sourceKey: string;
  description?: string;
  createdById: string;
  paymentId?: string;
  wageEntryId?: string;
  operatingCostId?: string;
  ownerEntryId?: string;
  openingId?: string;
}

/**
 * الصندوق: صندوق واحد بالليرة. كل تغيير بالرصيد حركة CashTransaction.
 * الرصيد ممكن يكون سالب (D11). المبلغ صفر ما بيعمل حركة.
 */
@Injectable()
export class CashService {
  constructor(private readonly prisma: PrismaService) {}

  async add(tx: Tx, c: NewCash): Promise<void> {
    const amount = money(c.amount);
    if (amount.lte(0)) return;
    await tx.cashTransaction.create({
      data: {
        direction: c.direction,
        amount,
        category: c.category,
        occurredAt: c.occurredAt,
        sourceKey: c.sourceKey,
        description: c.description,
        createdById: c.createdById,
        paymentId: c.paymentId,
        wageEntryId: c.wageEntryId,
        operatingCostId: c.operatingCostId,
        ownerEntryId: c.ownerEntryId,
        openingId: c.openingId,
      },
    });
  }

  /** حركات عكسية بنفس التاريخ والفئة والاتجاه المعاكس */
  async reverse(tx: Tx, where: Prisma.CashTransactionWhereInput, userId: string): Promise<void> {
    const originals = await tx.cashTransaction.findMany({ where: { ...where, reversesId: null, reversedBy: null } });
    for (const o of originals) {
      await tx.cashTransaction.create({
        data: {
          direction: o.direction === 'IN' ? 'OUT' : 'IN',
          amount: o.amount,
          category: o.category,
          occurredAt: o.occurredAt,
          sourceKey: `REV:${o.id}`,
          description: `عكس: ${o.description ?? ''}`.trim(),
          reversesId: o.id,
          createdById: userId,
        },
      });
    }
  }

  async balance(at?: Date): Promise<Dec> {
    const rows = await this.prisma.cashTransaction.groupBy({
      by: ['direction'],
      where: at ? { occurredAt: { lte: at } } : undefined,
      _sum: { amount: true },
    });
    let b = ZERO;
    for (const r of rows) b = r.direction === 'IN' ? b.add(r._sum.amount ?? ZERO) : b.sub(r._sum.amount ?? ZERO);
    return b;
  }
}
