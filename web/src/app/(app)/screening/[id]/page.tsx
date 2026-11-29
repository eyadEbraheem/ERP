'use client';

import { useParams } from 'next/navigation';
import { ProcessDetail } from '@/components/ProcessDetail';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <ProcessDetail id={id} />;
}
