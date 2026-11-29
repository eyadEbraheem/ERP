'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProcessForm } from '@/components/ProcessForm';
import { PageHeader } from '@/components/ui';
import type { ProcessType } from '@/lib/processing';

function Inner() {
  const params = useSearchParams();
  const replace = params.get('replace') ?? undefined;
  const type = params.get('type') === 'MIXING' ? 'MIXING' : 'GRINDING';
  return (
    <>
      <PageHeader title={replace ? 'تعديل عملية' : 'عملية جرش أو خلط جديدة'} />
      <ProcessForm types={['GRINDING', 'MIXING']} initialType={type as ProcessType} replaceId={replace} key={replace ?? type} />
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
