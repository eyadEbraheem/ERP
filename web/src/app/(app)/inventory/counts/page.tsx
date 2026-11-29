'use client';

import { useState } from 'react';
import { Ban, ClipboardCheck } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtQty, fmtSyp, STATUS, toLocalInput, toNumber } from '@/lib/format';
import type { Dec, Material, SaveResult } from '@/lib/types';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Spinner, Textarea, cx } from '@/components/ui';
import { ConfirmDialog, Modal, useToast } from '@/components/ui/overlay';
import { InventoryTabs } from '@/components/InventoryTabs';
import { NumberInput } from '@/components/NumberInput';

interface Count {
  id: string;
  refNo: string;
  occurredAt: string;
  status: string;
  notes: string | null;
  lines: { id: string; material: { name: string }; systemQtyKg: Dec; countedQtyKg: Dec; diffKg: Dec; diffValue: Dec }[];
}

export default function CountsPage() {
  const can = useCan();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Count[]>('/inventory/counts');
  const materials = useApi<{ items: Material[] }>('/materials');
  const [open, setOpen] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = async (reason: string) => {
    if (!cancelId) return;
    setBusy(true);
    try {
      await api.post<SaveResult>(`/inventory/counts/${cancelId}/cancel`, { reason });
      toast.success('انلغى الجرد');
      setCancelId(null);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="المخزون والجرد"
        subtitle="بتدخل الكمية الفعلية الموجودة، والنظام بيسجّل الفرق كتسوية بمتوسط التكلفة"
        actions={
          can('inventory.count') && (
            <Button icon={<ClipboardCheck className="size-4" />} onClick={() => setOpen(true)}>
              جرد جديد
            </Button>
          )
        }
      />
      <InventoryTabs />
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : data && data.length === 0 ? (
        <Card>
          <EmptyState title="ما في جرد لسا" />
        </Card>
      ) : (
        <div className="space-y-4">
          {data?.map((c) => (
            <Card
              key={c.id}
              title={
                <span className="flex items-center gap-2">
                  <span className="num">{c.refNo}</span>
                  <Badge tone={c.status === 'ACTIVE' ? 'income' : 'expense'}>{STATUS[c.status]}</Badge>
                </span>
              }
              actions={
                <>
                  <span className="text-sm text-muted">{fmtDateTime(c.occurredAt)}</span>
                  {c.status === 'ACTIVE' && can('inventory.cancel') && (
                    <Button size="sm" variant="secondary" icon={<Ban className="size-4" />} onClick={() => setCancelId(c.id)}>
                      إلغاء
                    </Button>
                  )}
                </>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-max text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 text-start">المادة</th>
                      <th className="py-1 text-end">حسب النظام</th>
                      <th className="py-1 text-end">الفعلي</th>
                      <th className="py-1 text-end">الفرق</th>
                      <th className="py-1 text-end">قيمة الفرق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.lines.map((l) => (
                      <tr key={l.id} className="border-t border-line">
                        <td className="py-1.5 font-semibold">{l.material.name}</td>
                        <td className="num py-1.5 text-end">{fmtQty(l.systemQtyKg)}</td>
                        <td className="num py-1.5 text-end">{fmtQty(l.countedQtyKg)}</td>
                        <td className={cx('num py-1.5 text-end font-semibold', toNumber(l.diffKg) < 0 ? 'text-expense' : toNumber(l.diffKg) > 0 ? 'text-income' : '')}>
                          {fmtQty(l.diffKg)}
                        </td>
                        <td className="num py-1.5 text-end">{fmtSyp(l.diffValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {c.notes && <p className="mt-2 text-sm text-muted">{c.notes}</p>}
            </Card>
          ))}
        </div>
      )}

      <CountModal open={open} onClose={() => setOpen(false)} materials={materials.data?.items ?? []} onSaved={() => (reload(), materials.reload())} />
      <ConfirmDialog
        open={!!cancelId}
        title="إلغاء الجرد"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء"
        onClose={() => setCancelId(null)}
        onConfirm={cancel}
        message="رح تنعمل حركات عكسية للتسويات، والكميات بترجع متل ما كانت قبل الجرد."
      />
    </div>
  );
}

function CountModal({ open, onClose, materials, onSaved }: { open: boolean; onClose: () => void; materials: Material[]; onSaved: () => void }) {
  const toast = useToast();
  const [occurredAt, setOccurredAt] = useState(toLocalInput());
  const [notes, setNotes] = useState('');
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);

  const entries = Object.entries(counted).filter(([, v]) => v !== '');

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post<SaveResult>('/inventory/counts', {
        occurredAt: new Date(occurredAt).toISOString(),
        notes,
        idempotencyKey: key,
        lines: entries.map(([materialId, v]) => ({ materialId, countedQuantity: v, unit: materials.find((m) => m.id === materialId)?.displayUnit ?? 'KG' })),
      });
      toast.success(`انحفظ الجرد ${r.refNo}`);
      onSaved();
      onClose();
      setCounted({});
      setNotes('');
      setKey(newIdempotencyKey());
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="جرد جديد"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button onClick={save} loading={saving} disabled={entries.length === 0}>
            حفظ الجرد ({entries.length} مادة)
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="تاريخ الجرد" required>
          <Input type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} max={toLocalInput()} />
        </Field>
        <p className="text-sm text-muted">اكتب الكمية الفعلية بس للمواد يلي جردتها. الحقل الفاضي يعني ما انجردت.</p>
        <div className="divide-y divide-line rounded-lg border border-line">
          {materials.map((m) => {
            const v = counted[m.id] ?? '';
            const actualKg = toNumber(v) * (m.displayUnit === 'TON' ? 1000 : 1);
            const diff = v === '' ? null : actualKg - toNumber(m.currentQtyKg);
            return (
              <div key={m.id} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-12">
                <div className="font-semibold sm:col-span-4">{m.name}</div>
                <div className="num text-sm text-muted sm:col-span-3">بالنظام: {fmtQty(m.currentQtyKg, m.displayUnit)}</div>
                <div className="sm:col-span-3">
                  <NumberInput value={v} onValue={(x) => setCounted((c) => ({ ...c, [m.id]: x }))} placeholder={m.displayUnit === 'TON' ? 'طن' : 'كغ'} />
                </div>
                <div className={cx('num text-sm sm:col-span-2', diff === null ? '' : diff < 0 ? 'text-expense' : diff > 0 ? 'text-income' : 'text-muted')}>
                  {diff === null ? '' : `${diff > 0 ? '+' : ''}${fmtQty(diff, m.displayUnit)}`}
                </div>
              </div>
            );
          })}
        </div>
        <Field label="ملاحظات">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
