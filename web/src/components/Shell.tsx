'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Blend,
  Bot,
  Boxes,
  ChartColumn,
  Filter,
  Fuel,
  HardHat,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Wheat,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { AuthProvider } from '@/lib/auth';
import type { Me } from '@/lib/types';
import { Spinner, cx } from './ui';

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  permission?: string;
  /** القسم لسا ما انبنى: رقم المرحلة */
  phase?: number;
}

const NAV: NavItem[] = [
  { href: '/', label: 'لوحة التحكم', icon: <LayoutDashboard className="size-5" />, permission: 'dashboard.view' },
  { href: '/purchases', label: 'المشتريات', icon: <ShoppingCart className="size-5" />, permission: 'purchases.view' },
  { href: '/sales', label: 'المبيعات', icon: <Receipt className="size-5" />, permission: 'sales.view' },
  { href: '/inventory', label: 'المخزون والجرد', icon: <Boxes className="size-5" />, permission: 'materials.view' },
  { href: '/screening', label: 'الغربال', icon: <Filter className="size-5" />, permission: 'processing.view' },
  { href: '/grinding', label: 'الجاروشة والخلاط', icon: <Blend className="size-5" />, permission: 'processing.view' },
  { href: '/wages', label: 'كشف أجور العمال', icon: <HardHat className="size-5" />, permission: 'wages.view' },
  { href: '/operating', label: 'تكاليف التشغيل', icon: <Fuel className="size-5" />, permission: 'operating.view' },
  { href: '/cash', label: 'الصندوق', icon: <Wallet className="size-5" />, permission: 'cash.view' },
  { href: '/suppliers', label: 'الموردون', icon: <Truck className="size-5" />, permission: 'suppliers.view' },
  { href: '/customers', label: 'الزبائن', icon: <Users className="size-5" />, permission: 'customers.view' },
  { href: '/reports', label: 'التقارير', icon: <ChartColumn className="size-5" />, permission: 'reports.view' },
  { href: '/assistant', label: 'المساعد الذكي', icon: <Bot className="size-5" />, phase: 6 },
  { href: '/settings', label: 'الإعدادات', icon: <Settings className="size-5" />, permission: 'settings.view' },
];

export function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    api
      .get<Me>('/auth/me')
      .then(setMe)
      .catch(() => router.replace(`/login?next=${encodeURIComponent(pathname)}`));
    // مرة وحدة عند الفتح
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  if (!me) return <Spinner label="عم يتحقق من تسجيل الدخول…" />;

  const can = (p?: string) => !p || me.isAdmin || me.permissions.includes(p);
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    router.replace('/login');
  };

  const nav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
      {NAV.filter((n) => n.phase || can(n.permission)).map((n) =>
        n.phase ? (
          <div
            key={n.href}
            title={`قيد التطوير — المرحلة ${n.phase}`}
            className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-white/35"
          >
            {n.icon}
            <span className="flex-1">{n.label}</span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px]">قريباً</span>
          </div>
        ) : (
          <Link
            key={n.href}
            href={n.href}
            className={cx(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition',
              isActive(n.href) ? 'bg-white/12 text-white' : 'text-white/75 hover:bg-white/8 hover:text-white',
            )}
          >
            {n.icon}
            {n.label}
          </Link>
        ),
      )}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-3 px-5 py-5">
      <div className="rounded-xl bg-white/10 p-2">
        <Wheat className="size-6 text-amber-300" />
      </div>
      <div>
        <div className="text-base font-extrabold text-white">FeedMaster</div>
        <div className="text-xs text-white/60">إدارة معمل الأعلاف</div>
      </div>
    </div>
  );

  const userBox = (
    <div className="border-t border-white/10 p-4">
      <div className="mb-3 text-sm">
        <div className="font-semibold text-white">{me.fullName}</div>
        <div className="text-xs text-white/60">{me.isAdmin ? 'مدير' : 'موظف'} · {me.username}</div>
      </div>
      <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-white/75 hover:bg-white/8 hover:text-white">
        <LogOut className="size-4" />
        تسجيل الخروج
      </button>
    </div>
  );

  return (
    <AuthProvider me={me}>
      <div className="min-h-screen lg:flex">
        {/* القائمة الجانبية على الكمبيوتر */}
        <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy-900 lg:flex">
          {brand}
          {nav}
          {userBox}
        </aside>

        {/* الشريط العلوي على الموبايل والتابلت */}
        <div className="no-print sticky top-0 z-40 flex items-center justify-between bg-navy-900 px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2 text-white">
            <Wheat className="size-5 text-amber-300" />
            <span className="font-extrabold">FeedMaster</span>
          </div>
          <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-white" aria-label="القائمة">
            <Menu className="size-6" />
          </button>
        </div>
        {open && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div className="absolute inset-0 bg-navy-950/50" onClick={() => setOpen(false)} />
            <aside className="relative flex h-full w-72 max-w-[85vw] flex-col bg-navy-900">
              <button onClick={() => setOpen(false)} className="absolute end-3 top-4 rounded-lg p-1 text-white/70" aria-label="إغلاق">
                <X className="size-5" />
              </button>
              {brand}
              {nav}
              {userBox}
            </aside>
          </div>
        )}

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </AuthProvider>
  );
}
