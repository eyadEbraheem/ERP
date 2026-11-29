'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { errorField, errorMessage } from '@/lib/hooks';
import { toNumber } from '@/lib/format';
import type { Material, Unit } from '@/lib/types';
import { Button, Field, Input, Select, Textarea } from './ui';
import { Modal, useToast } from './ui/overlay';
import { NumberInput } from './NumberInput';

/** إضافة أو تعديل مادة */
export function MaterialModal({
  open,
  material,
  onClose,
  onSaved,
}: {
  open: boolean;
  material?: Material | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [type, setType] = useState('RAW');
  const [unit, setUnit] = useState<Unit>('KG');
  const [minStock, setMinStock] = useState('');
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName(material?.name ?? '');
    setType(material?.type ?? 'RAW');
    setUnit(material?.displayUnit ?? 'KG');
    const min = toNumber(material?.minStockKg);
    setMinStock(material && min > 0 ? String(material.displayUnit === 'TON' ? min / 1000 : min) : '');
    setNotes(material?.notes ?? '');
    setActive(material?.active ?? true);
  }, [open, material]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = { name, type, displayUnit: unit, minStock: minStock || null, notes, active };
      if (material) await api.patch(`/materials/${material.id}`, body);
      else await api.post('/materials', body);
      toast.success(material ? 'انحفظ التعديل' : `انضافت المادة «${name}»`);
      onSaved();
      onClose();
    } catch (e) {
      setError({ field: errorField(e), message: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={material ? `تعديل «${material.name}»` : 'إضافة مادة جديدة'}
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اسم المادة" required error={error?.field === 'name' ? error.message : null} className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: شعير مجروش" autoFocus />
        </Field>
        <Field label="نوع المادة" required>
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="RAW">خام</option>
            <option value="PROCESSED">معالجة (مجروش، مغربل…)</option>
            <option value="FINAL">منتج نهائي (خلطة…)</option>
          </Select>
        </Field>
        <Field label="وحدة العرض" required hint="الكميات بتنحفظ بالكيلو دايماً، وهي الوحدة يلي بتنعرض فيها">
          <Select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            <option value="KG">كيلوغرام</option>
            <option value="TON">طن</option>
          </Select>
        </Field>
        <Field label={`حد التنبيه الأدنى (${unit === 'TON' ? 'طن' : 'كغ'})`} hint="لما توصل الكمية لهالحد بيطلع تنبيه. فاضي = بدون تنبيه" className="sm:col-span-2">
          <NumberInput value={minStock} onValue={setMinStock} />
        </Field>
        <Field label="ملاحظات" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {material && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4" />
            المادة فعّالة (الموقوفة ما بتظهر بالفواتير الجديدة)
          </label>
        )}
        {error && !error.field && <div className="rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense sm:col-span-2">{error.message}</div>}
      </div>
    </Modal>
  );
}
