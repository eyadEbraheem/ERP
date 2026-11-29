import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { INestApplicationContext } from '@nestjs/common';
import { bootTestApp, day } from './helpers';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService, parsePurchase } from '../purchases/purchases.service';
import { SalesService, parseSale } from '../sales/sales.service';
import { ProcessingService, parseProcess } from '../processing/processing.service';
import { MaterialsService } from '../masters/materials.service';
import { CashService } from '../cash/cash.service';
import type { RequestContext } from '../common/types';
import { ServicePricesService } from '../settings/service-prices.service';

/**
 * المرحلة 2: الغربلة والجرش والخلط وتكلفة الإنتاج.
 * المثال الأساسي من المتطلبات (القسم 8): 1,000 كغ شعير بـ 1,000,000 ← 950 كغ مجروش،
 * أجور 20,000 ومازوت 60,000 ← تكلفة الإنتاج 1,080,000 والكيلو 1,136.84
 */
describe('المرحلة 2: التصنيع الداخلي وتكلفة الإنتاج', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let purchases: PurchasesService;
  let sales: SalesService;
  let processing: ProcessingService;
  let materials: MaterialsService;
  let cash: CashService;
  let ctx: RequestContext;
  const ids: Record<string, string> = {};

  const stock = async (key: string) => {
    const m = await prisma.material.findUniqueOrThrow({ where: { id: ids[key] } });
    return { qty: m.currentQtyKg.toString(), avg: m.avgCostPerKg.toString() };
  };
  const op = (id: string) => prisma.processingOperation.findUniqueOrThrow({ where: { id } });

  const grindInput = () => ({
    type: 'GRINDING',
    machineId: ids.grinder,
    occurredAt: day(2).toISOString(),
    durationMinutes: 90,
    inputs: [{ materialId: ids.barley, quantity: '1000', unit: 'KG' }],
    outputMaterialId: ids.ground,
    outputQuantity: '950',
    outputUnit: 'KG',
    wages: '20000',
    dieselLiters: '2',
    dieselPrice: '30000',
  });

  before(async () => {
    app = await bootTestApp();
    prisma = app.get(PrismaService);
    purchases = app.get(PurchasesService);
    sales = app.get(SalesService);
    processing = app.get(ProcessingService);
    materials = app.get(MaterialsService);
    cash = app.get(CashService);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    ctx = { user: { id: admin.id, username: 'admin', fullName: 'admin', roleCode: 'ADMIN', isAdmin: true, permissions: new Set() } };
    for (const [key, name, type] of [
      ['barley', 'شعير', 'RAW'],
      ['corn', 'ذرة', 'RAW'],
      ['bran', 'نخالة', 'RAW'],
      ['ground', 'شعير مجروش', 'PROCESSED'],
      ['screenedCorn', 'ذرة مغربلة', 'PROCESSED'],
      ['mix', 'خلطة أعلاف رقم 1', 'FINAL'],
    ] as const) {
      ids[key] = (await materials.create(ctx, { name, type, displayUnit: 'KG' })).id;
    }
    for (const m of await prisma.machine.findMany()) ids[m.type === 'SCREENER' ? 'screener' : m.type === 'GRINDER' ? 'grinder' : 'mixer'] = m.id;
    ids.supplier = (await prisma.supplier.create({ data: { name: 'مورد' } })).id;
    ids.customer = (await prisma.customer.create({ data: { name: 'زبون' } })).id;
    const r = await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(1).toISOString(),
        exchangeRate: '15000',
        lines: [
          { materialId: ids.barley, quantity: '1000', unit: 'KG', unitPrice: '1000' },
          { materialId: ids.corn, quantity: '2000', unit: 'KG', unitPrice: '1200' },
          { materialId: ids.bran, quantity: '1000', unit: 'KG', unitPrice: '600' },
        ],
      }),
    );
    ids.purchase = r.id;
  });

  after(async () => {
    await app?.close();
  });

  it('جرش 1,000 كغ شعير ← 950 كغ: تكلفة الكيلو 1,136.84 (مثال المتطلبات)', async () => {
    const before = await cash.balance();
    const r = await processing.create(ctx, parseProcess(grindInput()));
    ids.grind = r.id;
    assert.match(r.refNo, /^GRD-2026-000001$/);
    const g = await op(r.id);
    assert.equal(g.inputCost.toString(), '1000000');
    assert.equal(g.wagesTotal.toString(), '20000');
    assert.equal(g.operatingTotal.toString(), '60000'); // 2 ليتر × 30,000
    assert.equal(g.productionCost.toString(), '1080000');
    assert.equal(g.outputCostPerKg.toString(), '1136.842105'); // 1,080,000 ÷ 950
    assert.equal(g.lossQtyKg.toString(), '50');
    assert.deepEqual(await stock('barley'), { qty: '0', avg: '1000' });
    assert.deepEqual(await stock('ground'), { qty: '950', avg: '1136.842105' });
    // الأجور والمازوت انشالوا من الصندوق فوراً
    assert.equal((await cash.balance()).sub(before).toString(), '-80000');
    const t = (await materials.totals([ids.barley])).get(ids.barley)!;
    assert.equal(t.consumedKg, '1000');
    assert.equal(t.lossKg, '50');
  });

  it('بيع الشعير المجروش بتكلفته المحسوبة', async () => {
    // 500 × 1,136.842105 = 568,421.05 → الربح 750,000 − 568,421.05
    const r = await sales.create(
      ctx,
      parseSale({
        customerId: ids.customer,
        occurredAt: day(3).toISOString(),
        exchangeRate: '16000',
        lines: [{ materialId: ids.ground, quantity: '500', unit: 'KG', unitPrice: '1500' }],
      }),
    );
    ids.sale = r.id;
    const s = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(s.cogsTotal.toString(), '568421.05');
    assert.equal(s.margin.toString(), '181578.95');
  });

  it('خلطة من 3 مواد مع تكاليف تشغيل تانية', async () => {
    // 400 مجروش (454,736.84) + 300 ذرة (360,000) + 200 نخالة (120,000) = 934,736.84
    // + أجور 10,000 + أكياس 5,000 = 949,736.84 ÷ 880 = 1,079.246409
    const r = await processing.create(
      ctx,
      parseProcess({
        type: 'MIXING',
        machineId: ids.mixer,
        occurredAt: day(4).toISOString(),
        durationMinutes: 45,
        inputs: [
          { materialId: ids.ground, quantity: '400', unit: 'KG' },
          { materialId: ids.corn, quantity: '300', unit: 'KG' },
          { materialId: ids.bran, quantity: '200', unit: 'KG' },
        ],
        outputMaterialId: ids.mix,
        outputQuantity: '880',
        outputUnit: 'KG',
        wages: '10000',
        otherCosts: [{ description: 'أكياس', amount: '5000' }],
      }),
    );
    ids.mixOp = r.id;
    const m = await op(r.id);
    assert.equal(m.inputQtyKg.toString(), '900');
    assert.equal(m.lossQtyKg.toString(), '20');
    assert.equal(m.inputCost.toString(), '934736.84');
    assert.equal(m.productionCost.toString(), '949736.84');
    assert.equal(m.outputCostPerKg.toString(), '1079.246409');
    assert.deepEqual(await stock('mix'), { qty: '880', avg: '1079.246409' });
    assert.equal((await stock('ground')).qty, '50');
  });

  it('غربلة: مادة وحدة داخلة وناتج مغربل', async () => {
    // 1,000 ذرة × 1,200 + مازوت 1 ليتر × 30,000 = 1,230,000 ÷ 980 = 1,255.102041
    const r = await processing.create(
      ctx,
      parseProcess({
        type: 'SCREENING',
        machineId: ids.screener,
        occurredAt: day(5).toISOString(),
        durationMinutes: 60,
        inputs: [{ materialId: ids.corn, quantity: '1', unit: 'TON' }],
        outputMaterialId: ids.screenedCorn,
        outputQuantity: '980',
        outputUnit: 'KG',
        dieselLiters: '1',
        dieselPrice: '30000',
      }),
    );
    const s = await op(r.id);
    assert.equal(s.outputCostPerKg.toString(), '1255.102041');
    assert.equal((await stock('corn')).qty, '700');
  });

  it('تعديل سعر شراء الشعير: بتتصحّح تكلفة الجرش والمبيع والخلطة بالتسلسل', async () => {
    // الشعير صار 1,100 → الجرش 1,180,000 ÷ 950 = 1,242.105263
    await purchases.replace(
      ctx,
      ids.purchase,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: day(1).toISOString(),
        exchangeRate: '15000',
        lines: [
          { materialId: ids.barley, quantity: '1000', unit: 'KG', unitPrice: '1100' },
          { materialId: ids.corn, quantity: '2000', unit: 'KG', unitPrice: '1200' },
          { materialId: ids.bran, quantity: '1000', unit: 'KG', unitPrice: '600' },
        ],
      }),
      'تصحيح سعر الشعير',
    );
    const g = await op(ids.grind);
    assert.equal(g.productionCost.toString(), '1180000');
    assert.equal(g.outputCostPerKg.toString(), '1242.105263');
    const s = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: ids.sale } });
    assert.equal(s.cogsTotal.toString(), '621052.63');
    const m = await op(ids.mixOp);
    assert.equal(m.inputCost.toString(), '976842.11');
    assert.equal(m.outputCostPerKg.toString(), '1127.093307');
  });

  it('رفض: ناتج أكبر من الداخل، آلة غلط، مادتين بالجرش، مازوت ناقص، كمية غير كافية', async () => {
    const base = grindInput();
    await assert.rejects(processing.create(ctx, parseProcess({ ...base, outputQuantity: '1200', inputs: [{ materialId: ids.corn, quantity: '100', unit: 'KG' }] })), /أكبر من الداخلة/);
    await assert.rejects(processing.create(ctx, parseProcess({ ...base, machineId: ids.mixer, inputs: [{ materialId: ids.corn, quantity: '100', unit: 'KG' }], outputQuantity: '90' })), /ما بتعمل جرش/);
    assert.throws(() => parseProcess({ ...base, inputs: [{ materialId: ids.corn, quantity: '1', unit: 'KG' }, { materialId: ids.bran, quantity: '1', unit: 'KG' }] }), /مادة داخلة وحدة/);
    assert.throws(() => parseProcess({ ...base, dieselPrice: '' }), /مازوت/);
    await assert.rejects(processing.create(ctx, parseProcess({ ...base, inputs: [{ materialId: ids.bran, quantity: '5000', unit: 'KG' }], outputQuantity: '10' })), /الكمية غير كافية/);
    assert.throws(() => parseProcess({ ...base, source: 'CUSTOMER' }), /الزبون مطلوب/);
  });

  it('إلغاء الجرش بعد البيع والخلط: مسموح، والمجروش بيصير سالب، والصندوق بيرجعله الأجور والمازوت', async () => {
    const before = await cash.balance();
    const r = await processing.cancel(ctx, ids.grind, 'تجربة');
    assert.equal(r.negativeStock.find((n) => n.materialId === ids.ground)?.quantityKg, '-900');
    assert.equal((await stock('barley')).qty, '1000');
    assert.equal((await cash.balance()).sub(before).toString(), '80000');
    const w = await prisma.wageEntry.findFirstOrThrow({ where: { operationId: ids.grind } });
    assert.equal(w.voided, true);
    await assert.rejects(processing.cancel(ctx, ids.grind, null), /ملغاة أو معدّلة/);
  });
});

describe('أسعار الخدمات لكل مادة', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let ctx: RequestContext;

  before(async () => {
    app = await bootTestApp();
    prisma = app.get(PrismaService);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    ctx = { user: { id: admin.id, username: 'admin', fullName: 'admin', roleCode: 'ADMIN', isAdmin: true, permissions: new Set() } };
  });

  after(async () => {
    await app?.close();
  });

  it('بيحفظ سعر لكل مادة وخدمة، وبيحتفظ بالقديم بتاريخه', async () => {
    const svc = app.get(ServicePricesService);
    const barley = await prisma.material.create({ data: { name: 'شعير', type: 'RAW' } });
    const corn = await prisma.material.create({ data: { name: 'ذرة', type: 'RAW' } });
    const r1 = await svc.save(ctx, {
      items: [
        { materialId: barley.id, serviceType: 'GRINDING', pricePerTon: '200000' },
        { materialId: barley.id, serviceType: 'SCREENING', pricePerTon: '100000' },
        { materialId: corn.id, serviceType: 'GRINDING', pricePerTon: '' },
      ],
    });
    assert.equal(r1.changed, 2); // سعر الذرة الفاضي ما تغيّر
    const t1 = (await svc.table()).find((x) => x.id === barley.id)!;
    assert.equal(String(t1.GRINDING), '200000');
    assert.equal(t1.MIXING, null);

    const before = new Date();
    await new Promise((r) => setTimeout(r, 20));
    // نفس السعر ما بيعمل سطر جديد، والسعر الجديد بيعمل
    const r2 = await svc.save(ctx, {
      items: [
        { materialId: barley.id, serviceType: 'GRINDING', pricePerTon: '250000' },
        { materialId: barley.id, serviceType: 'SCREENING', pricePerTon: '100000' },
      ],
    });
    assert.equal(r2.changed, 1);
    const tx = prisma as unknown as Parameters<typeof svc.priceAt>[0];
    assert.equal(String(await svc.priceAt(tx, barley.id, 'GRINDING', before)), '200000'); // السعر وقت عملية قديمة
    assert.equal(String(await svc.priceAt(tx, barley.id, 'GRINDING', new Date())), '250000');
    assert.equal(await svc.priceAt(tx, corn.id, 'GRINDING', new Date()), null);
    assert.equal((await svc.history(barley.id)).length, 3);
  });
});
