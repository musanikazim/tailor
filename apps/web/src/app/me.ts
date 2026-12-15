import { useQuery } from '@tanstack/react-query';
import type { Me } from '@tailor/contract';
import { api, unwrap } from '../api/client';

/** The signed-in user, with permissions and branches. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async (): Promise<Me> => unwrap(await api.GET('/me')),
    staleTime: 60_000,
  });
}

const BRANCH_KEY = 'tailor.branch';

/** The branch picked in the top bar. Falls back to the user's first branch. */
export function currentBranchId(me: Me): string | null {
  const stored = localStorage.getItem(BRANCH_KEY);
  if (stored && me.branches.some((b) => b.id === stored)) return stored;
  return me.branches[0]?.id ?? null;
}

export function setCurrentBranchId(id: string): void {
  localStorage.setItem(BRANCH_KEY, id);
}

// Kept in its own file so it can be used without loading the API client.
export { can } from './can';
