import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, RemoteReport } from '../api/types';
import { createFakeApi, deferred, type Deferred, type FakeApi } from '../test/fakeApi';
import {
  makeAccount,
  makeAccountOutcome,
  makeReport,
  makeResult,
  makeUsageAccounts,
} from '../test/fixtures';
import { settle } from '../test/settle';
import { createAccountStore, createLimiter, type AccountStore } from './accountStore';

const droid = (n: number): Account =>
  makeAccount({
    id: `droid-${n}`,
    label: `Key ${n}`,
    provider: 'droid',
    origin: 'added',
    credential: 'token',
    created_at: '2026-11-20T09:00:00+00:00',
  });

const codexHome = (signedIn: boolean): Account =>
  makeAccount({
    id: 'codex-home',
    label: 'Work',
    provider: 'codex',
    origin: 'added',
    credential: 'codex_home',
    signed_in: signedIn,
  });

const openRouter = (n: number): Account =>
  makeAccount({
    id: `openrouter-${n}`,
    label: `Team ${n}`,
    provider: 'openrouter',
    origin: 'added',
    scope: 'token',
    credential: 'token',
  });

const reportAt = (account: Account, fetchedAt: string): RemoteReport =>
  makeReport(account, [makeResult(account, { fetched_at: fetchedAt })]);

let api: FakeApi;
let store: AccountStore;
let pending: Map<string, Deferred<RemoteReport>[]>;
let requests: { account: string; mode: string | undefined }[];
let stored: string | null;
let clock: number;

function storeOver(accounts: Account[], maxInFlight = 3): AccountStore {
  api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts(accounts)));
  return createAccountStore(
    api,
    (account, mode) => {
      requests = [...requests, { account: account.id, mode }];
      const reply = deferred<RemoteReport>();
      pending.set(account.id, [...(pending.get(account.id) ?? []), reply]);
      return reply.promise;
    },
    {
      maxInFlight,
      storage: { read: () => stored, write: (raw) => (stored = raw) },
      now: () => clock,
    },
  );
}

const inFlight = () => [...pending.values()].flat().length;

beforeEach(() => {
  api = createFakeApi();
  pending = new Map();
  requests = [];
  stored = null;
  clock = 0;
});

describe('createLimiter', () => {
  it('runs at most the given number of tasks at once, in order', async () => {
    const limit = createLimiter(2);
    const started: number[] = [];
    const gates = [0, 1, 2, 3].map(() => deferred<null>());
    gates.forEach(
      (gate, index) =>
        void limit(() => {
          started.push(index);
          return gate.promise;
        }),
    );
    await settle();
    expect(started).toEqual([0, 1]);
    gates[1]?.resolve(null);
    await settle();
    expect(started).toEqual([0, 1, 2]);
    gates[0]?.resolve(null);
    await settle();
    expect(started).toEqual([0, 1, 2, 3]);
  });
});

describe('createAccountStore', () => {
  it('loads every account with hidden ones, then each cached report, three at a time', async () => {
    store = storeOver([1, 2, 3, 4, 5].map(droid));
    store.open();
    await settle();
    expect(api.argsOf('usageAccounts')).toEqual([[{ all: true }]]);
    expect(inFlight()).toBe(3);
    expect([...store.getSnapshot().loading].sort()).toEqual([
      'droid-1',
      'droid-2',
      'droid-3',
      'droid-4',
      'droid-5',
    ]);
    pending.get('droid-1')?.[0]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    expect(inFlight()).toBe(4);
    expect(store.getSnapshot().cards.get('droid-1')?.report?.results[0]?.fetched_at).toBe(
      '2026-11-28T11:00:00+00:00',
    );
  });

  it('drops a landing older than what the card already shows', async () => {
    const account = droid(1);
    store = storeOver([account]);
    store.open();
    await settle();
    store.refresh(account.id);
    pending.get(account.id)?.[0]?.resolve(reportAt(account, '2026-11-28T12:00:00+00:00'));
    await settle();
    pending.get(account.id)?.[1]?.resolve(reportAt(account, '2026-11-28T09:00:00+00:00'));
    await settle();
    expect(store.getSnapshot().cards.get(account.id)?.report?.results[0]?.fetched_at).toBe(
      '2026-11-28T12:00:00+00:00',
    );
  });

  it('drops a landing for an account removed while it was in flight', async () => {
    const account = droid(1);
    store = storeOver([account]);
    store.open();
    await settle();
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([])));
    api.reply('removeUsageAccount', makeAccountOutcome({ account }));
    await act(async () => void (await store.remove(account.id)));
    pending.get(account.id)?.[0]?.resolve(reportAt(account, '2026-11-28T12:00:00+00:00'));
    await settle();
    expect(store.getSnapshot().cards.has(account.id)).toBe(false);
    expect(store.getSnapshot().list?.accounts).toEqual([]);
  });

  it('treats a remove whose key could not be deleted as removed', async () => {
    const account = droid(1);
    store = storeOver([account]);
    store.open();
    await settle();
    api.reply(
      'removeUsageAccount',
      makeAccountOutcome({ status: 'refused', code: 'credential_store_failed', account: null }),
    );
    api.defer('usageAccounts');
    await act(async () => void (await store.remove(account.id)));
    expect(store.getSnapshot().list?.accounts.map((entry) => entry.id)).toEqual([]);
  });

  it.each([
    ['removeUsageAccount', (id: string) => store.remove(id)],
    ['unhideUsageAccount', (id: string) => store.unhide(id)],
    [
      'updateUsageAccount',
      (id: string) => store.replaceKey({ id, secrets: { api_key: 'fk-new' } }),
    ],
  ] as const)('reloads the list when %s finds the account gone', async (method, act1) => {
    const account = droid(1);
    store = storeOver([account]);
    store.open();
    await settle();
    api.reply(
      method,
      makeAccountOutcome({ status: 'refused', code: 'unknown_account', account: null }),
    );
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([])));
    await act(async () => void (await act1(account.id)));
    await settle();
    expect(store.getSnapshot().list?.accounts).toEqual([]);
    expect(store.getSnapshot().cards.has(account.id)).toBe(false);
  });

  it('keeps a removed detected account as hidden until the list reloads', async () => {
    const account = makeAccount({ id: 'claude-1', label: 'Claude Code', provider: 'claude' });
    store = storeOver([account]);
    store.open();
    await settle();
    api.reply('removeUsageAccount', makeAccountOutcome({ account: { ...account, hidden: true } }));
    api.defer('usageAccounts');
    await act(async () => void (await store.remove(account.id)));
    expect(store.getSnapshot().list?.accounts).toEqual([{ ...account, hidden: true }]);
  });

  it('places an added account and refreshes its report straight away', async () => {
    store = storeOver([droid(9)]);
    store.open();
    await settle();
    api.reply('addUsageAccount', makeAccountOutcome({ account: droid(10) }));
    api.setDefault('usageAccounts', () =>
      Promise.resolve(makeUsageAccounts([droid(9), droid(10)])),
    );
    await act(async () => {
      await store.add({ provider: 'droid', label: 'Key 10', secrets: { api_key: 'fk-x' } }, 5);
    });
    await settle();
    expect(requests).toEqual([
      { account: 'droid-9', mode: 'cached' },
      { account: 'droid-10', mode: 'refresh' },
    ]);
    expect(store.getSnapshot().list?.accounts.map((entry) => entry.id)).toEqual([
      'droid-9',
      'droid-10',
    ]);
  });

  it('on focus re-reads accounts once and refreshes only profiles that are now signed in', async () => {
    store = storeOver([codexHome(false), droid(1)]);
    store.open();
    await settle();
    pending.forEach((replies, id) =>
      replies[0]?.resolve(
        reportAt(id === 'codex-home' ? codexHome(false) : droid(1), '2026-11-28T11:00:00+00:00'),
      ),
    );
    await settle();
    pending.clear();
    api.setDefault('usageAccounts', () =>
      Promise.resolve(makeUsageAccounts([codexHome(true), droid(1)])),
    );
    await act(async () => {
      await Promise.all([store.recheckSignIns(), store.recheckSignIns()]);
    });
    expect(api.count('usageAccounts')).toBe(2);
    expect([...pending.keys()]).toEqual(['codex-home']);
  });

  it('keeps at most three reports in flight across subscription and token accounts', async () => {
    store = storeOver([droid(1), droid(2), droid(3), openRouter(1), openRouter(2)]);
    store.open();
    await settle();
    expect(api.count('usageAccounts')).toBe(1);
    expect(inFlight()).toBe(3);
    expect(store.getSnapshot().loading.size).toBe(5);
  });

  it('refreshes only the accounts of the section that asked', async () => {
    store = storeOver([droid(1), openRouter(1)]);
    store.open();
    await settle();
    pending.forEach((replies, id) =>
      replies[0]?.resolve(
        reportAt(id === 'droid-1' ? droid(1) : openRouter(1), '2026-11-28T11:00:00+00:00'),
      ),
    );
    await settle();
    requests = [];
    store.refreshAll('token');
    await settle();
    expect(requests).toEqual([{ account: 'openrouter-1', mode: 'refresh' }]);
  });

  it('refreshes a profile whose sign-in was opened on focus until it reports signed in', async () => {
    const expired = codexHome(true);
    const rejected = makeReport(expired, [
      makeResult(expired, {
        status: 'not_configured',
        data: null,
        diagnostic: { code: 'not_signed_in', message: 'login rejected', retry_at: null },
      }),
    ]);
    store = storeOver([expired]);
    store.open();
    await settle();
    pending.get(expired.id)?.[0]?.resolve(rejected);
    await settle();
    store.startedSignIn(expired.id);
    expect(store.getSnapshot().signingIn).toEqual(new Set([expired.id]));
    await act(async () => store.recheckSignIns());
    expect(requests.at(-1)).toEqual({ account: expired.id, mode: 'refresh' });
    pending.get(expired.id)?.[1]?.resolve(rejected);
    await settle();
    expect(store.getSnapshot().signingIn).toEqual(new Set([expired.id]));
    await act(async () => store.recheckSignIns());
    pending.get(expired.id)?.[2]?.resolve(reportAt(expired, '2026-11-28T12:00:00+00:00'));
    await settle();
    expect(store.getSnapshot().signingIn).toEqual(new Set());
    expect(requests.filter((entry) => entry.mode === 'refresh')).toHaveLength(2);
  });

  it('stops tracking an abandoned sign-in after three rechecks', async () => {
    const expired = codexHome(true);
    const rejected = makeReport(expired, [
      makeResult(expired, {
        status: 'not_configured',
        data: null,
        diagnostic: { code: 'not_signed_in', message: 'login rejected', retry_at: null },
      }),
    ]);
    store = storeOver([expired]);
    store.open();
    await settle();
    pending.get(expired.id)?.[0]?.resolve(rejected);
    await settle();
    store.startedSignIn(expired.id);
    for (const attempt of [1, 2, 3]) {
      await act(async () => store.recheckSignIns());
      pending.get(expired.id)?.[attempt]?.resolve(rejected);
      await settle();
    }
    expect(store.getSnapshot().signingIn).toEqual(new Set());
  });
});

describe('auto-refresh', () => {
  const MIN = 60_000;
  const NOON = Date.parse('2026-11-28T12:00:00+00:00');

  async function landedAt(accounts: Account[], fetchedAt: string): Promise<void> {
    store = storeOver(accounts);
    store.open();
    await settle();
    accounts.forEach((account) =>
      pending.get(account.id)?.[0]?.resolve(reportAt(account, fetchedAt)),
    );
    await settle();
  }

  const refreshed = () =>
    requests.filter((entry) => entry.mode === 'refresh').map((entry) => entry.account);

  const tickAt = (ms: number) => {
    clock = ms;
    store.refreshDue();
  };

  it('refreshes each shown account whose report is older than its interval', async () => {
    stored = JSON.stringify({ 'droid-2': 15 });
    await landedAt([droid(1), droid(2), openRouter(1)], '2026-11-28T12:00:00+00:00');
    tickAt(NOON + 5 * MIN - 1);
    expect(refreshed()).toEqual([]);
    tickAt(NOON + 5 * MIN);
    expect(refreshed()).toEqual(['droid-1', 'openrouter-1']);
    tickAt(NOON + 15 * MIN);
    expect(refreshed()).toEqual(['droid-1', 'openrouter-1', 'droid-2']);
  });

  it('skips a hidden account', async () => {
    await landedAt([droid(1), { ...droid(2), hidden: true }], '2026-11-28T11:00:00+00:00');
    tickAt(NOON);
    expect(refreshed()).toEqual(['droid-1']);
  });

  it('waits a full interval after a refresh that brought nothing newer', async () => {
    await landedAt([droid(1)], '2026-11-28T11:00:00+00:00');
    tickAt(NOON);
    pending.get('droid-1')?.[1]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    tickAt(NOON + 4 * MIN);
    expect(refreshed()).toEqual(['droid-1']);
    tickAt(NOON + 5 * MIN);
    expect(refreshed()).toEqual(['droid-1', 'droid-1']);
  });

  it('counts a manual refresh as the latest attempt', async () => {
    await landedAt([droid(1)], '2026-11-28T11:00:00+00:00');
    clock = NOON;
    store.refresh('droid-1');
    pending.get('droid-1')?.[1]?.reject(new Error('offline'));
    await settle();
    tickAt(NOON + 4 * MIN);
    expect(refreshed()).toEqual(['droid-1']);
    tickAt(NOON + 5 * MIN);
    expect(refreshed()).toEqual(['droid-1', 'droid-1']);
  });

  it('leaves an account alone while it is loading, off or signed out', async () => {
    stored = JSON.stringify({ 'droid-2': 'off' });
    store = storeOver([droid(1), droid(2), codexHome(false)]);
    store.open();
    await settle();
    tickAt(NOON);
    expect(refreshed()).toEqual([]);
    pending.get('droid-1')?.[0]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    pending.get('droid-2')?.[0]?.resolve(reportAt(droid(2), '2026-11-28T11:00:00+00:00'));
    pending
      .get('codex-home')?.[0]
      ?.resolve(reportAt(codexHome(false), '2026-11-28T11:00:00+00:00'));
    await settle();
    tickAt(NOON);
    expect(refreshed()).toEqual(['droid-1']);
  });

  it('waits for a sign-in when the last report says the sign-in expired', async () => {
    const expired = codexHome(true);
    store = storeOver([expired, droid(1)]);
    store.open();
    await settle();
    pending.get(expired.id)?.[0]?.resolve(
      makeReport(expired, [
        makeResult(expired, {
          status: 'not_configured',
          fetched_at: '2026-11-28T11:00:00+00:00',
          data: null,
          diagnostic: { code: 'not_signed_in', message: 'login rejected', retry_at: null },
        }),
      ]),
    );
    pending.get('droid-1')?.[0]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    tickAt(NOON);
    expect(refreshed()).toEqual(['droid-1']);
  });

  it('starts a manual refresh before queued background refreshes', async () => {
    store = storeOver([1, 2, 3, 4, 5].map(droid), 1);
    store.open();
    await settle();
    for (const n of [1, 2, 3, 4, 5]) {
      pending.get(`droid-${n}`)?.[0]?.resolve(reportAt(droid(n), '2026-11-28T11:00:00+00:00'));
      await settle();
    }
    tickAt(NOON);
    store.refresh('droid-5');
    pending.get('droid-1')?.[1]?.resolve(reportAt(droid(1), '2026-11-28T12:00:00+00:00'));
    await settle();
    expect(requests.at(-1)).toEqual({ account: 'droid-5', mode: 'refresh' });
    pending.get('droid-5')?.[1]?.resolve(reportAt(droid(5), '2026-11-28T12:00:00+00:00'));
    await settle();
    expect(store.getSnapshot().loading.has('droid-5')).toBe(false);
    expect(requests.at(-1)).toEqual({ account: 'droid-2', mode: 'refresh' });
  });

  it('starts a user refresh before the cached reads queued after a list read', async () => {
    store = storeOver([droid(1), droid(2), droid(3)], 1);
    store.open();
    await settle();
    store.refresh('droid-3');
    pending.get('droid-1')?.[0]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    expect(requests.at(-1)).toEqual({ account: 'droid-3', mode: 'refresh' });
  });

  it('turns a cached read still waiting for a slot into the refresh the user asked for', async () => {
    store = storeOver([droid(1), droid(2)], 1);
    store.open();
    await settle();
    store.refresh('droid-2');
    pending.get('droid-1')?.[0]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    expect(requests).toEqual([
      { account: 'droid-1', mode: 'cached' },
      { account: 'droid-2', mode: 'refresh' },
    ]);
  });

  it('waits for a sign-in when the whole report says the sign-in expired', async () => {
    const expired = codexHome(true);
    store = storeOver([expired]);
    store.open();
    await settle();
    pending.get(expired.id)?.[0]?.resolve({
      ...reportAt(expired, '2026-11-28T11:00:00+00:00'),
      diagnostic: { code: 'not_signed_in', message: 'login rejected', retry_at: null },
    });
    await settle();
    tickAt(NOON);
    expect(refreshed()).toEqual([]);
  });

  it('refreshes an account again on time after it was hidden and shown', async () => {
    await landedAt([droid(1)], '2026-11-28T11:00:00+00:00');
    tickAt(NOON);
    pending.get('droid-1')?.[1]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    api.setDefault('usageAccounts', () =>
      Promise.resolve(makeUsageAccounts([{ ...droid(1), hidden: true }])),
    );
    await act(async () => store.reload());
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([droid(1)])));
    await act(async () => store.reload());
    pending.get('droid-1')?.[2]?.resolve(reportAt(droid(1), '2026-11-28T11:00:00+00:00'));
    await settle();
    tickAt(NOON + MIN);
    expect(refreshed()).toEqual(['droid-1', 'droid-1']);
  });

  it('saves a chosen interval and forgets it when the account is removed', async () => {
    await landedAt([droid(1)], '2026-11-28T12:00:00+00:00');
    store.setAutoRefresh('droid-1', 30);
    expect(store.getSnapshot().chosenAutoRefresh.get('droid-1')).toBe(30);
    expect(JSON.parse(stored ?? '')).toEqual({ 'droid-1': 30 });
    api.defer('usageAccounts');
    api.reply('removeUsageAccount', makeAccountOutcome({ account: null }));
    await act(async () => void (await store.remove('droid-1')));
    expect(JSON.parse(stored ?? '')).toEqual({});
  });

  it('forgets the interval when the account turns out to be gone already', async () => {
    await landedAt([droid(1)], '2026-11-28T12:00:00+00:00');
    store.setAutoRefresh('droid-1', 30);
    api.defer('usageAccounts');
    api.reply(
      'removeUsageAccount',
      makeAccountOutcome({ status: 'refused', code: 'unknown_account', account: null }),
    );
    await act(async () => void (await store.remove('droid-1')));
    expect(JSON.parse(stored ?? '')).toEqual({});
  });

  it('keeps the interval of an account that drops out of one list read', async () => {
    stored = JSON.stringify({ 'droid-1': 30, 'droid-2': 60 });
    await landedAt([droid(1), droid(2)], '2026-11-28T12:00:00+00:00');
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([droid(2)])));
    await act(async () => store.reload());
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([droid(1), droid(2)])));
    await act(async () => store.reload());
    expect(store.getSnapshot().chosenAutoRefresh.get('droid-1')).toBe(30);
  });

  it('keeps the interval of a detected account it only hides', async () => {
    const claude = makeAccount({ id: 'claude-1', provider: 'claude' });
    await landedAt([claude], '2026-11-28T12:00:00+00:00');
    store.setAutoRefresh(claude.id, 60);
    api.reply('removeUsageAccount', makeAccountOutcome({ account: { ...claude, hidden: true } }));
    api.setDefault('usageAccounts', () =>
      Promise.resolve(makeUsageAccounts([{ ...claude, hidden: true }])),
    );
    await act(async () => void (await store.remove(claude.id)));
    await settle();
    expect(JSON.parse(stored ?? '')).toEqual({ 'claude-1': 60 });
  });

  it('saves the interval chosen while adding an account', async () => {
    await landedAt([], '2026-11-28T12:00:00+00:00');
    const added = droid(7);
    api.reply('addUsageAccount', makeAccountOutcome({ account: added }));
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([added])));
    await act(
      async () =>
        void (await store.add(
          { provider: 'droid', label: 'Key 7', secrets: { api_key: 'k' } },
          15,
        )),
    );
    expect(store.getSnapshot().chosenAutoRefresh.get(added.id)).toBe(15);
  });
});
