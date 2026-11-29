import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from '../inventory/ledger.service';
import { CashService } from '../cash/cash.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { D, Dec, money, qty, sum, toKg, ZERO } from '../common/decimal';
import { arr, body, date, int, listQuery, num, oneOf, optNum, optStr, str, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { nextRef, RefPrefix } from '../common/reference';
import { findIdempotent, saveIdempotent } from '../common/idempotency';
import { MachineType, Prisma, ProcessType, Unit } from '../generated/prisma/client';
import type { SaveResult } from '../purchases/purchases.service';
import { PaymentsService } from '../cash/payments.service';
import { ServicePricesService } from '../settings/service-prices.service';
import { hasPermission } from '../auth/auth.guard';
import { forbidden } from '../common/errors';

/**
 * عمليات الغربلة والجرش والخلط (المرحلة 2: مواد المعمل).
 *
 * تكلفة الإنتاج (D8) = تكلفة المواد الداخلة (بالمتوسط وقتها) + الأجور + المازوت + التكاليف التانية
 * تكلفة كيلو الناتج = تكلفة الإنتاج ÷ الكمية الناتجة الفعلية
 * الحساب الفعلي بيصير بـ LedgerService.recost، فأي تعديل قبل العملية بيصحّح تكلفتها تلقائياً.
 *
 * خدمة زبون (D9، المرحلة 3): مواد الزبون ما بتلمس المخزون أبداً.
 * فاتورة الزبون = Σ (طن كل مادة × سعر الطن تبعها) + مبالغ إضافية بيقرّرها المدير
 * ربح الخدمة = فاتورة الزبون − الأجور − المازوت − التكاليف التانية
 */

const TYPES = ['SCREENING', 'GRINDING', 'MIXING'] as const;
const UNITS = ['KG', 'TON'] as const;

export const MACHINE_FOR: Record<ProcessType, MachineType> = {
  SCREENING: 'SCREENER',
  GRINDING: 'GRINDER',
  MIXING: 'MIXER',
};

const PREFIX: Record<ProcessType, RefPrefix> = { SCREENING: 'SCR', GRINDING: 'GRD', MIXING: 'MIX' };

export const TYPE_LABEL: Record<ProcessType, string> = { SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' };

export interface ProcessInput {
  type: ProcessType;
  source: 'FACTORY' | 'CUSTOMER';
  customerId: string | null;
  machineId: string;
  occurredAt: Date;
  durationMinutes: number;
  inputs: { materialId: string; quantity: Dec; unit: Unit; pricePerTon: Dec | null }[];
  outputMaterialId: string | null;
  outputQuantity: Dec | null;
  outputUnit: Unit;
  wages: Dec | null;
  dieselLiters: Dec | null;
  dieselPrice: Dec | null;
  otherCosts: { description: string; amount: Dec }[];
  extraCharges: { description: string; amount: Dec }[];
  paidAmount: Dec | null;
  notes: string | null;
  idempotencyKey: string | null;
}

export function parseProcess(input: unknown): ProcessInput {
  const o = body(input);
  const type = oneOf(o, 'type', 'نوع العملية', TYPES);
  const source = o.source === undefined || o.source === null || o.source === '' ? 'FACTORY' : oneOf(o, 'source', 'مصدر المادة', ['FACTORY', 'CUSTOMER'] as const);
  const isCustomer = source === 'CUSTOMER';
  const inputs = arr(o, 'inputs', 'مادة داخلة', { min: 1, max: 30 }).map((l) => ({
    materialId: uuid(l, 'materialId', 'المادة الداخلة'),
    quantity: num(l, 'quantity', 'الكمية الداخلة', { positive: true, maxDecimals: 3 }),
    unit: oneOf(l, 'unit', 'وحدة القياس', UNITS),
    pricePerTon: isCustomer ? optNum(l, 'pricePerTon', 'سعر الطن', { min: 0, maxDecimals: 2 }) : null,
  }));
  if (type !== 'MIXING' && inputs.length !== 1) invalid(`عملية ال${TYPE_LABEL[type]} إلها مادة داخلة وحدة`, 'inputs');
  if (type === 'MIXING' && inputs.length < 2) invalid('الخلطة لازم يكون فيها مادتين على الأقل', 'inputs');
  const ids = inputs.map((i) => i.materialId);
  if (new Set(ids).size !== ids.length) invalid('في مادة مكررة بالمواد الداخلة', 'inputs');

  const dieselLiters = optNum(o, 'dieselLiters', 'لترات المازوت', { min: 0, maxDecimals: 3 });
  const dieselPrice = optNum(o, 'dieselPrice', 'سعر ليتر المازوت', { min: 0, maxDecimals: 2 });
  if ((dieselLiters === null) !== (dieselPrice === null)) invalid('للمازوت أدخل عدد اللترات وسعر الليتر مع بعض، أو اتركهم فاضيين', 'dieselLiters');

  const lines = (key: string, label: string) =>
    Array.isArray(o[key])
      ? arr(o, key, label, { max: 20 })
          .filter((c) => !((c.description ?? '') === '' && (c.amount === '' || c.amount === null || c.amount === undefined)))
          .map((c) => ({
            description: str(c, 'description', `وصف ${label}`, { max: 200 }),
            amount: num(c, 'amount', `مبلغ ${label}`, { min: 0, maxDecimals: 2 }),
          }))
      : [];
  const otherCosts = lines('otherCosts', 'التكلفة');
  const extraCharges = isCustomer ? lines('extraCharges', 'المبلغ الإضافي') : [];

  return {
    type,
    source,
    customerId: isCustomer ? uuid(o, 'customerId', 'الزبون') : null,
    machineId: uuid(o, 'machineId', 'الآلة'),
    occurredAt: date(o, 'occurredAt', 'تاريخ العملية'),
    durationMinutes: int(o, 'durationMinutes', 'مدة التشغيل', { min: 0, max: 24 * 60 * 7 }),
    inputs,
    outputMaterialId: isCustomer ? null : uuid(o, 'outputMaterialId', 'المادة الناتجة'),
    // للزبون الناتج اختياري: فاضي = نفس الداخل
    outputQuantity: isCustomer
      ? optNum(o, 'outputQuantity', 'الكمية الناتجة', { positive: true, maxDecimals: 3 })
      : num(o, 'outputQuantity', 'الكمية الناتجة', { positive: true, maxDecimals: 3 }),
    outputUnit: isCustomer && !o.outputUnit ? 'KG' : oneOf(o, 'outputUnit', 'وحدة الناتج', UNITS),
    wages: optNum(o, 'wages', 'أجور العمال', { min: 0, maxDecimals: 2 }),
    dieselLiters,
    dieselPrice,
    otherCosts,
    extraCharges,
    paidAmount: optNum(o, 'paidAmount', 'المبلغ المدفوع', { min: 0, maxDecimals: 2 }),
    notes: optStr(o, 'notes', 'الملاحظات', { max: 2000 }),
    idempotencyKey: optStr(o, 'idempotencyKey', 'مفتاح الحفظ', { max: 100 }),
  };
}

function fmtKg(v: Dec): string {
  return `${v.toFixed(3).replace(/\.?0+$/, '')} كغ`;
}

@Injectable()
export class ProcessingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
    private readonly prices: ServicePricesService,
  ) {}

  create(ctx: RequestContext, input: ProcessInput): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'ProcessingOperation');
        if (existing) return this.result(tx, existing);
        const op = await this.insert(tx, ctx, input, null);
        const negativeStock = await this.ledger.recost(tx, input.occurredAt);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'ProcessingOperation', op.id);
        await this.audit.log(ctx.user.id, { action: 'create', entity: 'ProcessingOperation', entityId: op.id, after: input, ip: ctx.ip }, tx);
        return { id: op.id, refNo: op.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  cancel(ctx: RequestContext, id: string, reason: string | null): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const op = await this.void(tx, ctx, id, 'CANCELLED', reason);
        const negativeStock = await this.ledger.recost(tx, op.occurredAt);
        await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'ProcessingOperation', entityId: id, reason, ip: ctx.ip }, tx);
        return { id, refNo: op.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  replace(ctx: RequestContext, id: string, input: ProcessInput, reason: string | null): Promise<SaveResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledger.lock(tx);
        const existing = await findIdempotent(tx, input.idempotencyKey, 'ProcessingOperation');
        if (existing) return this.result(tx, existing);
        const old = await this.void(tx, ctx, id, 'REPLACED', reason);
        if (old.type !== input.type) invalid('ما فيك تغيّر نوع العملية بالتعديل. ألغِ العملية واعمل وحدة جديدة.', 'type');
        // نرجّع المواد المستهلكة للمخزون قبل فحص الكميات للعملية الجديدة
        await this.ledger.recost(tx, old.occurredAt);
        const op = await this.insert(tx, ctx, input, id);
        const from = old.occurredAt < input.occurredAt ? old.occurredAt : input.occurredAt;
        const negativeStock = await this.ledger.recost(tx, from);
        await saveIdempotent(tx, input.idempotencyKey, ctx.user.id, 'ProcessingOperation', op.id);
        await this.audit.log(
          ctx.user.id,
          { action: 'replace', entity: 'ProcessingOperation', entityId: op.id, before: { id, refNo: old.refNo }, after: input, reason, ip: ctx.ip },
          tx,
        );
        return { id: op.id, refNo: op.refNo, negativeStock };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  private async result(tx: Tx, id: string): Promise<SaveResult> {
    const op = await tx.processingOperation.findUniqueOrThrow({ where: { id }, select: { refNo: true } });
    return { id, refNo: op.refNo, negativeStock: [] };
  }

  private async insert(tx: Tx, ctx: RequestContext, input: ProcessInput, replacesId: string | null) {
    const machine = await tx.machine.findUnique({ where: { id: input.machineId } });
    if (!machine) invalid('الآلة غير موجودة', 'machineId');
    if (!machine.active) invalid('الآلة موقوفة', 'machineId');
    if (machine.type !== MACHINE_FOR[input.type]) invalid(`الآلة «${machine.name}» ما بتعمل ${TYPE_LABEL[input.type]}`, 'machineId');

    const inputs = input.inputs.map((i) => ({ ...i, quantityKg: toKg(i.quantity, i.unit) }));
    const inputQtyKg = qty(sum(inputs.map((i) => i.quantityKg)));
    const outputQtyKg = input.outputQuantity ? toKg(input.outputQuantity, input.outputUnit) : inputQtyKg;
    // A3: الناتج ما بيكون أكبر من الداخل
    if (outputQtyKg.gt(inputQtyKg)) invalid(`الكمية الناتجة (${fmtKg(outputQtyKg)}) أكبر من الداخلة (${fmtKg(inputQtyKg)})`, 'outputQuantity');

    const materials = await tx.material.findMany({
      where: { id: { in: [...inputs.map((i) => i.materialId), ...(input.outputMaterialId ? [input.outputMaterialId] : [])] } },
    });
    const byId = new Map(materials.map((m) => [m.id, m]));
    for (const i of inputs) if (!byId.has(i.materialId)) invalid('في مادة داخلة غير موجودة', 'inputs');

    // ───── مواد المعمل: فحص المخزون والمادة الناتجة ─────
    if (input.source === 'FACTORY') {
      if (input.inputs.some((i) => i.materialId === input.outputMaterialId))
        invalid('المادة الناتجة لازم تكون غير المادة الداخلة (مثلاً شعير ← شعير مجروش)', 'outputMaterialId');
      const out = byId.get(input.outputMaterialId!);
      if (!out) invalid('المادة الناتجة غير موجودة', 'outputMaterialId');
      if (!out.active) invalid(`المادة «${out.name}» موقوفة`, 'outputMaterialId');
      for (const i of inputs) {
        const m = byId.get(i.materialId)!;
        if (!m.active) invalid(`المادة «${m.name}» موقوفة`, 'inputs');
        // ما منسمح نستهلك أكتر من الموجود
        if (i.quantityKg.gt(m.currentQtyKg)) {
          const available = m.currentQtyKg.gt(0) ? m.currentQtyKg : ZERO;
          invalid(`الكمية غير كافية من «${m.name}»: المطلوب ${fmtKg(i.quantityKg)} والمتوفر ${fmtKg(qty(available))}`, 'inputs');
        }
      }
    }

    // ───── خدمة زبون: الأجرة لكل مادة بسعر الطن تبعها ─────
    let customerName = '';
    const fees: { pricePerTon: Dec | null; serviceFee: Dec | null }[] = inputs.map(() => ({ pricePerTon: null, serviceFee: null }));
    let priceOverridden = false;
    if (input.source === 'CUSTOMER') {
      const customer = await tx.customer.findUnique({ where: { id: input.customerId! } });
      if (!customer) invalid('الزبون غير موجود', 'customerId');
      if (!customer.active) invalid('الزبون موقوف', 'customerId');
      customerName = customer.name;
      for (let n = 0; n < inputs.length; n++) {
        const i = inputs[n];
        const name = byId.get(i.materialId)!.name;
        const listed = await this.prices.priceAt(tx, i.materialId, input.type, input.occurredAt);
        const price = i.pricePerTon ?? listed;
        if (price === null) invalid(`حدد سعر طن ال${TYPE_LABEL[input.type]} لمادة «${name}» (ما في سعر بالإعدادات)`, 'inputs');
        const overridden = i.pricePerTon !== null && (listed === null || !i.pricePerTon.eq(listed));
        if (overridden && listed !== null && !hasPermission(ctx.user, 'processing.override_price'))
          forbidden(`ما عندك صلاحية تغيّر سعر الخدمة لمادة «${name}» (السعر بالإعدادات ${listed.toString()})`);
        priceOverridden ||= overridden;
        fees[n] = { pricePerTon: price, serviceFee: money(i.quantityKg.div(1000).mul(price)) };
      }
    }
    const serviceFee = input.source === 'CUSTOMER' ? sum(fees.map((f) => f.serviceFee!)) : null;
    const extraCharges = sum(input.extraCharges.map((c) => c.amount));
    const billTotal = serviceFee !== null ? serviceFee.add(extraCharges) : null;

    const dieselAmount = input.dieselLiters !== null && input.dieselPrice !== null ? money(input.dieselLiters.mul(input.dieselPrice)) : null;
    const operatingTotal = sum([dieselAmount ?? ZERO, ...input.otherCosts.map((c) => c.amount)]);
    const wagesTotal = input.wages ?? ZERO;
    const serviceProfit = billTotal !== null ? billTotal.sub(wagesTotal).sub(operatingTotal) : null;

    const refNo = await nextRef(tx, PREFIX[input.type], input.occurredAt);
    const op = await tx.processingOperation.create({
      data: {
        refNo,
        type: input.type,
        machineId: input.machineId,
        occurredAt: input.occurredAt,
        source: input.source,
        customerId: input.customerId,
        durationMinutes: input.durationMinutes,
        inputQtyKg,
        outputQtyKg,
        lossQtyKg: qty(inputQtyKg.sub(outputQtyKg)),
        outputMaterialId: input.outputMaterialId,
        wagesTotal,
        operatingTotal,
        pricePerTon: fees.length === 1 ? fees[0].pricePerTon : null,
        priceOverridden,
        serviceFee,
        extraCharges,
        billTotal,
        serviceProfit,
        notes: input.notes,
        replacesId,
        createdById: ctx.user.id,
        inputs: {
          create: inputs.map((i, n) => ({
            lineNo: n + 1,
            materialId: i.materialId,
            customerMaterialName: input.source === 'CUSTOMER' ? byId.get(i.materialId)!.name : null,
            quantityKg: i.quantityKg,
            displayUnit: i.unit,
            pricePerTon: fees[n].pricePerTon,
            serviceFee: fees[n].serviceFee,
          })),
        },
        charges: { create: input.extraCharges.map((c, n) => ({ lineNo: n + 1, description: c.description, amount: c.amount })) },
      },
      include: { inputs: { orderBy: { lineNo: 'asc' } } },
    });

    // الاستهلاك أول، وبعدين الناتج (ترتيب seq مهم لحساب التكلفة). مواد الزبون ما إلها حركات.
    if (input.source === 'FACTORY') {
      for (const line of op.inputs) {
      await this.ledger.add(tx, {
        materialId: line.materialId!,
        type: 'PROCESS_CONSUME',
        quantityKg: line.quantityKg.neg(),
        occurredAt: input.occurredAt,
        sourceKey: `OI:${line.id}`,
        operationInputId: line.id,
        createdById: ctx.user.id,
      });
    }
    await this.ledger.add(tx, {
      materialId: input.outputMaterialId!,
      type: 'PROCESS_OUTPUT',
      quantityKg: outputQtyKg,
      occurredAt: input.occurredAt,
      sourceKey: `OO:${op.id}`,
      outputOperationId: op.id,
      createdById: ctx.user.id,
    });
    }

    const label = `${TYPE_LABEL[input.type]} ${refNo}${customerName ? ` — ${customerName}` : ''}`;
    if (input.wages !== null) {
      const w = await tx.wageEntry.create({ data: { amount: input.wages, occurredAt: input.occurredAt, operationId: op.id } });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: input.wages,
        category: 'WAGES',
        occurredAt: input.occurredAt,
        sourceKey: `WAGE:${w.id}`,
        wageEntryId: w.id,
        description: `أجور عمال — ${label}`,
        createdById: ctx.user.id,
      });
    }
    if (dieselAmount !== null) {
      const c = await tx.operatingCost.create({
        data: {
          operationId: op.id,
          kind: 'DIESEL',
          quantity: input.dieselLiters,
          unitPrice: input.dieselPrice,
          amount: dieselAmount,
          occurredAt: input.occurredAt,
        },
      });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: dieselAmount,
        category: 'DIESEL',
        occurredAt: input.occurredAt,
        sourceKey: `OPC:${c.id}`,
        operatingCostId: c.id,
        description: `مازوت ${input.dieselLiters!.toString()} ليتر — ${label}`,
        createdById: ctx.user.id,
      });
    }
    if (billTotal !== null) {
      const paid = await this.payments.resolvePaid(tx, billTotal, input.paidAmount);
      await this.payments.record(tx, 'service', { id: op.id, refNo, party: customerName }, paid, input.occurredAt, ctx.user.id);
    }
    for (const oc of input.otherCosts) {
      const c = await tx.operatingCost.create({
        data: { operationId: op.id, kind: 'OTHER', description: oc.description, amount: oc.amount, occurredAt: input.occurredAt },
      });
      await this.cash.add(tx, {
        direction: 'OUT',
        amount: oc.amount,
        category: 'OTHER_OPERATING',
        occurredAt: input.occurredAt,
        sourceKey: `OPC:${c.id}`,
        operatingCostId: c.id,
        description: `${oc.description} — ${label}`,
        createdById: ctx.user.id,
      });
    }
    return op;
  }

  private async void(tx: Tx, ctx: RequestContext, id: string, status: 'CANCELLED' | 'REPLACED', reason: string | null) {
    const op = await tx.processingOperation.findUnique({ where: { id }, include: { inputs: true, wageRows: true, operatingCosts: true, payments: true } });
    if (!op) notFound('العملية');
    if (op.status !== 'ACTIVE') conflict('العملية ملغاة أو معدّلة من قبل');
    await tx.processingOperation.update({
      where: { id },
      data: { status, cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason },
    });
    await this.ledger.reverse(tx, { OR: [{ operationInputId: { in: op.inputs.map((i) => i.id) } }, { outputOperationId: id }] }, ctx.user.id);
    await tx.wageEntry.updateMany({ where: { operationId: id }, data: { voided: true } });
    await tx.operatingCost.updateMany({ where: { operationId: id }, data: { voided: true } });
    await tx.payment.updateMany({ where: { operationId: id }, data: { voided: true } });
    await this.cash.reverse(
      tx,
      {
        OR: [
          { wageEntryId: { in: op.wageRows.map((w) => w.id) } },
          { operatingCostId: { in: op.operatingCosts.map((c) => c.id) } },
          { paymentId: { in: op.payments.map((p) => p.id) } },
        ],
      },
      ctx.user.id,
    );
    return op;
  }

  async list(query: Record<string, unknown>) {
    const f = listQuery(query);
    const types = String(query.types ?? '')
      .split(',')
      .filter((t): t is ProcessType => (TYPES as readonly string[]).includes(t));
    const where: Prisma.ProcessingOperationWhereInput = {
      type: types.length ? { in: types } : undefined,
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      status: f.status === 'ALL' ? undefined : ((f.status as 'ACTIVE' | 'CANCELLED' | 'REPLACED') ?? 'ACTIVE'),
      source: query.source === 'FACTORY' || query.source === 'CUSTOMER' ? query.source : undefined,
      machineId: typeof query.machineId === 'string' && query.machineId ? query.machineId : undefined,
      customerId: typeof query.customerId === 'string' && query.customerId ? query.customerId : undefined,
      OR:
        typeof query.materialId === 'string' && query.materialId
          ? [{ outputMaterialId: query.materialId }, { inputs: { some: { materialId: query.materialId } } }]
          : f.q
            ? [{ refNo: { contains: f.q, mode: 'insensitive' } }, { notes: { contains: f.q, mode: 'insensitive' } }]
            : undefined,
    };
    const [items, total, agg] = await Promise.all([
      this.prisma.processingOperation.findMany({
        where,
        orderBy: { occurredAt: query.dir === 'asc' ? 'asc' : 'desc' },
        skip: f.skip,
        take: f.pageSize,
        include: {
          machine: { select: { name: true } },
          outputMaterial: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true } },
          inputs: { orderBy: { lineNo: 'asc' }, select: { quantityKg: true, customerMaterialName: true, material: { select: { name: true } } } },
        },
      }),
      this.prisma.processingOperation.count({ where }),
      this.prisma.processingOperation.aggregate({
        where,
        _sum: { inputQtyKg: true, outputQtyKg: true, lossQtyKg: true, productionCost: true, wagesTotal: true, operatingTotal: true, durationMinutes: true, serviceFee: true, extraCharges: true, billTotal: true, paidTotal: true, serviceProfit: true },
      }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize, totals: agg._sum };
  }

  async get(id: string) {
    const op = await this.prisma.processingOperation.findUnique({
      where: { id },
      include: {
        machine: true,
        customer: { select: { id: true, name: true } },
        outputMaterial: { select: { id: true, name: true, displayUnit: true } },
        inputs: { orderBy: { lineNo: 'asc' }, include: { material: { select: { id: true, name: true, displayUnit: true } } } },
        operatingCosts: { orderBy: { kind: 'asc' } },
        charges: { orderBy: { lineNo: 'asc' } },
        payments: { orderBy: { paidAt: 'asc' } },
        wageRows: true,
        replaces: { select: { id: true, refNo: true } },
        replacedBy: { select: { id: true, refNo: true } },
      },
    });
    if (!op) notFound('العملية');
    const users = await this.prisma.user.findMany({
      where: { id: { in: [op.createdById, op.cancelledById].filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    });
    const movements = await this.prisma.stockMovement.findMany({
      where: {
        OR: [
          { operationInputId: { in: op.inputs.map((i) => i.id) } },
          { outputOperationId: id },
          { reverses: { OR: [{ operationInputId: { in: op.inputs.map((i) => i.id) } }, { outputOperationId: id }] } },
        ],
      },
      orderBy: { seq: 'asc' },
      include: { material: { select: { name: true } } },
    });
    const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
    const lossPct = op.inputQtyKg.gt(0) ? op.lossQtyKg.div(op.inputQtyKg).mul(100).toDecimalPlaces(2) : new D(0);
    return { ...op, lossPct, createdByName: name(op.createdById), cancelledByName: name(op.cancelledById), movements };
  }

  machines() {
    return this.prisma.machine.findMany({ orderBy: { name: 'asc' } });
  }
}
