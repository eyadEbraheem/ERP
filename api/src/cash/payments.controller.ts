import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService, allowCredit } from './payments.service';
import { CashService } from './cash.service';
import { AuditService } from '../audit/audit.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, bool, date, listQuery, num, oneOf, optStr } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { nextRef } from '../common/reference';
import { ZERO } from '../common/decimal';
import { hasPermission } from '../auth/auth.guard';
import { forbidden } from '../common/errors';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** دفعة لاحقة على فاتورة شراء أو مبيع أو خدمة */
  @Post()
  add(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const kind = (body(input).kind as string) ?? '';
    const perm = kind === 'purchase' ? 'purchases.create' : kind === 'sale' ? 'sales.create' : 'processing.create';
    if (!hasPermission(ctx.user, perm)) forbidden();
    return this.payments.add(ctx, input);
  }

  @Post(':id/cancel')
  @Can('cash.owner')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.payments.cancel(ctx, id, optStr(body(input ?? {}), 'reason', 'السبب', { max: 500 }));
  }

  @Get('balances')
  @Can('cash.view')
  balances() {
    return this.payments.openBalances();
  }
}

/** إعدادات عامة يحتاجها كل المستخدمين (مثلاً هل الدفع الآجل شغّال) */
@Controller('settings')
export class GeneralSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  @Get('general')
  async general() {
    const name = await this.prisma.setting.findUnique({ where: { key: 'factoryName' } });
    return { allowCredit: await allowCredit(this.prisma), factoryName: typeof name?.value === 'string' ? name.value : 'معمل الأعلاف' };
  }

  @Post('credit')
  @Can('settings.edit')
  async setCredit(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const value = bool(body(input), 'allowCredit');
    if (!value) {
      const b = await this.payments.openBalances();
      const open = b.payableToSuppliers.count + b.receivableFromSales.count + b.receivableFromServices.count;
      if (open > 0) invalid(`ما فيك تطفي الدفع الآجل وفي ${open} فاتورة عليها رصيد. سدّدها أول.`);
    }
    await this.prisma.setting.upsert({ where: { key: 'allowCredit' }, update: { value }, create: { key: 'allowCredit', value } });
    await this.audit.log(ctx.user.id, { action: 'update', entity: 'Setting', entityId: 'allowCredit', after: { allowCredit: value }, ip: ctx.ip });
    return { allowCredit: value };
  }
}

/** إيداع وسحب صاحب المعمل: بيأثّروا على الصندوق بس، وما بيدخلوا بالربح ولا بالمصاريف */
@Controller('cash/owner')
export class OwnerCashController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cash: CashService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Can('cash.view')
  async list(@Query() query: Record<string, unknown>) {
    const f = listQuery(query);
    const where = { occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined };
    const [items, total, agg] = await Promise.all([
      this.prisma.ownerCashEntry.findMany({ where, orderBy: { occurredAt: 'desc' }, skip: f.skip, take: f.pageSize }),
      this.prisma.ownerCashEntry.count({ where }),
      this.prisma.ownerCashEntry.groupBy({ by: ['direction'], where: { ...where, status: 'ACTIVE' }, _sum: { amount: true } }),
    ]);
    return {
      items,
      total,
      page: f.page,
      pageSize: f.pageSize,
      deposits: agg.find((a) => a.direction === 'IN')?._sum.amount ?? ZERO,
      withdrawals: agg.find((a) => a.direction === 'OUT')?._sum.amount ?? ZERO,
    };
  }

  @Post()
  @Can('cash.owner')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const o = body(input);
    const direction = oneOf(o, 'direction', 'نوع الحركة', ['IN', 'OUT'] as const);
    const amount = num(o, 'amount', 'المبلغ', { positive: true, maxDecimals: 2 });
    const occurredAt = date(o, 'occurredAt', 'التاريخ');
    const notes = optStr(o, 'notes', 'الملاحظات', { max: 1000 });
    return this.prisma.$transaction(async (tx) => {
      const refNo = await nextRef(tx, 'CSH', occurredAt);
      const e = await tx.ownerCashEntry.create({ data: { refNo, direction, amount, occurredAt, notes, createdById: ctx.user.id } });
      await this.cash.add(tx, {
        direction,
        amount,
        category: direction === 'IN' ? 'OWNER_DEPOSIT' : 'OWNER_WITHDRAWAL',
        occurredAt,
        sourceKey: `OWN:${e.id}`,
        ownerEntryId: e.id,
        description: `${direction === 'IN' ? 'إيداع' : 'سحب'} صاحب المعمل ${refNo}${notes ? ` — ${notes}` : ''}`,
        createdById: ctx.user.id,
      });
      await this.audit.log(ctx.user.id, { action: 'create', entity: 'OwnerCashEntry', entityId: e.id, after: { direction, amount, occurredAt }, ip: ctx.ip }, tx);
      return e;
    });
  }

  @Post(':id/cancel')
  @Can('cash.owner')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    const reason = optStr(body(input ?? {}), 'reason', 'السبب', { max: 500 });
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.ownerCashEntry.findUnique({ where: { id } });
      if (!e) notFound('الحركة');
      if (e.status !== 'ACTIVE') conflict('ملغاة من قبل');
      await tx.ownerCashEntry.update({ where: { id }, data: { status: 'CANCELLED', cancelledById: ctx.user.id, cancelledAt: new Date(), cancelReason: reason } });
      await this.cash.reverse(tx, { ownerEntryId: id }, ctx.user.id);
      await this.audit.log(ctx.user.id, { action: 'cancel', entity: 'OwnerCashEntry', entityId: id, reason, ip: ctx.ip }, tx);
      return { ok: true };
    });
  }
}
