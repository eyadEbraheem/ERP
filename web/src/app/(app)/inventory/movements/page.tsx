'use client';

import { useCan } from '@/lib/auth';
import { Card, PageHeader } from '@/components/ui';
import { InventoryTabs } from '@/components/InventoryTabs';
import { MovementsTable } from '@/components/MovementsTable';

export default function MovementsPage() {
  const can = useCan();
  return (
    <div>
      <PageHeader title="المخزون والجرد" subtitle="كل حركة زادت أو نقصت كمية مادة، مع سببها وتاريخها" />
      <InventoryTabs />
      <Card>
        <MovementsTable showCost={can('materials.view_cost')} />
      </Card>
    </div>
  );
}
