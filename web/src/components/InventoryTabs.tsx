'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from './ui';

const TABS = [
  { href: '/inventory', label: 'المواد والمخزون' },
  { href: '/inventory/movements', label: 'سجل الحركات' },
  { href: '/inventory/opening', label: 'الرصيد الافتتاحي' },
  { href: '/inventory/counts', label: 'الجرد والتسوية' },
];

export function InventoryTabs() {
  const path = usePathname();
  return (
    <div className="no-print mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={cx(
            '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold',
            path === t.href ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
