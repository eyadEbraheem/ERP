'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProcessForm } from '@/components/ProcessForm';
import { PageHeader } from '@/components/ui';

function Inner() {
  const params = useSearchParams();
  const replace = params.get('replace') ?? undefined;
  const source = params.get('source') === 'CUSTOMER' ? 'CUSTOMER' : 'FACTORY';
  return (
    <>
      <PageHeader title={replace ? 'تعديل عملية غربلة' : source === 'CUSTOMER' ? 'خدمة غربلة لزبون' : 'عملية غربلة جديدة'} />
      <ProcessForm types={['SCREENING']} initialSource={source} replaceId={replace} key={replace ?? source} />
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
