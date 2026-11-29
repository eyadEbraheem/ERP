import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext, Tx } from '../common/types';
import { arr, body, oneOf, optNum, uuid } from '../common/validate';
import { invalid } from '../common/errors';
import { Prisma, ProcessType } from '../generated/prisma/client';

const TYPES = ['SCREENING', 'GRINDING', 'MIXING'] as const;

export interface CurrentPrice {
  materialId: string;
  serviceType: ProcessType;
  pricePerTon: Prisma.Decimal | null;
  effectiveFrom: Date;
}

/**
 * أسعار خدمات الزبائن لكل مادة (سعر الطن للغربلة والجرش والخلط).
 * كل تغيير سطر جديد بتاريخه، فالعمليات القديمة بتضل على السعر يلي انحفظ فيها.
 */
@Injectable()
export class ServicePricesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** آخر سعر لكل مادة وخدمة (بتاريخ معيّن أو هلق) */
  async current(db: Tx | PrismaService = this.prisma, at: Date = new Date()): Promise<CurrentPrice[]> {
    return db.$queryRaw<CurrentPrice[]>`
      SELECT DISTINCT ON ("materialId", "serviceType") "materialId", "serviceType", "pricePerTon", "effectiveFrom"
      FROM "ServicePrice"
      WHERE "effectiveFrom" <= ${at}
      ORDER BY "materialId", "serviceType", "effectiveFrom" DESC, "createdAt" DESC`;
  }

  /** سعر الطن لمادة وخدمة وقت العملية. null = ما في سعر محدد */
  async priceAt(tx: Tx, materialId: string, serviceType: ProcessType, at: Date): Promise<Prisma.Decimal | null> {
    const row =
      (await tx.servicePrice.findFirst({
        where: { materialId, serviceType, effectiveFrom: { lte: at } },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      })) ??
      // عملية بتاريخ قبل أول سعر انحفظ (إدخال متأخر): منستعمل أول سعر
      (await tx.servicePrice.findFirst({ where: { materialId, serviceType }, orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] }));
    return row?.pricePerTon ?? null;
  }

  /** جدول الإعدادات: كل المواد الفعّالة مع أسعارها الحالية */
  async table() {
    const [materials, prices] = await Promise.all([
      this.prisma.material.findMany({ where: { active: true }, orderBy: [{ type: 'asc' }, { name: 'asc' }], select: { id: true, name: true, type: true } }),
      this.current(),
    ]);
    return materials.map((m) => {
      const row = (t: ProcessType) => prices.find((p) => p.materialId === m.id && p.serviceType === t);
      const updated = TYPES.map((t) => row(t)?.effectiveFrom).filter((d): d is Date => !!d);
      return {
        ...m,
        SCREENING: row('SCREENING')?.pricePerTon ?? null,
        GRINDING: row('GRINDING')?.pricePerTon ?? null,
        MIXING: row('MIXING')?.pricePerTon ?? null,
        updatedAt: updated.length ? new Date(Math.max(...updated.map((d) => new Date(d).getTime()))) : null,
      };
    });
  }

  /** حفظ الأسعار يلي تغيّرت بس */
  async save(ctx: RequestContext, input: unknown) {
    const items = arr(body(input), 'items', 'سعر', { min: 1, max: 1000 }).map((i) => ({
      materialId: uuid(i, 'materialId', 'المادة'),
      serviceType: oneOf(i, 'serviceType', 'الخدمة', TYPES),
      pricePerTon: optNum(i, 'pricePerTon', 'سعر الطن', { min: 0, maxDecimals: 2 }),
    }));
    return this.prisma.$transaction(async (tx) => {
      const ids = [...new Set(items.map((i) => i.materialId))];
      if ((await tx.material.count({ where: { id: { in: ids } } })) !== ids.length) invalid('في مادة غير موجودة');
      const now = new Date();
      const before = await this.current(tx, now);
      let changed = 0;
      for (const i of items) {
        const old = before.find((p) => p.materialId === i.materialId && p.serviceType === i.serviceType)?.pricePerTon ?? null;
        const same = old === null ? i.pricePerTon === null : i.pricePerTon !== null && new Prisma.Decimal(old).eq(i.pricePerTon);
        if (same) continue;
        await tx.servicePrice.create({
          data: { materialId: i.materialId, serviceType: i.serviceType, pricePerTon: i.pricePerTon, effectiveFrom: now, createdById: ctx.user.id },
        });
        await this.audit.log(
          ctx.user.id,
          { action: 'update', entity: 'ServicePrice', entityId: i.materialId, before: { serviceType: i.serviceType, pricePerTon: old }, after: i, ip: ctx.ip },
          tx,
        );
        changed++;
      }
      return { changed };
    });
  }

  /** سجل أسعار مادة */
  history(materialId: string) {
    return this.prisma.servicePrice.findMany({ where: { materialId }, orderBy: { effectiveFrom: 'desc' }, take: 100 });
  }
}
