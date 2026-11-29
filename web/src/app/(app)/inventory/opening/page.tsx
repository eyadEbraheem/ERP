'use client';

import { useState } from 'react';
import { Ban, Plus, Trash2 } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtQty, fmtSyp, STATUS, toLocalInput, toNumber, UNITS } from '@/lib/format';
import type { Dec, Material, SaveResult, Unit } from '@/lib/types';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Select, Spinner, Textarea } from '@/components/ui';
import { ConfirmDialog, Modal, useToast } from '@/components/ui/overlay';
import { InventoryTabs } from '@/components/InventoryTabs';
import { NumberInput } from '@/components/NumberInput';

interface Opening {
  id: string;
  refNo: string;
  occurredAt: string;
  createdAt: string;
  cashAmount: Dec | null;
  notes: string | null;
  status: string;
  lines: { id: string; material: { name: string }; quantityKg: Dec; displayUnit: Unit; unitCostPerKg: Dec }[];
}

interface Line {
  key: string;
  materialId: string;
  quantity: string;
  unit: Unit;
  unitCost: string;
}

export default function OpeningPage() {
  const can = useCan();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Opening[]>('/inventory/openings');
  const materials = useApi<{ items: Material[] }>('/materials');
  const [open, setOpen] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = async (reason: string) => {
    if (!cancelId) return;
    setBusy(true);
    try {
      const r = await api.post<SaveResult>(`/inventory/openings/${cancelId}/cancel`, { reason });
      toast.success('انلغى الرصيد الافتتاحي');
      if (r.negativeStock.length) toast.warn(`صارت كمية سالبة: ${r.negativeStock.map((n) => n.name).join('، ')}`);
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
        subtitle="الرصيد الافتتاحي اختياري: الكميات والصندوق يلي كانوا موجودين قبل ما تبلّش تستعمل النظام. ما بيدخل بتقارير المشتريات."
        actions={
          can('inventory.opening') && (
            <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
              إدخال رصيد افتتاحي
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
          <EmptyState title="ما في رصيد افتتاحي" hint="النظام شغّال من الصفر. إذا عندك بضاعة أو مصاري موجودة من قبل، فيك تدخلها هون بأي وقت." />
        </Card>
      ) : (
        <div className="space-y-4">
          {data?.map((o) => (
            <Card
              key={o.id}
              title={
                <span className="flex items-center gap-2">
                  <span className="num">{o.refNo}</span>
                  <Badge tone={o.status === 'ACTIVE' ? 'income' : 'expense'}>{STATUS[o.status]}</Badge>
                </span>
              }
              actions={
                <>
                  <span className="text-sm text-muted">بتاريخ {fmtDateTime(o.occurredAt)} · انسجّل {fmtDateTime(o.createdAt)}</span>
                  {o.status === 'ACTIVE' && can('inventory.cancel') && (
                    <Button size="sm" variant="secondary" icon={<Ban className="size-4" />} onClick={() => setCancelId(o.id)}>
                      إلغاء
                    </Button>
                  )}
                </>
              }
            >
              <div className="space-y-1 text-sm">
                {o.cashAmount && (
                  <div>
                    رصيد الصندوق: <b className="num">{fmtSyp(o.cashAmount)}</b>
                  </div>
                )}
                {o.lines.map((l) => (
                  <div key={l.id} className="flex flex-wrap gap-x-4">
                    <span className="font-semibold">{l.material.name}</span>
                    <span className="num">{fmtQty(l.quantityKg, l.displayUnit)}</span>
                    <span className="num text-muted">
                      تكلفة {fmtNumber(l.unitCostPerKg, 2)} ل.س/كغ · القيمة {fmtSyp(toNumber(l.quantityKg) * toNumber(l.unitCostPerKg))}
                    </span>
                  </div>
                ))}
                {o.notes && <div className="text-muted">{o.notes}</div>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <OpeningModal open={open} onClose={() => setOpen(false)} materials={materials.data?.items ?? []} onSaved={reload} />
      <ConfirmDialog
        open={!!cancelId}
        title="إلغاء الرصيد الافتتاحي"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء"
        onClose={() => setCancelId(null)}
        onConfirm={cancel}
        message="رح تنعمل حركات عكسية للكميات والصندوق، والتكاليف بعدها بتنحسب من جديد."
      />
    </div>
  );
}

function OpeningModal({ open, onClose, materials, onSaved }: { open: boolean; onClose: () => void; materials: Material[]; onSaved: () => void }) {
  const toast = useToast();
  const blank = (): Line => ({ key: newIdempotencyKey(), materialId: '', quantity: '', unit: 'TON', unitCost: '' });
  const [occurredAt, setOccurredAt] = useState(toLocalInput());
  const [cash, setCash] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);

  const set = (k: string, p: Partial<Line>) => setLines((xs) => xs.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const used = lines.filter((l) => l.materialId);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post<SaveResult>('/inventory/openings', {
        occurredAt: new Date(occurredAt).toISOString(),
        cashAmount: cash || null,
        notes,
        idempotencyKey: key,
        lines: used.map((l) => ({ materialId: l.materialId, quantity: l.quantity, unit: l.unit, unitCost: l.unitCost })),
      });
      toast.success(`انحفظ الرصيد الافتتاحي ${r.refNo}`);
      onSaved();
      onClose();
      setLines([blank()]);
      setCash('');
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
      title="إدخال رصيد افتتاحي"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button onClick={save} loading={saving}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="تاريخ الرصيد" required hint="عادة اليوم يلي بلّشت فيه تستعمل النظام">
            <Input type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} max={toLocalInput()} />
          </Field>
          <Field label="رصيد الصندوق (اختياري)" hint="المصاري الموجودة بالصندوق وقتها">
            <NumberInput value={cash} onValue={setCash} />
          </Field>
        </div>
        <div className="space-y-3">
          {lines.map((l) => (
            <div key={l.key} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-12">
              <Field label="المادة" className="sm:col-span-4">
                <Select
                  value={l.materialId}
                  onChange={(e) => set(l.key, { materialId: e.target.value, unit: materials.find((m) => m.id === e.target.value)?.displayUnit ?? l.unit })}
                >
                  <option value="">— اختار —</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="الكمية" className="sm:col-span-2">
                <NumberInput value={l.quantity} onValue={(v) => set(l.key, { quantity: v })} />
              </Field>
              <Field label="الوحدة" className="sm:col-span-2">
                <Select value={l.unit} onChange={(e) => set(l.key, { unit: e.target.value as Unit })}>
                  <option value="KG">كغ</option>
                  <option value="TON">طن</option>
                </Select>
              </Field>
              <Field label={`التكلفة لل${UNITS[l.unit]}`} className="sm:col-span-3">
                <NumberInput value={l.unitCost} onValue={(v) => set(l.key, { unitCost: v })} />
              </Field>
              <div className="flex items-end sm:col-span-1">
                <Button variant="ghost" size="sm" icon={<Trash2 className="size-4 text-expense" />} onClick={() => setLines((xs) => (xs.length > 1 ? xs.filter((x) => x.key !== l.key) : [blank()]))} aria-label="حذف" />
              </div>
            </div>
          ))}
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setLines((xs) => [...xs, blank()])}>
            إضافة مادة
          </Button>
        </div>
        <Field label="ملاحظات">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
