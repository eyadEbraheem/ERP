import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, optStr } from '../common/validate';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Get('movements')
  @Can('inventory.view')
  movements(@Query() q: Record<string, unknown>) {
    return this.service.movements(q);
  }

  @Get('openings')
  @Can('inventory.view')
  openings() {
    return this.service.listOpenings();
  }

  @Post('openings')
  @Can('inventory.opening')
  createOpening(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.createOpening(ctx, input);
  }

  @Post('openings/:id/cancel')
  @Can('inventory.cancel')
  cancelOpening(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.cancelOpening(ctx, id, optStr(body(input ?? {}), 'reason', 'السبب', { max: 500 }));
  }

  @Get('counts')
  @Can('inventory.view')
  counts() {
    return this.service.listCounts();
  }

  @Post('counts')
  @Can('inventory.count')
  createCount(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.createCount(ctx, input);
  }

  @Post('counts/:id/cancel')
  @Can('inventory.cancel')
  cancelCount(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.cancelCount(ctx, id, optStr(body(input ?? {}), 'reason', 'السبب', { max: 500 }));
  }
}
