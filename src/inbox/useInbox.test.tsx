import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CircusError, DecideOutcome, DecideRequest, SessionRow } from '../api/types';
import { createFakeApi, NATIVE_INFO, okOutcome, type FakeApi } from '../test/fakeApi';
import { makeKeptRow, makeList, makeRow, makeScanSummary, makeSnoozedRow } from '../test/fixtures';
import type { Settled } from './outbox';
import { landList, settleEffects, useInbox, type LandedList } from './useInbox';

const rowA = makeRow({ id: 'claude-code:a', session_id: 'a', label: 'fix flaky login' });
const rowB = makeRow({
  id: 'claude-code:b',
  session_id: 'b',
  label: 'fix parser',
  mtime: '2026-10-11T12:00:00+00:00',
});
const rowC = makeRow({ id: 'claude-code:c', session_id: 'c', label: 'docs pass' });

function circusError(kind: CircusError['kind'], message = 'boom'): CircusError {
  return { kind, message, exit_code: null, stderr_tail: null };
}

function scanList(rows: readonly SessionRow[], sources: string[] = []) {
  return makeList(rows, { scan: makeScanSummary({ unavailable_sources: sources }) });
}

function outcome(request: DecideRequest, overrides: Partial<DecideOutcome>): DecideOutcome {
  return okOutcome(request, overrides);
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function mountInbox(api: FakeApi, options: { strict?: boolean } = {}) {
  const view = renderHook(() => useInbox(api), { reactStrictMode: options.strict ?? false });
  await flush();
  return view;
}

const ids = (rows: readonly SessionRow[]) => rows.map((row) => row.id);
const texts = (api: { current: ReturnType<typeof useInbox> }) =>
  api.current.toasts.map((toast) => toast.text);
const methods = (api: FakeApi) =>
  api.calls.map((call) => call.method).filter((m) => m !== 'setPending' && m !== 'closeAck');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 16, 14, 30));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useInbox loading', () => {
  it('loads cache, app info, list and scan, and adopts the scan list without listing again', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    expect(methods(api)).toEqual(['cachedList', 'appInfo', 'list', 'scan']);
    expect(result.current.info).toEqual(NATIVE_INFO);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.scanning).toBe(false);
  });

  it('loads once and listens once under StrictMode', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api, { strict: true });
    expect(methods(api)).toEqual(['cachedList', 'appInfo', 'list', 'scan']);
    expect(api.listening).toBe(true);
    expect(api.argsOf('setPending').at(-1)).toEqual([0]);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
  });

  it('paints a cached list as stale until the live list lands', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    api.reply('cachedList', makeList([rowA, rowB, rowC]));
    const live = api.defer('list');
    api.defer('scan');
    const { result } = await mountInbox(api);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id, rowC.id]);
    expect(result.current.listStale).toBe(true);
    live.resolve(makeList([rowA, rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.listStale).toBe(false);
  });

  it('ignores a cached list that arrives after the live list', async () => {
    const api = createFakeApi(makeList([rowA]));
    const cached = api.defer('cachedList');
    const { result } = await mountInbox(api);
    cached.resolve(makeList([rowA, rowB, rowC]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id]);
    expect(result.current.listStale).toBe(false);
  });

  it('carries on silently when the cache read fails', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.fail('cachedList', circusError('failed'));
    const { result } = await mountInbox(api);
    expect(result.current.toasts).toEqual([]);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
  });

  it('memoizes rows across a re-render that changed nothing', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result, rerender } = await mountInbox(api);
    const first = result.current.rows;
    rerender();
    expect(result.current.rows).toBe(first);
  });

  it('coalesces list requests and adopts the newest response', async () => {
    const api = createFakeApi(makeList([rowA]));
    const first = api.defer('list');
    api.reply('list', makeList([rowB]));
    api.defer('scan');
    const { result } = await mountInbox(api);
    act(() => {
      result.current.refresh();
      result.current.refresh();
    });
    expect(api.count('list')).toBe(1);
    first.resolve(makeList([rowA]));
    await flush();
    expect(api.count('list')).toBe(2);
    expect(ids(result.current.rows)).toEqual([rowB.id]);
  });

  it('queues a rescan behind the startup scan', async () => {
    const api = createFakeApi(makeList([rowA]));
    const startup = api.defer('scan');
    const { result } = await mountInbox(api);
    expect(result.current.scanning).toBe(true);
    act(() => result.current.rescan());
    expect(texts(result)).toContain('Rescan queued');
    startup.resolve(scanList([rowA]));
    await flush();
    expect(api.count('scan')).toBe(2);
    expect(api.count('list')).toBe(1);
  });

  it('warns once per set of unavailable sources', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.reply('scan', scanList([rowA], ['codex', 'pi']));
    api.reply('scan', scanList([rowA], ['codex', 'pi']));
    api.reply('scan', scanList([rowA], ['codex']));
    const { result } = await mountInbox(api);
    const warnings = () => texts(result).filter((t) => t.startsWith('Sources unavailable'));
    expect(warnings()).toEqual(['Sources unavailable: codex, pi']);
    act(() => result.current.rescan());
    await flush();
    expect(warnings()).toEqual(['Sources unavailable: codex, pi']);
    act(() => result.current.rescan());
    await flush();
    expect(warnings()).toEqual(['Sources unavailable: codex, pi', 'Sources unavailable: codex']);
  });

  it('warns once when a plain list lands between two scans with the same unavailable sources', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.reply('scan', scanList([rowA], ['codex']));
    api.reply('scan', scanList([rowA], ['codex']));
    const { result } = await mountInbox(api);
    act(() => result.current.refresh());
    await flush();
    act(() => result.current.rescan());
    await flush();
    expect(api.count('list')).toBe(2);
    expect(api.count('scan')).toBe(2);
    expect(texts(result).filter((t) => t.startsWith('Sources unavailable'))).toEqual([
      'Sources unavailable: codex',
    ]);
  });

  it('shows a warning when a scan fails and keeps the list', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.fail('scan', circusError('timeout', 'scan took too long'));
    const { result } = await mountInbox(api);
    expect(texts(result)).toContain('Rescan failed');
    expect(result.current.loadError).toBeNull();
    expect(ids(result.current.rows)).toEqual([rowA.id]);
  });

  it('leaves a failed scan to the load-error banner when the list failed too', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.fail('list', circusError('failed', 'rl not found'));
    const scan = api.defer('scan');
    const { result } = await mountInbox(api);
    expect(result.current.loadError?.message).toBe('rl not found');
    scan.reject(circusError('failed', 'rl not found'));
    await flush();
    expect(texts(result)).toEqual([]);
  });

  it('reports a failed scan again once the list has recovered', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.fail('list', circusError('failed', 'rl not found'));
    const startup = api.defer('scan');
    const { result } = await mountInbox(api);
    expect(result.current.loadError?.message).toBe('rl not found');
    startup.resolve(makeList([rowA]));
    await flush();
    expect(result.current.loadError).toBeNull();
    api.fail('scan', circusError('failed', 'scan broke'));
    act(() => result.current.rescan());
    await flush();
    expect(texts(result)).toContain('Rescan failed');
  });

  it('refetches on focus once the last list is older than a minute', async () => {
    const api = createFakeApi(makeList([rowA]));
    await mountInbox(api);
    expect(api.count('list')).toBe(1);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.count('list')).toBe(1);
    await advance(60_001);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.count('list')).toBe(2);
  });

  it('counts a list dropped as stale as a landing for the focus refetch', async () => {
    const api = createFakeApi(makeList([rowA]));
    const stale = api.defer('list');
    const { result } = await mountInbox(api);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
    await advance(60_001);
    stale.resolve(makeList([rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id]);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.count('list')).toBe(1);
  });

  it('refetches on focus a minute after the first list failed', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.fail('list', circusError('timeout', 'list took too long'));
    api.defer('scan');
    await mountInbox(api);
    await advance(60_001);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.count('list')).toBe(2);
  });
});

describe('useInbox scan flights', () => {
  it('lands a rescan list with one scan call and no follow-up list', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    const lists = api.count('list');
    api.reply('scan', scanList([rowA, rowB]));
    act(() => result.current.rescan());
    await flush();
    expect(api.count('scan')).toBe(2);
    expect(api.count('list')).toBe(lists);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.scanning).toBe(false);
  });

  it('starts a list requested during a busy scan immediately', async () => {
    const api = createFakeApi(makeList([rowA]));
    const scan = api.defer('scan');
    const { result } = await mountInbox(api);
    expect(result.current.scanning).toBe(true);
    api.reply('list', makeList([rowB]));
    act(() => result.current.refresh());
    await flush();
    expect(api.count('list')).toBe(2);
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    scan.resolve(scanList([rowA, rowB]));
    await flush();
  });

  it('drops a scan list older than an applied list and lists exactly once more', async () => {
    const api = createFakeApi(makeList([rowA]));
    const scan = api.defer('scan');
    const { result } = await mountInbox(api);
    api.reply('list', makeList([rowB]));
    act(() => result.current.refresh());
    await flush();
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    api.setList(makeList([rowC]));
    scan.resolve(scanList([rowA, rowB]));
    await flush();
    expect(api.count('list')).toBe(3);
    expect(api.count('scan')).toBe(1);
    expect(ids(result.current.rows)).toEqual([rowC.id]);
    expect(result.current.scanning).toBe(false);
  });

  it('requests a follow-up list when a list started after the scan is still in flight', async () => {
    const api = createFakeApi(makeList([rowA]));
    const scan = api.defer('scan');
    const { result } = await mountInbox(api);
    const overlapping = api.defer('list');
    act(() => result.current.refresh());
    expect(api.count('list')).toBe(2);
    const followUp = api.defer('list');
    scan.resolve(scanList([rowA, rowB, rowC]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id, rowC.id]);
    overlapping.resolve(makeList([rowA]));
    await flush();
    expect(api.count('list')).toBe(3);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id, rowC.id]);
    followUp.resolve(makeList([rowA, rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
  });

  it('lists no more after a scan when the list started after it has already failed', async () => {
    const api = createFakeApi(makeList([rowA]));
    const scan = api.defer('scan');
    const { result } = await mountInbox(api);
    api.fail('list', circusError('timeout', 'list took too long'));
    act(() => result.current.refresh());
    await flush();
    expect(result.current.loadError?.message).toBe('list took too long');
    scan.resolve(scanList([rowA, rowB]));
    await flush();
    expect(api.count('list')).toBe(2);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.loadError).toBeNull();
  });

  it('does not show a load error for a failed list older than the applied list', async () => {
    const api = createFakeApi(makeList([rowA]));
    const slow = api.defer('list');
    api.reply('scan', scanList([rowA, rowB]));
    const { result } = await mountInbox(api);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    slow.reject(circusError('timeout', 'list took too long'));
    await flush();
    expect(result.current.loadError).toBeNull();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
  });

  it.each([
    ['succeeds', true],
    ['fails', false],
  ])(
    'keeps a row settled during a scan hidden until a later list lands when the scan %s',
    async (_name, scanOk) => {
      const api = createFakeApi(makeList([rowA, rowB]));
      const { result } = await mountInbox(api);
      const scan = api.defer('scan');
      act(() => result.current.rescan());
      const refetch = api.defer('list');
      act(() => {
        result.current.decide('archive', rowA);
      });
      await advance(4_000);
      expect(api.count('decide')).toBe(1);
      expect(ids(result.current.rows)).toEqual([rowB.id]);
      if (scanOk) scan.resolve(scanList([rowA, rowB]));
      else scan.reject(circusError('timeout', 'scan took too long'));
      await flush();
      expect(ids(result.current.rows)).toEqual([rowB.id]);
      refetch.resolve(makeList([rowA, rowB]));
      await flush();
      expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    },
  );

  it('never warns about unavailable sources from the cached list', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.reply('cachedList', scanList([rowA], ['codex']));
    api.defer('scan');
    const { result } = await mountInbox(api);
    expect(texts(result)).toEqual([]);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
  });

  it('renders a cached list that has no scan key', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { scan: _scan, ...cached } = makeList([rowA, rowB]);
    expect('scan' in cached).toBe(false);
    api.reply('cachedList', cached);
    api.defer('list');
    api.defer('scan');
    const { result } = await mountInbox(api);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.listStale).toBe(true);
  });

  it('treats a scan list without a scan summary as no unavailable sources', async () => {
    const api = createFakeApi(makeList([rowA]));
    api.reply('scan', scanList([rowA], ['codex']));
    api.reply('scan', makeList([rowA]));
    api.reply('scan', scanList([rowA], ['codex']));
    const { result } = await mountInbox(api);
    const warnings = () => texts(result).filter((t) => t.startsWith('Sources unavailable'));
    act(() => result.current.rescan());
    await flush();
    act(() => result.current.rescan());
    await flush();
    expect(warnings()).toEqual(['Sources unavailable: codex', 'Sources unavailable: codex']);
  });
});

describe('useInbox decisions', () => {
  const kept = makeKeptRow({ id: 'claude-code:k', label: 'kept one' });

  it('lists kept rows apart, hides one while its unkeep is pending and lists it in the inbox after a later list', async () => {
    const api = createFakeApi(makeList([rowA], { kept: [kept] }));
    const { result } = await mountInbox(api);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
    expect(ids(result.current.keptRows)).toEqual([kept.id]);
    act(() => {
      expect(result.current.decide('unkeep', kept)).toBe(true);
    });
    expect(result.current.keptRows).toEqual([]);
    expect(ids(result.current.rows)).toEqual([rowA.id]);
    await advance(4_000);
    await flush();
    expect(texts(result)).toContain('Returned “kept one” to the inbox');
    const unkept = { ...kept, decision: null, kept_at: null, badges: [] };
    act(() => api.setList(makeList([rowA, unkept], { kept: [] })));
    act(() => result.current.refresh());
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, kept.id]);
    expect(result.current.keptRows).toEqual([]);
  });

  it('lists snoozed rows apart and hides one while its wake is pending', async () => {
    const snoozed = makeSnoozedRow({ id: 'claude-code:sn', label: 'snoozed one' });
    const api = createFakeApi(makeList([rowA], { snoozed: [snoozed] }));
    const { result } = await mountInbox(api);
    expect(ids(result.current.snoozedRows)).toEqual([snoozed.id]);
    act(() => {
      expect(result.current.decide('wake', snoozed)).toBe(true);
    });
    expect(result.current.snoozedRows).toEqual([]);
    await advance(4_000);
    await flush();
    expect(texts(result)).toContain('Back in the inbox: “snoozed one”');
  });

  it('shows the not-kept toast when an unkeep wrote nothing', async () => {
    const api = createFakeApi(makeList([rowA], { kept: [kept] }));
    api.setDefault('decide', (request) => Promise.resolve(okOutcome(request, { wrote: false })));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.decide('unkeep', kept);
    });
    await advance(4_000);
    await flush();
    expect(texts(result)).toContain('“kept one” isn’t kept');
  });

  it('hides the row, sends after the undo window and keeps it hidden until a later list', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    const sent = api.defer('decide');
    act(() => {
      expect(result.current.decide('archive', rowA)).toBe(true);
    });
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    expect(texts(result)).toContain('Archive “fix flaky login”');
    await advance(3_999);
    expect(api.count('decide')).toBe(0);
    await advance(1);
    expect(api.argsOf('decide')).toEqual([
      [
        {
          action: 'archive',
          id: rowA.id,
          mtime: rowA.mtime,
          fingerprint: rowA.file_fingerprint,
          until: null,
        },
      ],
    ]);
    const before = api.defer('list');
    const after = api.defer('list');
    act(() => result.current.refresh());
    sent.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    expect(texts(result)).toContain('Archived “fix flaky login”');
    before.resolve(makeList([rowA, rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    expect(api.count('list')).toBe(3);
    after.resolve(makeList([rowA, rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
  });

  it('restores the row and rescans after a "changed since you looked" refusal', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.setDefault('decide', (request) =>
      Promise.resolve(
        outcome(request, {
          status: 'refused',
          code: 'changed',
          reason: 'changed since you looked',
          message: 'changed since you looked',
          wrote: false,
        }),
      ),
    );
    act(() => {
      result.current.decide('archive', rowA);
    });
    await advance(4_000);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(texts(result)).toContain(
      '“fix flaky login” changed since you looked — rescanning to pick up the change',
    );
    expect(api.count('scan')).toBe(2);
    expect(methods(api).slice(-3)).toEqual(['decide', 'list', 'scan']);
  });

  it('restores the row and lists without a rescan after another refusal', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.setDefault('decide', (request) =>
      Promise.resolve(
        outcome(request, {
          status: 'refused',
          code: 'running',
          reason: 'fix flaky login is running',
          message: 'fix flaky login is running',
          wrote: false,
        }),
      ),
    );
    act(() => {
      result.current.decide('archive', rowA);
    });
    await advance(4_000);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(texts(result)).toContain(
      '“fix flaky login” is still running — try again once it has stopped',
    );
    expect(api.count('scan')).toBe(1);
    expect(methods(api).slice(-2)).toEqual(['decide', 'list']);
  });

  it('keeps the row hidden and refreshes when the result is unknown', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.fail('decide', circusError('timeout', 'rl session archive timed out'));
    api.setList(makeList([rowB]));
    act(() => {
      result.current.decide('archive', rowA);
    });
    await advance(4_000);
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    expect(texts(result)).toContain('Archive “fix flaky login”: result unknown — refreshing');
    expect(methods(api).slice(-2)).toEqual(['decide', 'list']);
    await advance(60_000);
    expect(api.count('decide')).toBe(1);
  });

  it('restores the row with an error toast and no refetch for a definite error', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.fail('decide', circusError('invalid_argument', 'bad mtime'));
    act(() => {
      result.current.decide('archive', rowA);
    });
    await advance(4_000);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(result.current.toasts.at(-1)).toMatchObject({
      tone: 'error',
      text: 'Archive “fix flaky login” failed',
    });
    expect(methods(api).at(-1)).toBe('decide');
    await advance(60_000);
    expect(api.count('decide')).toBe(1);
  });

  it('restores an empty harvest without another list', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.setDefault('decide', (request) =>
      Promise.resolve(outcome(request, { status: 'empty', message: 'nothing', wrote: false })),
    );
    act(() => {
      result.current.decide('harvest', rowA);
    });
    await advance(4_000);
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
    expect(texts(result)).toContain(
      'Nothing worth harvesting in “fix flaky login” — ⇧E archives it without a harvest',
    );
    expect(methods(api).at(-1)).toBe('decide');
  });

  it.each([
    ['a running row', makeRow({ ...rowA, running: true }), 'is still running'],
    ['a row with unknown presence', makeRow({ ...rowA, running: null }), 'Can’t tell whether'],
  ])('refuses to archive %s client-side', async (_name, row, text) => {
    const api = createFakeApi(makeList([row]));
    const { result } = await mountInbox(api);
    act(() => {
      expect(result.current.decide('archive', row)).toBe(false);
    });
    expect(result.current.entries).toEqual([]);
    expect(result.current.toasts.at(-1)?.text).toContain(text);
    await advance(10_000);
    expect(api.count('decide')).toBe(0);
  });

  it('refuses every decision in a sandbox whose registry lies outside the world', async () => {
    const api = createFakeApi(makeList([rowA], { registry: '/x/registry.json' }));
    api.setDefault('appInfo', () =>
      Promise.resolve({ ...NATIVE_INFO, environment_label: 'sandbox', world_root: '/w' }),
    );
    const { result } = await mountInbox(api);
    expect(result.current.decisionsBlocked).toBe(
      'Sandbox registry /x/registry.json is outside /w — decisions are disabled',
    );
    act(() => {
      expect(result.current.decide('keep', rowA)).toBe(false);
    });
    expect(result.current.entries).toEqual([]);
    expect(texts(result)).toContain(
      'Sandbox registry /x/registry.json is outside /w — decisions are disabled',
    );
  });

  it('refuses a second decision for a row that already has one pending', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.decide('archive', rowA);
    });
    act(() => {
      expect(result.current.decide('delete', rowA)).toBe(false);
    });
    expect(texts(result)).toContain('“fix flaky login” already has a pending change');
    expect(result.current.entries).toHaveLength(1);
  });

  it('undoes the newest pending decision and reports when nothing is left', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.setList(makeList([rowB]));
    act(() => {
      result.current.decide('archive', rowA);
    });
    await advance(4_000);
    act(() => {
      result.current.decide('delete', rowB);
    });
    act(() => {
      expect(result.current.undo().map((decision) => decision.row.id)).toEqual([rowB.id]);
    });
    expect(texts(result)).toContain('Undid delete “fix parser”');
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    act(() => {
      expect(result.current.undo()).toEqual([]);
    });
    expect(result.current.toasts.at(-1)).toMatchObject({
      text: 'Nothing to undo — archive “fix flaky login” was already sent',
      detail: null,
    });
  });

  it('keeps a snoozed row hidden until a later list, which shows it woken at the same mtime', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    const sent = api.defer('decide');
    const until = new Date(2026, 9, 17, 9, 0).toISOString();
    act(() => {
      expect(result.current.decide('snooze', rowA, until)).toBe(true);
    });
    await advance(4_000);
    const before = api.defer('list');
    const after = api.defer('list');
    act(() => result.current.refresh());
    sent.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    before.resolve(makeList([rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowB.id]);
    after.resolve(makeList([rowA, rowB]));
    await flush();
    expect(ids(result.current.rows)).toEqual([rowA.id, rowB.id]);
  });

  it('keeps a decision toast when a burst of toasts overflows the limit', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.decide('archive', rowA);
    });
    act(() => {
      for (let i = 0; i < 8; i += 1)
        result.current.notify({ tone: 'info', text: `n${i}`, undo: false, detail: null });
    });
    expect(result.current.toasts.length).toBeLessThanOrEqual(6);
    expect(texts(result)).toContain('Archive “fix flaky login”');
    expect(texts(result)).toContain('n7');
  });

  it('keeps a warning toast ahead of plain info toasts on overflow', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.notify({ tone: 'warning', text: 'careful', undo: false, detail: null });
      for (let i = 0; i < 8; i += 1)
        result.current.notify({ tone: 'info', text: `n${i}`, undo: false, detail: null });
    });
    expect(texts(result)).toContain('careful');
    expect(result.current.toasts).toHaveLength(5);
  });

  it('sends nothing and clears toast timers after unmount', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result, unmount } = await mountInbox(api);
    act(() => {
      result.current.decide('archive', rowA);
    });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    await advance(60_000);
    expect(api.count('decide')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useInbox bulk decisions', () => {
  const refusal = (request: DecideRequest) =>
    outcome(request, { status: 'refused', code: 'running', reason: 'running', wrote: false });

  it('sums up only the members that went through and reports each failure', async () => {
    const api = createFakeApi(makeList([rowA, rowB, rowC]));
    const { result } = await mountInbox(api);
    api.setDefault('decide', (request) =>
      Promise.resolve(request.id === rowB.id ? refusal(request) : okOutcome(request)),
    );
    act(() => {
      expect(result.current.decideMany('keep', [rowA, rowB, rowC])).toBe(true);
    });
    expect(texts(result)).toContain('Keep 3 sessions');
    await advance(4_000);
    await flush();
    expect(texts(result)).toEqual([
      '“fix parser” is still running — try again once it has stopped',
      'Kept 2 sessions',
    ]);
  });

  it('sums up nothing when every member failed', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    api.setDefault('decide', (request) => Promise.resolve(refusal(request)));
    act(() => {
      result.current.decideMany('keep', [rowA, rowB]);
    });
    await advance(4_000);
    await flush();
    expect(texts(result)).toEqual([
      '“fix flaky login” is still running — try again once it has stopped',
      '“fix parser” is still running — try again once it has stopped',
    ]);
  });

  it('counts the settled and in-flight members as sent when undoing the rest', async () => {
    const api = createFakeApi(makeList([rowA, rowB, rowC]));
    const { result } = await mountInbox(api);
    const first = api.defer('decide');
    const second = api.defer('decide');
    act(() => {
      result.current.decideMany('keep', [rowA, rowB, rowC]);
    });
    await advance(4_000);
    first.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    expect(api.count('decide')).toBe(2);
    act(() => {
      expect(result.current.undo().map((decision) => decision.row.id)).toEqual([rowC.id]);
    });
    expect(texts(result)).toContain('Undid keep of 1 session (2 already sent)');
    second.resolve(okOutcome(api.decideRequest(1)));
    await flush();
    expect(texts(result)).toContain('Kept 2 sessions');
  });

  it('refuses everything while decisions are blocked', async () => {
    const api = createFakeApi(makeList([rowA, rowB], { registry: '/x/registry.json' }));
    api.setDefault('appInfo', () =>
      Promise.resolve({ ...NATIVE_INFO, environment_label: 'sandbox', world_root: '/w' }),
    );
    const { result } = await mountInbox(api);
    act(() => {
      expect(result.current.decideMany('keep', [rowA, rowB])).toBe(false);
    });
    expect(texts(result)).toEqual([
      'Sandbox registry /x/registry.json is outside /w — decisions are disabled',
    ]);
    expect(result.current.entries).toEqual([]);
  });

  it('refuses to harvest several sessions at once', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    act(() => {
      expect(result.current.decideMany('harvest', [rowA, rowB])).toBe(false);
    });
    expect(texts(result)).toEqual(['Harvest one session at a time — deselect all but one']);
    expect(result.current.entries).toEqual([]);
  });

  it('skips refused rows and decides the one left like a single decision', async () => {
    const busy = makeRow({ ...rowB, running: true });
    const api = createFakeApi(makeList([rowA, busy]));
    const { result } = await mountInbox(api);
    act(() => {
      expect(result.current.decideMany('archive', [rowA, busy])).toBe(true);
    });
    expect(texts(result)).toEqual([
      'fix parser is still running — try again once it has stopped',
      'Archive “fix flaky login”',
    ]);
    expect(result.current.entries.map((entry) => entry.decision.row.id)).toEqual([rowA.id]);
  });

  it('lists every skipped row in the detail', async () => {
    const busyA = makeRow({ ...rowA, running: true });
    const busyB = makeRow({ ...rowB, running: true });
    const api = createFakeApi(makeList([busyA, busyB]));
    const { result } = await mountInbox(api);
    act(() => {
      expect(result.current.decideMany('archive', [busyA, busyB])).toBe(false);
    });
    expect(result.current.toasts).toEqual([
      expect.objectContaining({
        text: 'Skipped 2 sessions',
        detail:
          'fix flaky login is still running — try again once it has stopped\nfix parser is still running — try again once it has stopped',
      }),
    ]);
  });

  it('says how many rows already had a pending change', async () => {
    const api = createFakeApi(makeList([rowA, rowB, rowC]));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.decide('keep', rowA);
    });
    act(() => {
      expect(result.current.decideMany('archive', [rowA, rowB, rowC])).toBe(true);
    });
    expect(texts(result)).toContain('1 session already has a pending change');
    expect(texts(result)).toContain('Archive 2 sessions');
  });

  it('enqueues nothing when every row already has a pending change', async () => {
    const api = createFakeApi(makeList([rowA, rowB]));
    const { result } = await mountInbox(api);
    act(() => {
      result.current.decideMany('keep', [rowA, rowB]);
    });
    act(() => {
      expect(result.current.decideMany('archive', [rowA, rowB])).toBe(false);
    });
    expect(texts(result)).toContain('2 sessions already have a pending change');
    expect(result.current.entries.map((entry) => entry.decision.action)).toEqual(['keep', 'keep']);
  });

  it('sums up the in-flight member when closing discards the rest of its batch', async () => {
    const api = createFakeApi(makeList([rowA, rowB, rowC]));
    const { result } = await mountInbox(api);
    const sent = api.defer('decide');
    act(() => {
      result.current.decideMany('keep', [rowA, rowB, rowC]);
    });
    await advance(4_000);
    act(() => api.emitCloseRequested());
    await flush();
    act(() => result.current.discardUnsent());
    expect(result.current.entries.map((entry) => entry.decision.row.id)).toEqual([rowA.id]);
    sent.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    expect(texts(result)).toContain('Kept 1 session');
    expect(api.count('decide')).toBe(1);
  });
});

describe('useInbox close flow', () => {
  it('reports an error and exits on a later close request when exit fails', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    api.fail('exit', circusError('failed', 'exit denied'));
    act(() => api.emitCloseRequested(450_000));
    await flush();
    expect(result.current.toasts).toContainEqual(
      expect.objectContaining({ text: 'Couldn’t quit', detail: 'exit denied' }),
    );
    expect(result.current.closing).toBe(false);
    expect(result.current.finishBy).toBeNull();
    expect(methods(api).slice(-2)).toEqual(['exit', 'closeCancel']);
    act(() => api.emitCloseRequested());
    await flush();
    expect(api.count('exit')).toBe(2);
    expect(api.count('closeCancel')).toBe(1);
  });

  it('keeps the forced-quit time Rust reports while finishing', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    api.defer('decide');
    act(() => {
      result.current.decide('archive', rowA);
    });
    act(() => api.emitCloseRequested(450_000));
    await flush();
    expect(result.current.finishBy).toBe(Date.now() + 450_000);
    expect(api.count('closeCancel')).toBe(0);
  });
  it('reports the pending count once the close listener is registered', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    expect(api.argsOf('setPending')).toEqual([[0]]);
    act(() => {
      result.current.decide('archive', rowA);
    });
    await flush();
    expect(api.argsOf('setPending')).toEqual([[0], [1]]);
  });

  it('acks, sends pending decisions at once and exits when they finish', async () => {
    const api = createFakeApi(makeList([rowA]));
    const { result } = await mountInbox(api);
    const sent = api.defer('decide');
    act(() => {
      result.current.decide('archive', rowA);
    });
    act(() => api.emitCloseRequested());
    await flush();
    expect(api.count('closeAck')).toBe(1);
    expect(result.current.closing).toBe(true);
    expect(api.count('decide')).toBe(1);
    expect(api.count('exit')).toBe(0);
    sent.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    expect(api.count('exit')).toBe(1);
  });

  it('exits at once when nothing is pending', async () => {
    const api = createFakeApi(makeList([rowA]));
    await mountInbox(api);
    act(() => api.emitCloseRequested());
    await flush();
    expect(api.count('closeAck')).toBe(1);
    expect(api.count('exit')).toBe(1);
  });

  it('discards unsent decisions and exits after the in-flight ones finish', async () => {
    const api = createFakeApi(makeList([rowA, rowB, rowC]));
    const { result } = await mountInbox(api);
    const harvest = api.defer('decide');
    act(() => {
      result.current.decide('harvest', rowA);
    });
    await advance(4_000);
    const keep = api.defer('decide');
    act(() => {
      result.current.decide('keep_going', rowB);
      result.current.decide('archive', rowC);
    });
    await advance(4_000);
    expect(result.current.entries.map((e) => [e.decision.action, e.state])).toEqual([
      ['harvest', 'sending'],
      ['keep_going', 'sending'],
      ['archive', 'queued'],
    ]);
    act(() => api.emitCloseRequested());
    await flush();
    act(() => result.current.discardUnsent());
    expect(result.current.entries).toHaveLength(2);
    keep.resolve(okOutcome(api.decideRequest(1)));
    await flush();
    expect(api.count('exit')).toBe(0);
    harvest.resolve(okOutcome(api.decideRequest(0)));
    await flush();
    expect(api.count('exit')).toBe(1);
    expect(api.argsOf('decide').map(([request]) => request.action)).toEqual([
      'harvest',
      'keep_going',
    ]);
  });
});

describe('settleEffects', () => {
  const decision = { ticket: 1, batchId: 1, action: 'archive' as const, row: rowA, until: null };
  const request: DecideRequest = {
    action: 'archive',
    id: rowA.id,
    mtime: rowA.mtime,
    fingerprint: null,
    until: null,
  };
  const settled = (overrides: Partial<DecideOutcome>): Settled => ({
    kind: 'outcome',
    decision,
    outcome: outcome(request, overrides),
  });

  it.each([
    ['ok', settled({}), [true, true, false]],
    [
      'failed but wrote',
      settled({ status: 'failed', wrote: true, message: 'partial' }),
      [true, true, false],
    ],
    [
      'refused, changed',
      settled({
        status: 'refused',
        code: 'changed',
        wrote: false,
        reason: 'changed since you looked: mtime',
      }),
      [false, true, true],
    ],
    [
      'refused, no fingerprint',
      settled({ status: 'refused', code: 'no_fingerprint', wrote: false, reason: 'no stamp' }),
      [false, true, true],
    ],
    [
      'refused, running',
      settled({ status: 'refused', code: 'running', wrote: false, reason: 'running' }),
      [false, true, false],
    ],
    ['failed', settled({ status: 'failed', wrote: false }), [false, true, false]],
    ['empty', settled({ status: 'empty', wrote: false }), [false, false, false]],
    [
      'unknown',
      { kind: 'unknown', decision, error: circusError('timeout') } as Settled,
      [true, true, false],
    ],
    [
      'error',
      { kind: 'error', decision, error: circusError('invalid_argument') } as Settled,
      [false, false, false],
    ],
    [
      'rl error document',
      { kind: 'failed', decision, error: circusError('rl_error') } as Settled,
      [false, true, false],
    ],
  ])('%s → markApplied, refetch, rescan', (_name, input, expected) => {
    const effects = settleEffects(input);
    expect([effects.markApplied, effects.refetch, effects.rescan]).toEqual(expected);
  });
});

describe('landList', () => {
  const list = (seq: number, ok = true): LandedList => ({ from: 'list', seq, ok });
  const scan = (seq: number, ok = true): LandedList => ({ from: 'scan', seq, ok });

  it.each([
    ['a newer list', 3, list(4), null, [true, false, false, 4]],
    ['a stale list', 4, list(3), null, [false, false, false, 4]],
    ['a newer failed list', 3, list(4, false), null, [false, false, true, 3]],
    ['a stale failed list', 4, list(3, false), null, [false, false, false, 4]],
    ['a newer scan', 3, scan(4), null, [true, false, false, 4]],
    ['a scan older than the applied list', 5, scan(4), null, [false, true, false, 5]],
    ['a scan with an older list in flight', 2, scan(4), 3, [true, false, false, 4]],
    ['a scan with a newer list in flight', 3, scan(4), 5, [true, true, false, 5]],
    ['a stale scan with a newer list in flight', 5, scan(4), 6, [false, true, false, 6]],
    ['a failed scan with a newer list in flight', 3, scan(4, false), 5, [false, false, false, 3]],
  ])(
    '%s → apply, relist, showError, lastAppliedSeq',
    (_name, lastAppliedSeq, landed, listInFlightSince, expected) => {
      const landing = landList(lastAppliedSeq, landed, listInFlightSince);
      expect([landing.apply, landing.relist, landing.showError, landing.lastAppliedSeq]).toEqual(
        expected,
      );
    },
  );
});
