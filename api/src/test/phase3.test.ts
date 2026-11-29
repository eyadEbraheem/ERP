import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { INestApplicationContext } from '@nestjs/common';
import { bootTestApp } from './helpers';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService, parsePurchase } from '../purchases/purchases.service';
import { SalesService, parseSale } from '../sales/sales.service';
import { ProcessingService, parseProcess } from '../processing/processing.service';
import { MaterialsService } from '../masters/materials.service';
import { CashService } from '../cash/cash.service';
import { PaymentsService } from '../cash/payments.service';
import { GeneralSettingsController, OwnerCashController } from '../cash/payments.controller';
import { ServicePricesService } from '../settings/service-prices.service';
import { WagesController } from '../reports/wages.controller';
import { OperatingController } from '../reports/operating.controller';
import type { RequestContext } from '../common/types';

/** المرحلة 3: خدمات الزبائن، كشف الأجور، تكاليف التشغيل، الدفع الآجل، إيداع وسحب صاحب المعمل */
describe('المرحلة 3: الخدمات والأجور والمازوت والدفعات', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let purchases: PurchasesService;
  let sales: SalesService;
  let processing: ProcessingService;
  let cash: CashService;
  let payments: PaymentsService;
  let ctx: RequestContext;
  let employee: RequestContext;
  const ids: Record<string, string> = {};
  // كل العمليات «اليوم» مشان كشف الأجور النشط
  const now = () => new Date(Date.now() - 60_000).toISOString();
  const daysAgo = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(10, 0, 0, 0);
    return d.toISOString();
  };

  before(async () => {
    app = await bootTestApp();
    prisma = app.get(PrismaService);
    purchases = app.get(PurchasesService);
    sales = app.get(SalesService);
    processing = app.get(ProcessingService);
    cash = app.get(CashService);
    payments = app.get(PaymentsService);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    ctx = { user: { id: admin.id, username: 'admin', fullName: 'admin', roleCode: 'ADMIN', isAdmin: true, permissions: new Set() } };
    employee = { user: { id: admin.id, username: 'emp', fullName: 'emp', roleCode: 'EMPLOYEE', isAdmin: false, permissions: new Set(['processing.create']) } };
    const materials = app.get(MaterialsService);
    for (const [key, name] of [
      ['barley', 'شعير'],
      ['corn', 'ذرة'],
    ] as const) {
      ids[key] = (await materials.create(ctx, { name, type: 'RAW', displayUnit: 'TON' })).id;
    }
    for (const m of await prisma.machine.findMany()) ids[m.type] = m.id;
    ids.supplier = (await prisma.supplier.create({ data: { name: 'مورد' } })).id;
    ids.customer = (await prisma.customer.create({ data: { name: 'أبو خالد' } })).id;
    await app.get(ServicePricesService).save(ctx, {
      items: [
        { materialId: ids.barley, serviceType: 'GRINDING', pricePerTon: '200000' },
        { materialId: ids.barley, serviceType: 'MIXING', pricePerTon: '150000' },
        { materialId: ids.corn, serviceType: 'MIXING', pricePerTon: '120000' },
      ],
    });
  });

  after(async () => {
    await app?.close();
  });

  it('جرش طنين شعير لزبون: الأجرة من سعر المادة + مبلغ إضافي، والمخزون ما بيتغيّر', async () => {
    const before = await cash.balance();
    const r = await processing.create(
      ctx,
      parseProcess({
        type: 'GRINDING',
        source: 'CUSTOMER',
        customerId: ids.customer,
        machineId: ids.GRINDER,
        occurredAt: now(),
        durationMinutes: 60,
        inputs: [{ materialId: ids.barley, quantity: '2', unit: 'TON' }],
        wages: '20000',
        dieselLiters: '2',
        dieselPrice: '30000',
        extraCharges: [{ description: 'أجور ومازوت', amount: '80000' }],
      }),
    );
    ids.service = r.id;
    const op = await prisma.processingOperation.findUniqueOrThrow({ where: { id: r.id }, include: { inputs: true, charges: true } });
    assert.equal(op.serviceFee?.toString(), '400000'); // 2 طن × 200,000
    assert.equal(op.extraCharges.toString(), '80000');
    assert.equal(op.billTotal?.toString(), '480000');
    assert.equal(op.serviceProfit?.toString(), '400000'); // 480,000 − 20,000 − 60,000
    assert.equal(op.paidTotal.toString(), '480000');
    assert.equal(op.inputs[0].pricePerTon?.toString(), '200000');
    assert.equal(op.priceOverridden, false);
    assert.equal(op.outputQtyKg.toString(), '2000'); // الناتج الفاضي = الداخل
    assert.equal(await prisma.stockMovement.count(), 0); // مواد الزبون ما بتلمس المخزون
    assert.equal((await cash.balance()).sub(before).toString(), '400000'); // +480,000 − 80,000
  });

  it('خلط لزبون من مادتين: كل مادة بسعرها', async () => {
    // 1 طن شعير × 150,000 + 0.5 طن ذرة × 120,000 = 210,000
    const r = await processing.create(
      ctx,
      parseProcess({
        type: 'MIXING',
        source: 'CUSTOMER',
        customerId: ids.customer,
        machineId: ids.MIXER,
        occurredAt: now(),
        durationMinutes: 30,
        inputs: [
          { materialId: ids.barley, quantity: '1000', unit: 'KG' },
          { materialId: ids.corn, quantity: '500', unit: 'KG' },
        ],
      }),
    );
    const op = await prisma.processingOperation.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(op.serviceFee?.toString(), '210000');
    assert.equal(op.serviceProfit?.toString(), '210000'); // ما في أجور ولا مازوت
  });

  it('السعر: بدون سعر بالإعدادات لازم ينكتب، وتغييره بدون صلاحية ممنوع', async () => {
    const base = {
      type: 'GRINDING',
      source: 'CUSTOMER',
      customerId: ids.customer,
      machineId: ids.GRINDER,
      occurredAt: now(),
      durationMinutes: 0,
      inputs: [{ materialId: ids.corn, quantity: '1', unit: 'TON' }],
    };
    await assert.rejects(processing.create(ctx, parseProcess(base)), /حدد سعر طن الجرش لمادة «ذرة»/);
    const ok = await processing.create(ctx, parseProcess({ ...base, inputs: [{ ...base.inputs[0], pricePerTon: '180000' }] }));
    assert.equal((await prisma.processingOperation.findUniqueOrThrow({ where: { id: ok.id } })).serviceFee?.toString(), '180000');
    const barleyLine = [{ materialId: ids.barley, quantity: '1', unit: 'TON', pricePerTon: '170000' }];
    await assert.rejects(processing.create(employee, parseProcess({ ...base, inputs: barleyLine })), /ما عندك صلاحية تغيّر سعر الخدمة/);
    const r = await processing.create(ctx, parseProcess({ ...base, inputs: barleyLine }));
    assert.equal((await prisma.processingOperation.findUniqueOrThrow({ where: { id: r.id } })).priceOverridden, true);
    await processing.cancel(ctx, ok.id, null);
    await processing.cancel(ctx, r.id, null);
  });

  it('كشف أجور اليوم: شراء 50,000 + مبيع 30,000 + جرش 20,000 = 100,000 (اختبار المتطلبات 7)', async () => {
    const p = await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: now(),
        exchangeRate: '15000',
        wages: '50000',
        lines: [{ materialId: ids.barley, quantity: '5', unit: 'TON', unitPrice: '1000000' }],
      }),
    );
    ids.purchaseToday = p.id;
    await sales.create(
      ctx,
      parseSale({
        customerId: ids.customer,
        occurredAt: now(),
        exchangeRate: '15000',
        wages: '30000',
        lines: [{ materialId: ids.barley, quantity: '1', unit: 'TON', unitPrice: '1300000' }],
      }),
    );
    const wages = app.get(WagesController);
    const t = new Date();
    const todayKey = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const d = await wages.daily(todayKey);
    // جرش الزبون 20,000 + شراء 50,000 + مبيع 30,000
    assert.equal(d.total.toString(), '100000');
    assert.equal(d.count, 3);
    assert.deepEqual(d.items.map((i) => i.label).sort(), ['جرش (خدمة زبون)', 'شراء', 'مبيع'].sort());
    assert.equal(d.isActive, true);
    const active = await wages.active();
    assert.equal(active.days.length, 5);
    assert.equal(active.days[0].total.toString(), '100000');
  });

  it('بعد 5 أيام الكشف بيختفي من القائمة النشطة، والأجور بتضل بالتقارير', async () => {
    await purchases.create(
      ctx,
      parsePurchase({
        supplierId: ids.supplier,
        occurredAt: daysAgo(6),
        exchangeRate: '15000',
        wages: '70000',
        lines: [{ materialId: ids.corn, quantity: '1', unit: 'TON', unitPrice: '1100000' }],
      }),
    );
    const wages = app.get(WagesController);
    const active = await wages.active();
    assert.ok(active.days.every((d) => d.total.toString() !== '70000'));
    const old = new Date(daysAgo(6));
    const key = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(old.getDate()).padStart(2, '0')}`;
    const d = await wages.daily(key);
    assert.equal(d.isActive, false);
    assert.equal(d.total.toString(), '70000'); // السجل الأصلي موجود
    const year = await wages.summary(String(old.getFullYear()));
    assert.ok(year.total.gte(170000));
  });

  it('تكاليف التشغيل حسب الآلة', async () => {
    const s = await app.get(OperatingController).summary({});
    const grinder = s.byMachine.find((m) => m.name === 'الجاروشة')!;
    assert.equal(grinder.wages.toString(), '20000');
    assert.equal(grinder.diesel.toString(), '60000');
    assert.equal(grinder.dieselLiters.toString(), '2');
    assert.equal(s.invoiceWages.purchases.toString(), '120000');
    assert.equal(s.invoiceWages.sales.toString(), '30000');
  });

  it('الدفع الآجل: جزئي، دفعة لاحقة، ومنع الإطفاء مع أرصدة مفتوحة', async () => {
    const settings = app.get(GeneralSettingsController);
    // بدون الآجل المدفوع دايماً الإجمالي حتى لو انبعت أقل
    const full = await purchases.create(
      ctx,
      parsePurchase({ supplierId: ids.supplier, occurredAt: now(), exchangeRate: '15000', paidAmount: '1', lines: [{ materialId: ids.corn, quantity: '1', unit: 'TON', unitPrice: '1000000' }] }),
    );
    assert.equal((await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: full.id } })).paidTotal.toString(), '1000000');

    await settings.setCredit(ctx, { allowCredit: true });
    const before = await cash.balance();
    // مثال المتطلبات: شراء بـ 2,000,000 ودفع 1,000,000 → الصندوق بينقص 1,000,000 بس
    const p = await purchases.create(
      ctx,
      parsePurchase({ supplierId: ids.supplier, occurredAt: now(), exchangeRate: '15000', paidAmount: '1000000', lines: [{ materialId: ids.corn, quantity: '2', unit: 'TON', unitPrice: '1000000' }] }),
    );
    assert.equal((await cash.balance()).sub(before).toString(), '-1000000');
    // مثال المتطلبات: مبيع بـ 1,000,000 وقبض 600,000 → المتبقي 400,000
    const s = await sales.create(
      ctx,
      parseSale({ customerId: ids.customer, occurredAt: now(), exchangeRate: '15000', paidAmount: '600000', lines: [{ materialId: ids.barley, quantity: '1', unit: 'TON', unitPrice: '1000000' }] }),
    );
    let b = await payments.openBalances();
    assert.equal(b.payableToSuppliers.amount.toString(), '1000000');
    assert.equal(b.receivableFromSales.amount.toString(), '400000');
    await assert.rejects(settings.setCredit(ctx, { allowCredit: false }), /عليها رصيد/);

    await assert.rejects(payments.add(ctx, { kind: 'sale', id: s.id, amount: '500000' }), /أكبر من المتبقي/);
    const pay = await payments.add(ctx, { kind: 'sale', id: s.id, amount: '400000' });
    assert.equal((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: s.id } })).paidTotal.toString(), '1000000');
    // إلغاء الدفعة بيرجّع الرصيد
    await payments.cancel(ctx, pay.id!, 'غلط');
    b = await payments.openBalances();
    assert.equal(b.receivableFromSales.amount.toString(), '400000');
    await payments.add(ctx, { kind: 'sale', id: s.id, amount: '400000' });
    await payments.add(ctx, { kind: 'purchase', id: p.id, amount: '1000000' });
    const after = await settings.setCredit(ctx, { allowCredit: false });
    assert.equal(after.allowCredit, false);
  });

  it('إيداع وسحب صاحب المعمل بيأثّروا على الصندوق بس', async () => {
    const owner = app.get(OwnerCashController);
    const before = await cash.balance();
    await owner.create(ctx, { direction: 'IN', amount: '3000000', notes: 'رأس مال' });
    const w = await owner.create(ctx, { direction: 'OUT', amount: '500000' });
    assert.equal((await cash.balance()).sub(before).toString(), '2500000');
    await owner.cancel(ctx, w.id, {});
    assert.equal((await cash.balance()).sub(before).toString(), '3000000');
  });

  it('إلغاء خدمة الزبون بيرجّع القبض والأجور والمازوت', async () => {
    const before = await cash.balance();
    await processing.cancel(ctx, ids.service, 'تجربة');
    assert.equal((await cash.balance()).sub(before).toString(), '-400000');
  });
});
