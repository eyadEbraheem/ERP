import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService, NegativeStock } from '../inventory/ledger.service';
import { CashService } from '../cash/cash.service';
import { PaymentsService } from '../cash/payments.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { D, Dec, money, qty, rate, sum, toKg, ZERO } from '../common/decimal';
import { arr, body, date, listQuery, num, oneOf, optNum, optStr, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { nextRef } from '../common/reference';
import { findIdempotent, saveIdempotent } from '../common/idempotency';
import { Prisma, Unit } from '../generated/prisma/client';
import type { SaveResult } from '../purchases/purchases.service';

export interface SaleInput {
  customerId: string;
  occurredAt: Date;
  exchangeRate: Dec;
  wages: Dec | null;
  /** المدفوع وقت الفاتورة. بيُستعمل بس إذا الدفع الآجل شغّال */
  paidAmount: Dec | null;
  notes: string | null;
  idempotencyKey: string | null;
  lines: { materialId: string; quantity: Dec; unit: Unit; unitPrice: Dec }[];
}

export function parseSale(input: unknown): SaleInput {
  const o = body(input);
  return {
    customerId: uuid(o, 'customerId', 'الزبون'),
    occurredAt: date(o, 'occurredAt', 'تاريخ الفاتورة'),
    exchangeRate: num(o, 'exchangeRate', 'سعر صرف الدولار', { positive: true, maxDecimals: 6 }),
    wages: optNum(o, 'wages', 'أجور العمال', { min: 0, maxDecimals: 2 }),
    paidAmount: optNum(o, 'paidAmount', 'المبلغ المدفوع', { min: 0, maxDecimals: 2 }),
    notes: optStr(o, 'notes', 'الملاحظات', { max: 2000 }),
    idempotencyKey: optStr(o, 'idempotencyKey', 'مفتاح الحفظ', { max: 100 }),
    lines: arr(o, 'lines', 'مادة', { min: 1, max: 100 }).map((l) => ({
      materialId: uuid(l, 'materialId', 'المادة'),
      quantity: num(l, 'quantity', 'الكمية', { positive: true, maxDecimals: 3 }),
      unit: oneOf(l, 'unit', 'وحدة القياس', ['KG', 'TON'] as const),
      unitPrice: num(l, 'unitPrice', 'سعر البيع', { min: 0, maxDecimals: 2 }),
    })),
  };
}

function fmtKg(v: Dec): string {
  return `${v.toFixed(3).replace(/\.?0+$/, '')} كغ`;
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  create(ctx: RequestContext, input: SaleInput): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'SalesInvoice');
        if (existing) return this.result(tx, existing);
        const inv = await this.insert(tx, ctx, input, null);
        const negativeStock = await this.ledger.recost(tx, input.occurredAt);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'SalesInvoice', inv.id);
        await this.audit.log(ctx.user.id, { action: 'create', entity: 'SalesInvoice', entityId: inv.id, after: input, ip: ctx.ip }, tx);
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
        await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'SalesInvoice', entityId: id, reason, ip: ctx.ip }, tx);
        return { id, refNo: inv.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  replace(ctx: RequestContext, id: string, input: SaleInput, reason: string | null): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'SalesInvoice');
        if (existing) return this.result(tx, existing);
        const old = await this.void(tx, ctx, id, 'REPLACED', reason);
        // نرجّع كميات الفاتورة القديمة للمخزون قبل ما نفحص الكمية المتوفرة للجديدة
        await this.ledger.recost(tx, old.occurredAt);
        const inv = await this.insert(tx, ctx, input, id);
        const from = old.occurredAt < input.occurredAt ? old.occurredAt : input.occurredAt;
        const negativeStock = await this.ledger.recost(tx, from);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'SalesInvoice', inv.id);
        await this.audit.log(
          ctx.user.id,
          { action: 'replace', entity: 'SalesInvoice', entityId: inv.id, before: { id, refNo: old.refNo }, after: input, reason, ip: ctx.ip },
          tx,
        );
        return { id: inv.id, refNo: inv.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  private async result(tx: Tx, id: string): Promise<SaveResult> {
    const inv = await tx.salesInvoice.findUniqueOrThrow({ where: { id }, select: { refNo: true } });
    return { id, refNo: inv.refNo, negativeStock: [] };
  }

  private async insert(tx: Tx, ctx: RequestContext, input: SaleInput, replacesId: string | null) {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) invalid('الزبون غير موجود', 'customerId');
    if (!customer.active) invalid('الزبون موقوف', 'customerId');

    const computed = input.lines.map((l) => ({
      ...l,
      quantityKg: toKg(l.quantity, l.unit),
      lineTotal: money(l.quantity.mul(l.unitPrice)),
    }));

    // منع بيع كمية أكبر من المتوفر (بعد القفل، فما في جهازين بيبيعوا نفس الكمية)
    const need = new Map<string, Dec>();
    for (const l of computed) need.set(l.materialId, (need.get(l.materialId) ?? ZERO).add(l.quantityKg));
    const materials = await tx.material.findMany({ where: { id: { in: [...need.keys()] } } });
    if (materials.length !== need.size) invalid('في مادة غير موجودة', 'lines');
    for (const m of materials) {
      if (!m.active) invalid(`المادة «${m.name}» موقوفة`, 'lines');
      const required = need.get(m.id)!;
      if (required.gt(m.currentQtyKg)) {
        const available = m.currentQtyKg.gt(0) ? m.currentQtyKg : ZERO;
        invalid(`الكمية غير كافية من «${m.name}»: المطلوب ${fmtKg(required)} والمتوفر ${fmtKg(qty(available))}`, 'lines');
      }
    }

    const subtotal = sum(computed.map((l) => l.lineTotal));
    const refNo = await nextRef(tx, 'SAL', input.occurredAt);
    const inv = await tx.salesInvoice.create({
      data: {
        refNo,
        occurredAt: input.occurredAt,
        customerId: input.customerId,
        subtotal,
        wages: input.wages,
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
          })),
        },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const line of inv.lines) {
      await this.ledger.add(tx, {
        materialId: line.materialId,
        type: 'SALE',
        quantityKg: line.quantityKg.neg(),
        occurredAt: input.occurredAt,
        sourceKey: `SL:${line.id}`,
        salesLineId: line.id,
        createdById: ctx.user.id,
      });
    }

    // الدفع (D5): كامل افتراضياً، أو جزئي/آجل إذا الخيار شغّال
    const paid = await this.payments.resolvePaid(tx, subtotal, input.paidAmount);
    await this.payments.record(tx, 'sale', { id: inv.id, refNo, party: customer.name }, paid, input.occurredAt, ctx.user.id);

    if (input.wages !== null) {
      const w = await tx.wageEntry.create({ data: { amount: input.wages, occurredAt: input.occurredAt, salesInvoiceId: inv.id } });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: input.wages,
        category: 'WAGES',
        occurredAt: input.occurredAt,
        sourceKey: `WAGE:${w.id}`,
        wageEntryId: w.id,
        description: `أجور عمال — فاتورة مبيع ${refNo}`,
        createdById: ctx.user.id,
      });
    }
    return inv;
  }

  private async void(tx: Tx, ctx: RequestContext, id: string, status: 'CANCELLED' | 'REPLACED', reason: string | null) {
    const inv = await tx.salesInvoice.findUnique({ where: { id }, include: { lines: true, payments: true, wageRows: true } });
    if (!inv) notFound('الفاتورة');
    if (inv.status !== 'ACTIVE') conflict('الفاتورة ملغاة أو معدّلة من قبل');
    await tx.salesInvoice.update({
      where: { id },
      data: { status, cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason },
    });
    await this.ledger.reverse(tx, { salesLineId: { in: inv.lines.map((l) => l.id) } }, ctx.user.id);
    await tx.payment.updateMany({ where: { salesInvoiceId: id }, data: { voided: true } });
    await tx.wageEntry.updateMany({ where: { salesInvoiceId: id }, data: { voided: true } });
    await this.cash.reverse(
      tx,
      { OR: [{ paymentId: { in: inv.payments.map((p) => p.id) } }, { wageEntryId: { in: inv.wageRows.map((w) => w.id) } }] },
      ctx.user.id,
    );
    return inv;
  }

  async list(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.SalesInvoiceWhereInput = {
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      status: f.status === 'ALL' ? undefined : ((f.status as 'ACTIVE' | 'CANCELLED' | 'REPLACED') ?? 'ACTIVE'),
      customerId: typeof query.customerId === 'string' && query.customerId ? query.customerId : undefined,
      lines: typeof query.materialId === 'string' && query.materialId ? { some: { materialId: query.materialId } } : undefined,
      OR: f.q
        ? [
            { refNo: { contains: f.q, mode: 'insensitive' } },
            { customer: { name: { contains: f.q, mode: 'insensitive' } } },
            { notes: { contains: f.q, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const sort = String(query.sort ?? 'occurredAt');
    const dir = query.dir === 'asc' ? 'asc' : 'desc';
    const orderBy: Prisma.SalesInvoiceOrderByWithRelationInput =
      sort === 'subtotal' ? { subtotal: dir } : sort === 'margin' ? { margin: dir } : sort === 'refNo' ? { refNo: dir } : { occurredAt: dir };
    const [items, total, agg] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where,
        orderBy,
        skip: f.skip,
        take: f.pageSize,
        include: {
          customer: { select: { id: true, name: true } },
          lines: { select: { quantityKg: true, material: { select: { name: true } } }, orderBy: { lineNo: 'asc' } },
        },
      }),
      this.prisma.salesInvoice.count({ where }),
      this.prisma.salesInvoice.aggregate({ where, _sum: { subtotal: true, wages: true, cogsTotal: true, margin: true, usdEquivalent: true } }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize, totals: agg._sum };
  }

  async get(id: string) {
    const inv = await this.prisma.salesInvoice.findUnique({
      where: { id },
      include: {
        customer: true,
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
    const lineIds = inv.lines.map((l) => l.id);
    const movements = await this.prisma.stockMovement.findMany({
      where: { OR: [{ salesLineId: { in: lineIds } }, { reverses: { salesLineId: { in: lineIds } } }] },
      orderBy: { seq: 'asc' },
      include: { material: { select: { name: true } } },
    });
    const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
    const marginPct = inv.subtotal.gt(0) ? inv.margin.div(inv.subtotal).mul(100).toDecimalPlaces(2) : new D(0);
    return { ...inv, marginPct, createdByName: name(inv.createdById), cancelledByName: name(inv.cancelledById), movements };
  }
}
