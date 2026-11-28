import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { CircusApi } from '../api/client';
import {
  createAccountStore,
  isTokenAccount,
  type AccountsSnapshot,
  type AccountStore,
} from './accountStore';

export interface AccountsView {
  readonly store: AccountStore;
  readonly snapshot: AccountsSnapshot;
}

const TOKEN_ACTIVITY_DAYS = 7;

export function useAccounts(api: CircusApi, enabled: boolean): AccountsView {
  const store = useMemo(
    () =>
      createAccountStore(api, (account, mode) =>
        isTokenAccount(account)
          ? api.usageToken({ account: account.id, mode, report: 'all', days: TOKEN_ACTIVITY_DAYS })
          : api.usageSubscription({ account: account.id, mode }),
      ),
    [api],
  );
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    if (enabled) store.open();
  }, [enabled, store]);
  return { store, snapshot };
}
