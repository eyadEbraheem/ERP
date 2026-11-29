'use client';

import { useApi } from './hooks';

/** إعدادات عامة (مثلاً هل الدفع الآجل شغّال) */
export function useGeneralSettings() {
  const { data } = useApi<{ allowCredit: boolean }>('/settings/general');
  return { allowCredit: data?.allowCredit ?? false, loaded: !!data };
}
