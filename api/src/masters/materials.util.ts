export * from '../common/validate';
import { Dec, toKg } from '../common/decimal';

/** الحد الأدنى بيندخل بوحدة المادة، وبينحفظ بالكيلو */
export function toKgOpt(v: Dec | null, o: Record<string, unknown>): Dec | null {
  if (v === null) return null;
  return toKg(v, o.displayUnit === 'TON' ? 'TON' : 'KG');
}
