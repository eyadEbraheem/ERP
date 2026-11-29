import { Prisma } from '../generated/prisma/client';

export const D = Prisma.Decimal;
export type Dec = Prisma.Decimal;

export const ZERO = new D(0);
export const KG_PER_TON = new D(1000);

export function dec(v: string | number | Dec | null | undefined): Dec {
  if (v === null || v === undefined) return ZERO;
  return new D(v);
}

/** مبالغ بالليرة: خانتين */
export function money(v: Dec): Dec {
  return v.toDecimalPlaces(2, D.ROUND_HALF_UP);
}

/** كميات بالكيلو: 3 خانات */
export function qty(v: Dec): Dec {
  return v.toDecimalPlaces(3, D.ROUND_HALF_UP);
}

/** تكلفة الكيلو وأسعار الصرف: 6 خانات */
export function rate(v: Dec): Dec {
  return v.toDecimalPlaces(6, D.ROUND_HALF_UP);
}

export function toKg(quantity: Dec, unit: 'KG' | 'TON'): Dec {
  return qty(unit === 'TON' ? quantity.mul(KG_PER_TON) : quantity);
}

export function sum(values: Dec[]): Dec {
  return values.reduce((a, b) => a.add(b), ZERO);
}

/** توزيع مبلغ على أوزان، والباقي من التقريب بيروح لآخر سطر */
export function allocate(total: Dec, weights: Dec[]): Dec[] {
  const w = sum(weights);
  if (total.isZero() || w.isZero()) return weights.map(() => ZERO);
  const shares = weights.map((x) => money(total.mul(x).div(w)));
  const diff = total.sub(sum(shares));
  shares[shares.length - 1] = shares[shares.length - 1].add(diff);
  return shares;
}
