'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Save, Trash2, UserPlus } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { errorField, errorMessage, useApi } from '@/lib/hooks';
import { fmtNumber, fmtQty, fmtSyp, fmtUsd, toLocalInput, toNumber, UNITS } from '@/lib/format';
import type { Dec, Material, Party, SaveResult, Unit } from '@/lib/types';
import { Button, Card, ErrorBox, Field, Input, Select, Spinner, Textarea, cx } from './ui';
import { Modal, useToast } from './ui/overlay';
import { useGeneralSettings } from '@/lib/settings';
import { NumberInput } from './NumberInput';

type Kind = 'purchase' | 'sale';

interface Line {
  key: string;
  materialId: string;
  quantity: string;
  unit: Unit;
  unitPrice: string;
}

interface ExistingInvoice {
  id: string;
  refNo: string;
  occurredAt: string;
  supplierId?: string;
  customerId?: string;
  exchangeRate: Dec;
  wages: Dec | null;
  notes: string | null;
  status: string;
  lines: { materialId: string; quantityKg: Dec; displayUnit: Unit; unitPrice: Dec }[];
}

const newLine = (unit: Unit = 'KG'): Line => ({ key: newIdempotencyKey(), materialId: '', quantity: '', unit, unitPrice: '' });

const KG = (q: string, unit: Unit) => toNumber(q) * (unit === 'TON' ? 1000 : 1);

export function InvoiceForm({ kind, replaceId }: { kind: Kind; replaceId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const isPurchase = kind === 'purchase';
  const base = isPurchase ? '/purchases' : '/sales';
  const partyPath = isPurchase ? '/suppliers' : '/customers';
  const partyLabel = isPurchase ? 'المورد' : 'الزبون';

  const materials = useApi<{ items: Material[] }>('/materials');
  const parties = useApi<{ items: Party[] }>(partyPath);
  const rateRef = useApi<{ current: { rate: Dec; enteredAt: string } | null }>('/settings/exchange-rate');
  const existing = useApi<ExistingInvoice>(replaceId ? `${base}/${replaceId}` : null);

  const [partyId, setPartyId] = useState('');
  const [occurredAt, setOccurredAt] = useState(toLocalInput());
  const [exchangeRate, setExchangeRate] = useState('');
  const [wages, setWages] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const { allowCredit } = useGeneralSettings();
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [idemKey] = useState(newIdempotencyKey);
  const [addParty, setAddParty] = useState(false);

  // تعبئة النموذج من الفاتورة يلي عم تتعدّل
  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    setPartyId((isPurchase ? e.supplierId : e.customerId) ?? '');
    setOccurredAt(toLocalInput(e.occurredAt));
    setExchangeRate(String(toNumber(e.exchangeRate)));
    setWages(e.wages === null ? '' : String(toNumber(e.wages)));
    setNotes(e.notes ?? '');
    setLines(
      e.lines.map((l) => ({
        key: newIdempotencyKey(),
        materialId: l.materialId,
        quantity: String(toNumber(l.quantityKg) / (l.displayUnit === 'TON' ? 1000 : 1)),
        unit: l.displayUnit,
        unitPrice: String(toNumber(l.unitPrice)),
      })),
    );
  }, [existing.data, isPurchase]);

  const matById = useMemo(() => new Map((materials.data?.items ?? []).map((m) => [m.id, m])), [materials.data]);

  // الحسابات للعرض بس. الحساب النهائي بالخادم.
  const calc = useMemo(() => {
    const rows = lines.map((l) => ({ ...l, kg: KG(l.quantity, l.unit), total: toNumber(l.quantity) * toNumber(l.unitPrice) }));
    const subtotal = rows.reduce((a, r) => a + r.total, 0);
    const totalKg = rows.reduce((a, r) => a + r.kg, 0);
    const w = toNumber(wages);
    const rate = toNumber(exchangeRate);
    // للبيع: الكمية المطلوبة من كل مادة مقابل المتوفر (مع إرجاع كميات الفاتورة القديمة إذا عم نعدّل)
    const need = new Map<string, number>();
    for (const r of rows) if (r.materialId) need.set(r.materialId, (need.get(r.materialId) ?? 0) + r.kg);
    const back = new Map<string, number>();
    if (!isPurchase && existing.data?.status === 'ACTIVE')
      for (const l of existing.data.lines) back.set(l.materialId, (back.get(l.materialId) ?? 0) + toNumber(l.quantityKg));
    const estCost = rows.reduce((a, r) => a + r.kg * toNumber(matById.get(r.materialId)?.avgCostPerKg), 0);
    return {
      rows: rows.map((r) => ({
        ...r,
        wageShare: isPurchase && totalKg > 0 ? (w * r.kg) / totalKg : 0,
        costPerKg: isPurchase && r.kg > 0 ? (r.total + (totalKg > 0 ? (w * r.kg) / totalKg : 0)) / r.kg : 0,
        available: toNumber(matById.get(r.materialId)?.currentQtyKg) + (back.get(r.materialId) ?? 0),
        short: !isPurchase && !!r.materialId && (need.get(r.materialId) ?? 0) > toNumber(matById.get(r.materialId)?.currentQtyKg) + (back.get(r.materialId) ?? 0) + 1e-9,
      })),
      subtotal,
      totalKg,
      usd: rate > 0 ? subtotal / rate : null,
      estCost,
      estMargin: subtotal - estCost - w,
    };
  }, [lines, wages, exchangeRate, isPurchase, matById, existing.data]);

  const current = rateRef.data?.current;
  const currentUsd = current && toNumber(current.rate) > 0 ? calc.subtotal / toNumber(current.rate) : null;

  const setLine = (key: string, patch: Partial<Line>) => setLines((xs) => xs.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!partyId) errs.party = `اختار ${partyLabel}`;
    if (!(toNumber(exchangeRate) > 0)) errs.exchangeRate = 'سعر الصرف مطلوب وأكبر من صفر';
    lines.forEach((l, i) => {
      if (!l.materialId) errs[`m${i}`] = 'اختار المادة';
      if (!(toNumber(l.quantity) > 0)) errs[`q${i}`] = 'الكمية لازم تكون أكبر من صفر';
      if (l.unitPrice === '' || toNumber(l.unitPrice) < 0) errs[`p${i}`] = 'السعر مطلوب';
    });
    if (!isPurchase && calc.rows.some((r) => r.short)) errs.stock = 'في مادة كميتها غير كافية';
    if (allowCredit && paidAmount !== '' && toNumber(paidAmount) > calc.subtotal + 0.001) errs.paidAmount = 'المدفوع أكبر من قيمة الفاتورة';
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error('في حقول ناقصة أو غلط');
      return;
    }
    setSaving(true);
    const payload = {
      [isPurchase ? 'supplierId' : 'customerId']: partyId,
      occurredAt: new Date(occurredAt).toISOString(),
      exchangeRate,
      wages: wages === '' ? null : wages,
      paidAmount: allowCredit && paidAmount !== '' ? paidAmount : null,
      notes,
      idempotencyKey: idemKey,
      reason: reason || undefined,
      lines: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice })),
    };
    try {
      const r = await api.post<SaveResult>(replaceId ? `${base}/${replaceId}/replace` : base, payload);
      toast.success(replaceId ? `انعدّلت الفاتورة. الرقم الجديد ${r.refNo}` : `انحفظت الفاتورة ${r.refNo}`);
      if (r.negativeStock.length)
        toast.warn(`تنبيه: صارت كمية سالبة: ${r.negativeStock.map((n) => `${n.name} (${fmtQty(n.quantityKg)})`).join('، ')}`);
      router.push(`${base}/${r.id}`);
    } catch (e) {
      const f = errorField(e);
      toast.error(errorMessage(e));
      if (f) setErrors({ [f]: errorMessage(e) });
      setSaving(false);
    }
  };

  if (materials.loading || parties.loading || existing.loading) return <Spinner />;
  if (materials.error || parties.error) return <ErrorBox message={materials.error ?? parties.error ?? ''} />;
  if (existing.data && existing.data.status !== 'ACTIVE') return <ErrorBox message="هالفاتورة ملغاة أو معدّلة من قبل، وما بتتعدّل." />;

  const activeMaterials = (materials.data?.items ?? []).filter((m) => m.active);

  return (
    <div className="space-y-6">
      {replaceId && existing.data && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm leading-7 text-warn">
          عم تعدّل الفاتورة <b className="num">{existing.data.refNo}</b>. الفاتورة القديمة بتنحفظ كـ «معدّلة» مع حركات عكسية، وبتنعمل فاتورة جديدة مربوطة فيها.
          كل التكاليف والأرباح بعد تاريخ الفاتورة بتنحسب من جديد.
        </div>
      )}

      <Card title="بيانات الفاتورة">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label={partyLabel} required error={errors.party ?? errors.supplierId ?? errors.customerId}>
            <div className="flex gap-2">
              <Select value={partyId} onChange={(e) => setPartyId(e.target.value)} invalid={!!errors.party}>
                <option value="">— اختار —</option>
                {(parties.data?.items ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Button type="button" variant="secondary" onClick={() => setAddParty(true)} title={`إضافة ${partyLabel}`} icon={<UserPlus className="size-4" />} />
            </div>
          </Field>
          <Field label="التاريخ والوقت" required error={errors.occurredAt}>
            <Input type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} max={toLocalInput()} />
          </Field>
          <Field
            label="سعر صرف الدولار بهالفاتورة"
            required
            error={errors.exchangeRate}
            hint={current ? `للمقارنة: آخر سعر مدخل ${fmtNumber(current.rate)} ل.س (ما بيتعبّى تلقائياً)` : 'كم ليرة بالدولار الواحد وقت الفاتورة'}
          >
            <NumberInput value={exchangeRate} onValue={setExchangeRate} invalid={!!errors.exchangeRate} placeholder="مثلاً 15000" />
          </Field>
          <Field
            label="أجور العمال (اختياري)"
            error={errors.wages}
            hint={isPurchase ? 'بتنضاف لتكلفة المواد حسب الوزن، وبتنشال من الصندوق' : 'بتنطرح من ربح المبيع، وبتنشال من الصندوق'}
          >
            <NumberInput value={wages} onValue={setWages} placeholder="فاضي = ما في أجور" />
          </Field>
        </div>
      </Card>

      <Card
        title="المواد"
        actions={
          <Button type="button" size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setLines((xs) => [...xs, newLine()])}>
            إضافة مادة
          </Button>
        }
      >
        {errors.lines && <div className="mb-3 rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense">{errors.lines}</div>}
        <div className="space-y-3">
          {calc.rows.map((l, i) => {
            const m = matById.get(l.materialId);
            return (
              <div key={l.key} className={cx('rounded-lg border p-3', l.short ? 'border-expense/50 bg-expense-soft/40' : 'border-line')}>
                <div className="grid gap-3 md:grid-cols-12">
                  <Field label="المادة" error={errors[`m${i}`]} className="md:col-span-4">
                    <Select
                      value={l.materialId}
                      invalid={!!errors[`m${i}`]}
                      onChange={(e) => {
                        const mm = matById.get(e.target.value);
                        setLine(l.key, { materialId: e.target.value, unit: mm?.displayUnit ?? l.unit });
                      }}
                    >
                      <option value="">— اختار المادة —</option>
                      {activeMaterials.map((mm) => (
                        <option key={mm.id} value={mm.id}>
                          {mm.name} — متوفر {fmtQty(mm.currentQtyKg, mm.displayUnit)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="الكمية" error={errors[`q${i}`]} className="md:col-span-2">
                    <NumberInput value={l.quantity} onValue={(v) => setLine(l.key, { quantity: v })} invalid={!!errors[`q${i}`]} />
                  </Field>
                  <Field label="الوحدة" className="md:col-span-1">
                    <Select value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value as Unit })}>
                      <option value="KG">كغ</option>
                      <option value="TON">طن</option>
                    </Select>
                  </Field>
                  <Field label={`سعر ${isPurchase ? 'الشراء' : 'البيع'} لل${UNITS[l.unit]}`} error={errors[`p${i}`]} className="md:col-span-2">
                    <NumberInput value={l.unitPrice} onValue={(v) => setLine(l.key, { unitPrice: v })} invalid={!!errors[`p${i}`]} />
                  </Field>
                  <div className="flex items-end justify-between gap-2 md:col-span-3">
                    <div className="text-sm">
                      <div className="text-xs text-muted">إجمالي المادة</div>
                      <div className="num text-base font-bold">{fmtSyp(l.total)}</div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={lines.length === 1}
                      onClick={() => setLines((xs) => xs.filter((x) => x.key !== l.key))}
                      icon={<Trash2 className="size-4 text-expense" />}
                      aria-label="حذف السطر"
                    />
                  </div>
                </div>
                {m && (
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
                    <span>
                      الكمية: <b className="num text-ink">{fmtQty(l.kg)}</b>
                    </span>
                    {isPurchase ? (
                      <>
                        {l.wageShare > 0 && (
                          <span>
                            حصّتها من الأجور: <b className="num text-ink">{fmtSyp(l.wageShare)}</b>
                          </span>
                        )}
                        <span>
                          تكلفة الكيلو: <b className="num text-ink">{fmtNumber(l.costPerKg, 2)} ل.س</b>
                        </span>
                        <span>
                          متوسط التكلفة الحالي: <b className="num text-ink">{fmtNumber(m.avgCostPerKg, 2)} ل.س/كغ</b>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className={cx(l.short && 'font-bold text-expense')}>
                          المتوفر: <b className="num">{fmtQty(l.available, m.displayUnit)}</b>
                          {l.short && ' — الكمية غير كافية'}
                        </span>
                        <span>
                          متوسط التكلفة: <b className="num text-ink">{fmtNumber(m.avgCostPerKg, 2)} ل.س/كغ</b>
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="ملاحظات">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="اختياري" />
          {replaceId && (
            <Field label="سبب التعديل (اختياري)" className="mt-4">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </Field>
          )}
        </Card>
        <Card title="الملخص">
          <div className="space-y-2 text-sm">
            <Row label="إجمالي الكمية" value={fmtQty(calc.totalKg)} />
            <Row label="قيمة الفاتورة" value={fmtSyp(calc.subtotal)} strong />
            <Row label="المقابل بالدولار وقت الفاتورة" value={calc.usd === null ? '— أدخل سعر الصرف' : fmtUsd(calc.usd)} />
            {currentUsd !== null && (
              <Row label={`القيمة التقديرية الحالية (الدولار ${fmtNumber(current?.rate)})`} value={fmtUsd(currentUsd)} muted />
            )}
            {wages !== '' && <Row label="أجور العمال" value={fmtSyp(wages)} />}
            {isPurchase ? (
              <Row
                label="الخارج من الصندوق"
                value={fmtSyp((allowCredit && paidAmount !== '' ? toNumber(paidAmount) : calc.subtotal) + toNumber(wages))}
                tone="expense"
              />
            ) : (
              <>
                <Row label="تكلفة البضاعة التقديرية" value={fmtSyp(calc.estCost)} muted />
                <Row label="الربح التقديري" value={fmtSyp(calc.estMargin)} tone={calc.estMargin < 0 ? 'expense' : 'income'} />
                <Row
                  label="صافي الداخل للصندوق"
                  value={fmtSyp((allowCredit && paidAmount !== '' ? toNumber(paidAmount) : calc.subtotal) - toNumber(wages))}
                  tone="income"
                />
              </>
            )}
          </div>
          {allowCredit && (
            <Field
              label={isPurchase ? 'المبلغ المدفوع للمورد الآن' : 'المبلغ المقبوض من الزبون الآن'}
              error={errors.paidAmount}
              hint={`فاضي = كامل الفاتورة. الباقي بيضل ${isPurchase ? 'للمورد' : 'على الزبون'} (الدفع الآجل شغّال)`}
              className="mt-4"
            >
              <NumberInput value={paidAmount} onValue={setPaidAmount} placeholder={String(calc.subtotal)} />
            </Field>
          )}
          {errors.stock && <div className="mt-3 rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense">{errors.stock}</div>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => router.back()}>
              رجوع
            </Button>
            <Button onClick={submit} loading={saving} icon={<Save className="size-4" />} variant={isPurchase ? 'primary' : 'success'}>
              {replaceId ? 'حفظ التعديل' : 'حفظ الفاتورة'}
            </Button>
          </div>
        </Card>
      </div>

      <QuickPartyModal
        open={addParty}
        onClose={() => setAddParty(false)}
        path={partyPath}
        label={partyLabel}
        onCreated={(p) => {
          parties.reload();
          setPartyId(p.id);
        }}
      />
    </div>
  );
}

function Row({ label, value, strong, muted, tone }: { label: string; value: string; strong?: boolean; muted?: boolean; tone?: 'income' | 'expense' }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line/70 pb-2 last:border-0">
      <span className={cx(muted ? 'text-muted' : 'text-ink')}>{label}</span>
      <span
        className={cx(
          'num',
          strong ? 'text-lg font-extrabold' : 'font-semibold',
          muted && 'text-muted',
          tone === 'income' && 'text-income',
          tone === 'expense' && 'text-expense',
        )}
      >
        {value}
      </span>
    </div>
  );
}

function QuickPartyModal({
  open,
  onClose,
  path,
  label,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  path: string;
  label: string;
  onCreated: (p: Party) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) {
      setName('');
      setPhone('');
    }
  }, [open]);
  const save = async () => {
    setSaving(true);
    try {
      const p = await api.post<Party>(path, { name, phone });
      toast.success(`انضاف ${label} «${p.name}»`);
      onCreated(p);
      onClose();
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
      title={`إضافة ${label}`}
      size="sm"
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
        <Field label="الاسم" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="رقم الهاتف">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" />
        </Field>
      </div>
    </Modal>
  );
}
