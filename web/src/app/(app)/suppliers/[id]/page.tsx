'use client';

import { useParams } from 'next/navigation';
import { PartyDetail } from '@/components/PartyPages';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <PartyDetail kind="supplier" id={id} />;
}
