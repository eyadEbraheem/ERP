import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { INestApplicationContext } from '@nestjs/common';
import { Workbook } from 'exceljs';
import { bootTestApp, day } from './helpers';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService, parsePurchase } from '../purchases/purchases.service';
import { SalesService, parseSale } from '../sales/sales.service';
import { ProcessingService, parseProcess } from '../processing/processing.service';
import { MaterialsService } from '../masters/materials.service';
import { ReportsService, REPORTS } from '../reports/reports.service';
import { reportToXlsx } from '../reports/excel';
import type { RequestContext } from '../common/types';

/** المرحلة 4: التقارير بترجع أرقام مطابقة للسجلات، وتصدير Excel سليم */
describe('المرحلة 4: التقارير والتصدير', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let reports: ReportsService;
  let ctx: RequestContext;
  const ids: Record<string, string> = {};

  before(async () => {
    app = await bootTestApp();
    prisma = app.get(PrismaService);
    reports = app.get(ReportsService);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    ctx = { user: { id: admin.id, username: 'admin', fullName: 'admin', roleCode: 'ADMIN', isAdmin: true, permissions: new Set() } };
    const materials = app.get(MaterialsService);
    ids.barley = (await materials.create(ctx, { name: 'شعير', type: 'RAW', displayUnit: 'KG' })).id;
    ids.ground = (await materials.create(ctx, { name: 'شعير مجروش', type: 'PROCESSED', displayUnit: 'KG' })).id;
    for (const m of await prisma.machine.findMany()) ids[m.type] = m.id;
    ids.supplier = (await prisma.supplier.create({ data: { name: 'مورد' } })).id;
    ids.customer = (await prisma.customer.create({ data: { name: 'زبون' } })).id;

    // شراء 1,000 كغ بـ 1,000 ← جرش لـ 950 بأجور 20,000 ومازوت 60,000 ← بيع 500 كغ بـ 1,500
    await app.get(PurchasesService).create(
      ctx,
      parsePurchase({ supplierId: ids.supplier, occurredAt: day(1).toISOString(), exchangeRate: '15000', lines: [{ materialId: ids.barley, quantity: '1000', unit: 'KG', unitPrice: '1000' }] }),
    );
    await app.get(ProcessingService).create(
      ctx,
      parseProcess({
        type: 'GRINDING',
        machineId: ids.GRINDER,
        occurredAt: day(2).toISOString(),
        durationMinutes: 120,
        inputs: [{ materialId: ids.barley, quantity: '1000', unit: 'KG' }],
        outputMaterialId: ids.ground,
        outputQuantity: '950',
        outputUnit: 'KG',
        wages: '20000',
        dieselLiters: '2',
        dieselPrice: '30000',
      }),
    );
    await app.get(SalesService).create(
      ctx,
      parseSale({ customerId: ids.customer, occurredAt: day(3).toISOString(), exchangeRate: '16000', wages: '10000', lines: [{ materialId: ids.ground, quantity: '500', unit: 'KG', unitPrice: '1500' }] }),
    );
    // خدمة جرش لزبون: 2 طن × 200,000، والمعمل دفع أجور 20,000
    await app.get(ProcessingService).create(
      ctx,
      parseProcess({
        type: 'GRINDING',
        source: 'CUSTOMER',
        customerId: ids.customer,
        machineId: ids.GRINDER,
        occurredAt: day(4).toISOString(),
        durationMinutes: 60,
        inputs: [{ materialId: ids.barley, quantity: '2', unit: 'TON', pricePerTon: '200000' }],
        wages: '20000',
      }),
    );
  });

  after(async () => {
    await app?.close();
  });

  it('كل التقارير بتشتغل', async () => {
    for (const r of REPORTS) {
      const res = await reports.run(r.key, {});
      assert.ok(Array.isArray(res.rows), r.key);
    }
  });

  it('ملخص الأرباح: ربح المبيعات + ربح الخدمات', async () => {
    // المجروش 1,080,000 ÷ 950 = 1,136.842105 → تكلفة 500 كغ = 568,421.05
    // ربح المبيع = 750,000 − 568,421.05 − 10,000 = 171,578.95. ربح الخدمة = 400,000 − 20,000 = 380,000
    const r = await reports.run('profit', {});
    const v = (label: string) => String(r.rows.find((x) => x.item === label)?.amount);
    assert.equal(v('= ربح المبيعات'), '171578.95');
    assert.equal(v('ربح خدمات الجرش'), '380000');
    assert.equal(v('= إجمالي الربح'), '551578.95');
  });

  it('تكلفة الكيلو والطن والفاقد وأداء الآلات', async () => {
    const unit = await reports.run('unit-cost', {});
    assert.equal(String(unit.rows[0].perKg), '1136.842105');
    assert.equal(String(unit.rows[0].perTon), '1136842.11');
    const loss = await reports.run('loss', { source: 'FACTORY' });
    assert.equal(String(loss.rows[0].loss), '50');
    assert.equal(String(loss.rows[0].lossPct), '5');
    assert.equal(String(loss.rows[0].lossValue), '50000'); // 50 كغ من 1,000 كغ بتكلفة 1,000,000
    const m = (await reports.run('machines', {})).rows.find((x) => x.machine === 'الجاروشة')!;
    assert.equal(m.count, 2);
    assert.equal(String(m.hours), '3');
    assert.equal(String(m.input), '3000');
    assert.equal(String(m.kgPerHour), '1000');
  });

  it('فلترة بالتاريخ والمادة', async () => {
    const all = await reports.run('purchases', {});
    assert.equal(all.rows.length, 1);
    const none = await reports.run('purchases', { from: day(2) });
    assert.equal(none.rows.length, 0);
    const consumed = await reports.run('consumed', { materialId: ids.barley });
    assert.equal(String(consumed.rows[0].qty), '1000');
  });

  it('حركة الصندوق: الرصيد التراكمي', async () => {
    const r = await reports.run('cash', {});
    // −1,000,000 شراء −20,000 −60,000 +750,000 −10,000 +400,000 −20,000
    assert.equal(String(r.totals!.balance), '40000');
  });

  it('ملف Excel سليم وفيه البيانات', async () => {
    const r = await reports.run('sales', {});
    const buf = await reportToXlsx(r, 'كل الفترات', 'معمل تجريبي');
    const wb = new Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    assert.equal(ws.views[0].rightToLeft, true);
    assert.equal(ws.getCell(1, 1).value, 'معمل تجريبي — المبيعات');
    assert.equal(ws.getCell(4, 1).value, 'التاريخ');
    assert.equal(ws.getCell(5, 4).value, 'شعير مجروش');
    assert.equal(ws.getCell(5, 6).value, 750000);
  });
});
