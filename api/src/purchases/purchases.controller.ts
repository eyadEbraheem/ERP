import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { PurchasesService, parsePurchase } from './purchases.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, optStr } from '../common/validate';

@Controller('purchases')
export class PurchasesController {
  constructor(private readonly service: PurchasesService) {}

  @Get()
  @Can('purchases.view')
  list(@Query() query: Record<string, unknown>) {
    return this.service.list(query);
  }

  @Get(':id')
  @Can('purchases.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @Can('purchases.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.create(ctx, parsePurchase(input));
  }

  @Post(':id/replace')
  @Can('purchases.edit')
  replace(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.replace(ctx, id, parsePurchase(input), optStr(body(input), 'reason', 'سبب التعديل', { max: 500 }));
  }

  @Post(':id/cancel')
  @Can('purchases.cancel')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.cancel(ctx, id, optStr(body(input ?? {}), 'reason', 'سبب الإلغاء', { max: 500 }));
  }
}
