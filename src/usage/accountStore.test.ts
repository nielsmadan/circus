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
    maxInFlight,
  );
}

const inFlight = () => [...pending.values()].flat().length;

beforeEach(() => {
  api = createFakeApi();
  pending = new Map();
  requests = [];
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
      await store.add({ provider: 'droid', label: 'Key 10', secrets: { api_key: 'fk-x' } });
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
