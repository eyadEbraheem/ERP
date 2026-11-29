'use client';

import { ProcessList } from '@/components/ProcessList';

export default function Page() {
  return <ProcessList types={['SCREENING']} title="الغربال" subtitle="غربلة مواد المعمل: المادة الداخلة بتنخصم، والناتج المغربل بينضاف للمخزون بتكلفته" />;
}
