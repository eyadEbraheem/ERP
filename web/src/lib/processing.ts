export type ProcessType = 'SCREENING' | 'GRINDING' | 'MIXING';

export const PROCESS_LABEL: Record<ProcessType, string> = { SCREENING: 'غربلة', GRINDING: 'جرش', MIXING: 'خلط' };
export const MACHINE_FOR: Record<ProcessType, string> = { SCREENING: 'SCREENER', GRINDING: 'GRINDER', MIXING: 'MIXER' };

/** كل عملية إلها صفحة القسم تبعها */
export function processBase(type: string): string {
  return type === 'SCREENING' ? '/screening' : '/grinding';
}

export function fmtDuration(minutes: number | null | undefined): string {
  const m = minutes ?? 0;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} دقيقة`;
  return r ? `${h} ساعة و${r} دقيقة` : `${h} ساعة`;
}
