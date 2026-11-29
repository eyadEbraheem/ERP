'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Save, Trash2 } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { errorField, errorMessage, useApi } from '@/lib/hooks';
import { fmtNumber, fmtQty, fmtSyp, toLocalInput, toNumber } from '@/lib/format';
import { MACHINE_FOR, PROCESS_LABEL, processBase, type ProcessType } from '@/lib/processing';
import type { Dec, Material, SaveResult, Unit } from '@/lib/types';
import { Button, Card, ErrorBox, Field, Input, Select, Spinner, Textarea, cx } from './ui';
import { useToast } from './ui/overlay';
import { NumberInput } from './NumberInput';

interface Machine {
  id: string;
  name: string;
  type: string;
  active: boolean;
}

interface InputLine {
  key: string;
  materialId: string;
  quantity: string;
  unit: Unit;
}

interface CostLine {
  key: string;
  description: string;
  amount: string;
}

interface ExistingOp {
  id: string;
  refNo: string;
  type: ProcessType;
  status: string;
  source: string;
  machineId: string;
  occurredAt: string;
  durationMinutes: number;
  outputMaterialId: string | null;
  outputQtyKg: Dec;
  outputMaterial: { displayUnit: Unit } | null;
  notes: string | null;
  inputs: { materialId: string | null; quantityKg: Dec; displayUnit: Unit }[];
  wageRows: { amount: Dec; voided: boolean }[];
  operatingCosts: { kind: string; description: string | null; quantity: Dec | null; unitPrice: Dec | null; amount: Dec }[];
}

const kg = (q: string, unit: Unit) => toNumber(q) * (unit === 'TON' ? 1000 : 1);
const fromKg = (v: Dec, unit: Unit) => String(toNumber(v) / (unit === 'TON' ? 1000 : 1));
const line = (unit: Unit = 'KG'): InputLine => ({ key: newIdempotencyKey(), materialId: '', quantity: '', unit });

export function ProcessForm({ types, initialType, replaceId }: { types: ProcessType[]; initialType?: ProcessType; replaceId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const materials = useApi<{ items: Material[] }>('/materials');
  const machines = useApi<Machine[]>('/processing/machines');
  const existing = useApi<ExistingOp>(replaceId ? `/processing/${replaceId}` : null);

  const [type, setType] = useState<ProcessType>(initialType && types.includes(initialType) ? initialType : types[0]);
  const [machineId, setMachineId] = useState('');
  const [occurredAt, setOccurredAt] = useState(toLocalInput());
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [inputs, setInputs] = useState<InputLine[]>([line()]);
  const [outputId, setOutputId] = useState('');
  const [outputQty, setOutputQty] = useState('');
  const [outputUnit, setOutputUnit] = useState<Unit>('KG');
  const [wages, setWages] = useState('');
  const [liters, setLiters] = useState('');
  const [literPrice, setLiterPrice] = useState('');
  const [others, setOthers] = useState<CostLine[]>([]);
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [idemKey] = useState(newIdempotencyKey);

  const matById = useMemo(() => new Map((materials.data?.items ?? []).map((m) => [m.id, m])), [materials.data]);
  const machineList = (machines.data ?? []).filter((m) => m.active && m.type === MACHINE_FOR[type]);

  // الآلة: إذا في وحدة بس من النوع، منختارها تلقائياً
  useEffect(() => {
    if (!machineList.some((m) => m.id === machineId)) setMachineId(machineList.length === 1 ? machineList[0].id : '');
  }, [type, machines.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // الخلط بيبلّش بمادتين
  useEffect(() => {
    if (replaceId) return;
    setInputs((xs) => (type === 'MIXING' ? (xs.length < 2 ? [...xs, line()] : xs) : xs.slice(0, 1)));
  }, [type, replaceId]);

  // تعبئة من العملية يلي عم تتعدّل
  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    setType(e.type);
    setMachineId(e.machineId);
    setOccurredAt(toLocalInput(e.occurredAt));
    setHours(String(Math.floor(e.durationMinutes / 60)));
    setMinutes(String(e.durationMinutes % 60));
    setInputs(e.inputs.map((i) => ({ key: newIdempotencyKey(), materialId: i.materialId ?? '', quantity: fromKg(i.quantityKg, i.displayUnit), unit: i.displayUnit })));
    const u = e.outputMaterial?.displayUnit ?? 'KG';
    setOutputId(e.outputMaterialId ?? '');
    setOutputUnit(u);
    setOutputQty(fromKg(e.outputQtyKg, u));
    const w = e.wageRows.find((x) => !x.voided) ?? e.wageRows[0];
    setWages(w ? String(toNumber(w.amount)) : '');
    const d = e.operatingCosts.find((c) => c.kind === 'DIESEL');
    setLiters(d?.quantity ? String(toNumber(d.quantity)) : '');
    setLiterPrice(d?.unitPrice ? String(toNumber(d.unitPrice)) : '');
    setOthers(e.operatingCosts.filter((c) => c.kind === 'OTHER').map((c) => ({ key: newIdempotencyKey(), description: c.description ?? '', amount: String(toNumber(c.amount)) })));
    setNotes(e.notes ?? '');
  }, [existing.data]);

  // الحساب التقديري (النهائي بالخادم)
  const calc = useMemo(() => {
    const rows = inputs.map((i) => {
      const m = matById.get(i.materialId);
      const q = kg(i.quantity, i.unit);
      const available = toNumber(m?.currentQtyKg) + (existing.data?.status === 'ACTIVE' ? existing.data.inputs.filter((x) => x.materialId === i.materialId).reduce((a, x) => a + toNumber(x.quantityKg), 0) : 0);
      return { ...i, kg: q, cost: q * toNumber(m?.avgCostPerKg), available, short: !!m && q > available + 1e-9 };
    });
    const inKg = rows.reduce((a, r) => a + r.kg, 0);
    const outKg = kg(outputQty, outputUnit);
    const inputCost = rows.reduce((a, r) => a + r.cost, 0);
    const diesel = liters !== '' && literPrice !== '' ? toNumber(liters) * toNumber(literPrice) : 0;
    const other = others.reduce((a, c) => a + toNumber(c.amount), 0);
    const total = inputCost + toNumber(wages) + diesel + other;
    return { rows, inKg, outKg, loss: inKg - outKg, lossPct: inKg > 0 ? ((inKg - outKg) / inKg) * 100 : 0, inputCost, diesel, other, total, perKg: outKg > 0 ? total / outKg : 0 };
  }, [inputs, outputQty, outputUnit, liters, literPrice, others, wages, matById, existing.data]);

  const setInput = (key: string, p: Partial<InputLine>) => setInputs((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const setOther = (key: string, p: Partial<CostLine>) => setOthers((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!machineId) e.machineId = 'اختار الآلة';
    inputs.forEach((i, n) => {
      if (!i.materialId) e[`m${n}`] = 'اختار المادة';
      if (!(toNumber(i.quantity) > 0)) e[`q${n}`] = 'الكمية مطلوبة';
    });
    if (!outputId) e.outputMaterialId = 'اختار المادة الناتجة';
    if (!(calc.outKg > 0)) e.outputQuantity = 'الكمية الناتجة مطلوبة';
    else if (calc.outKg > calc.inKg + 1e-9) e.outputQuantity = 'الناتج أكبر من الداخل';
    if ((liters === '') !== (literPrice === '')) e.dieselLiters = 'أدخل اللترات والسعر مع بعض';
    if (calc.rows.some((r) => r.short)) e.inputs = 'في مادة كميتها غير كافية';
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error('في حقول ناقصة أو غلط');
      return;
    }
    setSaving(true);
    const payload = {
      type,
      source: 'FACTORY',
      machineId,
      occurredAt: new Date(occurredAt).toISOString(),
      durationMinutes: Math.round(toNumber(hours) * 60 + toNumber(minutes)),
      inputs: inputs.map((i) => ({ materialId: i.materialId, quantity: i.quantity, unit: i.unit })),
      outputMaterialId: outputId,
      outputQuantity: outputQty,
      outputUnit,
      wages: wages === '' ? null : wages,
      dieselLiters: liters === '' ? null : liters,
      dieselPrice: literPrice === '' ? null : literPrice,
      otherCosts: others.filter((c) => c.description || c.amount).map((c) => ({ description: c.description, amount: c.amount })),
      notes,
      reason: reason || undefined,
      idempotencyKey: idemKey,
    };
    try {
      const r = await api.post<SaveResult>(replaceId ? `/processing/${replaceId}/replace` : '/processing', payload);
      toast.success(replaceId ? `انعدّلت العملية. الرقم الجديد ${r.refNo}` : `انحفظت عملية ال${PROCESS_LABEL[type]} ${r.refNo}`);
      if (r.negativeStock.length) toast.warn(`تنبيه: صارت كمية سالبة: ${r.negativeStock.map((n) => `${n.name} (${fmtQty(n.quantityKg)})`).join('، ')}`);
      router.push(`${processBase(type)}/${r.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      const f = errorField(err);
      if (f) setErrors({ [f]: errorMessage(err) });
      setSaving(false);
    }
  };

  if (materials.loading || machines.loading || existing.loading) return <Spinner />;
  if (materials.error || machines.error) return <ErrorBox message={materials.error ?? machines.error ?? ''} />;
  if (existing.data && existing.data.status !== 'ACTIVE') return <ErrorBox message="هالعملية ملغاة أو معدّلة من قبل، وما بتتعدّل." />;

  const active = (materials.data?.items ?? []).filter((m) => m.active);
  const inputIds = new Set(inputs.map((i) => i.materialId));

  return (
    <div className="space-y-6">
      {replaceId && existing.data && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm leading-7 text-warn">
          عم تعدّل العملية <b className="num">{existing.data.refNo}</b>. القديمة بتنحفظ كـ «معدّلة» مع حركات عكسية، وتكلفة كل شي انعمل من الناتج بعدها بتنحسب من جديد.
        </div>
      )}

      <Card title="بيانات العملية">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {types.length > 1 && (
            <Field label="نوع العملية" required>
              <div className="flex gap-2">
                {types.map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={!!replaceId}
                    onClick={() => setType(t)}
                    className={cx('h-10 flex-1 rounded-lg border text-sm font-semibold', type === t ? 'border-primary bg-blue-50 text-primary' : 'border-line bg-white text-muted', replaceId && 'opacity-60')}
                  >
                    {PROCESS_LABEL[t]}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <Field label="الآلة" required error={errors.machineId}>
            <Select value={machineId} onChange={(e) => setMachineId(e.target.value)} invalid={!!errors.machineId}>
              <option value="">— اختار —</option>
              {machineList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="التاريخ والوقت" required error={errors.occurredAt}>
            <Input type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} max={toLocalInput()} />
          </Field>
          <Field label="مدة التشغيل" error={errors.durationMinutes}>
            <div className="flex items-center gap-2">
              <NumberInput value={hours} onValue={setHours} placeholder="0" />
              <span className="text-sm text-muted">ساعة</span>
              <NumberInput value={minutes} onValue={setMinutes} placeholder="0" />
              <span className="text-sm text-muted">دقيقة</span>
            </div>
          </Field>
          <Field label="مصدر المادة" className={types.length > 1 ? 'xl:col-span-4' : ''}>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex h-10 items-center rounded-lg border border-primary bg-blue-50 px-4 text-sm font-semibold text-primary">مخزون المعمل</span>
              <span className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm text-muted" title="بالمرحلة 3">
                مواد زبون (خدمة) — قريباً
              </span>
            </div>
          </Field>
        </div>
      </Card>

      <Card
        title={type === 'MIXING' ? 'مكوّنات الخلطة' : 'المادة الداخلة'}
        actions={
          type === 'MIXING' && (
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setInputs((xs) => [...xs, line()])}>
              إضافة مكوّن
            </Button>
          )
        }
      >
        {(errors.inputs || errors.lines) && <div className="mb-3 rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense">{errors.inputs ?? errors.lines}</div>}
        <div className="space-y-3">
          {calc.rows.map((r, n) => {
            const m = matById.get(r.materialId);
            return (
              <div key={r.key} className={cx('rounded-lg border p-3', r.short ? 'border-expense/50 bg-expense-soft/40' : 'border-line')}>
                <div className="grid gap-3 md:grid-cols-12">
                  <Field label="المادة" error={errors[`m${n}`]} className="md:col-span-5">
                    <Select
                      value={r.materialId}
                      invalid={!!errors[`m${n}`]}
                      onChange={(e) => setInput(r.key, { materialId: e.target.value, unit: matById.get(e.target.value)?.displayUnit ?? r.unit })}
                    >
                      <option value="">— اختار —</option>
                      {active
                        .filter((x) => x.id === r.materialId || (!inputIds.has(x.id) && x.id !== outputId))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name} — متوفر {fmtQty(x.currentQtyKg, x.displayUnit)}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field label="الكمية الداخلة" error={errors[`q${n}`]} className="md:col-span-3">
                    <NumberInput value={r.quantity} onValue={(v) => setInput(r.key, { quantity: v })} invalid={!!errors[`q${n}`]} />
                  </Field>
                  <Field label="الوحدة" className="md:col-span-2">
                    <Select value={r.unit} onChange={(e) => setInput(r.key, { unit: e.target.value as Unit })}>
                      <option value="KG">كغ</option>
                      <option value="TON">طن</option>
                    </Select>
                  </Field>
                  <div className="flex items-end justify-between gap-2 md:col-span-2">
                    <div className="text-sm">
                      <div className="text-xs text-muted">التكلفة</div>
                      <div className="num font-bold">{fmtSyp(r.cost)}</div>
                    </div>
                    {type === 'MIXING' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={inputs.length <= 2}
                        icon={<Trash2 className="size-4 text-expense" />}
                        onClick={() => setInputs((xs) => xs.filter((x) => x.key !== r.key))}
                        aria-label="حذف"
                      />
                    )}
                  </div>
                </div>
                {m && (
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
                    <span className={cx(r.short && 'font-bold text-expense')}>
                      المتوفر: <b className="num">{fmtQty(r.available, m.displayUnit)}</b>
                      {r.short && ' — الكمية غير كافية'}
                    </span>
                    <span>
                      متوسط التكلفة: <b className="num text-ink">{fmtNumber(m.avgCostPerKg, 2)} ل.س/كغ</b>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="الناتج">
        <div className="grid gap-4 md:grid-cols-12">
          <Field label="المادة الناتجة" required error={errors.outputMaterialId} hint="مثلاً: شعير ← شعير مجروش. إذا مو موجودة، أضفها من المخزون" className="md:col-span-5">
            <Select
              value={outputId}
              invalid={!!errors.outputMaterialId}
              onChange={(e) => {
                setOutputId(e.target.value);
                const u = matById.get(e.target.value)?.displayUnit;
                if (u) setOutputUnit(u);
              }}
            >
              <option value="">— اختار —</option>
              {active
                .filter((x) => !inputIds.has(x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="الكمية الناتجة الفعلية" required error={errors.outputQuantity} className="md:col-span-3">
            <NumberInput value={outputQty} onValue={setOutputQty} invalid={!!errors.outputQuantity} />
          </Field>
          <Field label="الوحدة" className="md:col-span-2">
            <Select value={outputUnit} onChange={(e) => setOutputUnit(e.target.value as Unit)}>
              <option value="KG">كغ</option>
              <option value="TON">طن</option>
            </Select>
          </Field>
          <div className="text-sm md:col-span-2">
            <div className="mb-1.5 font-semibold">الفاقد</div>
            <div className={cx('num flex h-10 items-center font-bold', calc.loss < 0 ? 'text-expense' : 'text-warn')}>
              {fmtQty(calc.loss)} ({fmtNumber(calc.lossPct, 1)}%)
            </div>
          </div>
        </div>
      </Card>

      <Card title="تكاليف التشغيل (كلها اختيارية)">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="أجور العمال" error={errors.wages}>
            <NumberInput value={wages} onValue={setWages} placeholder="فاضي = ما في" />
          </Field>
          <Field label="عدد لترات المازوت" error={errors.dieselLiters}>
            <NumberInput value={liters} onValue={setLiters} placeholder="فاضي = ما في" />
          </Field>
          <Field label="سعر ليتر المازوت" hint={calc.diesel > 0 ? `إجمالي المازوت: ${fmtSyp(calc.diesel)}` : undefined}>
            <NumberInput value={literPrice} onValue={setLiterPrice} />
          </Field>
        </div>
        <div className="mt-4 space-y-2">
          {others.map((c) => (
            <div key={c.key} className="grid gap-2 sm:grid-cols-12">
              <Input className="sm:col-span-7" value={c.description} onChange={(e) => setOther(c.key, { description: e.target.value })} placeholder="الوصف، مثلاً: أكياس، زيت للآلة" />
              <div className="sm:col-span-4">
                <NumberInput value={c.amount} onValue={(v) => setOther(c.key, { amount: v })} placeholder="المبلغ" />
              </div>
              <Button variant="ghost" size="sm" className="sm:col-span-1" icon={<Trash2 className="size-4 text-expense" />} onClick={() => setOthers((xs) => xs.filter((x) => x.key !== c.key))} aria-label="حذف" />
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setOthers((xs) => [...xs, { key: newIdempotencyKey(), description: '', amount: '' }])}>
            تكلفة تشغيل تانية
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted">الأجور والمازوت والتكاليف التانية بتنشال من الصندوق فوراً، وبتنضاف لتكلفة المنتج الناتج.</p>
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
        <Card title="تكلفة الإنتاج التقديرية">
          <div className="space-y-2 text-sm">
            <Row label="الكمية الداخلة" value={fmtQty(calc.inKg)} />
            <Row label="الكمية الناتجة" value={fmtQty(calc.outKg)} />
            <Row label="تكلفة المواد الداخلة" value={fmtSyp(calc.inputCost)} />
            <Row label="أجور العمال" value={fmtSyp(wages)} />
            <Row label="المازوت" value={fmtSyp(calc.diesel)} />
            {calc.other > 0 && <Row label="تكاليف تانية" value={fmtSyp(calc.other)} />}
            <Row label="إجمالي تكلفة الإنتاج" value={fmtSyp(calc.total)} strong />
            <Row label="تكلفة الكيلو من الناتج" value={`${fmtNumber(calc.perKg, 2)} ل.س`} strong />
            <Row label="تكلفة الطن" value={`${fmtNumber(calc.perKg * 1000, 0)} ل.س`} />
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => router.back()}>
              رجوع
            </Button>
            <Button onClick={submit} loading={saving} icon={<Save className="size-4" />}>
              {replaceId ? 'حفظ التعديل' : `حفظ عملية ال${PROCESS_LABEL[type]}`}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line/70 pb-2 last:border-0">
      <span>{label}</span>
      <span className={cx('num', strong ? 'text-base font-extrabold' : 'font-semibold')}>{value}</span>
    </div>
  );
}
