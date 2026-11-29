import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ServicePricesService } from './service-prices.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, num, optStr } from '../common/validate';
import { rate } from '../common/decimal';

/**
 * الإعدادات. سعر الدولار هون للعرض والمقارنة فقط (D2):
 * ما بيعبّي سعر الصرف بأي فاتورة، وما بيدخل بأي حساب.
 */
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly prices: ServicePricesService,
  ) {}

  /** أسعار خدمات الزبائن لكل مادة */
  @Get('service-prices')
  servicePrices() {
    return this.prices.table();
  }

  @Get('service-prices/:materialId/history')
  servicePriceHistory(@Param('materialId', ParseUUIDPipe) materialId: string) {
    return this.prices.history(materialId);
  }

  @Post('service-prices')
  @Can('settings.edit')
  saveServicePrices(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.prices.save(ctx, input);
  }

  @Get('exchange-rate')
  async exchangeRate() {
    const history = await this.prisma.exchangeRateReference.findMany({ orderBy: { enteredAt: 'desc' }, take: 50 });
    const users = await this.prisma.user.findMany({
      where: { id: { in: history.map((h) => h.createdById).filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    });
    const withNames = history.map((h) => ({ ...h, createdByName: users.find((u) => u.id === h.createdById)?.fullName ?? null }));
    return { current: withNames[0] ?? null, history: withNames };
  }

  @Post('exchange-rate')
  @Can('settings.exchange_rate')
  async setExchangeRate(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const o = body(input);
    const value = rate(num(o, 'rate', 'سعر الدولار الحالي', { positive: true, maxDecimals: 6 }));
    const row = await this.prisma.exchangeRateReference.create({
      data: { rate: value, createdById: ctx.user.id, notes: optStr(o, 'notes', 'الملاحظات', { max: 500 }) },
    });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'ExchangeRateReference', entityId: row.id, after: { rate: value }, ip: ctx.ip });
    return row;
  }
}
