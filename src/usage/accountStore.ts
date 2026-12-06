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
import {
  autoRefreshFor,
  isDue,
  parseAutoRefresh,
  serializeAutoRefresh,
  type AutoRefresh,
  type ChosenAutoRefresh,
} from './autoRefresh';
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
  readonly chosenAutoRefresh: ChosenAutoRefresh;
}

export type FetchReport = (account: Account, mode: ReportMode) => Promise<RemoteReport>;

export interface AutoRefreshStorage {
  read(): string | null;
  write(raw: string): void;
}

interface AccountStoreOptions {
  readonly storage: AutoRefreshStorage;
  readonly maxInFlight?: number;
  readonly now?: () => number;
}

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
  refreshDue(): void;
  setAutoRefresh(id: string, every: AutoRefresh): void;
  checkSignIn(id: string): Promise<void>;
  startedSignIn(id: string): void;
  recheckSignIns(): Promise<void>;
  add(request: UsageAccountAddRequest, every: AutoRefresh): Promise<UsageAccountOutcome>;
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

type Limiter = <T>(task: () => Promise<T>, urgent?: () => boolean) => Promise<T>;

type Priority = 'user' | 'background';

interface Waiting {
  readonly go: () => void;
  readonly urgent: () => boolean;
}

function nextWaiting(waiting: readonly Waiting[]): number {
  const urgentAt = waiting.findIndex((entry) => entry.urgent());
  return urgentAt === -1 ? 0 : urgentAt;
}

const MODE_RANK: Readonly<Record<ReportMode, number>> = { cached: 0, default: 1, refresh: 2 };

export function createLimiter(max: number): Limiter {
  let active = 0;
  const waiting: Waiting[] = [];
  return <T>(task: () => Promise<T>, urgent: () => boolean = () => false) =>
    new Promise<T>((resolve, reject) => {
      const go = () => {
        active += 1;
        new Promise<T>((settle) => settle(task())).then(resolve, reject).finally(() => {
          active -= 1;
          waiting.splice(nextWaiting(waiting), 1)[0]?.go();
        });
      };
      if (active < max) go();
      else waiting.push({ go, urgent });
    });
}

function isOlder(next: RemoteReport, current: RemoteReport | null): boolean {
  const nextAt = newestFetch(next);
  const currentAt = newestFetch(current);
  return nextAt !== null && currentAt !== null && nextAt < currentAt;
}

const stillUnsignedIn = (report: RemoteReport): boolean =>
  report.diagnostic?.code === 'not_signed_in' ||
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
  { storage, maxInFlight = MAX_REPORTS_IN_FLIGHT, now = Date.now }: AccountStoreOptions,
): AccountStore {
  const store = createStore<AccountsSnapshot>({
    list: null,
    listError: null,
    listLoading: false,
    cards: new Map(),
    loading: new Set(),
    signingIn: new Set(),
    chosenAutoRefresh: parseAutoRefresh(storage.read()),
  });
  const snapshot = (): AccountsSnapshot => store.getSnapshot();
  const sequence = createSequence();
  const limit = createLimiter(maxInFlight);
  const flights = new Map<string, Flight<ReportMode>>();
  const floors = new Map<string, number>();
  const running = new Set<string>();
  const queued = new Set<string>();
  const attempted = new Map<string, number>();
  const urgent = new Set<string>();
  const waitingMode = new Map<string, ReportMode>();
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
        waitingMode.set(id, mode);
        update({});
        return limit(
          () => {
            const started = waitingMode.get(id) ?? mode;
            waitingMode.delete(id);
            urgent.delete(id);
            return fetchFor(id, started);
          },
          () => urgent.has(id),
        );
      },
      (landed) => land(id, landed),
      sequence,
    );
    flights.set(id, flight);
    return flight;
  }

  function request(id: string, mode: ReportMode, priority: Priority): void {
    if (mode === 'refresh') attempted.set(id, now());
    if (priority === 'user') urgent.add(id);
    const waiting = waitingMode.get(id);
    if (waiting !== undefined) {
      if (MODE_RANK[mode] > MODE_RANK[waiting]) waitingMode.set(id, mode);
      return;
    }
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
    attempted.delete(id);
    urgent.delete(id);
    update({ cards, signingIn: without(snapshot().signingIn, id) });
  }

  function applyList(list: UsageAccounts): void {
    const shown = new Set(shownAccounts(list).map((account) => account.id));
    [...snapshot().cards.keys()].filter((id) => !shown.has(id)).forEach(forget);
    update({ list, listError: null, listLoading: false });
    [...shown]
      .filter((id) => !snapshot().cards.has(id) && !snapshot().loading.has(id))
      .forEach((id) => request(id, 'cached', 'background'));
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

  function saveAutoRefresh(chosenAutoRefresh: ChosenAutoRefresh): void {
    storage.write(serializeAutoRefresh(chosenAutoRefresh));
    update({ chosenAutoRefresh });
  }

  function keepAutoRefresh(keep: (id: string) => boolean): void {
    const chosen = snapshot().chosenAutoRefresh;
    const kept = new Map([...chosen].filter(([id]) => keep(id)));
    if (kept.size !== chosen.size) saveAutoRefresh(kept);
  }

  function setAutoRefresh(id: string, every: AutoRefresh): void {
    saveAutoRefresh(new Map(snapshot().chosenAutoRefresh).set(id, every));
  }

  function due(account: Account, nowMs: number): boolean {
    const report = snapshot().cards.get(account.id)?.report ?? null;
    return (
      !snapshot().loading.has(account.id) &&
      !isUnsigned(account) &&
      (report === null || !stillUnsignedIn(report)) &&
      isDue({
        every: autoRefreshFor(snapshot().chosenAutoRefresh, account.id),
        fetchedMs: newestFetch(report),
        attemptedMs: attempted.get(account.id) ?? null,
        nowMs,
      })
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
      if (shownAccount(id) !== undefined) request(id, 'refresh', 'user');
    },
    refreshAll(kind) {
      shownAccounts(snapshot().list, kind).forEach((account) =>
        request(account.id, 'refresh', 'user'),
      );
    },
    refreshDue() {
      const nowMs = now();
      shownAccounts(snapshot().list)
        .filter((account) => due(account, nowMs))
        .forEach((account) => request(account.id, 'refresh', 'background'));
    },
    setAutoRefresh,
    async checkSignIn(id) {
      await reload();
      if (shownAccount(id) !== undefined) request(id, 'refresh', 'user');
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
            .forEach((account) => request(account.id, 'refresh', 'user')),
        )
        .finally(() => {
          recheck = null;
        });
      return recheck;
    },
    async add(addRequest, every) {
      const outcome = await api.addUsageAccount(addRequest);
      if (outcome.status === 'ok' && outcome.account !== null) {
        setAutoRefresh(outcome.account.id, every);
        placeAccount(outcome.account);
        request(outcome.account.id, 'refresh', 'user');
        void reload();
      }
      return outcome;
    },
    async replaceKey(updateRequest) {
      const outcome = await api.updateUsageAccount(updateRequest);
      if (outcome.status === 'ok') request(updateRequest.id, 'refresh', 'user');
      else if (isGone(outcome)) void reload();
      return outcome;
    },
    async remove(id) {
      const outcome = await api.removeUsageAccount(id);
      if (removesAccount(outcome)) {
        forget(id);
        const hiddenAccount = outcome.account?.hidden === true ? outcome.account : null;
        if (hiddenAccount === null) keepAutoRefresh((entry) => entry !== id);
        const list = snapshot().list;
        if (list !== null) {
          update({
            list:
              hiddenAccount === null ? withoutAccount(list, id) : withAccount(list, hiddenAccount),
          });
        }
        void reload();
      } else if (isGone(outcome)) {
        keepAutoRefresh((entry) => entry !== id);
        void reload();
      }
      return outcome;
    },
    async unhide(id) {
      const outcome = await api.unhideUsageAccount(id);
      if (outcome.status === 'ok' && outcome.account !== null) {
        placeAccount(outcome.account);
        request(id, 'cached', 'user');
        void reload();
      } else if (isGone(outcome)) void reload();
      return outcome;
    },
  };
}
