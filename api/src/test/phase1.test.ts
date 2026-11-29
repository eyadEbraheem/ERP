import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { INestApplicationContext } from '@nestjs/common';
import { bootTestApp, day } from './helpers';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService, parsePurchase } from '../purchases/purchases.service';
import { SalesService, parseSale } from '../sales/sales.service';
import { InventoryService } from '../inventory/inventory.service';
import { MaterialsService } from '../masters/materials.service';
import { CashService } from '../cash/cash.service';
import type { RequestContext } from '../common/types';

/**
 * سيناريوهات المرحلة 1 بأرقام واقعية.
 * الأرقام المتوقعة محسوبة يدوياً بالتعليقات.
 */
describe('المرحلة 1: المخزون والمشتريات والمبيعات', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let purchases: PurchasesService;
  let sales: SalesService;
  let inventory: InventoryService;
  let materials: MaterialsService;
  let cash: CashService;
  let ctx: RequestContext;
  const ids: Record<string, string> = {};

  const stock = async (name: string) => {
    const m = await prisma.material.findUniqueOrThrow({ where: { id: ids[name] } });
    return { qty: m.currentQtyKg.toString(), avg: m.avgCostPerKg.toString() };
  };

  before(async () => {
    app = await bootTestApp();
    prisma = app.get(PrismaService);
    purchases = app.get(PurchasesService);
    sales = app.get(SalesService);
    inventory = app.get(InventoryService);
    materials = app.get(MaterialsService);
    cash = app.get(CashService);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    ctx = { user: { id: admin.id, username: 'admin', fullName: 'admin', roleCode: 'ADMIN', isAdmin: true, permissions: new Set() } };
    for (const [key, name, type] of [
      ['barley', 'شعير', 'RAW'],
      ['corn', 'ذرة', 'RAW'],
      ['wheat', 'قمح', 'RAW'],
    ] as const) {
      ids[key] = (await materials.create(ctx, { name, type, displayUnit: 'TON' })).id;
    }
    ids.supplier = (await prisma.supplier.create({ data: { name: 'مورد الشعير' } })).id;
    ids.customer = (await prisma.customer.create({ data: { name: 'زبون أبو أحمد' } })).id;
  });

  after(async () => {
    await app?.close();
  });

  it('شراء طنين شعير مع أجور: المخزون والتكلفة والدولار والصندوق', async () => {
    // 2 طن × 1,000,000 = 2,000,000 + أجور 50,000 → الكيلو = 2,050,000 ÷ 2,000 = 1,025
    const r = await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(1).toISOString(),
        exchangeRate: '15000',
        wages: '50000',
        lines: [{ materialId: ids.barley, quantity: '2', unit: 'TON', unitPrice: '1000000' }],
      }),
    );
    ids.p1 = r.id;
    assert.match(r.refNo, /^PUR-2026-000001$/);
    assert.deepEqual(await stock('barley'), { qty: '2000', avg: '1025' });
    const inv = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(inv.subtotal.toString(), '2000000');
    assert.equal(inv.usdEquivalent.toString(), '133.33'); // 2,000,000 ÷ 15,000
    assert.equal((await cash.balance()).toString(), '-2050000'); // دفع المورد + الأجور، والصندوق مسموح سالب
  });

  it('توزيع أجور فاتورة فيها أكتر من مادة حسب الوزن', async () => {
    // 1 طن ذرة + 3 طن قمح، أجور 40,000 → 10,000 للذرة و30,000 للقمح
    const r = await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(1, 12).toISOString(),
        exchangeRate: '15000',
        wages: '40000',
        lines: [
          { materialId: ids.corn, quantity: '1000', unit: 'KG', unitPrice: '1200' },
          { materialId: ids.wheat, quantity: '3', unit: 'TON', unitPrice: '1100000' },
        ],
      }),
    );
    const lines = await prisma.purchaseLine.findMany({ where: { invoiceId: r.id }, orderBy: { lineNo: 'asc' } });
    assert.equal(lines[0].wageShare.toString(), '10000');
    assert.equal(lines[1].wageShare.toString(), '30000');
    assert.equal((await stock('corn')).avg, '1210'); // (1,200,000 + 10,000) ÷ 1,000
    assert.equal((await stock('wheat')).avg, '1110'); // (3,300,000 + 30,000) ÷ 3,000
  });

  it('شراء تاني بسعر مختلف: المتوسط المرجّح', async () => {
    // (2000 × 1025 + 1000 × 1300) ÷ 3000 = 1116.666667
    const r = await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(2).toISOString(),
        exchangeRate: '16000',
        lines: [{ materialId: ids.barley, quantity: '1000', unit: 'KG', unitPrice: '1300' }],
      }),
    );
    ids.p2 = r.id;
    assert.deepEqual(await stock('barley'), { qty: '3000', avg: '1116.666667' });
  });

  it('مبيع: تكلفة البضاعة والهامش والصندوق', async () => {
    // 500 كغ × 1,500 = 750,000. التكلفة 500 × 1116.666667 = 558,333.33. الهامش = 750,000 − 558,333.33 − 10,000 أجور
    const before = await cash.balance();
    const r = await sales.create(
      ctx,
      parseSale({
        customerId: ids.customer,
        occurredAt: day(3).toISOString(),
        exchangeRate: '17000',
        wages: '10000',
        lines: [{ materialId: ids.barley, quantity: '500', unit: 'KG', unitPrice: '1500' }],
      }),
    );
    ids.s1 = r.id;
    const inv = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(inv.cogsTotal.toString(), '558333.33');
    assert.equal(inv.margin.toString(), '181666.67');
    assert.equal(inv.usdEquivalent.toString(), '44.12'); // 750,000 ÷ 17,000
    assert.deepEqual(await stock('barley'), { qty: '2500', avg: '1116.666667' });
    assert.equal((await cash.balance()).sub(before).toString(), '740000'); // +750,000 − 10,000 أجور
  });

  it('منع بيع كمية أكبر من المتوفر', async () => {
    await assert.rejects(
      sales.create(
        ctx,
        parseSale({
          customerId: ids.customer,
          occurredAt: day(3, 11).toISOString(),
          exchangeRate: '17000',
          lines: [{ materialId: ids.barley, quantity: '3', unit: 'TON', unitPrice: '1500000' }],
        }),
      ),
      /الكمية غير كافية/,
    );
    assert.equal((await stock('barley')).qty, '2500');
  });

  it('منع الحفظ المكرر بنفس المفتاح', async () => {
    const input = {
      supplierId: ids.supplier,
      occurredAt: day(2, 15).toISOString(),
      exchangeRate: '16000',
      idempotencyKey: 'test-key-1',
      lines: [{ materialId: ids.corn, quantity: '100', unit: 'KG', unitPrice: '1210' }],
    };
    const a = await purchases.create(ctx, parsePurchase(input));
    const b = await purchases.create(ctx, parsePurchase(input));
    assert.equal(a.id, b.id);
    assert.equal(await prisma.purchaseInvoice.count({ where: { notes: null, lines: { some: { materialId: ids.corn, quantityKg: 100 } } } }), 1);
  });

  it('تعديل سعر شراء بعد البيع: بيتصحّح ربح المبيع القديم (D17)', async () => {
    // الفاتورة الأولى صارت 2 طن × 900,000 + 50,000 → الكيلو 925
    // المتوسط يوم البيع = (2000 × 925 + 1000 × 1300) ÷ 3000 = 1050 → التكلفة 525,000 والهامش 215,000
    const r = await purchases.replace(
      ctx,
      ids.p1,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(1).toISOString(),
        exchangeRate: '15000',
        wages: '50000',
        lines: [{ materialId: ids.barley, quantity: '2', unit: 'TON', unitPrice: '900000' }],
      }),
      'تصحيح السعر',
    );
    ids.p1b = r.id;
    const old = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: ids.p1 } });
    assert.equal(old.status, 'REPLACED');
    assert.equal(old.usdEquivalent.toString(), '133.33'); // الفاتورة القديمة ما تغيّرت
    const fresh = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(fresh.replacesId, ids.p1);
    assert.equal(fresh.usdEquivalent.toString(), '120'); // 1,800,000 ÷ 15,000
    const sale = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: ids.s1 } });
    assert.equal(sale.cogsTotal.toString(), '525000');
    assert.equal(sale.margin.toString(), '215000');
    assert.deepEqual(await stock('barley'), { qty: '2500', avg: '1050' });
    // الحركات القديمة ما انحذفت: الأصل + العكس + الجديد
    assert.equal(await prisma.stockMovement.count({ where: { materialId: ids.barley, type: 'PURCHASE' } }), 4);
  });

  it('إلغاء شراء: حركات عكسية بنفس التاريخ وإعادة حساب', async () => {
    // بعد إلغاء شراء يوم 2: يوم البيع ضل 2000 كغ بمتوسط 925 → التكلفة 462,500
    const before = await cash.balance();
    await purchases.cancel(ctx, ids.p2, 'غلط بالإدخال');
    const sale = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: ids.s1 } });
    assert.equal(sale.cogsTotal.toString(), '462500');
    assert.deepEqual(await stock('barley'), { qty: '1500', avg: '925' });
    assert.equal((await cash.balance()).sub(before).toString(), '1300000'); // رجع المبلغ المدفوع
    await assert.rejects(purchases.cancel(ctx, ids.p2, null), /ملغاة أو معدّلة/);
  });

  it('الإلغاء مسموح حتى لو صار المخزون سالب، مع تحذير (D18)', async () => {
    const r = await purchases.cancel(ctx, ids.p1b, 'تجربة');
    assert.equal(r.negativeStock.length, 1);
    assert.equal(r.negativeStock[0].quantityKg, '-500');
    assert.equal((await stock('barley')).qty, '-500');
    // البيع الجديد ممنوع لما الكمية سالبة
    await assert.rejects(
      sales.create(
        ctx,
        parseSale({
          customerId: ids.customer,
          occurredAt: day(4).toISOString(),
          exchangeRate: '17000',
          lines: [{ materialId: ids.barley, quantity: '1', unit: 'KG', unitPrice: '1500' }],
        }),
      ),
      /الكمية غير كافية/,
    );
  });

  it('رصيد افتتاحي وجرد: بيصحّحوا الكمية والتكلفة', async () => {
    // افتتاحي يوم 1 الصبح: 1 طن شعير بتكلفة 800,000 للطن
    await inventory.createOpening(ctx, {
      occurredAt: day(1, 8).toISOString(),
      cashAmount: '5000000',
      lines: [{ materialId: ids.barley, quantity: '1', unit: 'TON', unitCost: '800000' }],
    });
    // يوم البيع: 1000 كغ × 800 → تكلفة المبيع 400,000، والباقي 500 كغ
    const sale = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: ids.s1 } });
    assert.equal(sale.cogsTotal.toString(), '400000');
    assert.deepEqual(await stock('barley'), { qty: '500', avg: '800' });
    // جرد يوم 5: الفعلي 480 كغ → نقص 20 كغ × 800 = 16,000
    const c = await inventory.createCount(ctx, {
      occurredAt: day(5).toISOString(),
      lines: [{ materialId: ids.barley, countedQuantity: '480', unit: 'KG' }],
    });
    const line = await prisma.stockCountLine.findFirstOrThrow({ where: { countId: c.id } });
    assert.equal(line.systemQtyKg.toString(), '500');
    assert.equal(line.diffKg.toString(), '-20');
    assert.equal(line.diffValue.toString(), '-16000');
    assert.equal((await stock('barley')).qty, '480');
  });

  it('إجماليات المادة صافية بعد الإلغاء والتعديل', async () => {
    const t = (await materials.totals([ids.barley])).get(ids.barley)!;
    assert.equal(t.purchasedKg, '0'); // كل مشتريات الشعير انلغت
    assert.equal(t.soldKg, '500');
    assert.equal(t.openingKg, '1000');
    assert.equal(t.adjustedKg, '-20');
  });

  it('سعر الدولار الحالي للعرض ما بيغيّر الفواتير', async () => {
    await prisma.exchangeRateReference.create({ data: { rate: 20000 } });
    const inv = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: ids.s1 } });
    assert.equal(inv.exchangeRate.toString(), '17000');
    assert.equal(inv.usdEquivalent.toString(), '44.12');
  });

  it('الصندوق = مجموع الحركات، والحركات ما بتتكرر', async () => {
    const dup = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) - COUNT(DISTINCT "sourceKey") AS n FROM "CashTransaction"`;
    assert.equal(Number(dup[0].n), 0);
    // افتتاحي 5,000,000 + قبض 750,000 − أجور مبيع 10,000 − الذرة والقمح (4,500,000 + 40,000) − الذرة 121,000
    assert.equal((await cash.balance()).toString(), String(5_000_000 + 750_000 - 10_000 - 4_540_000 - 121_000));
  });
});
