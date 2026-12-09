import { createContext, useContext } from 'react';
import type { UserSummary } from '@swasthyaiq/shared';
import type { Filters } from './filters';

export interface AdminContextValue {
  user: UserSummary;
  /** Calls the API with a fresh token; a 401 signs the admin out. */
  get: <T>(path: string) => Promise<T>;
  /** Same, for changes (DIG-76). Errors carry the API's message. */
  send: <T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => Promise<T>;
  filters: Filters;
  setFilters: (f: Filters) => void;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const v = useContext(AdminContext);
  if (!v) throw new Error('useAdmin outside the signed-in shell');
  return v;
}
