import { useEffect, useMemo } from 'react';
import type { CircusApi } from '../api/client';
import { readStored, writeStored } from '../storage';
import {
  createAccountStore,
  isTokenAccount,
  type AccountStore,
  type AutoRefreshStorage,
} from './accountStore';

const TOKEN_ACTIVITY_DAYS = 7;
const AUTO_REFRESH_KEY = 'circus.usage.auto-refresh';
const AUTO_REFRESH_TICK_MS = 30_000;

const LOCAL_AUTO_REFRESH: AutoRefreshStorage = {
  read: () => readStored(AUTO_REFRESH_KEY),
  write: (raw) => writeStored(AUTO_REFRESH_KEY, raw),
};

// WebKit may throttle timers in a hidden window, so waking up catches up at once
function useAutoRefresh(store: AccountStore): void {
  useEffect(() => {
    const check = () => store.refreshDue();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    const timer = window.setInterval(check, AUTO_REFRESH_TICK_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [store]);
}

export function useAccountStore(api: CircusApi): AccountStore {
  const store = useMemo(
    () =>
      createAccountStore(
        api,
        (account, mode) =>
          isTokenAccount(account)
            ? api.usageToken({
                account: account.id,
                mode,
                report: 'all',
                days: TOKEN_ACTIVITY_DAYS,
              })
            : api.usageSubscription({ account: account.id, mode }),
        { storage: LOCAL_AUTO_REFRESH },
      ),
    [api],
  );
  useEffect(() => {
    store.open();
  }, [store]);
  useAutoRefresh(store);
  return store;
}
