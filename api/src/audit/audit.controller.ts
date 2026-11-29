import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Can } from '../auth/decorators';
import { listQuery } from '../common/validate';

@Controller('audit')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Can('audit.view')
  async list(@Query() query: Record<string, unknown>) {
    const f = listQuery(query);
    const where = {
      entity: typeof query.entity === 'string' && query.entity ? query.entity : undefined,
      entityId: typeof query.entityId === 'string' && query.entityId ? query.entityId : undefined,
      occurredAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: f.skip,
        take: f.pageSize,
        include: { user: { select: { fullName: true, username: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize };
  }
}
