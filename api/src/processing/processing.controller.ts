import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ProcessingService, parseProcess } from './processing.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { body, optStr } from '../common/validate';

@Controller('processing')
export class ProcessingController {
  constructor(private readonly service: ProcessingService) {}

  @Get('machines')
  @Can('processing.view')
  machines() {
    return this.service.machines();
  }

  @Get()
  @Can('processing.view')
  list(@Query() q: Record<string, unknown>) {
    return this.service.list(q);
  }

  @Get(':id')
  @Can('processing.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @Can('processing.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.create(ctx, parseProcess(input));
  }

  @Post(':id/replace')
  @Can('processing.edit')
  replace(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.replace(ctx, id, parseProcess(input), optStr(body(input), 'reason', 'سبب التعديل', { max: 500 }));
  }

  @Post(':id/cancel')
  @Can('processing.cancel')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.cancel(ctx, id, optStr(body(input ?? {}), 'reason', 'سبب الإلغاء', { max: 500 }));
  }
}
