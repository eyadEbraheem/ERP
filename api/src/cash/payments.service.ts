import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from './cash.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { Dec, money, ZERO } from '../common/decimal';
import { body, date, num, oneOf, optStr, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { CashCategory, PaymentDirection } from '../generated/prisma/client';

export type DocKind = 'purchase' | 'sale' | 'service';

const META: Record<DocKind, { direction: PaymentDirection; category: CashCategory; label: string }> = {
  purchase: { direction: 'OUT', category: 'PURCHASE_PAYMENT', label: 'دفع فاتورة شراء' },
  sale: { direction: 'IN', category: 'SALE_RECEIPT', label: 'قبض فاتورة مبيع' },
  service: { direction: 'IN', category: 'SERVICE_RECEIPT', label: 'قبض خدمة' },
};

export async function allowCredit(tx: Tx | PrismaService): Promise<boolean> {
  const s = await tx.setting.findUnique({ where: { key: 'allowCredit' } });
  return s?.value === true;
}

interface DocInfo {
  id: string;
  refNo: string;
  status: string;
  total: Dec;
  paidTotal: Dec;
  party: string;
}

/**
 * الدفعات (D5): افتراضياً كل فاتورة بتندفع كاملة وقتها.
 * إذا خيار الدفع الآجل شغّال: المدفوع بيندخل بالفاتورة، والباقي رصيد، وبتنضاف دفعات لاحقة.
 * الصندوق بيتأثّر بالمبلغ المدفوع فعلياً بس.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
  ) {}

  /** المبلغ المدفوع وقت إنشاء الفاتورة. بدون الآجل = الإجمالي دايماً */
  async resolvePaid(tx: Tx, total: Dec, requested: Dec | null): Promise<Dec> {
    if (!(await allowCredit(tx))) return total;
    const paid = requested ?? total;
    if (paid.lt(0)) invalid('المبلغ المدفوع ما بيصير سالب', 'paidAmount');
    if (paid.gt(total)) invalid('المبلغ المدفوع أكبر من قيمة الفاتورة', 'paidAmount');
    return money(paid);
  }

  /** تسجيل دفعة (عند الإنشاء أو لاحقاً) مع حركة الصندوق وتحديث المدفوع */
  async record(
    tx: Tx,
    kind: DocKind,
    doc: { id: string; refNo: string; party: string },
    amount: Dec,
    paidAt: Date,
    userId: string,
    notes: string | null = null,
  ): Promise<string | null> {
    if (amount.lte(0)) return null;
    const m = META[kind];
    const pay = await tx.payment.create({
      data: {
        direction: m.direction,
        amount,
        paidAt,
        notes,
        createdById: userId,
        purchaseInvoiceId: kind === 'purchase' ? doc.id : undefined,
        salesInvoiceId: kind === 'sale' ? doc.id : undefined,
        operationId: kind === 'service' ? doc.id : undefined,
      },
    });
    await this.cash.add(tx, {
      direction: m.direction,
      amount,
      category: m.category,
      occurredAt: paidAt,
      sourceKey: `PAY:${pay.id}`,
      paymentId: pay.id,
      description: `${m.label} ${doc.refNo} — ${doc.party}`,
      createdById: userId,
    });
    await this.updatePaidTotal(tx, kind, doc.id);
    return pay.id;
  }

  async updatePaidTotal(tx: Tx, kind: DocKind, id: string): Promise<void> {
    const key = kind === 'purchase' ? 'purchaseInvoiceId' : kind === 'sale' ? 'salesInvoiceId' : 'operationId';
    const agg = await tx.payment.aggregate({ where: { [key]: id, voided: false }, _sum: { amount: true } });
    const paidTotal = agg._sum.amount ?? ZERO;
    if (kind === 'purchase') await tx.purchaseInvoice.update({ where: { id }, data: { paidTotal } });
    else if (kind === 'sale') await tx.salesInvoice.update({ where: { id }, data: { paidTotal } });
    else await tx.processingOperation.update({ where: { id }, data: { paidTotal } });
  }

  private async doc(tx: Tx, kind: DocKind, id: string): Promise<DocInfo> {
    if (kind === 'purchase') {
      const d = await tx.purchaseInvoice.findUnique({ where: { id }, include: { supplier: true } });
      if (!d) notFound('الفاتورة');
      return { id, refNo: d.refNo, status: d.status, total: d.subtotal, paidTotal: d.paidTotal, party: d.supplier.name };
    }
    if (kind === 'sale') {
      const d = await tx.salesInvoice.findUnique({ where: { id }, include: { customer: true } });
      if (!d) notFound('الفاتورة');
      return { id, refNo: d.refNo, status: d.status, total: d.subtotal, paidTotal: d.paidTotal, party: d.customer.name };
    }
    const d = await tx.processingOperation.findUnique({ where: { id }, include: { customer: true } });
    if (!d || d.source !== 'CUSTOMER') notFound('الخدمة');
    return { id, refNo: d.refNo, status: d.status, total: d.billTotal ?? ZERO, paidTotal: d.paidTotal, party: d.customer?.name ?? '' };
  }

  /** دفعة لاحقة على فاتورة عليها رصيد */
  add(ctx: RequestContext, input: unknown) {
    const o = body(input);
    const kind = oneOf(o, 'kind', 'نوع الفاتورة', ['purchase', 'sale', 'service'] as const);
    const id = uuid(o, 'id', 'الفاتورة');
    const amount = num(o, 'amount', 'المبلغ', { positive: true, maxDecimals: 2 });
    const paidAt = date(o, 'paidAt', 'تاريخ الدفعة');
    const notes = optStr(o, 'notes', 'الملاحظات', { max: 500 });
    return this.prisma.$transaction(async (tx) => {
      const d = await this.doc(tx, kind, id);
      if (d.status !== 'ACTIVE') conflict('الفاتورة ملغاة أو معدّلة');
      const remaining = d.total.sub(d.paidTotal);
      if (remaining.lte(0)) conflict('الفاتورة مدفوعة كاملة');
      if (amount.gt(remaining)) invalid(`المبلغ أكبر من المتبقي (${remaining.toString()} ل.س)`, 'amount');
      const payId = await this.record(tx, kind, d, amount, paidAt, ctx.user.id, notes);
      await this.audit.log(ctx.user.id, { action: 'create', entity: 'Payment', entityId: payId, after: { kind, id, amount, paidAt }, ip: ctx.ip }, tx);
      return { id: payId };
    });
  }

  /** إلغاء دفعة لاحقة: حركة صندوق عكسية، والمبلغ بيرجع رصيد */
  cancel(ctx: RequestContext, paymentId: string, reason: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!p) notFound('الدفعة');
      if (p.voided) conflict('الدفعة ملغاة من قبل');
      const kind: DocKind = p.purchaseInvoiceId ? 'purchase' : p.salesInvoiceId ? 'sale' : 'service';
      const docId = (p.purchaseInvoiceId ?? p.salesInvoiceId ?? p.operationId)!;
      const d = await this.doc(tx, kind, docId);
      if (d.status !== 'ACTIVE') conflict('الفاتورة ملغاة أو معدّلة');
      if (!(await allowCredit(tx))) invalid('إلغاء دفعة بيحتاج تشغيل خيار الدفع الآجل، لأن الفاتورة رح يصير عليها رصيد');
      await tx.payment.update({ where: { id: paymentId }, data: { voided: true } });
      await this.cash.reverse(tx, { paymentId }, ctx.user.id);
      await this.updatePaidTotal(tx, kind, docId);
      await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'Payment', entityId: paymentId, reason, ip: ctx.ip }, tx);
      return { ok: true };
    });
  }

  /** الأرصدة المفتوحة (للتحقق قبل إطفاء الآجل وللتقارير) */
  async openBalances() {
    const [pur, sal, svc] = await Promise.all([
      this.prisma.$queryRaw<{ n: bigint; amount: Dec | null }[]>`
        SELECT COUNT(*) AS n, SUM(subtotal - "paidTotal") AS amount FROM "PurchaseInvoice" WHERE status = 'ACTIVE' AND subtotal > "paidTotal"`,
      this.prisma.$queryRaw<{ n: bigint; amount: Dec | null }[]>`
        SELECT COUNT(*) AS n, SUM(subtotal - "paidTotal") AS amount FROM "SalesInvoice" WHERE status = 'ACTIVE' AND subtotal > "paidTotal"`,
      this.prisma.$queryRaw<{ n: bigint; amount: Dec | null }[]>`
        SELECT COUNT(*) AS n, SUM("billTotal" - "paidTotal") AS amount FROM "ProcessingOperation"
        WHERE status = 'ACTIVE' AND source = 'CUSTOMER' AND "billTotal" > "paidTotal"`,
    ]);
    return {
      payableToSuppliers: { count: Number(pur[0].n), amount: pur[0].amount ?? ZERO },
      receivableFromSales: { count: Number(sal[0].n), amount: sal[0].amount ?? ZERO },
      receivableFromServices: { count: Number(svc[0].n), amount: svc[0].amount ?? ZERO },
    };
  }
}
