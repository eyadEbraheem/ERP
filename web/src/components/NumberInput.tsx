'use client';

import type { InputHTMLAttributes } from 'react';
import { normalizeDigits } from '@/lib/format';
import { Input } from './ui';

/**
 * حقل رقمي بيقبل الأرقام العربية والإنجليزية، وبيرجّع النص المنظّف.
 * منستعمل نص مو number مشان ما تضيع دقة المبالغ الكبيرة.
 */
export function NumberInput({
  value,
  onValue,
  invalid,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onValue: (v: string) => void; invalid?: boolean }) {
  return (
    <Input
      {...rest}
      invalid={invalid}
      inputMode="decimal"
      dir="ltr"
      className="num text-end"
      value={value}
      onChange={(e) => {
        const v = normalizeDigits(e.target.value);
        if (v === '' || /^-?\d*\.?\d*$/.test(v)) onValue(v);
      }}
    />
  );
}
