/**
 * تنسيق الأرقام والتواريخ. الأرقام لاتينية مع فواصل الآلاف.
 * القيم بتجي من الـ API كنصوص (Decimal)، فمنحوّلها بس للعرض.
 */

type Num = string | number | null | undefined;

export function toNumber(v: Num): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function fmtNumber(v: Num, maxDigits = 2, minDigits = 0): string {
  return toNumber(v).toLocaleString('en-US', { maximumFractionDigits: maxDigits, minimumFractionDigits: minDigits });
}

/** مبلغ بالليرة */
export function fmtSyp(v: Num): string {
  return `${fmtNumber(v, 2)} ل.س`;
}

export function fmtUsd(v: Num): string {
  return `$${fmtNumber(v, 2, 2)}`;
}

/** كمية من الكيلو للوحدة المطلوبة */
export function fmtQty(kg: Num, unit: 'KG' | 'TON' = 'KG'): string {
  const n = toNumber(kg);
  return unit === 'TON' ? `${fmtNumber(n / 1000, 3)} طن` : `${fmtNumber(n, 3)} كغ`;
}

/** تكلفة الكيلو والطن مع بعض */
export function fmtCostKgTon(perKg: Num): string {
  const n = toNumber(perKg);
  return `${fmtNumber(n, 2)} / كغ · ${fmtNumber(n * 1000, 0)} / طن`;
}

export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = typeof v === 'string' ? new Date(v) : v;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = typeof v === 'string' ? new Date(v) : v;
  return `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** قيمة لحقل datetime-local بالتوقيت المحلي */
export function toLocalInput(d: Date | string = new Date()): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

export function toDateInput(d: Date = new Date()): string {
  return toLocalInput(d).slice(0, 10);
}

export function isNegative(v: Num): boolean {
  return toNumber(v) < 0;
}

/** تحويل الأرقام العربية لأرقام لاتينية وقت الكتابة */
export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/,/g, '');
}

export const MATERIAL_TYPES: Record<string, string> = { RAW: 'خام', PROCESSED: 'معالجة', FINAL: 'منتج نهائي' };
export const UNITS: Record<string, string> = { KG: 'كغ', TON: 'طن' };
export const STATUS: Record<string, string> = { ACTIVE: 'فعّالة', CANCELLED: 'ملغاة', REPLACED: 'معدّلة' };
export const MOVEMENT_TYPES: Record<string, string> = {
  OPENING: 'رصيد افتتاحي',
  PURCHASE: 'شراء',
  SALE: 'مبيع',
  PROCESS_CONSUME: 'استهلاك تصنيع',
  PROCESS_OUTPUT: 'ناتج تصنيع',
  ADJUSTMENT: 'تسوية جرد',
};
export const CASH_CATEGORIES: Record<string, string> = {
  SALE_RECEIPT: 'قبض مبيعات',
  SERVICE_RECEIPT: 'قبض خدمات',
  PURCHASE_PAYMENT: 'دفع مشتريات',
  WAGES: 'أجور عمال',
  DIESEL: 'مازوت',
  OTHER_OPERATING: 'تكاليف تشغيل',
  OPENING: 'رصيد افتتاحي',
  OWNER_DEPOSIT: 'إيداع صاحب المعمل',
  OWNER_WITHDRAWAL: 'سحب صاحب المعمل',
};
