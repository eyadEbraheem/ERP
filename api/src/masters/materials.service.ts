import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext } from '../common/types';
import { bool, body, listQuery, oneOf, optNum, optStr, str, toKgOpt } from './materials.util';
import { conflict, notFound } from '../common/errors';
import { D, money, ZERO } from '../common/decimal';
import { MaterialType, Prisma } from '../generated/prisma/client';

const TYPES = ['RAW', 'PROCESSED', 'FINAL'] as const;
const UNITS = ['KG', 'TON'] as const;

export interface MaterialTotals {
  purchasedKg: string;
  soldKg: string;
  consumedKg: string;
  producedKg: string;
  openingKg: string;
  adjustedKg: string;
  lossKg: string;
}

@Injectable()
export class MaterialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** إجماليات الحركات لكل مادة. الحركات العكسية إلها نفس النوع وكمية معاكسة، فالمجموع صافي تلقائياً. */
  async totals(materialIds?: string[]): Promise<Map<string, MaterialTotals>> {
    const where = materialIds ? { materialId: { in: materialIds } } : undefined;
    const rows = await this.prisma.stockMovement.groupBy({ by: ['materialId', 'type'], where, _sum: { quantityKg: true } });
    // الفاقد بيتوزّع على المواد الداخلة حسب وزنها بكل عملية تصنيع داخلي فعّالة
    const loss = await this.prisma.$queryRaw<{ materialId: string; loss: Prisma.Decimal }[]>`
      SELECT i."materialId", SUM(i."quantityKg" * o."lossQtyKg" / NULLIF(o."inputQtyKg", 0)) AS loss
      FROM "OperationInput" i JOIN "ProcessingOperation" o ON o.id = i."operationId"
      WHERE o.status = 'ACTIVE' AND o.source = 'FACTORY' AND i."materialId" IS NOT NULL
      GROUP BY i."materialId"`;
    const map = new Map<string, MaterialTotals>();
    const get = (id: string) => {
      let t = map.get(id);
      if (!t) {
        t = { purchasedKg: '0', soldKg: '0', consumedKg: '0', producedKg: '0', openingKg: '0', adjustedKg: '0', lossKg: '0' };
        map.set(id, t);
      }
      return t;
    };
    for (const r of rows) {
      const v = r._sum.quantityKg ?? ZERO;
      const t = get(r.materialId);
      if (r.type === 'PURCHASE') t.purchasedKg = v.toString();
      if (r.type === 'SALE') t.soldKg = v.neg().toString();
      if (r.type === 'PROCESS_CONSUME') t.consumedKg = v.neg().toString();
      if (r.type === 'PROCESS_OUTPUT') t.producedKg = v.toString();
      if (r.type === 'OPENING') t.openingKg = v.toString();
      if (r.type === 'ADJUSTMENT') t.adjustedKg = v.toString();
    }
    for (const l of loss) get(l.materialId).lossKg = new D(l.loss ?? 0).toDecimalPlaces(3).toString();
    return map;
  }

  async list(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.MaterialWhereInput = {
      name: f.q ? { contains: f.q, mode: 'insensitive' } : undefined,
      type: TYPES.includes(query.type as MaterialType) ? (query.type as MaterialType) : undefined,
      active: query.active === 'all' ? undefined : query.active === 'false' ? false : true,
    };
    const items = await this.prisma.material.findMany({ where, orderBy: [{ type: 'asc' }, { name: 'asc' }] });
    const totals = await this.totals(items.map((m) => m.id));
    const empty = { purchasedKg: '0', soldKg: '0', consumedKg: '0', producedKg: '0', openingKg: '0', adjustedKg: '0', lossKg: '0' };
    let low = 0;
    let negative = 0;
    let stockValue = ZERO;
    const rows = items.map((m) => {
      const value = m.currentQtyKg.gt(0) ? money(m.currentQtyKg.mul(m.avgCostPerKg)) : ZERO;
      stockValue = stockValue.add(value);
      const isLow = m.minStockKg.gt(0) && m.currentQtyKg.lte(m.minStockKg);
      if (isLow) low++;
      if (m.currentQtyKg.lt(0)) negative++;
      return { ...m, stockValue: value, isLow, isNegative: m.currentQtyKg.lt(0), totals: totals.get(m.id) ?? empty };
    });
    return { items: rows, summary: { count: items.length, low, negative, stockValue } };
  }

  async get(id: string) {
    const m = await this.prisma.material.findUnique({ where: { id } });
    if (!m) notFound('المادة');
    const totals = (await this.totals([id])).get(id);
    return {
      ...m,
      stockValue: m.currentQtyKg.gt(0) ? money(m.currentQtyKg.mul(m.avgCostPerKg)) : ZERO,
      isLow: m.minStockKg.gt(0) && m.currentQtyKg.lte(m.minStockKg),
      totals,
    };
  }

  async create(ctx: RequestContext, input: unknown) {
    const o = body(input);
    const data = {
      name: str(o, 'name', 'اسم المادة', { max: 100 }),
      type: oneOf(o, 'type', 'نوع المادة', TYPES),
      displayUnit: oneOf(o, 'displayUnit', 'وحدة القياس', UNITS),
      minStockKg: toKgOpt(optNum(o, 'minStock', 'الحد الأدنى', { min: 0, maxDecimals: 3 }), o) ?? ZERO,
      notes: optStr(o, 'notes', 'الملاحظات', { max: 1000 }),
    };
    if (await this.prisma.material.findUnique({ where: { name: data.name } })) conflict('في مادة بنفس الاسم');
    const m = await this.prisma.material.create({ data });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'Material', entityId: m.id, after: data, ip: ctx.ip });
    return m;
  }

  async update(ctx: RequestContext, id: string, input: unknown) {
    const before = await this.prisma.material.findUnique({ where: { id } });
    if (!before) notFound('المادة');
    const o = body(input);
    const data = {
      name: str(o, 'name', 'اسم المادة', { max: 100 }),
      type: oneOf(o, 'type', 'نوع المادة', TYPES),
      displayUnit: oneOf(o, 'displayUnit', 'وحدة القياس', UNITS),
      minStockKg: toKgOpt(optNum(o, 'minStock', 'الحد الأدنى', { min: 0, maxDecimals: 3 }), o) ?? ZERO,
      notes: optStr(o, 'notes', 'الملاحظات', { max: 1000 }),
      active: bool(o, 'active', true),
    };
    const dup = await this.prisma.material.findUnique({ where: { name: data.name } });
    if (dup && dup.id !== id) conflict('في مادة بنفس الاسم');
    const m = await this.prisma.material.update({ where: { id }, data });
    await this.audit.log(ctx.user.id, { action: 'update', entity: 'Material', entityId: id, before, after: data, ip: ctx.ip });
    return m;
  }

  async movements(id: string, query: Record<string, unknown>) {
    const f = listQuery(query);
    const where: Prisma.StockMovementWhereInput = {
      materialId: id,
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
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
}

export const movementInclude = {
  material: { select: { id: true, name: true } },
  purchaseLine: { select: { invoice: { select: { id: true, refNo: true, supplier: { select: { name: true } } } } } },
  salesLine: { select: { invoice: { select: { id: true, refNo: true, customer: { select: { name: true } } } } } },
  operationInput: { select: { operation: { select: { id: true, refNo: true, type: true } } } },
  outputOperation: { select: { id: true, refNo: true, type: true } },
  openingLine: { select: { opening: { select: { id: true, refNo: true } } } },
  stockCountLine: { select: { count: { select: { id: true, refNo: true } } } },
  reverses: {
    select: {
      purchaseLine: { select: { invoice: { select: { id: true, refNo: true } } } },
      salesLine: { select: { invoice: { select: { id: true, refNo: true } } } },
      operationInput: { select: { operation: { select: { id: true, refNo: true, type: true } } } },
      outputOperation: { select: { id: true, refNo: true, type: true } },
      openingLine: { select: { opening: { select: { id: true, refNo: true } } } },
      stockCountLine: { select: { count: { select: { id: true, refNo: true } } } },
    },
  },
} satisfies Prisma.StockMovementInclude;

type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>;

/** المصدر الأصلي للحركة كرابط للواجهة: نوعه ورقمه المرجعي */
export function describeMovement(m: MovementRow) {
  const src = m.reverses ?? m;
  let source: { kind: string; id: string; refNo: string; party?: string } | null = null;
  if (src.purchaseLine) source = { kind: 'purchase', ...src.purchaseLine.invoice };
  else if (src.salesLine) source = { kind: 'sale', ...src.salesLine.invoice };
  else if (src.operationInput) source = { kind: 'operation', ...src.operationInput.operation };
  else if (src.outputOperation) source = { kind: 'operation', ...src.outputOperation };
  else if (src.openingLine) source = { kind: 'opening', ...src.openingLine.opening };
  else if (src.stockCountLine) source = { kind: 'count', ...src.stockCountLine.count };
  const party =
    m.purchaseLine?.invoice.supplier.name ?? m.salesLine?.invoice.customer.name ?? undefined;
  return {
    id: m.id,
    seq: m.seq,
    occurredAt: m.occurredAt,
    createdAt: m.createdAt,
    material: m.material,
    type: m.type,
    isReversal: !!m.reversesId,
    quantityKg: m.quantityKg,
    unitCostPerKg: m.unitCostPerKg,
    totalCost: m.totalCost,
    qtyAfterKg: m.qtyAfterKg,
    avgCostAfter: m.avgCostAfter,
    source: source ? { ...source, party } : null,
  };
}
