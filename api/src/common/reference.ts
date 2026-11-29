import type { Tx } from './types';

export type RefPrefix = 'PUR' | 'SAL' | 'SCR' | 'GRD' | 'MIX' | 'OPN' | 'ADJ' | 'CSH';

/** رقم مرجعي متسلسل لكل سنة: PUR-2026-000001. آمن مع التزامن (UPSERT ذرّي). */
export async function nextRef(tx: Tx, prefix: RefPrefix, at: Date = new Date()): Promise<string> {
  const year = at.getFullYear();
  const rows = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "ReferenceCounter" ("prefix", "year", "last") VALUES (${prefix}, ${year}, 1)
    ON CONFLICT ("prefix", "year") DO UPDATE SET "last" = "ReferenceCounter"."last" + 1
    RETURNING "last"`;
  return `${prefix}-${year}-${String(rows[0].last).padStart(6, '0')}`;
}
