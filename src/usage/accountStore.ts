import type { CircusApi } from '../api/client';
import {
  toCircusError,
  type Account,
  type CircusError,
  type RemoteReport,
  type ReportMode,
  type UsageAccountAddRequest,
  type UsageAccountOutcome,
  type UsageAccountUpdateRequest,
  type UsageAccounts,
} from '../api/types';
import { createSequence, createSequencedFlight, type Flight, type Landed } from '../lib/coalesce';
import { createStore, type Store } from '../lib/store';
import { isUnsigned, newestFetch } from './diagnostics';

const MAX_REPORTS_IN_FLIGHT = 3;
const MAX_SIGN_IN_RECHECKS = 3;

export type CardEntry =
  | { readonly report: RemoteReport; readonly error: null; readonly seq: number }
  | { readonly report: RemoteReport | null; readonly error: CircusError; readonly seq: number };

export interface AccountsSnapshot {
  readonly list: UsageAccounts | null;
  readonly listError: CircusError | null;
  readonly listLoading: boolean;
  readonly cards: ReadonlyMap<string, CardEntry>;
  readonly loading: ReadonlySet<string>;
  readonly signingIn: ReadonlySet<string>;
}

export type FetchReport = (account: Account, mode: ReportMode) => Promise<RemoteReport>;

type AccountApi = Pick<
  CircusApi,
  | 'usageAccounts'
  | 'addUsageAccount'
  | 'updateUsageAccount'
  | 'removeUsageAccount'
  | 'unhideUsageAccount'
>;

export interface AccountStore extends Pick<Store<AccountsSnapshot>, 'subscribe' | 'getSnapshot'> {
  open(): void;
  reload(): Promise<void>;
  refresh(id: string): void;
  refreshAll(kind: AccountsKind): void;
  checkSignIn(id: string): Promise<void>;
  startedSignIn(id: string): void;
  recheckSignIns(): Promise<void>;
  add(request: UsageAccountAddRequest): Promise<UsageAccountOutcome>;
  replaceKey(request: UsageAccountUpdateRequest): Promise<UsageAccountOutcome>;
  remove(id: string): Promise<UsageAccountOutcome>;
  unhide(id: string): Promise<UsageAccountOutcome>;
}

export type AccountsKind = 'subscription' | 'token';

export const isTokenAccount = (account: Account): boolean => account.scope === 'token';

const IN_SCOPE: Readonly<Record<AccountsKind, (account: Account) => boolean>> = {
  subscription: (account) => !isTokenAccount(account),
  token: isTokenAccount,
};

const inKind = (account: Account, kind: AccountsKind | undefined): boolean =>
  kind === undefined || IN_SCOPE[kind](account);

export const shownAccounts = (list: UsageAccounts | null, kind?: AccountsKind): Account[] =>
  (list?.accounts ?? []).filter((account) => !account.hidden && inKind(account, kind));

export const hiddenAccounts = (list: UsageAccounts | null, kind?: AccountsKind): Account[] =>
  (list?.accounts ?? []).filter((account) => account.hidden && inKind(account, kind));

export function createLimiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return <T>(task: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const go = () => {
        active += 1;
        new Promise<T>((settle) => settle(task())).then(resolve, reject).finally(() => {
          active -= 1;
          waiting.shift()?.();
        });
      };
      if (active < max) go();
      else waiting.push(go);
    });
}

function isOlder(next: RemoteReport, current: RemoteReport | null): boolean {
  const nextAt = newestFetch(next);
  const currentAt = newestFetch(current);
  return nextAt !== null && currentAt !== null && nextAt < currentAt;
}

const stillUnsignedIn = (report: RemoteReport): boolean =>
  report.results.some((result) => result.diagnostic?.code === 'not_signed_in');

const withAccount = (list: UsageAccounts, account: Account): UsageAccounts => ({
  ...list,
  accounts: list.accounts.some((entry) => entry.id === account.id)
    ? list.accounts.map((entry) => (entry.id === account.id ? account : entry))
    : [...list.accounts, account],
});

const withoutAccount = (list: UsageAccounts, id: string): UsageAccounts => ({
  ...list,
  accounts: list.accounts.filter((entry) => entry.id !== id),
});

const without = (set: ReadonlySet<string>, id: string): ReadonlySet<string> =>
  new Set([...set].filter((entry) => entry !== id));

const removesAccount = (outcome: UsageAccountOutcome): boolean =>
  outcome.status === 'ok' || outcome.code === 'credential_store_failed';

const isGone = (outcome: UsageAccountOutcome): boolean =>
  outcome.code === 'unknown_account' || outcome.code === 'invalid_account_id';

export function createAccountStore(
  api: AccountApi,
  fetchReport: FetchReport,
  maxInFlight: number = MAX_REPORTS_IN_FLIGHT,
): AccountStore {
  const store = createStore<AccountsSnapshot>({
    list: null,
    listError: null,
    listLoading: false,
    cards: new Map(),
    loading: new Set(),
    signingIn: new Set(),
  });
  const snapshot = (): AccountsSnapshot => store.getSnapshot();
  const sequence = createSequence();
  const limit = createLimiter(maxInFlight);
  const flights = new Map<string, Flight<ReportMode>>();
  const floors = new Map<string, number>();
  const running = new Set<string>();
  const queued = new Set<string>();
  let listSeq = 0;
  let recheck: Promise<void> | null = null;
  const recheckCounts = new Map<string, number>();

  function update(next: Partial<AccountsSnapshot>): void {
    store.set({ ...snapshot(), ...next, loading: new Set([...running, ...queued]) });
  }

  const shownAccount = (id: string): Account | undefined =>
    shownAccounts(snapshot().list).find((account) => account.id === id);

  function land(id: string, { seq, result }: Landed<ReportMode, RemoteReport>): void {
    running.delete(id);
    const current = snapshot().cards.get(id) ?? null;
    const dropped =
      shownAccount(id) === undefined ||
      seq <= (floors.get(id) ?? 0) ||
      (current !== null && current.seq > seq) ||
      (result.ok && isOlder(result.value, current?.report ?? null));
    if (dropped) {
      update({});
      return;
    }
    const entry: CardEntry = result.ok
      ? { report: result.value, error: null, seq }
      : { report: current?.report ?? null, error: result.error, seq };
    const signedIn = result.ok && !stillUnsignedIn(result.value);
    update({
      cards: new Map(snapshot().cards).set(id, entry),
      ...(signedIn && snapshot().signingIn.has(id)
        ? { signingIn: without(snapshot().signingIn, id) }
        : {}),
    });
  }

  function fetchFor(id: string, mode: ReportMode): Promise<RemoteReport> {
    const account = shownAccount(id);
    return account === undefined
      ? Promise.reject(toCircusError(`no shown account ${id}`))
      : fetchReport(account, mode);
  }

  function flightFor(id: string): Flight<ReportMode> {
    const existing = flights.get(id);
    if (existing !== undefined) return existing;
    const flight = createSequencedFlight<ReportMode, RemoteReport>(
      (mode) => {
        running.add(id);
        queued.delete(id);
        update({});
        return limit(() => fetchFor(id, mode));
      },
      (landed) => land(id, landed),
      sequence,
    );
    flights.set(id, flight);
    return flight;
  }

  function request(id: string, mode: ReportMode): void {
    const flight = flightFor(id);
    if (flight.busy) {
      queued.add(id);
      update({});
    }
    flight.request(mode);
  }

  function forget(id: string): void {
    floors.set(id, sequence.lastStarted);
    const cards = new Map(snapshot().cards);
    cards.delete(id);
    update({ cards, signingIn: without(snapshot().signingIn, id) });
  }

  function applyList(list: UsageAccounts): void {
    const shown = new Set(shownAccounts(list).map((account) => account.id));
    [...snapshot().cards.keys()].filter((id) => !shown.has(id)).forEach(forget);
    update({ list, listError: null, listLoading: false });
    [...shown]
      .filter((id) => !snapshot().cards.has(id) && !snapshot().loading.has(id))
      .forEach((id) => request(id, 'cached'));
  }

  function reload(): Promise<void> {
    listSeq += 1;
    const seq = listSeq;
    update({ listLoading: true });
    return api.usageAccounts({ all: true }).then(
      (list) => {
        if (seq === listSeq) applyList(list);
      },
      (raw: unknown) => {
        if (seq === listSeq) update({ listError: toCircusError(raw), listLoading: false });
      },
    );
  }

  function placeAccount(account: Account): void {
    const list = snapshot().list;
    if (list !== null) update({ list: withAccount(list, account) });
  }

  return {
    subscribe: store.subscribe,
    getSnapshot: snapshot,
    open() {
      const { list, listLoading, listError } = snapshot();
      if (list === null && !listLoading && listError === null) void reload();
    },
    reload,
    refresh(id) {
      if (shownAccount(id) !== undefined) request(id, 'refresh');
    },
    refreshAll(kind) {
      shownAccounts(snapshot().list, kind).forEach((account) => request(account.id, 'refresh'));
    },
    async checkSignIn(id) {
      await reload();
      if (shownAccount(id) !== undefined) request(id, 'refresh');
    },
    startedSignIn(id) {
      recheckCounts.delete(id);
      update({ signingIn: new Set([...snapshot().signingIn, id]) });
    },
    recheckSignIns() {
      if (recheck !== null) return recheck;
      const candidates = new Set([
        ...shownAccounts(snapshot().list)
          .filter(isUnsigned)
          .map((account) => account.id),
        ...snapshot().signingIn,
      ]);
      const spent = [...snapshot().signingIn].filter((id) => {
        const count = (recheckCounts.get(id) ?? 0) + 1;
        recheckCounts.set(id, count);
        return count >= MAX_SIGN_IN_RECHECKS;
      });
      if (spent.length > 0) {
        spent.forEach((id) => recheckCounts.delete(id));
        update({
          signingIn: new Set([...snapshot().signingIn].filter((id) => !spent.includes(id))),
        });
      }
      recheck = reload()
        .then(() =>
          shownAccounts(snapshot().list)
            .filter((account) => candidates.has(account.id) && !isUnsigned(account))
            .forEach((account) => request(account.id, 'refresh')),
        )
        .finally(() => {
          recheck = null;
        });
      return recheck;
    },
    async add(addRequest) {
      const outcome = await api.addUsageAccount(addRequest);
      if (outcome.status === 'ok' && outcome.account !== null) {
        placeAccount(outcome.account);
        request(outcome.account.id, 'refresh');
        void reload();
      }
      return outcome;
    },
    async replaceKey(updateRequest) {
      const outcome = await api.updateUsageAccount(updateRequest);
      if (outcome.status === 'ok') request(updateRequest.id, 'refresh');
      else if (isGone(outcome)) void reload();
      return outcome;
    },
    async remove(id) {
      const outcome = await api.removeUsageAccount(id);
      if (removesAccount(outcome)) {
        forget(id);
        const list = snapshot().list;
        if (list !== null) {
          update({
            list:
              outcome.account?.hidden === true
                ? withAccount(list, outcome.account)
                : withoutAccount(list, id),
          });
        }
        void reload();
      } else if (isGone(outcome)) void reload();
      return outcome;
    },
    async unhide(id) {
      const outcome = await api.unhideUsageAccount(id);
      if (outcome.status === 'ok' && outcome.account !== null) {
        placeAccount(outcome.account);
        request(id, 'cached');
        void reload();
      } else if (isGone(outcome)) void reload();
      return outcome;
    },
  };
}
