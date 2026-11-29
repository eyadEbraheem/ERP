import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ReportsService, parseFilters } from './reports.service';
import { reportToXlsx } from './excel';
import { Can } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly prisma: PrismaService,
  ) {}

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

  /** تصدير Excel. نص الفلاتر بيجي من الواجهة مشان يطلع بنفس الأسماء يلي شافها المستخدم */
  @Get(':key/export.xlsx')
  @Can('reports.export')
  async export(@Param('key') key: string, @Query() q: Record<string, unknown>, @Res() res: Response) {
    const report = await this.reports.run(key, parseFilters(q), q);
    const name = await this.prisma.setting.findUnique({ where: { key: 'factoryName' } });
    const buf = await reportToXlsx(report, typeof q.filterText === 'string' ? q.filterText.slice(0, 300) : 'كل الفترات', typeof name?.value === 'string' ? name.value : 'معمل الأعلاف');
    const file = `${report.title} ${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="report.xlsx"; filename*=UTF-8''${encodeURIComponent(file)}`);
    res.send(buf);
  }
}
