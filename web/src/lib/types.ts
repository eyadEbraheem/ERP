export type Dec = string;
export type Unit = 'KG' | 'TON';

export interface Me {
  id: string;
  username: string;
  fullName: string;
  roleCode: string;
  isAdmin: boolean;
  permissions: string[];
}

export interface MaterialTotals {
  purchasedKg: Dec;
  soldKg: Dec;
  consumedKg: Dec;
  producedKg: Dec;
  openingKg: Dec;
  adjustedKg: Dec;
  lossKg: Dec;
}

export interface Material {
  id: string;
  name: string;
  type: 'RAW' | 'PROCESSED' | 'FINAL';
  displayUnit: Unit;
  minStockKg: Dec;
  currentQtyKg: Dec;
  avgCostPerKg: Dec;
  lastMovementAt: string | null;
  active: boolean;
  notes: string | null;
  stockValue: Dec;
  isLow: boolean;
  isNegative: boolean;
  totals: MaterialTotals;
}

export interface Party {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
}

export interface Movement {
  id: string;
  occurredAt: string;
  createdAt: string;
  material: { id: string; name: string };
  type: string;
  isReversal: boolean;
  quantityKg: Dec;
  unitCostPerKg: Dec;
  totalCost: Dec;
  qtyAfterKg: Dec;
  avgCostAfter: Dec;
  source: { kind: string; id: string; refNo: string; party?: string; type?: string } | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SaveResult {
  id: string;
  refNo: string;
  negativeStock: { materialId: string; name: string; quantityKg: Dec }[];
}
