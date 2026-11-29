import { Controller, Get, Param, Query } from '@nestjs/common';
import { ReportsService, parseFilters } from './reports.service';
import { Can } from '../auth/decorators';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @Can('reports.view')
  list() {
    return this.reports.list();
  }

  @Get(':key')
  @Can('reports.view')
  run(@Param('key') key: string, @Query() q: Record<string, unknown>) {
    return this.reports.run(key, parseFilters(q), q);
  }
}
