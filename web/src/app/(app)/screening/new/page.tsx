'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProcessForm } from '@/components/ProcessForm';
import { PageHeader } from '@/components/ui';

function Inner() {
  const replace = useSearchParams().get('replace') ?? undefined;
  return (
    <>
      <PageHeader title={replace ? 'تعديل عملية غربلة' : 'عملية غربلة جديدة'} />
      <ProcessForm types={['SCREENING']} replaceId={replace} key={replace ?? 'new'} />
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
