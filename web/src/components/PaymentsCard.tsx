'use client';

import { useState } from 'react';
import { Ban, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useCan } from '@/lib/auth';
import { useGeneralSettings } from '@/lib/settings';
import { fmtDateTime, fmtSyp, toLocalInput, toNumber } from '@/lib/format';
import type { Dec } from '@/lib/types';
import { Badge, Button, Card, Field, Input, cx } from './ui';
import { ConfirmDialog, Modal, useToast } from './ui/overlay';
import { NumberInput } from './NumberInput';

export interface PaymentRow {
  id: string;
  amount: Dec;
  paidAt: string;
  voided: boolean;
  notes?: string | null;
}

/**
 * الدفعات على فاتورة: المدفوع والمتبقي وسجل الدفعات.
 * إضافة دفعة لاحقة بتظهر بس إذا في رصيد (يعني الدفع الآجل كان شغّال).
 */
export function PaymentsCard({
  kind,
  docId,
  total,
  paidTotal,
  payments,
  active,
  onChange,
}: {
  kind: 'purchase' | 'sale' | 'service';
  docId: string;
  total: Dec | null;
  paidTotal: Dec;
  payments: PaymentRow[];
  active: boolean;
  onChange: () => void;
}) {
  const toast = useToast();
  const can = useCan();
  const { allowCredit } = useGeneralSettings();
  const [adding, setAdding] = useState(false);
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState(toLocalInput());
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const remaining = toNumber(total) - toNumber(paidTotal);
  const isIn = kind !== 'purchase';
  const word = isIn ? 'المقبوض' : 'المدفوع';

  const add = async () => {
    setBusy(true);
    try {
      await api.post('/payments', { kind, id: docId, amount, paidAt: new Date(paidAt).toISOString(), notes });
      toast.success('انسجّلت الدفعة');
      setAdding(false);
      setAmount('');
      setNotes('');
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (reason: string) => {
    if (!cancelId) return;
    setBusy(true);
    try {
      await api.post(`/payments/${cancelId}/cancel`, { reason });
      toast.success('انلغت الدفعة');
      setCancelId(null);
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={isIn ? 'القبض' : 'الدفع'}
      actions={
        active &&
        remaining > 0.001 && (
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => (setAmount(String(remaining)), setAdding(true))}>
            {isIn ? 'قبض دفعة' : 'دفع دفعة'}
          </Button>
        )
      }
    >
      <div className="grid grid-cols-3 gap-3 text-sm">
        <div>
          <div className="text-xs text-muted">الإجمالي</div>
          <div className="num font-bold">{fmtSyp(total)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">{word}</div>
          <div className={cx('num font-bold', isIn ? 'text-income' : 'text-expense')}>{fmtSyp(paidTotal)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">المتبقي</div>
          <div className={cx('num font-bold', remaining > 0.001 ? 'text-warn' : 'text-muted')}>{fmtSyp(remaining)}</div>
        </div>
      </div>
      {payments.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-1.5">
              <span className="text-muted">{fmtDateTime(p.paidAt)}</span>
              <span className={cx('num font-semibold', p.voided && 'text-muted line-through')}>{fmtSyp(p.amount)}</span>
              {p.voided ? (
                <Badge tone="expense">ملغاة</Badge>
              ) : (
                active &&
                allowCredit &&
                can('cash.owner') &&
                payments.filter((x) => !x.voided).length > 1 && (
                  <Button size="sm" variant="ghost" icon={<Ban className="size-3.5" />} onClick={() => setCancelId(p.id)}>
                    إلغاء
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title={isIn ? 'قبض دفعة' : 'دفع دفعة'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              إلغاء
            </Button>
            <Button onClick={add} loading={busy}>
              حفظ
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="المبلغ" required hint={`المتبقي ${fmtSyp(remaining)}`}>
            <NumberInput value={amount} onValue={setAmount} />
          </Field>
          <Field label="التاريخ">
            <Input type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} max={toLocalInput()} />
          </Field>
          <Field label="ملاحظات">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={!!cancelId}
        title="إلغاء دفعة"
        danger
        withReason
        loading={busy}
        confirmLabel="إلغاء الدفعة"
        onClose={() => setCancelId(null)}
        onConfirm={cancel}
        message="بتنعمل حركة صندوق عكسية، والمبلغ بيرجع رصيد على الفاتورة."
      />
    </Card>
  );
}
