import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { CircusApi } from '../api/client';
import { createLocalLoader, isLoading, type LocalEntry } from './localLoader';
import {
  DEFAULT_LOCAL_CHOICE,
  localQuery,
  type LocalChoice,
  type LocalGroup,
  type LocalPeriod,
} from './localUsage';

export interface LocalUsage {
  readonly choice: LocalChoice;
  readonly entry: LocalEntry | null;
  readonly loading: boolean;
  setPeriod(period: LocalPeriod): void;
  setGroup(by: LocalGroup): void;
  refresh(): void;
}

export function useLocalUsage(api: CircusApi, enabled: boolean): LocalUsage {
  const loader = useMemo(() => createLocalLoader((request) => api.usageLocal(request)), [api]);
  const snapshot = useSyncExternalStore(loader.subscribe, loader.getSnapshot);
  const [choice, setChoice] = useState<LocalChoice>(DEFAULT_LOCAL_CHOICE);
  const key = localQuery(choice, new Date()).key;

  useEffect(() => {
    if (enabled) loader.show(localQuery(choice, new Date()));
  }, [enabled, choice, key, loader]);

  const setPeriod = useCallback(
    (period: LocalPeriod) => setChoice((current) => ({ ...current, period })),
    [],
  );
  const setGroup = useCallback(
    (by: LocalGroup) => setChoice((current) => ({ ...current, by })),
    [],
  );
  const refresh = useCallback(
    () => loader.refresh(localQuery(choice, new Date())),
    [loader, choice],
  );

  return {
    choice,
    entry: snapshot.entries.get(key) ?? null,
    loading: isLoading(snapshot, key),
    setPeriod,
    setGroup,
    refresh,
  };
}
