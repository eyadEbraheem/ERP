import { D, Dec } from './decimal';
import { invalid } from './errors';

/**
 * أدوات تحقق بسيطة بدون مكتبات خارجية.
 * كل دالة بترجّع القيمة المنظّفة أو بترمي خطأ عربي مع اسم الحقل.
 */

type Obj = Record<string, unknown>;

export function body(input: unknown): Obj {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('البيانات المرسلة غير صالحة');
  return input as Obj;
}

export function str(o: Obj, key: string, label: string, opts: { max?: number } = {}): string {
  const v = o[key];
  if (typeof v !== 'string' || v.trim() === '') invalid(`${label} مطلوب`, key);
  const s = v.trim();
  if (opts.max && s.length > opts.max) invalid(`${label} أطول من ${opts.max} حرف`, key);
  return s;
}

export function optStr(o: Obj, key: string, label: string, opts: { max?: number } = {}): string | null {
  const v = o[key];
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return null;
  if (typeof v !== 'string') invalid(`${label} غير صالح`, key);
  const s = v.trim();
  if (opts.max && s.length > opts.max) invalid(`${label} أطول من ${opts.max} حرف`, key);
  return s;
}

function parseDecimal(v: unknown, key: string, label: string): Dec {
  let s: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) invalid(`${label} لازم يكون رقم`, key);
    s = String(v);
  } else if (typeof v === 'string') {
    // نقبل الأرقام العربية والفواصل
    s = v
      .trim()
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/٫/g, '.')
      .replace(/[,٬\s]/g, '');
  } else {
    invalid(`${label} لازم يكون رقم`, key);
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) invalid(`${label} لازم يكون رقم`, key);
  return new D(s);
}

interface NumOpts {
  min?: number;
  /** أكبر من الصفر حصراً */
  positive?: boolean;
  maxDecimals?: number;
}

function checkNum(d: Dec, key: string, label: string, opts: NumOpts): Dec {
  if (opts.positive && !d.gt(0)) invalid(`${label} لازم يكون أكبر من صفر`, key);
  if (opts.min !== undefined && d.lt(opts.min)) invalid(`${label} لازم يكون ${opts.min} أو أكتر`, key);
  if (opts.maxDecimals !== undefined && d.decimalPlaces() > opts.maxDecimals)
    invalid(`${label}: مسموح ${opts.maxDecimals} خانات عشرية كحد أقصى`, key);
  return d;
}

export function num(o: Obj, key: string, label: string, opts: NumOpts = {}): Dec {
  const v = o[key];
  if (v === undefined || v === null || v === '') invalid(`${label} مطلوب`, key);
  return checkNum(parseDecimal(v, key, label), key, label, opts);
}

/** حقل رقمي اختياري: فاضي = null، صفر = صفر */
export function optNum(o: Obj, key: string, label: string, opts: NumOpts = {}): Dec | null {
  const v = o[key];
  if (v === undefined || v === null || v === '') return null;
  return checkNum(parseDecimal(v, key, label), key, label, opts);
}

export function int(o: Obj, key: string, label: string, opts: { min?: number; max?: number } = {}): number {
  const d = num(o, key, label);
  if (!d.isInteger()) invalid(`${label} لازم يكون عدد صحيح`, key);
  const n = d.toNumber();
  if (opts.min !== undefined && n < opts.min) invalid(`${label} لازم يكون ${opts.min} أو أكتر`, key);
  if (opts.max !== undefined && n > opts.max) invalid(`${label} لازم يكون ${opts.max} أو أقل`, key);
  return n;
}

export function bool(o: Obj, key: string, fallback = false): boolean {
  const v = o[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  invalid('قيمة غير صالحة', key);
}

export function oneOf<T extends string>(o: Obj, key: string, label: string, values: readonly T[]): T {
  const v = o[key];
  if (typeof v !== 'string' || !values.includes(v as T)) invalid(`${label} غير صالح`, key);
  return v as T;
}

export function optOneOf<T extends string>(o: Obj, key: string, label: string, values: readonly T[]): T | null {
  const v = o[key];
  if (v === undefined || v === null || v === '') return null;
  return oneOf(o, key, label, values);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuid(o: Obj, key: string, label: string): string {
  const v = o[key];
  if (typeof v !== 'string' || !UUID.test(v)) invalid(`${label} مطلوب`, key);
  return v;
}

export function optUuid(o: Obj, key: string, label: string): string | null {
  const v = o[key];
  if (v === undefined || v === null || v === '') return null;
  return uuid(o, key, label);
}

export function isUuid(v: string): boolean {
  return UUID.test(v);
}

/** تاريخ ووقت. إذا ما انبعت، الوقت الحالي */
export function date(o: Obj, key: string, label: string, fallbackNow = true): Date {
  const v = o[key];
  if ((v === undefined || v === null || v === '') && fallbackNow) return new Date();
  if (typeof v !== 'string') invalid(`${label} مطلوب`, key);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) invalid(`${label} غير صالح`, key);
  if (d.getTime() > Date.now() + 5 * 60 * 1000) invalid(`${label} ما بيصير يكون بالمستقبل`, key);
  return d;
}

export function arr(o: Obj, key: string, label: string, opts: { min?: number; max?: number } = {}): Obj[] {
  const v = o[key];
  if (!Array.isArray(v)) invalid(`${label} مطلوب`, key);
  if (opts.min !== undefined && v.length < opts.min) invalid(`لازم تضيف ${label} واحد على الأقل`, key);
  if (opts.max !== undefined && v.length > opts.max) invalid(`${label}: الحد الأقصى ${opts.max}`, key);
  return v.map((x, i) => {
    if (!x || typeof x !== 'object') invalid(`${label} رقم ${i + 1} غير صالح`, key);
    return x as Obj;
  });
}

/** فلاتر القوائم من query string */
export function listQuery(q: Record<string, unknown>) {
  const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
  const pageSize = Math.min(200, Math.max(1, Number.parseInt(String(q.pageSize ?? '25'), 10) || 25));
  const parseDate = (v: unknown, endOfDay: boolean): Date | undefined => {
    if (typeof v !== 'string' || !v) return undefined;
    const d = new Date(v.length === 10 ? `${v}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}` : v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  };
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    from: parseDate(q.from, false),
    to: parseDate(q.to, true),
    q: typeof q.q === 'string' && q.q.trim() ? q.q.trim() : undefined,
    status: typeof q.status === 'string' && q.status ? q.status : undefined,
  };
}
