'use client';

import { ProcessList } from '@/components/ProcessList';

export default function Page() {
  return <ProcessList types={['GRINDING', 'MIXING']} title="الجاروشة والخلاط" subtitle="جرش وخلط مواد المعمل، مع حساب تكلفة كيلو المنتج الناتج" />;
}
