'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { InvoiceForm } from '@/components/InvoiceForm';
import { PageHeader } from '@/components/ui';

function Inner() {
  const replace = useSearchParams().get('replace') ?? undefined;
  return (
    <>
      <PageHeader title={replace ? 'تعديل فاتورة شراء' : 'فاتورة شراء جديدة'} />
      <InvoiceForm kind="purchase" replaceId={replace} key={replace ?? 'new'} />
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
