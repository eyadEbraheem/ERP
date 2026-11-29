import type { Prisma } from '../generated/prisma/client';

/** عميل Prisma جوّا transaction */
export type Tx = Prisma.TransactionClient;

/** المستخدم الحالي بعد تسجيل الدخول */
export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  roleCode: string;
  isAdmin: boolean;
  permissions: Set<string>;
}

export interface RequestContext {
  user: AuthUser;
  ip?: string;
}
