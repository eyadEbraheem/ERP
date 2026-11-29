'use client';

import { useParams } from 'next/navigation';
import { InvoiceDetail } from '@/components/InvoiceDetail';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <InvoiceDetail kind="purchase" id={id} />;
}
