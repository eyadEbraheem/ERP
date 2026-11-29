'use client';

import { useEffect, useMemo, useState } from 'react';
import { DollarSign, Pencil, Plus, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage, useApi } from '@/lib/hooks';
import { useCan, useMe } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtNumber, MATERIAL_TYPES, toNumber } from '@/lib/format';
import type { Dec } from '@/lib/types';
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui';
import { Modal, useToast } from '@/components/ui/overlay';
import { DataTable } from '@/components/ui/table';
import { NumberInput } from '@/components/NumberInput';

type Tab = 'general' | 'rate' | 'services' | 'users' | 'roles' | 'audit';

export default function SettingsPage() {
  const can = useCan();
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'services', label: 'أسعار الخدمات', show: true },
    { id: 'general', label: 'الدفع الآجل', show: true },
    { id: 'rate', label: 'سعر الدولار الحالي', show: true },
    { id: 'users', label: 'المستخدمين', show: can('users.manage') },
    { id: 'roles', label: 'الأدوار والصلاحيات', show: can('users.manage') },
    { id: 'audit', label: 'سجل التدقيق', show: can('audit.view') },
  ];
  const [tab, setTab] = useState<Tab>('services');
  return (
    <div>
      <PageHeader title="الإعدادات" />
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cx(
                '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold',
                tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
      </div>
      {tab === 'services' && <ServicePricesTab />}
      {tab === 'general' && <CreditTab />}
      {tab === 'rate' && <RateTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'roles' && <RolesTab />}
      {tab === 'audit' && <AuditTab />}
    </div>
  );
}

// ───── الدفع الآجل ─────

function CreditTab() {
  const can = useCan();
  const toast = useToast();
  const { data, reload } = useApi<{ allowCredit: boolean }>('/settings/general');
  const [busy, setBusy] = useState(false);
  if (!data) return <Spinner />;
  const toggle = async () => {
    setBusy(true);
    try {
      await api.post('/settings/credit', { allowCredit: !data.allowCredit });
      toast.success(data.allowCredit ? 'انطفى الدفع الآجل' : 'اشتغل الدفع الآجل');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="الدفع الجزئي والآجل">
      <div className="max-w-2xl space-y-4 text-sm leading-7">
        <p>
          <b>مطفي (الافتراضي):</b> كل فاتورة شراء ومبيع وكل خدمة بتندفع كاملة وقتها، وما في ديون.
        </p>
        <p>
          <b>شغّال:</b> بيظهر بالفواتير حقل «المبلغ المدفوع». الباقي بيضل رصيد على الزبون أو للمورد، وبتقدر تسجّل دفعات لاحقة من صفحة الفاتورة.
          الصندوق بيتأثّر بالمدفوع فعلياً بس.
        </p>
        <p className="text-muted">ما فيك تطفيه إذا في فواتير عليها رصيد، لازم تسدّدها أول.</p>
        <div className="flex items-center gap-4">
          <Badge tone={data.allowCredit ? 'warn' : 'neutral'}>{data.allowCredit ? 'شغّال' : 'مطفي'}</Badge>
          {can('settings.edit') && (
            <Button variant={data.allowCredit ? 'secondary' : 'primary'} loading={busy} onClick={toggle}>
              {data.allowCredit ? 'إطفاء الدفع الآجل' : 'تشغيل الدفع الآجل'}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

// ───── أسعار الخدمات لكل مادة ─────

type Svc = 'SCREENING' | 'GRINDING' | 'MIXING';
const SVCS: { id: Svc; label: string }[] = [
  { id: 'SCREENING', label: 'غربلة' },
  { id: 'GRINDING', label: 'جرش' },
  { id: 'MIXING', label: 'خلط' },
];

interface PriceRow {
  id: string;
  name: string;
  type: string;
  SCREENING: Dec | null;
  GRINDING: Dec | null;
  MIXING: Dec | null;
  updatedAt: string | null;
}

function ServicePricesTab() {
  const can = useCan();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<PriceRow[]>('/settings/service-prices');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const editable = can('settings.edit');

  const original = (r: PriceRow, t: Svc) => (r[t] === null ? '' : String(toNumber(r[t])));
  const value = (r: PriceRow, t: Svc) => edits[`${r.id}:${t}`] ?? original(r, t);
  const changed = (data ?? []).flatMap((r) =>
    SVCS.filter((s) => edits[`${r.id}:${s.id}`] !== undefined && edits[`${r.id}:${s.id}`] !== original(r, s.id)).map((s) => ({
      materialId: r.id,
      serviceType: s.id,
      pricePerTon: edits[`${r.id}:${s.id}`] || null,
    })),
  );

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post<{ changed: number }>('/settings/service-prices', { items: changed });
      toast.success(`انحفظ ${r.changed} سعر`);
      setEdits({});
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const rows = (data ?? []).filter((r) => !q || r.name.includes(q));

  return (
    <Card
      title="أجرة الطن لخدمات الزبائن حسب المادة"
      actions={
        editable && (
          <Button onClick={save} loading={saving} disabled={changed.length === 0}>
            حفظ التغييرات{changed.length ? ` (${changed.length})` : ''}
          </Button>
        )
      }
    >
      <div className="mb-4 rounded-lg bg-blue-50 p-3 text-sm leading-7 text-primary">
        هالأسعار <b>لخدمات الزبائن بس</b>: لما زبون يجيب مادته للغربلة أو الجرش أو الخلط، النظام بيعبّي سعر الطن من هون، والمدير بيقدر يغيّره بالعملية.
        التصنيع لمواد المعمل ما إله أجرة. الأجور والمازوت بتنكتب بكل عملية إذا في. الحقل الفاضي يعني ما في سعر محدد، وبينكتب السعر وقت العملية.
        تغيير السعر ما بيغيّر العمليات القديمة.
      </div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن مادة" className="mb-3 max-w-xs" />
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-max text-sm">
          <thead className="bg-slate-50 text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-start">المادة</th>
              {SVCS.map((s) => (
                <th key={s.id} className="px-3 py-2 text-start">
                  {s.label} (ل.س / طن)
                </th>
              ))}
              <th className="px-3 py-2 text-start">آخر تعديل</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="px-3 py-2">
                  <span className="font-semibold">{r.name}</span>
                  <span className="ms-2 text-xs text-muted">{MATERIAL_TYPES[r.type]}</span>
                </td>
                {SVCS.map((s) => {
                  const k = `${r.id}:${s.id}`;
                  const dirty = edits[k] !== undefined && edits[k] !== original(r, s.id);
                  return (
                    <td key={s.id} className="px-3 py-1.5">
                      {editable ? (
                        <div className={cx('w-40 rounded-lg', dirty && 'ring-2 ring-warn/50')}>
                          <NumberInput value={value(r, s.id)} onValue={(v) => setEdits((x) => ({ ...x, [k]: v }))} placeholder="—" />
                        </div>
                      ) : (
                        <span className="num">{r[s.id] === null ? '—' : fmtNumber(r[s.id])}</span>
                      )}
                    </td>
                  );
                })}
                <td className="px-3 py-2 text-muted">{fmtDate(r.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ───── سعر الدولار الحالي ─────

function RateTab() {
  const can = useCan();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{
    current: { rate: Dec; enteredAt: string; createdByName: string | null } | null;
    history: { id: string; rate: Dec; enteredAt: string; createdByName: string | null; notes: string | null }[];
  }>('/settings/exchange-rate');
  const [rate, setRate] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.post('/settings/exchange-rate', { rate });
      toast.success('انحفظ سعر الدولار الحالي');
      setRate('');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="السعر الحالي للمقارنة">
        <div className="mb-4 rounded-lg bg-blue-50 p-3 text-sm leading-7 text-primary">
          هالسعر <b>للعرض والمقارنة بس</b>. بيستعمله النظام ليعرض القيمة التقديرية الحالية للفواتير بالدولار. ما بيتعبّى بأي فاتورة، وما بيغيّر أي حساب أو قيمة تاريخية.
        </div>
        {data?.current ? (
          <div className="mb-4">
            <div className="num text-3xl font-extrabold">{fmtNumber(data.current.rate)} ل.س</div>
            <div className="mt-1 text-xs text-muted">
              انحفظ {fmtDateTime(data.current.enteredAt)} · {data.current.createdByName}
            </div>
          </div>
        ) : (
          <p className="mb-4 text-sm text-muted">ما في سعر مدخل لسا.</p>
        )}
        {can('settings.exchange_rate') && (
          <div className="flex items-end gap-2">
            <Field label="سعر الدولار اليوم" className="flex-1">
              <NumberInput value={rate} onValue={setRate} placeholder="مثلاً 17000" />
            </Field>
            <Button onClick={save} loading={saving} disabled={!rate} icon={<DollarSign className="size-4" />}>
              حفظ
            </Button>
          </div>
        )}
      </Card>
      <Card title="الأسعار السابقة" className="lg:col-span-2">
        <DataTable
          rows={data?.history ?? []}
          rowKey={(r) => r.id}
          columns={[
            { key: 'rate', header: 'السعر', render: (r) => <span className="num font-semibold">{fmtNumber(r.rate)} ل.س</span> },
            { key: 'date', header: 'التاريخ', render: (r) => fmtDateTime(r.enteredAt) },
            { key: 'by', header: 'أدخله', render: (r) => r.createdByName ?? '—' },
          ]}
        />
      </Card>
    </div>
  );
}

// ───── المستخدمين ─────

interface UserRow {
  id: string;
  username: string;
  fullName: string;
  active: boolean;
  lastLoginAt: string | null;
  role: { id: string; code: string; name: string };
}
interface RoleRow {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
  permissions: string[];
  _count: { users: number };
}

function UsersTab() {
  const me = useMe();
  const toast = useToast();
  const users = useApi<UserRow[]>('/users');
  const roles = useApi<RoleRow[]>('/roles');
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const [form, setForm] = useState({ username: '', fullName: '', password: '', roleId: '', active: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!edit) return;
    if (edit === 'new') setForm({ username: '', fullName: '', password: '', roleId: roles.data?.find((r) => !r.isSystem)?.id ?? '', active: true });
    else setForm({ username: edit.username, fullName: edit.fullName, password: '', roleId: edit.role.id, active: edit.active });
  }, [edit, roles.data]);

  const save = async () => {
    setSaving(true);
    try {
      if (edit === 'new') await api.post('/users', form);
      else if (edit) await api.patch(`/users/${edit.id}`, { ...form, password: form.password || undefined });
      toast.success('انحفظ');
      setEdit(null);
      users.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (users.loading && !users.data) return <Spinner />;
  if (users.error) return <ErrorBox message={users.error} />;

  return (
    <Card title="المستخدمين" actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>مستخدم جديد</Button>}>
      <DataTable
        rows={users.data ?? []}
        rowKey={(u) => u.id}
        columns={[
          { key: 'name', header: 'الاسم', render: (u) => <span className="font-semibold">{u.fullName}{u.id === me.id && <span className="ms-2 text-xs text-muted">(أنت)</span>}</span> },
          { key: 'user', header: 'اسم الدخول', render: (u) => <span className="num">{u.username}</span> },
          { key: 'role', header: 'الدور', render: (u) => <Badge tone={u.role.code === 'ADMIN' ? 'primary' : 'neutral'}>{u.role.name}</Badge> },
          { key: 'active', header: 'الحالة', render: (u) => <Badge tone={u.active ? 'income' : 'expense'}>{u.active ? 'فعّال' : 'موقوف'}</Badge> },
          { key: 'last', header: 'آخر دخول', render: (u) => <span className="text-muted">{fmtDateTime(u.lastLoginAt)}</span> },
          { key: 'edit', header: '', render: (u) => <Button variant="ghost" size="sm" icon={<Pencil className="size-4" />} onClick={() => setEdit(u)} aria-label="تعديل" /> },
        ]}
      />
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit === 'new' ? 'مستخدم جديد' : 'تعديل مستخدم'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              إلغاء
            </Button>
            <Button onClick={save} loading={saving}>
              حفظ
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم الكامل" required>
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </Field>
          <Field label="اسم الدخول" required hint="أحرف إنجليزية وأرقام">
            <Input value={form.username} disabled={edit !== 'new'} onChange={(e) => setForm({ ...form, username: e.target.value })} dir="ltr" />
          </Field>
          <Field label={edit === 'new' ? 'كلمة السر' : 'كلمة سر جديدة (اختياري)'} required={edit === 'new'} hint="8 أحرف على الأقل، فيها أحرف وأرقام">
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} dir="ltr" autoComplete="new-password" />
          </Field>
          <Field label="الدور" required>
            <Select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              {(roles.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          {edit !== 'new' && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              فعّال (الموقوف ما بيقدر يدخل)
            </label>
          )}
        </div>
      </Modal>
    </Card>
  );
}

// ───── الأدوار والصلاحيات ─────

interface Perm {
  code: string;
  module: string;
  action: string;
  description: string;
}

function RolesTab() {
  const toast = useToast();
  const roles = useApi<RoleRow[]>('/roles');
  const perms = useApi<Perm[]>('/roles/permissions');
  const [edit, setEdit] = useState<RoleRow | 'new' | null>(null);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => {
    const g = new Map<string, Perm[]>();
    for (const p of perms.data ?? []) g.set(p.module, [...(g.get(p.module) ?? []), p]);
    return [...g.entries()];
  }, [perms.data]);

  useEffect(() => {
    if (!edit) return;
    setName(edit === 'new' ? '' : edit.name);
    setSelected(new Set(edit === 'new' ? [] : edit.permissions));
  }, [edit]);

  const toggle = (code: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });

  const save = async () => {
    setSaving(true);
    try {
      const body = { name, permissions: [...selected] };
      if (edit === 'new') await api.post('/roles', body);
      else if (edit) await api.patch(`/roles/${edit.id}`, body);
      toast.success('انحفظ الدور');
      setEdit(null);
      roles.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (roles.loading && !roles.data) return <Spinner />;
  if (roles.error) return <ErrorBox message={roles.error} />;

  return (
    <Card title="الأدوار" actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>دور جديد</Button>}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(roles.data ?? []).map((r) => (
          <div key={r.id} className="rounded-lg border border-line p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold">
                <ShieldCheck className="size-4 text-primary" />
                {r.name}
              </span>
              {!r.isSystem && <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEdit(r)} aria-label="تعديل" />}
            </div>
            <div className="text-xs text-muted">
              {r.isSystem ? 'كل الصلاحيات' : `${r.permissions.length} صلاحية`} · {r._count.users} مستخدم
            </div>
          </div>
        ))}
      </div>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        size="lg"
        title={edit === 'new' ? 'دور جديد' : 'تعديل الدور'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              إلغاء
            </Button>
            <Button onClick={save} loading={saving}>
              حفظ
            </Button>
          </>
        }
      >
        <Field label="اسم الدور" required className="mb-4">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: أمين مستودع" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map(([mod, list]) => (
            <div key={mod} className="rounded-lg border border-line p-3">
              <div className="mb-2 text-sm font-bold">{list[0].description.split(':')[0]}</div>
              {list.map((p) => (
                <label key={p.code} className="flex items-center gap-2 py-0.5 text-sm">
                  <input type="checkbox" checked={selected.has(p.code)} onChange={() => toggle(p.code)} />
                  {p.description.split(': ')[1]}
                </label>
              ))}
            </div>
          ))}
        </div>
      </Modal>
    </Card>
  );
}

// ───── سجل التدقيق ─────

function AuditTab() {
  const { data, error, loading } = useApi<{ items: { id: string; occurredAt: string; action: string; entity: string; entityId: string | null; reason: string | null; user: { fullName: string } | null }[] }>(
    '/audit?pageSize=200',
  );
  const ACTIONS: Record<string, string> = { create: 'إنشاء', update: 'تعديل', cancel: 'إلغاء', replace: 'تعديل بالاستبدال', login: 'دخول', login_failed: 'محاولة دخول فاشلة' };
  const ENTITIES: Record<string, string> = {
    PurchaseInvoice: 'فاتورة شراء',
    SalesInvoice: 'فاتورة مبيع',
    Material: 'مادة',
    Supplier: 'مورد',
    Customer: 'زبون',
    User: 'مستخدم',
    Role: 'دور',
    OpeningBalance: 'رصيد افتتاحي',
    StockCount: 'جرد',
    ExchangeRateReference: 'سعر الدولار',
    ServicePrice: 'سعر خدمة',
    Payment: 'دفعة',
    OwnerCashEntry: 'إيداع/سحب',
    Setting: 'إعدادات',
    ProcessingOperation: 'عملية تصنيع',
  };
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  return (
    <Card title="آخر 200 عملية">
      <DataTable
        rows={data?.items ?? []}
        rowKey={(r) => r.id}
        search={(r) => `${r.user?.fullName ?? ''} ${ENTITIES[r.entity] ?? r.entity} ${ACTIONS[r.action] ?? r.action}`}
        pageSize={50}
        columns={[
          { key: 'date', header: 'الوقت', render: (r) => <span className="text-muted">{fmtDateTime(r.occurredAt)}</span> },
          { key: 'user', header: 'المستخدم', render: (r) => r.user?.fullName ?? '—' },
          { key: 'action', header: 'العملية', render: (r) => <Badge tone={r.action === 'cancel' || r.action === 'login_failed' ? 'expense' : r.action === 'replace' ? 'warn' : 'neutral'}>{ACTIONS[r.action] ?? r.action}</Badge> },
          { key: 'entity', header: 'على', render: (r) => ENTITIES[r.entity] ?? r.entity },
          { key: 'reason', header: 'السبب', render: (r) => <span className="text-muted">{r.reason ?? ''}</span> },
        ]}
      />
    </Card>
  );
}
