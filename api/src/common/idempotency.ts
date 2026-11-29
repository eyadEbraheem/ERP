import type { Tx } from './types';
import { conflict } from './errors';

/**
 * منع الحفظ المكرر: الواجهة بتبعت مفتاح فريد مع كل نموذج.
 * إذا المفتاح انستعمل، بنرجّع رقم السجل القديم بدل ما نعمل واحد جديد.
 */
export async function findIdempotent(tx: Tx, key: string | null, entity: string): Promise<string | null> {
  if (!key) return null;
  const row = await tx.idempotencyKey.findUnique({ where: { key } });
  if (!row) return null;
  if (row.entity !== entity) conflict('مفتاح الحفظ مستعمل لعملية تانية');
  return row.entityId;
}

export async function saveIdempotent(tx: Tx, key: string | null, userId: string, entity: string, entityId: string) {
  if (!key) return;
  await tx.idempotencyKey.create({ data: { key, userId, entity, entityId } });
}
