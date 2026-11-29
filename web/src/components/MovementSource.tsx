import Link from 'next/link';
import type { Movement } from '@/lib/types';
import { processBase, PROCESS_LABEL, type ProcessType } from '@/lib/processing';

const PATHS: Record<string, string> = {
  purchase: '/purchases',
  sale: '/sales',
  opening: '/inventory/opening',
  count: '/inventory/counts',
};

const LABELS: Record<string, string> = {
  purchase: 'فاتورة شراء',
  sale: 'فاتورة مبيع',
  operation: 'عملية',
  opening: 'رصيد افتتاحي',
  count: 'جرد',
};

/** رابط للعملية الأصلية يلي عملت الحركة */
export function MovementSource({ m }: { m: Movement }) {
  const s = m.source;
  if (!s) return <span className="text-muted">—</span>;
  const base = PATHS[s.kind];
  const href =
    s.kind === 'operation' ? `${processBase(s.type ?? '')}/${s.id}` : base ? (s.kind === 'purchase' || s.kind === 'sale' ? `${base}/${s.id}` : base) : null;
  const text = (
    <>
      <span className="text-muted">{s.kind === 'operation' && s.type ? `عملية ${PROCESS_LABEL[s.type as ProcessType]}` : (LABELS[s.kind] ?? '')} </span>
      <span className="num font-semibold">{s.refNo}</span>
      {s.party && <span className="text-muted"> · {s.party}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="hover:underline">
      {text}
    </Link>
  ) : (
    <span>{text}</span>
  );
}
