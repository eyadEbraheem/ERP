import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService, NegativeStock } from '../inventory/ledger.service';
import { CashService } from '../cash/cash.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { allocate, Dec, money, rate, sum, toKg } from '../common/decimal';
import { arr, body, date, listQuery, num, oneOf, optNum, optStr, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { nextRef } from '../common/reference';
import { findIdempotent, saveIdempotent } from '../common/idempotency';
import { Prisma, Unit } from '../generated/prisma/client';

export interface PurchaseInput {
  supplierId: string;
  occurredAt: Date;
  exchangeRate: Dec;
  wages: Dec | null;
  notes: string | null;
  idempotencyKey: string | null;
  lines: { materialId: string; quantity: Dec; unit: Unit; unitPrice: Dec }[];
}

export function parsePurchase(input: unknown): PurchaseInput {
  const o = body(input);
  const lines = arr(o, 'lines', 'مادة', { min: 1, max: 100 }).map((l) => ({
    materialId: uuid(l, 'materialId', 'المادة'),
    quantity: num(l, 'quantity', 'الكمية', { positive: true, maxDecimals: 3 }),
    unit: oneOf(l, 'unit', 'وحدة القياس', ['KG', 'TON'] as const),
    unitPrice: num(l, 'unitPrice', 'سعر الوحدة', { min: 0, maxDecimals: 2 }),
  }));
  return {
    supplierId: uuid(o, 'supplierId', 'المورد'),
    occurredAt: date(o, 'occurredAt', 'تاريخ الفاتورة'),
    exchangeRate: num(o, 'exchangeRate', 'سعر صرف الدولار', { positive: true, maxDecimals: 6 }),
    wages: optNum(o, 'wages', 'أجور العمال', { min: 0, maxDecimals: 2 }),
    notes: optStr(o, 'notes', 'الملاحظات', { max: 2000 }),
    idempotencyKey: optStr(o, 'idempotencyKey', 'مفتاح الحفظ', { max: 100 }),
    lines,
  };
}

export interface SaveResult {
  id: string;
  refNo: string;
  negativeStock: NegativeStock[];
}

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
  ) {}

  create(ctx: RequestContext, input: PurchaseInput): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'PurchaseInvoice');
        if (existing) return this.result(tx, existing, []);
        const inv = await this.insert(tx, ctx, input, null);
        const negativeStock = await this.ledger.recost(tx, input.occurredAt);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'PurchaseInvoice', inv.id);
        await this.audit.log(ctx.user.id, { action: 'create', entity: 'PurchaseInvoice', entityId: inv.id, after: input, ip: ctx.ip }, tx);
        return { id: inv.id, refNo: inv.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  cancel(ctx: RequestContext, id: string, reason: string | null): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const inv = await this.void(tx, ctx, id, 'CANCELLED', reason);
        const negativeStock = await this.ledger.recost(tx, inv.occurredAt);
        await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'PurchaseInvoice', entityId: id, reason, ip: ctx.ip }, tx);
        return { id, refNo: inv.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  /** تعديل = إلغاء القديمة (REPLACED) + فاتورة جديدة مربوطة فيها، مع إعادة حساب من أقدم تاريخ */
  replace(ctx: RequestContext, id: string, input: PurchaseInput, reason: string | null): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'PurchaseInvoice');
        if (existing) return this.result(tx, existing, []);
        const old = await this.void(tx, ctx, id, 'REPLACED', reason);
        const inv = await this.insert(tx, ctx, input, id);
        const from = old.occurredAt < input.occurredAt ? old.occurredAt : input.occurredAt;
        const negativeStock = await this.ledger.recost(tx, from);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'PurchaseInvoice', inv.id);
        await this.audit.log(
          ctx.user.id,
          { action: 'replace', entity: 'PurchaseInvoice', entityId: inv.id, before: { id, refNo: old.refNo }, after: input, reason, ip: ctx.ip },
          tx,
        );
        return { id: inv.id, refNo: inv.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  private async result(tx: Tx, id: string, negativeStock: NegativeStock[]): Promise<SaveResult> {
    const inv = await tx.purchaseInvoice.findUniqueOrThrow({ where: { id }, select: { refNo: true } });
    return { id, refNo: inv.refNo, negativeStock };
  }

  private async insert(tx: Tx, ctx: RequestContext, input: PurchaseInput, replacesId: string | null) {
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) invalid('المورد غير موجود', 'supplierId');
    if (!supplier.active) invalid('المورد موقوف', 'supplierId');

    const materialIds = [...new Set(input.lines.map((l) => l.materialId))];
    const materials = await tx.material.findMany({ where: { id: { in: materialIds } } });
    if (materials.length !== materialIds.length) invalid('في مادة غير موجودة', 'lines');
    const inactive = materials.find((m) => !m.active);
    if (inactive) invalid(`المادة «${inactive.name}» موقوفة`, 'lines');

    const computed = input.lines.map((l) => {
      const quantityKg = toKg(l.quantity, l.unit);
      if (quantityKg.lte(0)) invalid('الكمية لازم تكون أكبر من صفر', 'lines');
      return { ...l, quantityKg, lineTotal: money(l.quantity.mul(l.unitPrice)) };
    });
    const subtotal = sum(computed.map((l) => l.lineTotal));
    const wages = input.wages;
    // D6: الأجور بتتوزّع على الأسطر حسب الوزن وبتنضاف للتكلفة
    const shares = allocate(wages ?? new Prisma.Decimal(0), computed.map((l) => l.quantityKg));

    const refNo = await nextRef(tx, 'PUR', input.occurredAt);
    const inv = await tx.purchaseInvoice.create({
      data: {
        refNo,
        occurredAt: input.occurredAt,
        supplierId: input.supplierId,
        subtotal,
        wages,
        exchangeRate: rate(input.exchangeRate),
        usdEquivalent: money(subtotal.div(input.exchangeRate)),
        notes: input.notes,
        replacesId,
        createdById: ctx.user.id,
        lines: {
          create: computed.map((l, i) => ({
            lineNo: i + 1,
            materialId: l.materialId,
            quantityKg: l.quantityKg,
            displayUnit: l.unit,
            unitPrice: l.unitPrice,
            lineTotal: l.lineTotal,
            wageShare: shares[i],
            unitCostPerKg: rate(l.lineTotal.add(shares[i]).div(l.quantityKg)),
          })),
        },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const line of inv.lines) {
      await this.ledger.add(tx, {
        materialId: line.materialId,
        type: 'PURCHASE',
        quantityKg: line.quantityKg,
        unitCostPerKg: line.unitCostPerKg,
        occurredAt: input.occurredAt,
        sourceKey: `PL:${line.id}`,
        purchaseLineId: line.id,
        createdById: ctx.user.id,
      });
    }

    // الدفع: كامل (D5). الدفع الآجل بالمرحلة 3.
    if (subtotal.gt(0)) {
      const pay = await tx.payment.create({
        data: { direction: 'OUT', amount: subtotal, paidAt: input.occurredAt, purchaseInvoiceId: inv.id, createdById: ctx.user.id },
      });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: subtotal,
        category: 'PURCHASE_PAYMENT',
        occurredAt: input.occurredAt,
        sourceKey: `PAY:${pay.id}`,
        paymentId: pay.id,
        description: `دفع فاتورة شراء ${refNo} — ${supplier.name}`,
        createdById: ctx.user.id,
      });
    }

    if (wages !== null) {
      const w = await tx.wageEntry.create({ data: { amount: wages, occurredAt: input.occurredAt, purchaseInvoiceId: inv.id } });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: wages,
        category: 'WAGES',
        occurredAt: input.occurredAt,
        sourceKey: `WAGE:${w.id}`,
        wageEntryId: w.id,
        description: `أجور عمال — فاتورة شراء ${refNo}`,
        createdById: ctx.user.id,
      });
    }
    return inv;
  }

  private async void(tx: Tx, ctx: RequestContext, id: string, status: 'CANCELLED' | 'REPLACED', reason: string | null) {
    const inv = await tx.purchaseInvoice.findUnique({ where: { id }, include: { lines: true, payments: true, wageRows: true } });
    if (!inv) notFound('الفاتورة');
    if (inv.status !== 'ACTIVE') conflict('الفاتورة ملغاة أو معدّلة من قبل');

    await tx.purchaseInvoice.update({
      where: { id },
      data: { status, cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason },
    });
    await this.ledger.reverse(tx, { purchaseLineId: { in: inv.lines.map((l) => l.id) } }, ctx.user.id);
    await tx.payment.updateMany({ where: { purchaseInvoiceId: id }, data: { voided: true } });
    await tx.wageEntry.updateMany({ where: { purchaseInvoiceId: id }, data: { voided: true } });
    await this.cash.reverse(
      tx,
      { OR: [{ paymentId: { in: inv.payments.map((p) => p.id) } }, { wageEntryId: { in: inv.wageRows.map((w) => w.id) } }] },
      ctx.user.id,
    );
    return inv;
  }

  async list(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.PurchaseInvoiceWhereInput = {
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      status: f.status === 'ALL' ? undefined : ((f.status as 'ACTIVE' | 'CANCELLED' | 'REPLACED') ?? 'ACTIVE'),
      supplierId: typeof query.supplierId === 'string' && query.supplierId ? query.supplierId : undefined,
      lines: typeof query.materialId === 'string' && query.materialId ? { some: { materialId: query.materialId } } : undefined,
      OR: f.q
        ? [
            { refNo: { contains: f.q, mode: 'insensitive' } },
            { supplier: { name: { contains: f.q, mode: 'insensitive' } } },
            { notes: { contains: f.q, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const sort = String(query.sort ?? 'occurredAt');
    const dir = query.dir === 'asc' ? 'asc' : 'desc';
    const orderBy: Prisma.PurchaseInvoiceOrderByWithRelationInput =
      sort === 'subtotal' ? { subtotal: dir } : sort === 'refNo' ? { refNo: dir } : { occurredAt: dir };
    const [items, total, agg] = await Promise.all([
      this.prisma.purchaseInvoice.findMany({
        where,
        orderBy,
        skip: f.skip,
        take: f.pageSize,
        include: {
          supplier: { select: { id: true, name: true } },
          lines: { select: { quantityKg: true, material: { select: { name: true } } }, orderBy: { lineNo: 'asc' } },
        },
      }),
      this.prisma.purchaseInvoice.count({ where }),
      this.prisma.purchaseInvoice.aggregate({ where, _sum: { subtotal: true, wages: true, usdEquivalent: true } }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize, totals: agg._sum };
  }

  async get(id: string) {
    const inv = await this.prisma.purchaseInvoice.findUnique({
      where: { id },
      include: {
        supplier: true,
        lines: { orderBy: { lineNo: 'asc' }, include: { material: { select: { id: true, name: true, type: true } } } },
        payments: true,
        wageRows: true,
        replaces: { select: { id: true, refNo: true } },
        replacedBy: { select: { id: true, refNo: true } },
      },
    });
    if (!inv) notFound('الفاتورة');
    const users = await this.prisma.user.findMany({
      where: { id: { in: [inv.createdById, inv.cancelledById].filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    });
    const movements = await this.prisma.stockMovement.findMany({
      where: { OR: [{ purchaseLineId: { in: inv.lines.map((l) => l.id) } }, { reverses: { purchaseLineId: { in: inv.lines.map((l) => l.id) } } }] },
      orderBy: { seq: 'asc' },
      include: { material: { select: { name: true } } },
    });
    const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
    return { ...inv, createdByName: name(inv.createdById), cancelledByName: name(inv.cancelledById), movements };
  }
}
