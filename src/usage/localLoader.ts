import type { CircusError, UsageLocal, UsageLocalRequest } from '../api/types';
import { createSequence, createSequencedFlight } from '../lib/coalesce';
import { createStore, type Store } from '../lib/store';
import type { LocalQuery } from './localUsage';

export interface LocalResult {
  readonly usage: UsageLocal;
  readonly today: string;
}

export interface LocalEntry {
  readonly data: LocalResult | null;
  readonly error: CircusError | null;
}

interface LocalSnapshot {
  readonly entries: ReadonlyMap<string, LocalEntry>;
  readonly inFlight: string | null;
  readonly queued: string | null;
}

interface LocalLoader extends Pick<Store<LocalSnapshot>, 'subscribe' | 'getSnapshot'> {
  show(query: LocalQuery): void;
  refresh(query: LocalQuery): void;
}

export const isLoading = (snapshot: LocalSnapshot, key: string): boolean =>
  snapshot.inFlight === key || snapshot.queued === key;

export function createLocalLoader(
  fetch: (request: UsageLocalRequest) => Promise<UsageLocal>,
): LocalLoader {
  const store = createStore<LocalSnapshot>({ entries: new Map(), inFlight: null, queued: null });
  const snapshot = (): LocalSnapshot => store.getSnapshot();
  const update = (next: Partial<LocalSnapshot>): void => store.set({ ...snapshot(), ...next });

  const flight = createSequencedFlight<LocalQuery, UsageLocal>(
    ({ key, request }) => {
      update({ inFlight: key, queued: snapshot().queued === key ? null : snapshot().queued });
      return fetch(request);
    },
    ({ arg, result }) => {
      const previous = snapshot().entries.get(arg.key);
      const entry: LocalEntry = result.ok
        ? { data: { usage: result.value, today: arg.today }, error: null }
        : { data: previous?.data ?? null, error: result.error };
      update({ entries: new Map(snapshot().entries).set(arg.key, entry), inFlight: null });
    },
    createSequence(),
  );

  function request(query: LocalQuery): void {
    if (flight.busy) update({ queued: query.key });
    flight.request(query);
  }

  return {
    subscribe: store.subscribe,
    getSnapshot: snapshot,
    show(query) {
      const cached = snapshot().entries.get(query.key)?.data ?? null;
      if (cached !== null || isLoading(snapshot(), query.key)) return;
      request(query);
    },
    refresh(query) {
      if (snapshot().inFlight === query.key) return;
      request(query);
    },
  };
}
