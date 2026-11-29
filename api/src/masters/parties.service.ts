import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext } from '../common/types';
import { bool, body, listQuery, optStr, str } from '../common/validate';
import { conflict, notFound } from '../common/errors';
import { ZERO } from '../common/decimal';

function parse(input: unknown, withActive: boolean) {
  const o = body(input);
  return {
    name: str(o, 'name', 'الاسم', { max: 150 }),
    phone: optStr(o, 'phone', 'رقم الهاتف', { max: 50 }),
    address: optStr(o, 'address', 'العنوان', { max: 300 }),
    notes: optStr(o, 'notes', 'الملاحظات', { max: 2000 }),
    ...(withActive ? { active: bool(o, 'active', true) } : {}),
  };
}

/** الموردين والزبائن: نفس الحقول، كل واحد بجدوله */
@Injectable()
export class PartiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ───── الموردين ─────

  async listSuppliers(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where = {
      active: query.active === 'all' ? undefined : true,
      OR: f.q
        ? [{ name: { contains: f.q, mode: 'insensitive' as const } }, { phone: { contains: f.q } }]
        : undefined,
    };
    const items = await this.prisma.supplier.findMany({ where, orderBy: { name: 'asc' } });
    const agg = await this.prisma.purchaseInvoice.groupBy({
      by: ['supplierId'],
      where: { status: 'ACTIVE', supplierId: { in: items.map((s) => s.id) } },
      _sum: { subtotal: true },
      _count: true,
      _max: { occurredAt: true },
    });
    return {
      items: items.map((s) => {
        const a = agg.find((x) => x.supplierId === s.id);
        return { ...s, invoiceCount: a?._count ?? 0, totalPurchases: a?._sum.subtotal ?? ZERO, lastInvoiceAt: a?._max.occurredAt ?? null };
      }),
    };
  }

  async getSupplier(id: string) {
    const s = await this.prisma.supplier.findUnique({ where: { id } });
    if (!s) notFound('المورد');
    const where = { supplierId: id, status: 'ACTIVE' as const };
    const [agg, paid, byMaterial, invoices] = await Promise.all([
      this.prisma.purchaseInvoice.aggregate({ where, _sum: { subtotal: true, usdEquivalent: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { voided: false, purchaseInvoice: where }, _sum: { amount: true } }),
      this.prisma.purchaseLine.groupBy({ by: ['materialId'], where: { invoice: where }, _sum: { quantityKg: true, lineTotal: true } }),
      this.prisma.purchaseInvoice.findMany({
        where: { supplierId: id },
        orderBy: { occurredAt: 'desc' },
        take: 200,
        include: { lines: { select: { quantityKg: true, material: { select: { name: true } } } } },
      }),
    ]);
    const names = await this.prisma.material.findMany({ where: { id: { in: byMaterial.map((b) => b.materialId) } }, select: { id: true, name: true } });
    return {
      ...s,
      summary: {
        invoiceCount: agg._count,
        totalPurchases: agg._sum.subtotal ?? ZERO,
        totalUsd: agg._sum.usdEquivalent ?? ZERO,
        totalPaid: paid._sum.amount ?? ZERO,
      },
      materials: byMaterial.map((b) => ({
        materialId: b.materialId,
        name: names.find((n) => n.id === b.materialId)?.name,
        quantityKg: b._sum.quantityKg ?? ZERO,
        amount: b._sum.lineTotal ?? ZERO,
      })),
      invoices,
    };
  }

  async createSupplier(ctx: RequestContext, input: unknown) {
    const data = parse(input, false);
    if (await this.prisma.supplier.findUnique({ where: { name: data.name } })) conflict('في مورد بنفس الاسم');
    const s = await this.prisma.supplier.create({ data });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'Supplier', entityId: s.id, after: data, ip: ctx.ip });
    return s;
  }

  async updateSupplier(ctx: RequestContext, id: string, input: unknown) {
    const before = await this.prisma.supplier.findUnique({ where: { id } });
    if (!before) notFound('المورد');
    const data = parse(input, true);
    const dup = await this.prisma.supplier.findUnique({ where: { name: data.name } });
    if (dup && dup.id !== id) conflict('في مورد بنفس الاسم');
    const s = await this.prisma.supplier.update({ where: { id }, data });
    await this.audit.log(ctx.user.id, { action: 'update', entity: 'Supplier', entityId: id, before, after: data, ip: ctx.ip });
    return s;
  }

  // ───── الزبائن ─────

  async listCustomers(query: Record<string, unknown>) {
    const f = listQuery(query);
    const where = {
      active: query.active === 'all' ? undefined : true,
      OR: f.q
        ? [{ name: { contains: f.q, mode: 'insensitive' as const } }, { phone: { contains: f.q } }]
        : undefined,
    };
    const items = await this.prisma.customer.findMany({ where, orderBy: { name: 'asc' } });
    const ids = items.map((c) => c.id);
    const [sales, services] = await Promise.all([
      this.prisma.salesInvoice.groupBy({
        by: ['customerId'],
        where: { status: 'ACTIVE', customerId: { in: ids } },
        _sum: { subtotal: true },
        _count: true,
        _max: { occurredAt: true },
      }),
      this.prisma.processingOperation.groupBy({
        by: ['customerId'],
        where: { status: 'ACTIVE', source: 'CUSTOMER', customerId: { in: ids } },
        _sum: { serviceFee: true },
        _count: true,
      }),
    ]);
    return {
      items: items.map((c) => {
        const s = sales.find((x) => x.customerId === c.id);
        const v = services.find((x) => x.customerId === c.id);
        return {
          ...c,
          invoiceCount: s?._count ?? 0,
          totalSales: s?._sum.subtotal ?? ZERO,
          serviceCount: v?._count ?? 0,
          totalServices: v?._sum.serviceFee ?? ZERO,
          lastInvoiceAt: s?._max.occurredAt ?? null,
        };
      }),
    };
  }

  async getCustomer(id: string) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) notFound('الزبون');
    const where = { customerId: id, status: 'ACTIVE' as const };
    const [agg, received, byMaterial, invoices, operations, svc] = await Promise.all([
      this.prisma.salesInvoice.aggregate({ where, _sum: { subtotal: true, usdEquivalent: true }, _count: true }),
      this.prisma.payment.aggregate({
        where: { voided: false, OR: [{ salesInvoice: where }, { operation: where }] },
        _sum: { amount: true },
      }),
      this.prisma.salesLine.groupBy({ by: ['materialId'], where: { invoice: where }, _sum: { quantityKg: true, lineTotal: true } }),
      this.prisma.salesInvoice.findMany({
        where: { customerId: id },
        orderBy: { occurredAt: 'desc' },
        take: 200,
        include: { lines: { select: { quantityKg: true, material: { select: { name: true } } } } },
      }),
      this.prisma.processingOperation.findMany({
        where: { customerId: id, source: 'CUSTOMER' },
        orderBy: { occurredAt: 'desc' },
        take: 200,
        select: { id: true, refNo: true, type: true, occurredAt: true, inputQtyKg: true, serviceFee: true, status: true },
      }),
      this.prisma.processingOperation.aggregate({ where: { ...where, source: 'CUSTOMER' }, _sum: { serviceFee: true, inputQtyKg: true }, _count: true }),
    ]);
    const names = await this.prisma.material.findMany({ where: { id: { in: byMaterial.map((b) => b.materialId) } }, select: { id: true, name: true } });
    return {
      ...c,
      summary: {
        invoiceCount: agg._count,
        totalSales: agg._sum.subtotal ?? ZERO,
        totalUsd: agg._sum.usdEquivalent ?? ZERO,
        serviceCount: svc._count,
        totalServices: svc._sum.serviceFee ?? ZERO,
        serviceQtyKg: svc._sum.inputQtyKg ?? ZERO,
        totalReceived: received._sum.amount ?? ZERO,
      },
      materials: byMaterial.map((b) => ({
        materialId: b.materialId,
        name: names.find((n) => n.id === b.materialId)?.name,
        quantityKg: b._sum.quantityKg ?? ZERO,
        amount: b._sum.lineTotal ?? ZERO,
      })),
      invoices,
      operations,
    };
  }

  async createCustomer(ctx: RequestContext, input: unknown) {
    const data = parse(input, false);
    if (await this.prisma.customer.findUnique({ where: { name: data.name } })) conflict('في زبون بنفس الاسم');
    const c = await this.prisma.customer.create({ data });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'Customer', entityId: c.id, after: data, ip: ctx.ip });
    return c;
  }

  async updateCustomer(ctx: RequestContext, id: string, input: unknown) {
    const before = await this.prisma.customer.findUnique({ where: { id } });
    if (!before) notFound('الزبون');
    const data = parse(input, true);
    const dup = await this.prisma.customer.findUnique({ where: { name: data.name } });
    if (dup && dup.id !== id) conflict('في زبون بنفس الاسم');
    const c = await this.prisma.customer.update({ where: { id }, data });
    await this.audit.log(ctx.user.id, { action: 'update', entity: 'Customer', entityId: id, before, after: data, ip: ctx.ip });
    return c;
  }
}
