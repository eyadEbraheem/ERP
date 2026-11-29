'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { EmptyState, Input, cx } from './index';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** قيمة الترتيب. بدونها العمود ما بيترتّب */
  sort?: (row: T) => string | number;
  align?: 'start' | 'end' | 'center';
  className?: string;
}

/**
 * جدول مع بحث وترتيب وتقسيم صفحات (على المتصفح).
 * للقوائم الكبيرة (الفواتير، الحركات) الصفحات بتنعمل بالخادم بـ <ServerPager>.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  search,
  searchPlaceholder = 'بحث…',
  pageSize = 25,
  empty,
  rowClassName,
  toolbar,
  footer,
  onRowClick,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  search?: (row: T) => string;
  searchPlaceholder?: string;
  pageSize?: number;
  empty?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
  toolbar?: ReactNode;
  footer?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const [q, setQ] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    let out = rows;
    if (search && q.trim()) {
      const needle = q.trim().toLowerCase();
      out = out.filter((r) => search(r).toLowerCase().includes(needle));
    }
    const col = columns.find((c) => c.key === sortKey);
    if (col?.sort) {
      const s = col.sort;
      out = [...out].sort((a, b) => {
        const x = s(a);
        const y = s(b);
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar');
        return dir === 'asc' ? c : -c;
      });
    }
    return out;
  }, [rows, q, sortKey, dir, columns, search]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) setDir(dir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setDir('asc');
    }
  };

  return (
    <div>
      {(search || toolbar) && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          {search && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted" />
              <Input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
                className="ps-9"
              />
            </div>
          )}
          {toolbar}
        </div>
      )}
      <TableShell columns={columns} sortKey={sortKey} dir={dir} onSort={toggleSort}>
        {visible.map((r) => (
          <tr
            key={rowKey(r)}
            onClick={onRowClick ? () => onRowClick(r) : undefined}
            className={cx('border-t border-line', onRowClick && 'cursor-pointer hover:bg-slate-50', rowClassName?.(r))}
          >
            {columns.map((c) => (
              <td key={c.key} className={cx('px-3 py-2.5 align-middle', alignClass(c.align), c.className)}>
                {c.render(r)}
              </td>
            ))}
          </tr>
        ))}
      </TableShell>
      {filtered.length === 0 && (empty ?? <EmptyState title="ما في بيانات" />)}
      {footer}
      {pages > 1 && <Pager page={current} pages={pages} total={filtered.length} onPage={setPage} />}
    </div>
  );
}

function alignClass(a?: 'start' | 'end' | 'center') {
  return a === 'end' ? 'text-end' : a === 'center' ? 'text-center' : 'text-start';
}

export function TableShell<T>({
  columns,
  children,
  sortKey,
  dir,
  onSort,
}: {
  columns: Column<T>[];
  children: ReactNode;
  sortKey?: string | null;
  dir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-max text-sm">
        <thead className="bg-slate-50 text-xs text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cx('whitespace-nowrap px-3 py-2.5 font-semibold', alignClass(c.align))}>
                {c.sort && onSort ? (
                  <button onClick={() => onSort(c.key)} className="inline-flex items-center gap-1 hover:text-ink">
                    {c.header}
                    {sortKey === c.key ? (
                      dir === 'asc' ? (
                        <ArrowUp className="size-3.5" />
                      ) : (
                        <ArrowDown className="size-3.5" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3.5 opacity-40" />
                    )}
                  </button>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return (
    <div className="no-print mt-3 flex items-center justify-between text-sm text-muted">
      <span>المجموع: {total.toLocaleString('en-US')}</span>
      <div className="flex items-center gap-2">
        <button
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="rounded-lg border border-line bg-white p-1.5 disabled:opacity-40"
          aria-label="السابق"
        >
          <ChevronRight className="size-4" />
        </button>
        <span className="num">
          {page} / {pages}
        </span>
        <button
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          className="rounded-lg border border-line bg-white p-1.5 disabled:opacity-40"
          aria-label="التالي"
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** جدول بيانات صفحاته من الخادم */
export function ServerTable<T>({
  rows,
  columns,
  rowKey,
  page,
  pageSize,
  total,
  onPage,
  sortKey,
  dir,
  onSort,
  empty,
  rowClassName,
  onRowClick,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  sortKey?: string;
  dir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  empty?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
  onRowClick?: (row: T) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div>
      <TableShell columns={columns} sortKey={sortKey} dir={dir} onSort={onSort}>
        {rows.map((r) => (
          <tr
            key={rowKey(r)}
            onClick={onRowClick ? () => onRowClick(r) : undefined}
            className={cx('border-t border-line', onRowClick && 'cursor-pointer hover:bg-slate-50', rowClassName?.(r))}
          >
            {columns.map((c) => (
              <td key={c.key} className={cx('px-3 py-2.5 align-middle', alignClass(c.align), c.className)}>
                {c.render(r)}
              </td>
            ))}
          </tr>
        ))}
      </TableShell>
      {rows.length === 0 && (empty ?? <EmptyState title="ما في بيانات" />)}
      {total > pageSize && <Pager page={page} pages={pages} total={total} onPage={onPage} />}
    </div>
  );
}
