import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/types';
import { D, Dec, money, rate, ZERO } from '../common/decimal';
import { MovementType, Prisma } from '../generated/prisma/client';

/**
 * سجل حركات المخزون وحساب التكاليف (القلب تبع النظام).
 *
 * القواعد (docs/00-design.md القسم 5):
 * - كل تغيير بالكمية بيمر من هون كـ StockMovement.
 * - المتوسط المرجّح: الإدخال بيحدّث المتوسط، والإخراج بيطلع بالمتوسط الحالي.
 * - التكاليف المشتقّة (تكلفة المبيع، الاستهلاك، ناتج التصنيع، الجرد) بتنحسب
 *   بالترتيب الزمني بـ recost(). أي تعديل بالماضي بيتصحّح لقدّام (D17).
 * - الحركة العكسية بتاخد تاريخ الحركة الأصلية، فبيصير الأصل والعكس صفر بنفس النقطة.
 * - كل الكتابات على المخزون بتتسلسل بقفل واحد (lock).
 */

export interface NewMovement {
  materialId: string;
  type: MovementType;
  /** موجب = دخول، سالب = خروج (بالكيلو) */
  quantityKg: Dec;
  /** للشراء والافتتاحي فقط. الباقي بيتحسب بـ recost */
  unitCostPerKg?: Dec;
  occurredAt: Date;
  sourceKey: string;
  createdById: string;
  purchaseLineId?: string;
  salesLineId?: string;
  operationInputId?: string;
  outputOperationId?: string;
  openingLineId?: string;
  stockCountLineId?: string;
}

export interface NegativeStock {
  materialId: string;
  name: string;
  quantityKg: string;
}

/** أنواع تكلفتها ثابتة من مصدرها */
const FIXED_COST: MovementType[] = ['PURCHASE', 'OPENING'];

// رقم ثابت للقفل العام على المخزون
const LOCK_KEY = 7_420_001;

@Injectable()
export class LedgerService {
  /** قفل حتى آخر الـ transaction. أي عمليتين على المخزون بيمشوا وحدة ورا التانية. */
  async lock(tx: Tx): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
  }

  async add(tx: Tx, m: NewMovement): Promise<string> {
    const cost = m.unitCostPerKg ? rate(m.unitCostPerKg) : ZERO;
    const row = await tx.stockMovement.create({
      data: {
        materialId: m.materialId,
        type: m.type,
        quantityKg: m.quantityKg,
        unitCostPerKg: cost,
        totalCost: money(m.quantityKg.mul(cost)),
        // مؤقتاً، بيتحسبوا بـ recost
        qtyAfterKg: ZERO,
        avgCostAfter: ZERO,
        occurredAt: m.occurredAt,
        sourceKey: m.sourceKey,
        createdById: m.createdById,
        purchaseLineId: m.purchaseLineId,
        salesLineId: m.salesLineId,
        operationInputId: m.operationInputId,
        outputOperationId: m.outputOperationId,
        openingLineId: m.openingLineId,
        stockCountLineId: m.stockCountLineId,
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * عكس حركات (إلغاء أو تعديل). الحركة العكسية بنفس التاريخ والنوع والكمية المعاكسة.
   * بترجّع أقدم تاريخ، مشان نعمل recost منه.
   */
  async reverse(tx: Tx, where: Prisma.StockMovementWhereInput, userId: string): Promise<Date | null> {
    const originals = await tx.stockMovement.findMany({
      where: { ...where, reversesId: null, reversedBy: null },
      orderBy: { seq: 'asc' },
    });
    let earliest: Date | null = null;
    for (const o of originals) {
      await tx.stockMovement.create({
        data: {
          materialId: o.materialId,
          type: o.type,
          quantityKg: o.quantityKg.neg(),
          unitCostPerKg: o.unitCostPerKg,
          totalCost: o.totalCost.neg(),
          qtyAfterKg: ZERO,
          avgCostAfter: ZERO,
          occurredAt: o.occurredAt,
          sourceKey: `REV:${o.id}`,
          reversesId: o.id,
          createdById: userId,
        },
      });
      if (!earliest || o.occurredAt < earliest) earliest = o.occurredAt;
    }
    return earliest;
  }

  /**
   * إعادة حساب كل التكاليف والكميات من تاريخ معيّن لقدّام، بالترتيب الزمني.
   * بترجّع المواد يلي صارت كميتها سالبة (للتحذير).
   */
  async recost(tx: Tx, from: Date): Promise<NegativeStock[]> {
    const movements = await tx.stockMovement.findMany({
      where: { occurredAt: { gte: from } },
      orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
    });
    if (movements.length === 0) return [];

    // الحالة قبل التاريخ لكل مادة = آخر حركة قبله
    const before = await tx.$queryRaw<{ materialId: string; qtyAfterKg: Prisma.Decimal; avgCostAfter: Prisma.Decimal }[]>`
      SELECT DISTINCT ON ("materialId") "materialId", "qtyAfterKg", "avgCostAfter"
      FROM "StockMovement"
      WHERE "occurredAt" < ${from}
      ORDER BY "materialId", "occurredAt" DESC, "seq" DESC`;
    const state = new Map<string, { qty: Dec; avg: Dec; last: Date | null }>();
    for (const b of before) state.set(b.materialId, { qty: new D(b.qtyAfterKg), avg: new D(b.avgCostAfter), last: null });
    const stateOf = (id: string) => {
      let s = state.get(id);
      if (!s) {
        s = { qty: ZERO, avg: ZERO, last: null };
        state.set(id, s);
      }
      return s;
    };

    // بيانات عمليات التصنيع: الاستهلاك بيتجمّع على العملية، والناتج بياخد مجموعه + الأجور والتشغيل
    const inputIds = movements.filter((m) => m.operationInputId).map((m) => m.operationInputId!);
    const inputs = inputIds.length
      ? await tx.operationInput.findMany({ where: { id: { in: inputIds } }, select: { id: true, operationId: true } })
      : [];
    const inputToOp = new Map(inputs.map((i) => [i.id, i.operationId]));
    const opIds = new Set<string>([
      ...inputs.map((i) => i.operationId),
      ...movements.filter((m) => m.outputOperationId).map((m) => m.outputOperationId!),
    ]);
    const ops = opIds.size
      ? await tx.processingOperation.findMany({
          where: { id: { in: [...opIds] } },
          select: { id: true, wagesTotal: true, operatingTotal: true, outputQtyKg: true },
        })
      : [];
    const opInfo = new Map(ops.map((o) => [o.id, o]));
    const consumeCost = new Map<string, Dec>();

    // تكلفة الحركة الأصلية (للحركات العكسية)
    const costById = new Map<string, Dec>();
    const missingOriginals = movements
      .filter((m) => m.reversesId && !movements.some((x) => x.id === m.reversesId))
      .map((m) => m.reversesId!);
    if (missingOriginals.length) {
      const rows = await tx.stockMovement.findMany({
        where: { id: { in: missingOriginals } },
        select: { id: true, unitCostPerKg: true, quantityKg: true },
      });
      for (const r of rows) costById.set(r.id, r.unitCostPerKg);
    }
    const originalQty = new Map(movements.map((m) => [m.id, m.quantityKg]));

    for (const m of movements) {
      const s = stateOf(m.materialId);
      const q = new D(m.quantityKg);
      let cost: Dec;

      if (m.reversesId) {
        cost = costById.get(m.reversesId) ?? m.unitCostPerKg;
      } else if (FIXED_COST.includes(m.type)) {
        cost = m.unitCostPerKg;
      } else if (m.type === 'PROCESS_OUTPUT') {
        const op = opInfo.get(m.outputOperationId!);
        const consumed = consumeCost.get(m.outputOperationId!) ?? ZERO;
        const extra = op ? new D(op.wagesTotal).add(op.operatingTotal) : ZERO;
        cost = q.gt(0) ? rate(consumed.add(extra).div(q)) : ZERO;
      } else {
        // مبيع، استهلاك، تسوية جرد: بالمتوسط الحالي
        cost = s.avg;
      }
      cost = rate(cost);
      costById.set(m.id, cost);

      if (m.type === 'PROCESS_CONSUME' && !m.reversesId && m.operationInputId) {
        const opId = inputToOp.get(m.operationInputId)!;
        consumeCost.set(opId, (consumeCost.get(opId) ?? ZERO).add(money(q.abs().mul(cost))));
      }

      // المتوسط المرجّح
      let avg = s.avg;
      const newQty = s.qty.add(q);
      if (q.gt(0)) {
        avg = s.qty.lte(0) ? cost : s.qty.mul(s.avg).add(q.mul(cost)).div(newQty);
      } else if (m.reversesId && (originalQty.get(m.reversesId) ?? new D(1)).gt(0)) {
        // عكس إدخال: بنشيل قيمته من المتوسط. إذا الكمية خلصت أو صارت سالبة بيضل آخر متوسط.
        if (newQty.gt(0)) {
          const v = s.qty.mul(s.avg).add(q.mul(cost)).div(newQty);
          if (v.gte(0)) avg = v;
        }
      }
      s.qty = newQty;
      s.avg = rate(avg);
      s.last = m.occurredAt;

      const total = money(q.mul(cost));
      if (
        !m.unitCostPerKg.eq(cost) ||
        !m.totalCost.eq(total) ||
        !m.qtyAfterKg.eq(s.qty) ||
        !m.avgCostAfter.eq(s.avg)
      ) {
        await tx.stockMovement.update({
          where: { id: m.id },
          data: { unitCostPerKg: cost, totalCost: total, qtyAfterKg: s.qty, avgCostAfter: s.avg },
        });
      }
    }

    await this.updateDerived(tx, movements, costById, consumeCost, opInfo);

    // تحديث المواد
    const negative: NegativeStock[] = [];
    for (const [materialId, s] of state) {
      if (!s.last) continue; // ما انلمست بهالفترة
      const mat = await tx.material.update({
        where: { id: materialId },
        data: { currentQtyKg: s.qty, avgCostPerKg: s.avg, lastMovementAt: s.last },
        select: { name: true },
      });
      if (s.qty.lt(0)) negative.push({ materialId, name: mat.name, quantityKg: s.qty.toString() });
    }
    return negative;
  }

  /** تحديث الأرقام المشتقّة بالفواتير والعمليات والجرد بعد إعادة الحساب */
  private async updateDerived(
    tx: Tx,
    movements: { id: string; type: MovementType; reversesId: string | null; quantityKg: Dec; salesLineId: string | null; operationInputId: string | null; outputOperationId: string | null; stockCountLineId: string | null }[],
    costById: Map<string, Dec>,
    consumeCost: Map<string, Dec>,
    opInfo: Map<string, { id: string; wagesTotal: Dec; operatingTotal: Dec; outputQtyKg: Dec }>,
  ): Promise<void> {
    const salesInvoices = new Set<string>();
    for (const m of movements) {
      if (m.reversesId) continue;
      const cost = costById.get(m.id)!;
      if (m.salesLineId) {
        const line = await tx.salesLine.findUnique({ where: { id: m.salesLineId }, select: { lineTotal: true, invoiceId: true } });
        if (!line) continue;
        const costTotal = money(m.quantityKg.abs().mul(cost));
        await tx.salesLine.update({
          where: { id: m.salesLineId },
          data: { unitCostPerKg: cost, costTotal, margin: line.lineTotal.sub(costTotal) },
        });
        salesInvoices.add(line.invoiceId);
      } else if (m.operationInputId) {
        await tx.operationInput.update({
          where: { id: m.operationInputId },
          data: { unitCostPerKg: cost, costTotal: money(m.quantityKg.abs().mul(cost)) },
        });
      } else if (m.stockCountLineId) {
        await tx.stockCountLine.update({
          where: { id: m.stockCountLineId },
          data: { unitCostPerKg: cost, diffValue: money(m.quantityKg.mul(cost)) },
        });
      }
    }

    for (const invoiceId of salesInvoices) {
      const inv = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
        select: { subtotal: true, wages: true, lines: { select: { costTotal: true } } },
      });
      if (!inv) continue;
      const cogs = inv.lines.reduce((a, l) => a.add(l.costTotal), ZERO);
      await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: { cogsTotal: cogs, margin: inv.subtotal.sub(cogs).sub(inv.wages ?? ZERO) },
      });
    }

    for (const [opId, op] of opInfo) {
      const inputCost = consumeCost.get(opId) ?? ZERO;
      const production = inputCost.add(op.wagesTotal).add(op.operatingTotal);
      await tx.processingOperation.update({
        where: { id: opId },
        data: {
          inputCost,
          productionCost: production,
          outputCostPerKg: op.outputQtyKg.gt(0) ? rate(production.div(op.outputQtyKg)) : ZERO,
        },
      });
    }
  }
}
