import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService, NegativeStock } from './ledger.service';
import { CashService } from '../cash/cash.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { KG_PER_TON, qty, rate, toKg, ZERO } from '../common/decimal';
import { arr, body, date, listQuery, num, oneOf, optNum, optStr, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { nextRef } from '../common/reference';
import { findIdempotent, saveIdempotent } from '../common/idempotency';
import { describeMovement, movementInclude } from '../masters/materials.service';
import { Prisma } from '../generated/prisma/client';

const UNITS = ['KG', 'TON'] as const;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
  ) {}

  // ───── سجل الحركات العام ─────

  async movements(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.StockMovementWhereInput = {
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      materialId: typeof query.materialId === 'string' && query.materialId ? query.materialId : undefined,
      type: typeof query.type === 'string' && query.type ? (query.type as Prisma.StockMovementWhereInput['type']) : undefined,
    };
    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }],
        skip: f.skip,
        take: f.pageSize,
        include: movementInclude,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items: items.map(describeMovement), total, page: f.page, pageSize: f.pageSize };
  }

  // ───── الرصيد الافتتاحي (D12): اختياري، ومفصول عن المشتريات ─────

  async listOpenings() {
    return this.prisma.openingBalance.findMany({
      orderBy: { occurredAt: 'desc' },
      include: { lines: { include: { material: { select: { name: true } } }, orderBy: { lineNo: 'asc' } } },
    });
  }

  createOpening(ctx: RequestContext, input: unknown): Promise<{ id: string; refNo: string; negativeStock: NegativeStock[] }> {
    const o = body(input);
    const occurredAt = date(o, 'occurredAt', 'تاريخ الرصيد الافتتاحي');
    const cashAmount = optNum(o, 'cashAmount', 'رصيد الصندوق', { maxDecimals: 2 });
    const notes = optStr(o, 'notes', 'الملاحظات', { max: 2000 });
    const key = optStr(o, 'idempotencyKey', 'مفتاح الحفظ', { max: 100 });
    const lines = arr(o, 'lines', 'مادة', { max: 500 }).map((l) => {
      const unit = oneOf(l, 'unit', 'وحدة القياس', UNITS);
      const quantity = num(l, 'quantity', 'الكمية', { positive: true, maxDecimals: 3 });
      // التكلفة بتندخل للوحدة المختارة (كغ أو طن)
      const unitCost = num(l, 'unitCost', 'التكلفة', { min: 0, maxDecimals: 2 });
      return {
        materialId: uuid(l, 'materialId', 'المادة'),
        unit,
        quantityKg: toKg(quantity, unit),
        unitCostPerKg: rate(unit === 'TON' ? unitCost.div(KG_PER_TON) : unitCost),
      };
    });
    if (lines.length === 0 && (cashAmount === null || cashAmount.isZero())) invalid('أدخل مادة واحدة على الأقل أو رصيد الصندوق');
    const ids = lines.map((l) => l.materialId);
    if (new Set(ids).size !== ids.length) invalid('في مادة مكررة', 'lines');

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, key, 'OpeningBalance');
        if (existing) {
          const e = await tx.openingBalance.findUniqueOrThrow({ where: { id: existing } });
          return { id: e.id, refNo: e.refNo, negativeStock: [] };
        }
        const count = await tx.material.count({ where: { id: { in: ids } } });
        if (count !== ids.length) invalid('في مادة غير موجودة', 'lines');
        const refNo = await nextRef(tx, 'OPN', occurredAt);
        const ob = await tx.openingBalance.create({
          data: {
            refNo,
            occurredAt,
            cashAmount,
            notes,
            createdById: ctx.user.id,
            lines: {
              create: lines.map((l, i) => ({
                lineNo: i + 1,
                materialId: l.materialId,
                quantityKg: l.quantityKg,
                displayUnit: l.unit,
                unitCostPerKg: l.unitCostPerKg,
              })),
            },
          },
          include: { lines: true },
        });
        for (const line of ob.lines) {
          await this.ledger.add(tx, {
            materialId: line.materialId,
            type: 'OPENING',
            quantityKg: line.quantityKg,
            unitCostPerKg: line.unitCostPerKg,
            occurredAt,
            sourceKey: `OB:${line.id}`,
            openingLineId: line.id,
            createdById: ctx.user.id,
          });
        }
        if (cashAmount && !cashAmount.isZero()) {
          await this.cash.add(tx, {
            direction: cashAmount.gt(0) ? 'IN' : 'OUT',
            amount: cashAmount.abs(),
            category: 'OPENING',
            occurredAt,
            sourceKey: `OPEN:${ob.id}`,
            openingId: ob.id,
            description: `رصيد افتتاحي ${refNo}`,
            createdById: ctx.user.id,
          });
        }
        const negativeStock = await this.ledger.recost(tx, occurredAt);
        await saveIdempotent(tx, key, ctx.user.id, 'OpeningBalance', ob.id);
        await this.audit.log(ctx.user.id, { action: 'create', entity: 'OpeningBalance', entityId: ob.id, after: o, ip: ctx.ip }, tx);
        return { id: ob.id, refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  cancelOpening(ctx: RequestContext, id: string, reason: string | null) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const ob = await tx.openingBalance.findUnique({ where: { id }, include: { lines: true } });
        if (!ob) notFound('الرصيد الافتتاحي');
        if (ob.status !== 'ACTIVE') conflict('ملغى من قبل');
        await tx.openingBalance.update({
          where: { id },
          data: { status: 'CANCELLED', cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason },
        });
        await this.ledger.reverse(tx, { openingLineId: { in: ob.lines.map((l) => l.id) } }, ctx.user.id);
        await this.cash.reverse(tx, { openingId: id }, ctx.user.id);
        const negativeStock = await this.ledger.recost(tx, ob.occurredAt);
        await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'OpeningBalance', entityId: id, reason, ip: ctx.ip }, tx);
        return { id, refNo: ob.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  // ───── الجرد والتسوية ─────

  async listCounts() {
    return this.prisma.stockCount.findMany({
      orderBy: { occurredAt: 'desc' },
      include: { lines: { include: { material: { select: { name: true } } }, orderBy: { lineNo: 'asc' } } },
    });
  }

  /** الكمية حسب السجل بتاريخ معيّن */
  private async qtyAt(tx: Tx, materialId: string, at: Date) {
    const r = await tx.stockMovement.aggregate({ where: { materialId, occurredAt: { lte: at } }, _sum: { quantityKg: true } });
    return qty(r._sum.quantityKg ?? ZERO);
  }

  createCount(ctx: RequestContext, input: unknown) {
    const o = body(input);
    const occurredAt = date(o, 'occurredAt', 'تاريخ الجرد');
    const notes = optStr(o, 'notes', 'الملاحظات', { max: 2000 });
    const key = optStr(o, 'idempotencyKey', 'مفتاح الحفظ', { max: 100 });
    const lines = arr(o, 'lines', 'مادة', { min: 1, max: 500 }).map((l) => {
      const unit = oneOf(l, 'unit', 'وحدة القياس', UNITS);
      return {
        materialId: uuid(l, 'materialId', 'المادة'),
        unit,
        countedKg: toKg(num(l, 'countedQuantity', 'الكمية الفعلية', { min: 0, maxDecimals: 3 }), unit),
      };
    });
    const ids = lines.map((l) => l.materialId);
    if (new Set(ids).size !== ids.length) invalid('في مادة مكررة', 'lines');

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, key, 'StockCount');
        if (existing) {
          const e = await tx.stockCount.findUniqueOrThrow({ where: { id: existing } });
          return { id: e.id, refNo: e.refNo, negativeStock: [] };
        }
        const count = await tx.material.count({ where: { id: { in: ids } } });
        if (count !== ids.length) invalid('في مادة غير موجودة', 'lines');
        const refNo = await nextRef(tx, 'ADJ', occurredAt);
        const withSystem = [];
        for (const l of lines) {
          const systemQtyKg = await this.qtyAt(tx, l.materialId, occurredAt);
          withSystem.push({ ...l, systemQtyKg, diffKg: qty(l.countedKg.sub(systemQtyKg)) });
        }
        const sc = await tx.stockCount.create({
          data: {
            refNo,
            occurredAt,
            notes,
            createdById: ctx.user.id,
            lines: {
              create: withSystem.map((l, i) => ({
                lineNo: i + 1,
                materialId: l.materialId,
                systemQtyKg: l.systemQtyKg,
                countedQtyKg: l.countedKg,
                diffKg: l.diffKg,
              })),
            },
          },
          include: { lines: true },
        });
        for (const line of sc.lines) {
          if (line.diffKg.isZero()) continue;
          await this.ledger.add(tx, {
            materialId: line.materialId,
            type: 'ADJUSTMENT',
            quantityKg: line.diffKg,
            occurredAt,
            sourceKey: `SC:${line.id}`,
            stockCountLineId: line.id,
            createdById: ctx.user.id,
          });
        }
        const negativeStock = await this.ledger.recost(tx, occurredAt);
        await saveIdempotent(tx, key, ctx.user.id, 'StockCount', sc.id);
        await this.audit.log(ctx.user.id, { action: 'create', entity: 'StockCount', entityId: sc.id, after: o, ip: ctx.ip }, tx);
        return { id: sc.id, refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  cancelCount(ctx: RequestContext, id: string, reason: string | null) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const sc = await tx.stockCount.findUnique({ where: { id }, include: { lines: true } });
        if (!sc) notFound('الجرد');
        if (sc.status !== 'ACTIVE') conflict('ملغى من قبل');
        await tx.stockCount.update({
          where: { id },
          data: { status: 'CANCELLED', cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason },
        });
        await this.ledger.reverse(tx, { stockCountLineId: { in: sc.lines.map((l) => l.id) } }, ctx.user.id);
        const negativeStock = await this.ledger.recost(tx, sc.occurredAt);
        await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'StockCount', entityId: id, reason, ip: ctx.ip }, tx);
        return { id, refNo: sc.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }
}

