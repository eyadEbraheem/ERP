'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Me } from './types';

const AuthContext = createContext<Me | null>(null);

export function AuthProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <AuthContext.Provider value={me}>{children}</AuthContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(AuthContext);
  if (!me) throw new Error('useMe خارج AuthProvider');
  return me;
}

/** فحص الصلاحية بالواجهة للترتيب بس. الحماية الفعلية بالـ API. */
export function useCan() {
  const me = useMe();
  return (permission: string) => me.isAdmin || me.permissions.includes(permission);
}
