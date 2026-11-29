import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MaterialsService } from '../masters/materials.service';
import { CashService } from '../cash/cash.service';
import { D, Dec, money, rate, ZERO } from '../common/decimal';
import { listQuery } from '../common/validate';
import { invalid } from '../common/errors';
import { MovementType, Prisma, ProcessType } from '../generated/prisma/client';

/**
 * التقارير. كل تقرير بيرجع نفس الشكل: أعمدة + أسطر + مجاميع،
 * فالواجهة وتصدير Excel والطباعة بيستعملوا نفس البيانات.
 * كل الأرقام من سجلات قاعدة البيانات الفعلية، والعمليات الملغاة والمعدّلة مستبعدة.
 */

export type ColType = 'text' | 'date' | 'datetime' | 'qty' | 'money' | 'cost' | 'number' | 'percent';

export interface Column {
  key: string;
  label: string;
  type: ColType;
}

export interface Report {
  key: string;
  title: string;
  description: string;
  columns: Column[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
  /** أسطر ملخص (للتقارير يلي ما إلها جدول تقليدي) */
  summary?: { label: string; value: Dec | string | number; type: ColType; tone?: 'income' | 'expense' }[];
  filters: string[];
}

export interface Filters {
  from?: Date;
  to?: Date;
  materialId?: string;
  supplierId?: string;
  customerId?: string;
  machineId?: string;
  type?: ProcessType;
  source?: 'FACTORY' | 'CUSTOMER';
}

export const REPORTS: { key: string; title: string; description: string; filters: string[] }[] = [
  { key: 'profit', title: 'ملخص الأرباح', description: 'ربح المبيعات وربح الخدمات وفروقات الجرد', filters: ['period'] },
  { key: 'inventory', title: 'المخزون الحالي', description: 'كمية وتكلفة وقيمة كل مادة مع إجمالي حركاتها', filters: ['material', 'materialType'] },
  { key: 'movements', title: 'حركة مادة', description: 'كل حركة زادت أو نقصت الكمية مع سببها', filters: ['period', 'material'] },
  { key: 'purchases', title: 'المشتريات', description: 'أسطر فواتير الشراء مع تكلفة الكيلو', filters: ['period', 'material', 'supplier'] },
  { key: 'sales', title: 'المبيعات', description: 'أسطر فواتير المبيع مع التكلفة والربح', filters: ['period', 'material', 'customer'] },
  { key: 'sales-profit', title: 'ربح المبيعات', description: 'الإيراد والتكلفة والهامش لكل مادة', filters: ['period', 'material', 'customer'] },
  { key: 'consumed', title: 'المواد المستهلكة بالتصنيع', description: 'الكميات والتكلفة المستهلكة من كل مادة', filters: ['period', 'material'] },
  { key: 'produced', title: 'المنتجات الناتجة', description: 'الكميات الناتجة من التصنيع وتكلفتها', filters: ['period', 'material'] },
  { key: 'loss', title: 'الفاقد', description: 'الفاقد بكل عملية ونسبته', filters: ['period', 'processType', 'source', 'machine'] },
  { key: 'production-cost', title: 'تكلفة الإنتاج', description: 'تكلفة المواد والأجور والمازوت لكل عملية تصنيع', filters: ['period', 'processType', 'material', 'machine'] },
  { key: 'unit-cost', title: 'تكلفة الكيلو والطن', description: 'متوسط تكلفة كل منتج ناتج بالفترة', filters: ['period', 'material'] },
  { key: 'wages', title: 'أجور العمال', description: 'الأجور اليومية حسب نوع العملية', filters: ['period'] },
  { key: 'operating', title: 'المازوت وتكاليف تشغيل الآلات', description: 'الأجور والمازوت والتكاليف لكل آلة', filters: ['period', 'source'] },
  { key: 'services', title: 'أرباح خدمات الغربلة والجرش والخلط', description: 'فاتورة كل خدمة وتكاليفها وربحها', filters: ['period', 'processType', 'customer'] },
  { key: 'machines', title: 'أداء الآلات', description: 'ساعات التشغيل والكميات والإنتاجية والفاقد لكل آلة', filters: ['period'] },
  { key: 'cash', title: 'حركة الصندوق', description: 'المقبوض والمدفوع مع الرصيد بعد كل حركة', filters: ['period'] },
];

const TYPE_LABEL: Record<string, string> = { SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' };
const MOVE_LABEL: Record<string, string> = {
  OPENING: 'رصيد افتتاحي',
  PURCHASE: 'شراء',
  SALE: 'مبيع',
  PROCESS_CONSUME: 'استهلاك تصنيع',
  PROCESS_OUTPUT: 'ناتج تصنيع',
  ADJUSTMENT: 'تسوية جرد',
};
const CASH_LABEL: Record<string, string> = {
  SALE_RECEIPT: 'قبض مبيعات',
  SERVICE_RECEIPT: 'قبض خدمات',
  PURCHASE_PAYMENT: 'دفع مشتريات',
  WAGES: 'أجور عمال',
  DIESEL: 'مازوت',
  OTHER_OPERATING: 'تكاليف تشغيل',
  OPENING: 'رصيد افتتاحي',
  OWNER_DEPOSIT: 'إيداع صاحب المعمل',
  OWNER_WITHDRAWAL: 'سحب صاحب المعمل',
};
const MAT_TYPE: Record<string, string> = { RAW: 'خام', PROCESSED: 'معالجة', FINAL: 'منتج نهائي' };

/** رقم بفواصل الآلاف للنصوص (الملاحظات) */
const n = (v: Dec) => Number(v.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (part: Dec, whole: Dec) => (whole.isZero() ? ZERO : part.div(whole).mul(100).toDecimalPlaces(2));
const sumBy = <T>(rows: T[], f: (r: T) => Dec | null | undefined) => rows.reduce((a, r) => a.add(f(r) ?? ZERO), ZERO);

export function parseFilters(q: Record<string, unknown>): Filters {
  const f = listQuery(q);
  const s = (k: string) => (typeof q[k] === 'string' && q[k] ? (q[k] as string) : undefined);
  const type = s('type');
  const source = s('source');
  return {
    from: f.from,
    to: f.to,
    materialId: s('materialId'),
    supplierId: s('supplierId'),
    customerId: s('customerId'),
    machineId: s('machineId'),
    type: type && ['SCREENING', 'GRINDING', 'MIXING'].includes(type) ? (type as ProcessType) : undefined,
    source: source === 'FACTORY' || source === 'CUSTOMER' ? source : undefined,
  };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly materials: MaterialsService,
    private readonly cash: CashService,
  ) {}

  list() {
    return REPORTS;
  }

  async run(key: string, f: Filters, extra: Record<string, unknown> = {}): Promise<Report> {
    const meta = REPORTS.find((r) => r.key === key);
    if (!meta) invalid('التقرير غير موجود');
    const base = { key, title: meta.title, description: meta.description, filters: meta.filters };
    const range = f.from || f.to ? { gte: f.from, lte: f.to } : undefined;
    switch (key) {
      case 'profit':
        return { ...base, ...(await this.profit(range)) };
      case 'inventory':
        return { ...base, ...(await this.inventory(f, extra)) };
      case 'movements':
        return { ...base, ...(await this.movements(f, range)) };
      case 'purchases':
        return { ...base, ...(await this.purchases(f, range)) };
      case 'sales':
        return { ...base, ...(await this.sales(f, range)) };
      case 'sales-profit':
        return { ...base, ...(await this.salesProfit(f, range)) };
      case 'consumed':
        return { ...base, ...(await this.byMovement('PROCESS_CONSUME', f, range)) };
      case 'produced':
        return { ...base, ...(await this.byMovement('PROCESS_OUTPUT', f, range)) };
      case 'loss':
        return { ...base, ...(await this.loss(f, range)) };
      case 'production-cost':
        return { ...base, ...(await this.productionCost(f, range)) };
      case 'unit-cost':
        return { ...base, ...(await this.unitCost(f, range)) };
      case 'wages':
        return { ...base, ...(await this.wages(range)) };
      case 'operating':
        return { ...base, ...(await this.operating(f, range)) };
      case 'services':
        return { ...base, ...(await this.services(f, range)) };
      case 'machines':
        return { ...base, ...(await this.machines(range)) };
      case 'cash':
        return { ...base, ...(await this.cashReport(f)) };
    }
    invalid('التقرير غير موجود');
  }

  // ───── ملخص الأرباح ─────
  private async profit(range?: Prisma.DateTimeFilter) {
    const [sales, services, counts, owner] = await Promise.all([
      this.prisma.salesInvoice.aggregate({ where: { status: 'ACTIVE', occurredAt: range }, _sum: { subtotal: true, cogsTotal: true, wages: true, margin: true }, _count: true }),
      this.prisma.processingOperation.groupBy({
        by: ['type'],
        where: { status: 'ACTIVE', source: 'CUSTOMER', occurredAt: range },
        _sum: { billTotal: true, wagesTotal: true, operatingTotal: true, serviceProfit: true },
        _count: true,
      }),
      this.prisma.stockCountLine.aggregate({ where: { count: { status: 'ACTIVE', occurredAt: range } }, _sum: { diffValue: true } }),
      this.prisma.ownerCashEntry.groupBy({ by: ['direction'], where: { status: 'ACTIVE', occurredAt: range }, _sum: { amount: true } }),
    ]);
    const internal = await this.prisma.processingOperation.aggregate({
      where: { status: 'ACTIVE', source: 'FACTORY', occurredAt: range },
      _sum: { wagesTotal: true, operatingTotal: true, productionCost: true },
      _count: true,
    });
    const salesMargin = sales._sum.margin ?? ZERO;
    const svc = (t: ProcessType) => services.find((s) => s.type === t);
    const servicesProfit = sumBy(services, (s) => s._sum.serviceProfit);
    const adjustments = counts._sum.diffValue ?? ZERO;
    const total = salesMargin.add(servicesProfit).add(adjustments);
    const rows = [
      { item: 'إيراد المبيعات', amount: sales._sum.subtotal ?? ZERO, note: `${sales._count} فاتورة` },
      { item: '− تكلفة البضاعة المباعة', amount: (sales._sum.cogsTotal ?? ZERO).neg(), note: 'بالمتوسط المرجّح، وفيها أجور الشراء وتكاليف التصنيع' },
      { item: '− أجور عمال فواتير المبيع', amount: (sales._sum.wages ?? ZERO).neg(), note: '' },
      { item: '= ربح المبيعات', amount: salesMargin, note: `هامش ${pct(salesMargin, sales._sum.subtotal ?? ZERO).toString()}% من الإيراد` },
      ...(['SCREENING', 'GRINDING', 'MIXING'] as const).map((t) => ({
        item: `ربح خدمات ال${TYPE_LABEL[t]}`,
        amount: svc(t)?._sum.serviceProfit ?? ZERO,
        note: `${svc(t)?._count ?? 0} خدمة · فواتير ${n(svc(t)?._sum.billTotal ?? ZERO)} ل.س · تكاليف ${n((svc(t)?._sum.wagesTotal ?? ZERO).add(svc(t)?._sum.operatingTotal ?? ZERO))} ل.س`,
      })),
      { item: '= ربح الخدمات', amount: servicesProfit, note: '' },
      { item: '± فروقات الجرد', amount: adjustments, note: 'قيمة النقص أو الزيادة بالمخزون' },
      { item: '= إجمالي الربح', amount: total, note: 'الصندوق مو هو الربح' },
    ];
    return {
      columns: [
        { key: 'item', label: 'البند', type: 'text' as ColType },
        { key: 'amount', label: 'المبلغ', type: 'money' as ColType },
        { key: 'note', label: 'ملاحظة', type: 'text' as ColType },
      ],
      rows,
      summary: [
        { label: 'إجمالي الربح', value: total, type: 'money' as ColType, tone: total.lt(0) ? ('expense' as const) : ('income' as const) },
        { label: 'ربح المبيعات', value: salesMargin, type: 'money' as ColType },
        { label: 'ربح الخدمات', value: servicesProfit, type: 'money' as ColType },
        {
          label: 'تكاليف التصنيع الداخلي (للعلم، داخلة بتكلفة المنتجات)',
          value: (internal._sum.wagesTotal ?? ZERO).add(internal._sum.operatingTotal ?? ZERO),
          type: 'money' as ColType,
        },
        {
          label: 'إيداعات − سحوبات صاحب المعمل (ما بتدخل بالربح)',
          value: (owner.find((o) => o.direction === 'IN')?._sum.amount ?? ZERO).sub(owner.find((o) => o.direction === 'OUT')?._sum.amount ?? ZERO),
          type: 'money' as ColType,
        },
      ],
    };
  }

  // ───── المخزون الحالي ─────
  private async inventory(f: Filters, extra: Record<string, unknown>) {
    const res = await this.materials.list({ active: 'all', type: extra.materialType });
    const items = res.items.filter((m) => !f.materialId || m.id === f.materialId);
    const rows = items.map((m) => ({
      name: m.name,
      type: MAT_TYPE[m.type],
      qty: m.currentQtyKg,
      avgCost: m.avgCostPerKg,
      value: m.stockValue,
      opening: m.totals.openingKg,
      purchased: m.totals.purchasedKg,
      sold: m.totals.soldKg,
      consumed: m.totals.consumedKg,
      produced: m.totals.producedKg,
      loss: m.totals.lossKg,
      minStock: m.minStockKg,
      status: m.isNegative ? 'سالب' : m.isLow ? 'منخفض' : '',
      last: m.lastMovementAt,
    }));
    return {
      columns: [
        { key: 'name', label: 'المادة', type: 'text' as ColType },
        { key: 'type', label: 'النوع', type: 'text' as ColType },
        { key: 'qty', label: 'الكمية الحالية (كغ)', type: 'qty' as ColType },
        { key: 'avgCost', label: 'متوسط التكلفة / كغ', type: 'cost' as ColType },
        { key: 'value', label: 'قيمة المخزون', type: 'money' as ColType },
        { key: 'opening', label: 'افتتاحي', type: 'qty' as ColType },
        { key: 'purchased', label: 'المشترى', type: 'qty' as ColType },
        { key: 'sold', label: 'المباع', type: 'qty' as ColType },
        { key: 'consumed', label: 'المستهلك', type: 'qty' as ColType },
        { key: 'produced', label: 'الناتج', type: 'qty' as ColType },
        { key: 'loss', label: 'الفاقد', type: 'qty' as ColType },
        { key: 'minStock', label: 'الحد الأدنى', type: 'qty' as ColType },
        { key: 'status', label: 'تنبيه', type: 'text' as ColType },
        { key: 'last', label: 'آخر حركة', type: 'date' as ColType },
      ],
      rows,
      totals: { name: 'المجموع', value: sumBy(items, (m) => m.stockValue) },
    };
  }

  // ───── حركة مادة ─────
  private async movements(f: Filters, range?: Prisma.DateTimeFilter) {
    const rows = await this.prisma.stockMovement.findMany({
      where: { materialId: f.materialId, occurredAt: range },
      orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
      take: 10000,
      include: {
        material: { select: { name: true } },
        purchaseLine: { select: { invoice: { select: { refNo: true } } } },
        salesLine: { select: { invoice: { select: { refNo: true } } } },
        operationInput: { select: { operation: { select: { refNo: true } } } },
        outputOperation: { select: { refNo: true } },
        openingLine: { select: { opening: { select: { refNo: true } } } },
        stockCountLine: { select: { count: { select: { refNo: true } } } },
        reverses: {
          select: {
            purchaseLine: { select: { invoice: { select: { refNo: true } } } },
            salesLine: { select: { invoice: { select: { refNo: true } } } },
            operationInput: { select: { operation: { select: { refNo: true } } } },
            outputOperation: { select: { refNo: true } },
            openingLine: { select: { opening: { select: { refNo: true } } } },
            stockCountLine: { select: { count: { select: { refNo: true } } } },
          },
        },
      },
    });
    const ref = (m: (typeof rows)[number]) => {
      const s = m.reverses ?? m;
      return (
        s.purchaseLine?.invoice.refNo ??
        s.salesLine?.invoice.refNo ??
        s.operationInput?.operation.refNo ??
        s.outputOperation?.refNo ??
        s.openingLine?.opening.refNo ??
        s.stockCountLine?.count.refNo ??
        ''
      );
    };
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'datetime' as ColType },
        { key: 'material', label: 'المادة', type: 'text' as ColType },
        { key: 'kind', label: 'الحركة', type: 'text' as ColType },
        { key: 'ref', label: 'المرجع', type: 'text' as ColType },
        { key: 'in', label: 'داخل (كغ)', type: 'qty' as ColType },
        { key: 'out', label: 'خارج (كغ)', type: 'qty' as ColType },
        { key: 'cost', label: 'تكلفة الكيلو', type: 'cost' as ColType },
        { key: 'value', label: 'القيمة', type: 'money' as ColType },
        { key: 'after', label: 'الرصيد بعدها', type: 'qty' as ColType },
        { key: 'avg', label: 'المتوسط بعدها', type: 'cost' as ColType },
      ],
      rows: rows.map((m) => ({
        date: m.occurredAt,
        material: m.material.name,
        kind: `${m.reversesId ? 'عكس ' : ''}${MOVE_LABEL[m.type]}`,
        ref: ref(m),
        in: m.quantityKg.gt(0) ? m.quantityKg : null,
        out: m.quantityKg.lt(0) ? m.quantityKg.neg() : null,
        cost: m.unitCostPerKg,
        value: m.totalCost,
        after: m.qtyAfterKg,
        avg: m.avgCostAfter,
      })),
      totals: {
        date: 'المجموع',
        in: sumBy(rows, (m) => (m.quantityKg.gt(0) ? m.quantityKg : ZERO)),
        out: sumBy(rows, (m) => (m.quantityKg.lt(0) ? m.quantityKg.neg() : ZERO)),
        value: sumBy(rows, (m) => m.totalCost),
      },
    };
  }

  // ───── المشتريات ─────
  private async purchases(f: Filters, range?: Prisma.DateTimeFilter) {
    const lines = await this.prisma.purchaseLine.findMany({
      where: { materialId: f.materialId, invoice: { status: 'ACTIVE', occurredAt: range, supplierId: f.supplierId } },
      orderBy: [{ invoice: { occurredAt: 'asc' } }, { lineNo: 'asc' }],
      include: { material: { select: { name: true } }, invoice: { select: { refNo: true, occurredAt: true, exchangeRate: true, supplier: { select: { name: true } } } } },
    });
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'date' as ColType },
        { key: 'ref', label: 'الفاتورة', type: 'text' as ColType },
        { key: 'supplier', label: 'المورد', type: 'text' as ColType },
        { key: 'material', label: 'المادة', type: 'text' as ColType },
        { key: 'qty', label: 'الكمية (كغ)', type: 'qty' as ColType },
        { key: 'amount', label: 'القيمة', type: 'money' as ColType },
        { key: 'wages', label: 'حصّة الأجور', type: 'money' as ColType },
        { key: 'costKg', label: 'تكلفة الكيلو', type: 'cost' as ColType },
        { key: 'rate', label: 'سعر الصرف', type: 'number' as ColType },
        { key: 'usd', label: 'بالدولار وقتها', type: 'number' as ColType },
      ],
      rows: lines.map((l) => ({
        date: l.invoice.occurredAt,
        ref: l.invoice.refNo,
        supplier: l.invoice.supplier.name,
        material: l.material.name,
        qty: l.quantityKg,
        amount: l.lineTotal,
        wages: l.wageShare,
        costKg: l.unitCostPerKg,
        rate: l.invoice.exchangeRate,
        usd: money(l.lineTotal.div(l.invoice.exchangeRate)),
      })),
      totals: {
        date: 'المجموع',
        qty: sumBy(lines, (l) => l.quantityKg),
        amount: sumBy(lines, (l) => l.lineTotal),
        wages: sumBy(lines, (l) => l.wageShare),
        usd: sumBy(lines, (l) => money(l.lineTotal.div(l.invoice.exchangeRate))),
      },
    };
  }

  // ───── المبيعات ─────
  private async sales(f: Filters, range?: Prisma.DateTimeFilter) {
    const lines = await this.prisma.salesLine.findMany({
      where: { materialId: f.materialId, invoice: { status: 'ACTIVE', occurredAt: range, customerId: f.customerId } },
      orderBy: [{ invoice: { occurredAt: 'asc' } }, { lineNo: 'asc' }],
      include: { material: { select: { name: true } }, invoice: { select: { refNo: true, occurredAt: true, exchangeRate: true, customer: { select: { name: true } } } } },
    });
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'date' as ColType },
        { key: 'ref', label: 'الفاتورة', type: 'text' as ColType },
        { key: 'customer', label: 'الزبون', type: 'text' as ColType },
        { key: 'material', label: 'المادة', type: 'text' as ColType },
        { key: 'qty', label: 'الكمية (كغ)', type: 'qty' as ColType },
        { key: 'amount', label: 'القيمة', type: 'money' as ColType },
        { key: 'costKg', label: 'تكلفة الكيلو', type: 'cost' as ColType },
        { key: 'cost', label: 'التكلفة', type: 'money' as ColType },
        { key: 'margin', label: 'الربح', type: 'money' as ColType },
        { key: 'usd', label: 'بالدولار وقتها', type: 'number' as ColType },
      ],
      rows: lines.map((l) => ({
        date: l.invoice.occurredAt,
        ref: l.invoice.refNo,
        customer: l.invoice.customer.name,
        material: l.material.name,
        qty: l.quantityKg,
        amount: l.lineTotal,
        costKg: l.unitCostPerKg,
        cost: l.costTotal,
        margin: l.margin,
        usd: money(l.lineTotal.div(l.invoice.exchangeRate)),
      })),
      totals: {
        date: 'المجموع',
        qty: sumBy(lines, (l) => l.quantityKg),
        amount: sumBy(lines, (l) => l.lineTotal),
        cost: sumBy(lines, (l) => l.costTotal),
        margin: sumBy(lines, (l) => l.margin),
        usd: sumBy(lines, (l) => money(l.lineTotal.div(l.invoice.exchangeRate))),
      },
    };
  }

  // ───── ربح المبيعات حسب المادة ─────
  private async salesProfit(f: Filters, range?: Prisma.DateTimeFilter) {
    const invWhere = { status: 'ACTIVE' as const, occurredAt: range, customerId: f.customerId };
    const [groups, wages] = await Promise.all([
      this.prisma.salesLine.groupBy({
        by: ['materialId'],
        where: { materialId: f.materialId, invoice: invWhere },
        _sum: { quantityKg: true, lineTotal: true, costTotal: true, margin: true },
      }),
      this.prisma.salesInvoice.aggregate({ where: { ...invWhere, lines: f.materialId ? { some: { materialId: f.materialId } } : undefined }, _sum: { wages: true } }),
    ]);
    const names = await this.prisma.material.findMany({ where: { id: { in: groups.map((g) => g.materialId) } }, select: { id: true, name: true } });
    const rows = groups
      .map((g) => {
        const revenue = g._sum.lineTotal ?? ZERO;
        const margin = g._sum.margin ?? ZERO;
        return {
          material: names.find((n) => n.id === g.materialId)?.name ?? '',
          qty: g._sum.quantityKg ?? ZERO,
          revenue,
          avgPrice: (g._sum.quantityKg ?? ZERO).isZero() ? ZERO : rate(revenue.div(g._sum.quantityKg!)),
          cost: g._sum.costTotal ?? ZERO,
          margin,
          marginPct: pct(margin, revenue),
        };
      })
      .sort((a, b) => b.margin.cmp(a.margin));
    const revenue = sumBy(rows, (r) => r.revenue);
    const lineMargin = sumBy(rows, (r) => r.margin);
    const w = wages._sum.wages ?? ZERO;
    return {
      columns: [
        { key: 'material', label: 'المادة', type: 'text' as ColType },
        { key: 'qty', label: 'الكمية المباعة (كغ)', type: 'qty' as ColType },
        { key: 'revenue', label: 'الإيراد', type: 'money' as ColType },
        { key: 'avgPrice', label: 'متوسط سعر الكيلو', type: 'cost' as ColType },
        { key: 'cost', label: 'تكلفة البضاعة', type: 'money' as ColType },
        { key: 'margin', label: 'الربح', type: 'money' as ColType },
        { key: 'marginPct', label: 'الهامش', type: 'percent' as ColType },
      ],
      rows,
      totals: { material: 'المجموع', qty: sumBy(rows, (r) => r.qty), revenue, cost: sumBy(rows, (r) => r.cost), margin: lineMargin, marginPct: pct(lineMargin, revenue) },
      summary: [
        { label: 'ربح المواد', value: lineMargin, type: 'money' as ColType },
        { label: '− أجور عمال فواتير المبيع', value: w.neg(), type: 'money' as ColType },
        { label: 'صافي ربح المبيعات', value: lineMargin.sub(w), type: 'money' as ColType, tone: lineMargin.sub(w).lt(0) ? ('expense' as const) : ('income' as const) },
      ],
    };
  }

  // ───── المستهلك والناتج بالتصنيع ─────
  private async byMovement(type: MovementType, f: Filters, range?: Prisma.DateTimeFilter) {
    const groups = await this.prisma.stockMovement.groupBy({
      by: ['materialId'],
      where: { type, materialId: f.materialId, occurredAt: range },
      _sum: { quantityKg: true, totalCost: true },
    });
    const names = await this.prisma.material.findMany({ where: { id: { in: groups.map((g) => g.materialId) } }, select: { id: true, name: true, type: true } });
    const sign = type === 'PROCESS_CONSUME' ? -1 : 1;
    const rows = groups
      .map((g) => {
        const q = (g._sum.quantityKg ?? ZERO).mul(sign);
        const c = (g._sum.totalCost ?? ZERO).mul(sign);
        const m = names.find((n) => n.id === g.materialId);
        return { material: m?.name ?? '', type: MAT_TYPE[m?.type ?? ''] ?? '', qty: q, cost: c, perKg: q.isZero() ? ZERO : rate(c.div(q)), perTon: q.isZero() ? ZERO : money(c.div(q).mul(1000)) };
      })
      .filter((r) => !r.qty.isZero())
      .sort((a, b) => b.qty.cmp(a.qty));
    return {
      columns: [
        { key: 'material', label: 'المادة', type: 'text' as ColType },
        { key: 'type', label: 'النوع', type: 'text' as ColType },
        { key: 'qty', label: type === 'PROCESS_CONSUME' ? 'الكمية المستهلكة (كغ)' : 'الكمية الناتجة (كغ)', type: 'qty' as ColType },
        { key: 'cost', label: 'التكلفة', type: 'money' as ColType },
        { key: 'perKg', label: 'متوسط الكيلو', type: 'cost' as ColType },
        { key: 'perTon', label: 'متوسط الطن', type: 'money' as ColType },
      ],
      rows,
      totals: { material: 'المجموع', qty: sumBy(rows, (r) => r.qty), cost: sumBy(rows, (r) => r.cost) },
    };
  }

  private opsWhere(f: Filters, range?: Prisma.DateTimeFilter): Prisma.ProcessingOperationWhereInput {
    return { status: 'ACTIVE', occurredAt: range, type: f.type, source: f.source, machineId: f.machineId, customerId: f.customerId };
  }

  // ───── الفاقد ─────
  private async loss(f: Filters, range?: Prisma.DateTimeFilter) {
    const ops = await this.prisma.processingOperation.findMany({
      where: this.opsWhere(f, range),
      orderBy: { occurredAt: 'asc' },
      include: { machine: { select: { name: true } }, customer: { select: { name: true } }, outputMaterial: { select: { name: true } }, inputs: { include: { material: { select: { name: true } } } } },
    });
    const input = sumBy(ops, (o) => o.inputQtyKg);
    const lost = sumBy(ops, (o) => o.lossQtyKg);
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'date' as ColType },
        { key: 'ref', label: 'العملية', type: 'text' as ColType },
        { key: 'type', label: 'النوع', type: 'text' as ColType },
        { key: 'for', label: 'لمين', type: 'text' as ColType },
        { key: 'materials', label: 'المواد', type: 'text' as ColType },
        { key: 'input', label: 'الداخل (كغ)', type: 'qty' as ColType },
        { key: 'output', label: 'الناتج (كغ)', type: 'qty' as ColType },
        { key: 'loss', label: 'الفاقد (كغ)', type: 'qty' as ColType },
        { key: 'lossPct', label: 'النسبة', type: 'percent' as ColType },
        { key: 'lossValue', label: 'قيمة الفاقد', type: 'money' as ColType },
      ],
      rows: ops.map((o) => ({
        date: o.occurredAt,
        ref: o.refNo,
        type: TYPE_LABEL[o.type],
        for: o.source === 'CUSTOMER' ? `زبون: ${o.customer?.name ?? ''}` : 'المعمل',
        materials: o.inputs.map((i) => i.material?.name ?? i.customerMaterialName).join('، '),
        input: o.inputQtyKg,
        output: o.outputQtyKg,
        loss: o.lossQtyKg,
        lossPct: pct(o.lossQtyKg, o.inputQtyKg),
        // قيمة الفاقد لمواد المعمل = نصيبه من تكلفة المواد الداخلة
        lossValue: o.source === 'FACTORY' && o.inputQtyKg.gt(0) ? money(o.inputCost.mul(o.lossQtyKg).div(o.inputQtyKg)) : null,
      })),
      totals: { date: 'المجموع', input, output: sumBy(ops, (o) => o.outputQtyKg), loss: lost, lossPct: pct(lost, input) },
    };
  }

  // ───── تكلفة الإنتاج ─────
  private async productionCost(f: Filters, range?: Prisma.DateTimeFilter) {
    const ops = await this.prisma.processingOperation.findMany({
      where: { ...this.opsWhere(f, range), source: 'FACTORY', outputMaterialId: f.materialId },
      orderBy: { occurredAt: 'asc' },
      include: { outputMaterial: { select: { name: true } } },
    });
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'date' as ColType },
        { key: 'ref', label: 'العملية', type: 'text' as ColType },
        { key: 'type', label: 'النوع', type: 'text' as ColType },
        { key: 'product', label: 'المنتج', type: 'text' as ColType },
        { key: 'output', label: 'الناتج (كغ)', type: 'qty' as ColType },
        { key: 'inputCost', label: 'تكلفة المواد', type: 'money' as ColType },
        { key: 'wages', label: 'الأجور', type: 'money' as ColType },
        { key: 'operating', label: 'المازوت والتشغيل', type: 'money' as ColType },
        { key: 'total', label: 'تكلفة الإنتاج', type: 'money' as ColType },
        { key: 'perKg', label: 'تكلفة الكيلو', type: 'cost' as ColType },
        { key: 'perTon', label: 'تكلفة الطن', type: 'money' as ColType },
      ],
      rows: ops.map((o) => ({
        date: o.occurredAt,
        ref: o.refNo,
        type: TYPE_LABEL[o.type],
        product: o.outputMaterial?.name ?? '',
        output: o.outputQtyKg,
        inputCost: o.inputCost,
        wages: o.wagesTotal,
        operating: o.operatingTotal,
        total: o.productionCost,
        perKg: o.outputCostPerKg,
        perTon: money(o.outputCostPerKg.mul(1000)),
      })),
      totals: {
        date: 'المجموع',
        output: sumBy(ops, (o) => o.outputQtyKg),
        inputCost: sumBy(ops, (o) => o.inputCost),
        wages: sumBy(ops, (o) => o.wagesTotal),
        operating: sumBy(ops, (o) => o.operatingTotal),
        total: sumBy(ops, (o) => o.productionCost),
      },
    };
  }

  // ───── تكلفة الكيلو والطن لكل منتج ─────
  private async unitCost(f: Filters, range?: Prisma.DateTimeFilter) {
    const ops = await this.prisma.processingOperation.findMany({
      where: { status: 'ACTIVE', source: 'FACTORY', occurredAt: range, outputMaterialId: f.materialId },
      select: { outputMaterialId: true, outputQtyKg: true, productionCost: true, outputCostPerKg: true },
    });
    const byMat = new Map<string, typeof ops>();
    for (const o of ops) byMat.set(o.outputMaterialId!, [...(byMat.get(o.outputMaterialId!) ?? []), o]);
    const mats = await this.prisma.material.findMany({ where: { id: { in: [...byMat.keys()] } }, select: { id: true, name: true, avgCostPerKg: true } });
    const rows = [...byMat.entries()].map(([id, list]) => {
      const q = sumBy(list, (o) => o.outputQtyKg);
      const c = sumBy(list, (o) => o.productionCost);
      const per = list.map((o) => o.outputCostPerKg);
      const m = mats.find((x) => x.id === id);
      return {
        material: m?.name ?? '',
        count: list.length,
        qty: q,
        cost: c,
        perKg: q.isZero() ? ZERO : rate(c.div(q)),
        perTon: q.isZero() ? ZERO : money(c.div(q).mul(1000)),
        minKg: per.reduce((a, b) => (b.lt(a) ? b : a), per[0]),
        maxKg: per.reduce((a, b) => (b.gt(a) ? b : a), per[0]),
        currentAvg: m?.avgCostPerKg ?? ZERO,
      };
    });
    return {
      columns: [
        { key: 'material', label: 'المنتج', type: 'text' as ColType },
        { key: 'count', label: 'العمليات', type: 'number' as ColType },
        { key: 'qty', label: 'الكمية المنتجة (كغ)', type: 'qty' as ColType },
        { key: 'cost', label: 'تكلفة الإنتاج', type: 'money' as ColType },
        { key: 'perKg', label: 'متوسط تكلفة الكيلو', type: 'cost' as ColType },
        { key: 'perTon', label: 'متوسط تكلفة الطن', type: 'money' as ColType },
        { key: 'minKg', label: 'أقل كيلو', type: 'cost' as ColType },
        { key: 'maxKg', label: 'أعلى كيلو', type: 'cost' as ColType },
        { key: 'currentAvg', label: 'متوسط المخزون الحالي / كغ', type: 'cost' as ColType },
      ],
      rows,
      totals: { material: 'المجموع', qty: sumBy(rows, (r) => r.qty), cost: sumBy(rows, (r) => r.cost) },
    };
  }

  // ───── أجور العمال حسب اليوم ─────
  private async wages(range?: Prisma.DateTimeFilter) {
    const entries = await this.prisma.wageEntry.findMany({
      where: { voided: false, occurredAt: range },
      orderBy: { occurredAt: 'asc' },
      include: { operation: { select: { source: true } } },
    });
    const days = new Map<string, { purchase: Dec; sale: Dec; factory: Dec; service: Dec; count: number }>();
    for (const w of entries) {
      const d = w.occurredAt;
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const b = days.get(k) ?? { purchase: ZERO, sale: ZERO, factory: ZERO, service: ZERO, count: 0 };
      if (w.purchaseInvoiceId) b.purchase = b.purchase.add(w.amount);
      else if (w.salesInvoiceId) b.sale = b.sale.add(w.amount);
      else if (w.operation?.source === 'CUSTOMER') b.service = b.service.add(w.amount);
      else b.factory = b.factory.add(w.amount);
      b.count++;
      days.set(k, b);
    }
    const rows = [...days.entries()].map(([date, b]) => ({ date, ...b, total: b.purchase.add(b.sale).add(b.factory).add(b.service) }));
    return {
      columns: [
        { key: 'date', label: 'اليوم', type: 'text' as ColType },
        { key: 'count', label: 'العمليات', type: 'number' as ColType },
        { key: 'purchase', label: 'أجور الشراء', type: 'money' as ColType },
        { key: 'sale', label: 'أجور المبيع', type: 'money' as ColType },
        { key: 'factory', label: 'أجور التصنيع', type: 'money' as ColType },
        { key: 'service', label: 'أجور خدمات الزبائن', type: 'money' as ColType },
        { key: 'total', label: 'المجموع', type: 'money' as ColType },
      ],
      rows,
      totals: {
        date: 'المجموع',
        count: rows.reduce((a, r) => a + r.count, 0),
        purchase: sumBy(rows, (r) => r.purchase),
        sale: sumBy(rows, (r) => r.sale),
        factory: sumBy(rows, (r) => r.factory),
        service: sumBy(rows, (r) => r.service),
        total: sumBy(rows, (r) => r.total),
      },
    };
  }

  // ───── المازوت وتكاليف تشغيل الآلات ─────
  private async operating(f: Filters, range?: Prisma.DateTimeFilter) {
    const ops = await this.prisma.processingOperation.findMany({
      where: this.opsWhere(f, range),
      include: { machine: { select: { id: true, name: true } }, operatingCosts: { where: { voided: false } } },
    });
    const by = new Map<string, { machine: string; count: number; hours: Dec; liters: Dec; diesel: Dec; wages: Dec; other: Dec }>();
    for (const o of ops) {
      const b = by.get(o.machine.id) ?? { machine: o.machine.name, count: 0, hours: ZERO, liters: ZERO, diesel: ZERO, wages: ZERO, other: ZERO };
      b.count++;
      b.hours = b.hours.add(new D(o.durationMinutes).div(60));
      b.wages = b.wages.add(o.wagesTotal);
      for (const c of o.operatingCosts) {
        if (c.kind === 'DIESEL') {
          b.diesel = b.diesel.add(c.amount);
          b.liters = b.liters.add(c.quantity ?? ZERO);
        } else b.other = b.other.add(c.amount);
      }
      by.set(o.machine.id, b);
    }
    const rows = [...by.values()].map((b) => ({ ...b, hours: b.hours.toDecimalPlaces(2), total: b.wages.add(b.diesel).add(b.other), perHour: b.hours.isZero() ? null : money(b.wages.add(b.diesel).add(b.other).div(b.hours)) }));
    return {
      columns: [
        { key: 'machine', label: 'الآلة', type: 'text' as ColType },
        { key: 'count', label: 'العمليات', type: 'number' as ColType },
        { key: 'hours', label: 'ساعات التشغيل', type: 'number' as ColType },
        { key: 'liters', label: 'لترات المازوت', type: 'number' as ColType },
        { key: 'diesel', label: 'تكلفة المازوت', type: 'money' as ColType },
        { key: 'wages', label: 'الأجور', type: 'money' as ColType },
        { key: 'other', label: 'تكاليف تانية', type: 'money' as ColType },
        { key: 'total', label: 'المجموع', type: 'money' as ColType },
        { key: 'perHour', label: 'التكلفة بالساعة', type: 'money' as ColType },
      ],
      rows,
      totals: {
        machine: 'المجموع',
        count: rows.reduce((a, r) => a + r.count, 0),
        hours: sumBy(rows, (r) => r.hours),
        liters: sumBy(rows, (r) => r.liters),
        diesel: sumBy(rows, (r) => r.diesel),
        wages: sumBy(rows, (r) => r.wages),
        other: sumBy(rows, (r) => r.other),
        total: sumBy(rows, (r) => r.total),
      },
    };
  }

  // ───── أرباح الخدمات ─────
  private async services(f: Filters, range?: Prisma.DateTimeFilter) {
    const ops = await this.prisma.processingOperation.findMany({
      where: { ...this.opsWhere(f, range), source: 'CUSTOMER' },
      orderBy: { occurredAt: 'asc' },
      include: { customer: { select: { name: true } } },
    });
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'date' as ColType },
        { key: 'ref', label: 'الرقم', type: 'text' as ColType },
        { key: 'type', label: 'الخدمة', type: 'text' as ColType },
        { key: 'customer', label: 'الزبون', type: 'text' as ColType },
        { key: 'qty', label: 'الكمية (كغ)', type: 'qty' as ColType },
        { key: 'fee', label: 'الأجرة', type: 'money' as ColType },
        { key: 'extra', label: 'إضافي', type: 'money' as ColType },
        { key: 'bill', label: 'الفاتورة', type: 'money' as ColType },
        { key: 'wages', label: 'الأجور', type: 'money' as ColType },
        { key: 'operating', label: 'المازوت والتشغيل', type: 'money' as ColType },
        { key: 'profit', label: 'الربح', type: 'money' as ColType },
        { key: 'remaining', label: 'المتبقي', type: 'money' as ColType },
      ],
      rows: ops.map((o) => ({
        date: o.occurredAt,
        ref: o.refNo,
        type: TYPE_LABEL[o.type],
        customer: o.customer?.name ?? '',
        qty: o.inputQtyKg,
        fee: o.serviceFee,
        extra: o.extraCharges,
        bill: o.billTotal,
        wages: o.wagesTotal,
        operating: o.operatingTotal,
        profit: o.serviceProfit,
        remaining: (o.billTotal ?? ZERO).sub(o.paidTotal),
      })),
      totals: {
        date: 'المجموع',
        qty: sumBy(ops, (o) => o.inputQtyKg),
        fee: sumBy(ops, (o) => o.serviceFee),
        extra: sumBy(ops, (o) => o.extraCharges),
        bill: sumBy(ops, (o) => o.billTotal),
        wages: sumBy(ops, (o) => o.wagesTotal),
        operating: sumBy(ops, (o) => o.operatingTotal),
        profit: sumBy(ops, (o) => o.serviceProfit),
        remaining: sumBy(ops, (o) => (o.billTotal ?? ZERO).sub(o.paidTotal)),
      },
    };
  }

  // ───── أداء الآلات ─────
  private async machines(range?: Prisma.DateTimeFilter) {
    const [machines, groups] = await Promise.all([
      this.prisma.machine.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.processingOperation.groupBy({
        by: ['machineId', 'source'],
        where: { status: 'ACTIVE', occurredAt: range },
        _sum: { durationMinutes: true, inputQtyKg: true, outputQtyKg: true, lossQtyKg: true, wagesTotal: true, operatingTotal: true, serviceProfit: true, billTotal: true },
        _count: true,
      }),
    ]);
    const rows = machines.map((m) => {
      const g = groups.filter((x) => x.machineId === m.id);
      const s = (k: keyof (typeof groups)[number]['_sum']) => sumBy(g, (x) => (x._sum[k] === null ? ZERO : new D(x._sum[k] as Dec | number)));
      const hours = s('durationMinutes').div(60);
      const input = s('inputQtyKg');
      const costs = s('wagesTotal').add(s('operatingTotal'));
      return {
        machine: m.name,
        count: g.reduce((a, x) => a + x._count, 0),
        factory: g.filter((x) => x.source === 'FACTORY').reduce((a, x) => a + x._count, 0),
        service: g.filter((x) => x.source === 'CUSTOMER').reduce((a, x) => a + x._count, 0),
        hours: hours.toDecimalPlaces(2),
        input,
        output: s('outputQtyKg'),
        lossPct: pct(s('lossQtyKg'), input),
        kgPerHour: hours.isZero() ? null : input.div(hours).toDecimalPlaces(1),
        costs,
        costPerTon: input.isZero() ? null : money(costs.div(input).mul(1000)),
        serviceRevenue: s('billTotal'),
        serviceProfit: s('serviceProfit'),
      };
    });
    return {
      columns: [
        { key: 'machine', label: 'الآلة', type: 'text' as ColType },
        { key: 'count', label: 'العمليات', type: 'number' as ColType },
        { key: 'factory', label: 'للمعمل', type: 'number' as ColType },
        { key: 'service', label: 'للزبائن', type: 'number' as ColType },
        { key: 'hours', label: 'ساعات التشغيل', type: 'number' as ColType },
        { key: 'input', label: 'الكمية المعالجة (كغ)', type: 'qty' as ColType },
        { key: 'output', label: 'الناتج (كغ)', type: 'qty' as ColType },
        { key: 'lossPct', label: 'نسبة الفاقد', type: 'percent' as ColType },
        { key: 'kgPerHour', label: 'كغ بالساعة', type: 'number' as ColType },
        { key: 'costs', label: 'أجور ومازوت وتشغيل', type: 'money' as ColType },
        { key: 'costPerTon', label: 'تكلفة تشغيل الطن', type: 'money' as ColType },
        { key: 'serviceRevenue', label: 'فواتير الخدمات', type: 'money' as ColType },
        { key: 'serviceProfit', label: 'ربح الخدمات', type: 'money' as ColType },
      ],
      rows,
    };
  }

  // ───── حركة الصندوق ─────
  private async cashReport(f: Filters) {
    const opening = f.from ? await this.cash.balance(new Date(f.from.getTime() - 1)) : ZERO;
    const txs = await this.prisma.cashTransaction.findMany({
      where: { occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined },
      orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
      take: 20000,
    });
    let bal = opening;
    const rows = txs.map((t) => {
      bal = t.direction === 'IN' ? bal.add(t.amount) : bal.sub(t.amount);
      return {
        date: t.occurredAt,
        category: `${t.reversesId ? 'عكس ' : ''}${CASH_LABEL[t.category]}`,
        description: t.description ?? '',
        in: t.direction === 'IN' ? t.amount : null,
        out: t.direction === 'OUT' ? t.amount : null,
        balance: bal,
      };
    });
    const totalIn = sumBy(txs, (t) => (t.direction === 'IN' ? t.amount : ZERO));
    const totalOut = sumBy(txs, (t) => (t.direction === 'OUT' ? t.amount : ZERO));
    return {
      columns: [
        { key: 'date', label: 'التاريخ', type: 'datetime' as ColType },
        { key: 'category', label: 'النوع', type: 'text' as ColType },
        { key: 'description', label: 'البيان', type: 'text' as ColType },
        { key: 'in', label: 'مقبوض', type: 'money' as ColType },
        { key: 'out', label: 'مدفوع', type: 'money' as ColType },
        { key: 'balance', label: 'الرصيد', type: 'money' as ColType },
      ],
      rows,
      totals: { date: 'المجموع', in: totalIn, out: totalOut, balance: bal },
      summary: [
        { label: 'رصيد أول الفترة', value: opening, type: 'money' as ColType },
        { label: 'المقبوض', value: totalIn, type: 'money' as ColType, tone: 'income' as const },
        { label: 'المدفوع', value: totalOut, type: 'money' as ColType, tone: 'expense' as const },
        { label: 'رصيد آخر الفترة', value: bal, type: 'money' as ColType },
      ],
    };
  }
}
