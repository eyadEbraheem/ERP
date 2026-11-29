import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { SalesService, parseSale } from './sales.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, optStr } from '../common/validate';

@Controller('sales')
export class SalesController {
  constructor(private readonly service: SalesService) {}

  @Get()
  @Can('sales.view')
  list(@Query() query: Record<string, unknown>) {
    return this.service.list(query);
  }

  @Get(':id')
  @Can('sales.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @Can('sales.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.create(ctx, parseSale(input));
  }

  @Post(':id/replace')
  @Can('sales.edit')
  replace(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.replace(ctx, id, parseSale(input), optStr(body(input), 'reason', 'سبب التعديل', { max: 500 }));
  }

  @Post(':id/cancel')
  @Can('sales.cancel')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.cancel(ctx, id, optStr(body(input ?? {}), 'reason', 'سبب الإلغاء', { max: 500 }));
  }
}
