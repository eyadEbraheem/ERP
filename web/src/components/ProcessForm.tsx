'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Save, Trash2, UserPlus } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { errorField, errorMessage, useApi } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { useGeneralSettings } from '@/lib/settings';
import { fmtNumber, fmtQty, fmtSyp, toLocalInput, toNumber } from '@/lib/format';
import { MACHINE_FOR, PROCESS_LABEL, processBase, type ProcessType } from '@/lib/processing';
import type { Dec, Material, Party, SaveResult, Unit } from '@/lib/types';
import { Button, Card, ErrorBox, Field, Input, Select, Spinner, Textarea, cx } from './ui';
import { Modal, useToast } from './ui/overlay';
import { NumberInput } from './NumberInput';

type Source = 'FACTORY' | 'CUSTOMER';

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
  /** سعر الطن لخدمة الزبون */
  price: string;
}

interface CostLine {
  key: string;
  description: string;
  amount: string;
}

interface PriceRow {
  id: string;
  SCREENING: Dec | null;
  GRINDING: Dec | null;
  MIXING: Dec | null;
}

interface ExistingOp {
  id: string;
  refNo: string;
  type: ProcessType;
  status: string;
  source: Source;
  customer: { id: string } | null;
  machineId: string;
  occurredAt: string;
  durationMinutes: number;
  outputMaterialId: string | null;
  outputQtyKg: Dec;
  outputMaterial: { displayUnit: Unit } | null;
  paidTotal: Dec;
  notes: string | null;
  inputs: { materialId: string | null; quantityKg: Dec; displayUnit: Unit; pricePerTon: Dec | null }[];
  wageRows: { amount: Dec; voided: boolean }[];
  operatingCosts: { kind: string; description: string | null; quantity: Dec | null; unitPrice: Dec | null; amount: Dec }[];
  charges: { description: string; amount: Dec }[];
}

const kg = (q: string, unit: Unit) => toNumber(q) * (unit === 'TON' ? 1000 : 1);
const fromKg = (v: Dec, unit: Unit) => String(toNumber(v) / (unit === 'TON' ? 1000 : 1));
const line = (unit: Unit = 'KG'): InputLine => ({ key: newIdempotencyKey(), materialId: '', quantity: '', unit, price: '' });
const costLine = (description = '', amount = ''): CostLine => ({ key: newIdempotencyKey(), description, amount });
const num = (v: Dec | null | undefined) => (v === null || v === undefined ? '' : String(toNumber(v)));

export function ProcessForm({
  types,
  initialType,
  initialSource,
  replaceId,
}: {
  types: ProcessType[];
  initialType?: ProcessType;
  initialSource?: Source;
  replaceId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const can = useCan();
  const { allowCredit } = useGeneralSettings();
  const materials = useApi<{ items: Material[] }>('/materials');
  const machines = useApi<Machine[]>('/processing/machines');
  const customers = useApi<{ items: Party[] }>('/customers');
  const prices = useApi<PriceRow[]>('/settings/service-prices');
  const existing = useApi<ExistingOp>(replaceId ? `/processing/${replaceId}` : null);

  const [type, setType] = useState<ProcessType>(initialType && types.includes(initialType) ? initialType : types[0]);
  const [source, setSource] = useState<Source>(initialSource ?? 'FACTORY');
  const [customerId, setCustomerId] = useState('');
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
  const [extras, setExtras] = useState<CostLine[]>([]);
  const [paidAmount, setPaidAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [idemKey] = useState(newIdempotencyKey);
  const [addCustomer, setAddCustomer] = useState(false);

  const isCustomer = source === 'CUSTOMER';
  const canOverride = can('processing.override_price');
  const matById = useMemo(() => new Map((materials.data?.items ?? []).map((m) => [m.id, m])), [materials.data]);
  const listed = (materialId: string, t: ProcessType = type) => {
    const v = prices.data?.find((p) => p.id === materialId)?.[t];
    return v === null || v === undefined ? null : toNumber(v);
  };
  const machineList = (machines.data ?? []).filter((m) => m.active && m.type === MACHINE_FOR[type]);

  useEffect(() => {
    if (!machineList.some((m) => m.id === machineId)) setMachineId(machineList.length === 1 ? machineList[0].id : '');
  }, [type, machines.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (replaceId) return;
    setInputs((xs) => (type === 'MIXING' ? (xs.length < 2 ? [...xs, line()] : xs) : xs.slice(0, 1)));
  }, [type, replaceId]);

  // سعر الطن بيتعبّى من الإعدادات حسب المادة والخدمة
  useEffect(() => {
    if (!isCustomer || existing.data) return;
    setInputs((xs) =>
      xs.map((x) => {
        const p = x.materialId ? listed(x.materialId) : null;
        return { ...x, price: p === null ? '' : String(p) };
      }),
    );
  }, [type, source, prices.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    setType(e.type);
    setSource(e.source);
    setCustomerId(e.customer?.id ?? '');
    setMachineId(e.machineId);
    setOccurredAt(toLocalInput(e.occurredAt));
    setHours(String(Math.floor(e.durationMinutes / 60)));
    setMinutes(String(e.durationMinutes % 60));
    setInputs(
      e.inputs.map((i) => ({ key: newIdempotencyKey(), materialId: i.materialId ?? '', quantity: fromKg(i.quantityKg, i.displayUnit), unit: i.displayUnit, price: num(i.pricePerTon) })),
    );
    const u = e.outputMaterial?.displayUnit ?? e.inputs[0]?.displayUnit ?? 'KG';
    setOutputId(e.outputMaterialId ?? '');
    setOutputUnit(u);
    setOutputQty(fromKg(e.outputQtyKg, u));
    const w = e.wageRows.find((x) => !x.voided) ?? e.wageRows[0];
    setWages(w ? num(w.amount) : '');
    const d = e.operatingCosts.find((c) => c.kind === 'DIESEL');
    setLiters(num(d?.quantity));
    setLiterPrice(num(d?.unitPrice));
    setOthers(e.operatingCosts.filter((c) => c.kind === 'OTHER').map((c) => costLine(c.description ?? '', num(c.amount))));
    setExtras(e.charges.map((c) => costLine(c.description, num(c.amount))));
    setPaidAmount(num(e.paidTotal));
    setNotes(e.notes ?? '');
  }, [existing.data]);

  const calc = useMemo(() => {
    const rows = inputs.map((i) => {
      const m = matById.get(i.materialId);
      const q = kg(i.quantity, i.unit);
      const back =
        existing.data?.status === 'ACTIVE' && existing.data.source === 'FACTORY'
          ? existing.data.inputs.filter((x) => x.materialId === i.materialId).reduce((a, x) => a + toNumber(x.quantityKg), 0)
          : 0;
      const available = toNumber(m?.currentQtyKg) + back;
      return {
        ...i,
        kg: q,
        cost: q * toNumber(m?.avgCostPerKg),
        fee: (q / 1000) * toNumber(i.price),
        available,
        short: !isCustomer && !!m && q > available + 1e-9,
        overridden: isCustomer && !!i.materialId && i.price !== '' && listed(i.materialId) !== null && toNumber(i.price) !== listed(i.materialId),
      };
    });
    const inKg = rows.reduce((a, r) => a + r.kg, 0);
    const outKg = outputQty === '' && isCustomer ? inKg : kg(outputQty, outputUnit);
    const diesel = liters !== '' && literPrice !== '' ? toNumber(liters) * toNumber(literPrice) : 0;
    const other = others.reduce((a, c) => a + toNumber(c.amount), 0);
    const opCosts = toNumber(wages) + diesel + other;
    const inputCost = rows.reduce((a, r) => a + r.cost, 0);
    const fee = rows.reduce((a, r) => a + r.fee, 0);
    const extra = extras.reduce((a, c) => a + toNumber(c.amount), 0);
    const bill = fee + extra;
    return {
      rows,
      inKg,
      outKg,
      loss: inKg - outKg,
      lossPct: inKg > 0 ? ((inKg - outKg) / inKg) * 100 : 0,
      inputCost,
      diesel,
      other,
      opCosts,
      total: inputCost + opCosts,
      perKg: outKg > 0 ? (inputCost + opCosts) / outKg : 0,
      fee,
      extra,
      bill,
      profit: bill - opCosts,
    };
  }, [inputs, outputQty, outputUnit, liters, literPrice, others, extras, wages, matById, existing.data, isCustomer, prices.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const setInput = (key: string, p: Partial<InputLine>) => setInputs((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const setCost = (set: typeof setOthers) => (key: string, p: Partial<CostLine>) => set((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!machineId) e.machineId = 'اختار الآلة';
    if (isCustomer && !customerId) e.customerId = 'اختار الزبون';
    inputs.forEach((i, n) => {
      if (!i.materialId) e[`m${n}`] = 'اختار المادة';
      if (!(toNumber(i.quantity) > 0)) e[`q${n}`] = 'الكمية مطلوبة';
      if (isCustomer && i.price === '') e[`p${n}`] = 'سعر الطن مطلوب';
    });
    if (!isCustomer && !outputId) e.outputMaterialId = 'اختار المادة الناتجة';
    if (!isCustomer && !(calc.outKg > 0)) e.outputQuantity = 'الكمية الناتجة مطلوبة';
    else if (calc.outKg > calc.inKg + 1e-9) e.outputQuantity = 'الناتج أكبر من الداخل';
    if ((liters === '') !== (literPrice === '')) e.dieselLiters = 'أدخل اللترات والسعر مع بعض';
    if (calc.rows.some((r) => r.short)) e.inputs = 'في مادة كميتها غير كافية';
    if (allowCredit && isCustomer && paidAmount !== '' && toNumber(paidAmount) > calc.bill + 0.001) e.paidAmount = 'المدفوع أكبر من الفاتورة';
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error('في حقول ناقصة أو غلط');
      return;
    }
    setSaving(true);
    const payload = {
      type,
      source,
      customerId: isCustomer ? customerId : undefined,
      machineId,
      occurredAt: new Date(occurredAt).toISOString(),
      durationMinutes: Math.round(toNumber(hours) * 60 + toNumber(minutes)),
      inputs: inputs.map((i) => ({ materialId: i.materialId, quantity: i.quantity, unit: i.unit, pricePerTon: isCustomer ? i.price : undefined })),
      outputMaterialId: isCustomer ? undefined : outputId,
      outputQuantity: outputQty === '' ? null : outputQty,
      outputUnit,
      wages: wages === '' ? null : wages,
      dieselLiters: liters === '' ? null : liters,
      dieselPrice: literPrice === '' ? null : literPrice,
      otherCosts: others.filter((c) => c.description || c.amount).map((c) => ({ description: c.description, amount: c.amount })),
      extraCharges: isCustomer ? extras.filter((c) => c.description || c.amount).map((c) => ({ description: c.description, amount: c.amount })) : [],
      paidAmount: allowCredit && isCustomer && paidAmount !== '' ? paidAmount : null,
      notes,
      reason: reason || undefined,
      idempotencyKey: idemKey,
    };
    try {
      const r = await api.post<SaveResult>(replaceId ? `/processing/${replaceId}/replace` : '/processing', payload);
      toast.success(replaceId ? `انعدّلت العملية. الرقم الجديد ${r.refNo}` : `انحفظت ${isCustomer ? 'خدمة' : 'عملية'} ال${PROCESS_LABEL[type]} ${r.refNo}`);
      if (r.negativeStock.length) toast.warn(`تنبيه: صارت كمية سالبة: ${r.negativeStock.map((n) => `${n.name} (${fmtQty(n.quantityKg)})`).join('، ')}`);
      router.push(`${processBase(type)}/${r.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      const f = errorField(err);
      if (f) setErrors({ [f]: errorMessage(err) });
      setSaving(false);
    }
  };

  if (materials.loading || machines.loading || existing.loading || prices.loading) return <Spinner />;
  if (materials.error || machines.error) return <ErrorBox message={materials.error ?? machines.error ?? ''} />;
  if (existing.data && existing.data.status !== 'ACTIVE') return <ErrorBox message="هالعملية ملغاة أو معدّلة من قبل، وما بتتعدّل." />;

  const active = (materials.data?.items ?? []).filter((m) => m.active);
  const inputIds = new Set(inputs.map((i) => i.materialId));
  const toggle = (on: boolean) => cx('h-10 flex-1 rounded-lg border px-4 text-sm font-semibold', on ? 'border-primary bg-blue-50 text-primary' : 'border-line bg-white text-muted hover:text-ink');

  return (
    <div className="space-y-6">
      {replaceId && existing.data && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm leading-7 text-warn">
          عم تعدّل العملية <b className="num">{existing.data.refNo}</b>. القديمة بتنحفظ كـ «معدّلة» مع حركات عكسية، وكل شي بعدها بينحسب من جديد.
        </div>
      )}

      <Card title="بيانات العملية">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="مصدر المادة" required className="md:col-span-2">
            <div className="flex gap-2">
              <button type="button" className={toggle(!isCustomer)} onClick={() => setSource('FACTORY')}>
                مخزون المعمل
              </button>
              <button type="button" className={toggle(isCustomer)} onClick={() => setSource('CUSTOMER')}>
                مواد زبون (خدمة)
              </button>
            </div>
          </Field>
          {types.length > 1 && (
            <Field label="نوع العملية" required className="md:col-span-2">
              <div className="flex gap-2">
                {types.map((t) => (
                  <button key={t} type="button" disabled={!!replaceId} onClick={() => setType(t)} className={cx(toggle(type === t), replaceId && 'opacity-60')}>
                    {PROCESS_LABEL[t]}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {isCustomer && (
            <Field label="الزبون" required error={errors.customerId}>
              <div className="flex gap-2">
                <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)} invalid={!!errors.customerId}>
                  <option value="">— اختار —</option>
                  {(customers.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Button type="button" variant="secondary" onClick={() => setAddCustomer(true)} icon={<UserPlus className="size-4" />} title="إضافة زبون" />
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
          <Field label="مدة التشغيل">
            <div className="flex items-center gap-2">
              <NumberInput value={hours} onValue={setHours} placeholder="0" />
              <span className="text-sm text-muted">ساعة</span>
              <NumberInput value={minutes} onValue={setMinutes} placeholder="0" />
              <span className="text-sm text-muted">دقيقة</span>
            </div>
          </Field>
        </div>
        {isCustomer && (
          <p className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-sm text-primary">مواد الزبون ما بتنخصم من المخزون وما بتنضاف إله. النظام بيسجّل الخدمة وأجرتها بس.</p>
        )}
      </Card>

      <Card
        title={isCustomer ? 'مواد الزبون' : type === 'MIXING' ? 'مكوّنات الخلطة' : 'المادة الداخلة'}
        actions={
          type === 'MIXING' && (
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setInputs((xs) => [...xs, line()])}>
              إضافة مكوّن
            </Button>
          )
        }
      >
        {errors.inputs && <div className="mb-3 rounded-lg bg-expense-soft px-3 py-2 text-sm text-expense">{errors.inputs}</div>}
        <div className="space-y-3">
          {calc.rows.map((r, n) => {
            const m = matById.get(r.materialId);
            const lp = r.materialId ? listed(r.materialId) : null;
            return (
              <div key={r.key} className={cx('rounded-lg border p-3', r.short ? 'border-expense/50 bg-expense-soft/40' : 'border-line')}>
                <div className="grid gap-3 md:grid-cols-12">
                  <Field label="المادة" error={errors[`m${n}`]} className={isCustomer ? 'md:col-span-4' : 'md:col-span-5'}>
                    <Select
                      value={r.materialId}
                      invalid={!!errors[`m${n}`]}
                      onChange={(e) => {
                        const id = e.target.value;
                        const p = listed(id);
                        setInput(r.key, { materialId: id, unit: matById.get(id)?.displayUnit ?? r.unit, price: p === null ? '' : String(p) });
                      }}
                    >
                      <option value="">— اختار —</option>
                      {active
                        .filter((x) => x.id === r.materialId || (!inputIds.has(x.id) && x.id !== outputId))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {isCustomer ? x.name : `${x.name} — متوفر ${fmtQty(x.currentQtyKg, x.displayUnit)}`}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field label="الكمية الداخلة" error={errors[`q${n}`]} className={isCustomer ? 'md:col-span-2' : 'md:col-span-3'}>
                    <NumberInput value={r.quantity} onValue={(v) => setInput(r.key, { quantity: v })} invalid={!!errors[`q${n}`]} />
                  </Field>
                  <Field label="الوحدة" className="md:col-span-2">
                    <Select value={r.unit} onChange={(e) => setInput(r.key, { unit: e.target.value as Unit })}>
                      <option value="KG">كغ</option>
                      <option value="TON">طن</option>
                    </Select>
                  </Field>
                  {isCustomer && (
                    <Field
                      label={`سعر طن ال${PROCESS_LABEL[type]}`}
                      error={errors[`p${n}`]}
                      hint={lp === null ? (r.materialId ? 'ما في سعر بالإعدادات' : undefined) : r.overridden ? `بالإعدادات ${fmtNumber(lp)}` : 'من الإعدادات'}
                      className="md:col-span-2"
                    >
                      <NumberInput
                        value={r.price}
                        onValue={(v) => setInput(r.key, { price: v })}
                        invalid={!!errors[`p${n}`]}
                        disabled={lp !== null && !canOverride}
                        title={lp !== null && !canOverride ? 'ما عندك صلاحية تغيّر السعر' : undefined}
                      />
                    </Field>
                  )}
                  <div className="flex items-end justify-between gap-2 md:col-span-2">
                    <div className="text-sm">
                      <div className="text-xs text-muted">{isCustomer ? 'الأجرة' : 'التكلفة'}</div>
                      <div className="num font-bold">{fmtSyp(isCustomer ? r.fee : r.cost)}</div>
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
                {m && !isCustomer && (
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
          {!isCustomer && (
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
          )}
          <Field
            label="الكمية الناتجة الفعلية"
            required={!isCustomer}
            error={errors.outputQuantity}
            hint={isCustomer ? 'اختياري: إذا ما انوزن الناتج، اتركه فاضي' : undefined}
            className={isCustomer ? 'md:col-span-5' : 'md:col-span-3'}
          >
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

      <Card title={isCustomer ? 'يلي دفعه المعمل (كلها اختيارية)' : 'تكاليف التشغيل (كلها اختيارية)'}>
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
        <CostLines lines={others} set={setOthers} update={setCost(setOthers)} addLabel="تكلفة تشغيل تانية" placeholder="الوصف، مثلاً: أكياس، زيت للآلة" />
        <p className="mt-3 text-xs text-muted">
          بتنشال من الصندوق فوراً.{' '}
          {isCustomer ? 'وبتنطرح من ربح الخدمة.' : 'وبتنضاف لتكلفة المنتج الناتج.'}
        </p>
      </Card>

      {isCustomer && (
        <Card title="فاتورة الزبون">
          <p className="mb-3 text-sm text-muted">
            أجرة الخدمة محسوبة من سعر الطن لكل مادة. فيك تضيف مبالغ على الزبون متل «أجور عمال» أو «مازوت»، بالمبلغ يلي بدك ياه. هي يلي بتنطبع بالفاتورة.
          </p>
          <CostLines lines={extras} set={setExtras} update={setCost(setExtras)} addLabel="مبلغ إضافي على الزبون" placeholder="مثلاً: أجور عمال، مازوت، نقل" />
          {allowCredit && (
            <Field label="المبلغ المقبوض الآن" error={errors.paidAmount} hint="فاضي = كامل الفاتورة. الباقي بيضل على الزبون" className="mt-4 max-w-xs">
              <NumberInput value={paidAmount} onValue={setPaidAmount} placeholder={String(calc.bill)} />
            </Field>
          )}
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="ملاحظات">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="اختياري" />
          {replaceId && (
            <Field label="سبب التعديل (اختياري)" className="mt-4">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </Field>
          )}
        </Card>
        <Card title={isCustomer ? 'ملخص الخدمة' : 'تكلفة الإنتاج التقديرية'}>
          <div className="space-y-2 text-sm">
            <Row label="الكمية الداخلة" value={fmtQty(calc.inKg)} />
            {isCustomer ? (
              <>
                <Row label="أجرة الخدمة" value={fmtSyp(calc.fee)} />
                {calc.extra > 0 && <Row label="مبالغ إضافية" value={fmtSyp(calc.extra)} />}
                <Row label="فاتورة الزبون" value={fmtSyp(calc.bill)} strong tone="income" />
                {allowCredit && paidAmount !== '' && <Row label="المتبقي على الزبون" value={fmtSyp(calc.bill - toNumber(paidAmount))} />}
                <Row label="أجور + مازوت + تكاليف (على المعمل)" value={fmtSyp(calc.opCosts)} tone="expense" />
                <Row label="ربح الخدمة" value={fmtSyp(calc.profit)} strong tone={calc.profit < 0 ? 'expense' : 'income'} />
              </>
            ) : (
              <>
                <Row label="الكمية الناتجة" value={fmtQty(calc.outKg)} />
                <Row label="تكلفة المواد الداخلة" value={fmtSyp(calc.inputCost)} />
                <Row label="أجور العمال" value={fmtSyp(wages)} />
                <Row label="المازوت" value={fmtSyp(calc.diesel)} />
                {calc.other > 0 && <Row label="تكاليف تانية" value={fmtSyp(calc.other)} />}
                <Row label="إجمالي تكلفة الإنتاج" value={fmtSyp(calc.total)} strong />
                <Row label="تكلفة الكيلو من الناتج" value={`${fmtNumber(calc.perKg, 2)} ل.س`} strong />
                <Row label="تكلفة الطن" value={`${fmtNumber(calc.perKg * 1000, 0)} ل.س`} />
              </>
            )}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => router.back()}>
              رجوع
            </Button>
            <Button onClick={submit} loading={saving} icon={<Save className="size-4" />} variant={isCustomer ? 'success' : 'primary'}>
              {replaceId ? 'حفظ التعديل' : isCustomer ? `حفظ خدمة ال${PROCESS_LABEL[type]}` : `حفظ عملية ال${PROCESS_LABEL[type]}`}
            </Button>
          </div>
        </Card>
      </div>

      <QuickCustomer
        open={addCustomer}
        onClose={() => setAddCustomer(false)}
        onCreated={(c) => {
          customers.reload();
          setCustomerId(c.id);
        }}
      />
    </div>
  );
}

function CostLines({
  lines,
  set,
  update,
  addLabel,
  placeholder,
}: {
  lines: CostLine[];
  set: (f: (xs: CostLine[]) => CostLine[]) => void;
  update: (key: string, p: Partial<CostLine>) => void;
  addLabel: string;
  placeholder: string;
}) {
  return (
    <div className="mt-4 space-y-2">
      {lines.map((c) => (
        <div key={c.key} className="grid gap-2 sm:grid-cols-12">
          <Input className="sm:col-span-7" value={c.description} onChange={(e) => update(c.key, { description: e.target.value })} placeholder={placeholder} />
          <div className="sm:col-span-4">
            <NumberInput value={c.amount} onValue={(v) => update(c.key, { amount: v })} placeholder="المبلغ" />
          </div>
          <Button variant="ghost" size="sm" className="sm:col-span-1" icon={<Trash2 className="size-4 text-expense" />} onClick={() => set((xs) => xs.filter((x) => x.key !== c.key))} aria-label="حذف" />
        </div>
      ))}
      <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => set((xs) => [...xs, costLine()])}>
        {addLabel}
      </Button>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'income' | 'expense' }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line/70 pb-2 last:border-0">
      <span>{label}</span>
      <span className={cx('num', strong ? 'text-base font-extrabold' : 'font-semibold', tone === 'income' && 'text-income', tone === 'expense' && 'text-expense')}>{value}</span>
    </div>
  );
}

function QuickCustomer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (p: Party) => void }) {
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
      const p = await api.post<Party>('/customers', { name, phone });
      toast.success(`انضاف الزبون «${p.name}»`);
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
      title="إضافة زبون"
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
