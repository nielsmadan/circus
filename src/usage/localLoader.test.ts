import { describe, expect, it } from 'vitest';
import type { UsageLocal, UsageLocalRequest } from '../api/types';
import { deferred, type Deferred } from '../test/fakeApi';
import { makeUsageLocal } from '../test/fixtures';
import { flushMicrotasks as settle } from '../test/settle';
import { createLocalLoader, isLoading } from './localLoader';
import { localQuery, type LocalChoice } from './localUsage';

const NOW = new Date(Date.UTC(2026, 10, 28, 12));
const WEEK: LocalChoice = { period: 'week', by: 'project' };
const MONTH: LocalChoice = { period: 'month', by: 'project' };
const ALL: LocalChoice = { period: 'all', by: 'model' };

function harness() {
  const requests: UsageLocalRequest[] = [];
  const pending: Deferred<UsageLocal>[] = [];
  const loader = createLocalLoader((request) => {
    requests.push(request);
    const next = deferred<UsageLocal>();
    pending.push(next);
    return next.promise;
  });
  return { loader, requests, pending };
}

describe('createLocalLoader', () => {
  it('keeps a late landing for an older choice out of the newer one', async () => {
    const { loader, requests, pending } = harness();
    loader.show(localQuery(WEEK, NOW));
    loader.show(localQuery(MONTH, NOW));
    expect(requests).toHaveLength(1);
    expect(isLoading(loader.getSnapshot(), 'month:project:2026-11-28')).toBe(true);

    const week = makeUsageLocal({ since: '2026-11-22' });
    pending[0]?.resolve(week);
    await settle();
    const afterWeek = loader.getSnapshot();
    expect(afterWeek.entries.get('week:project:2026-11-28')?.data?.usage).toBe(week);
    expect(afterWeek.entries.get('month:project:2026-11-28')).toBeUndefined();
    expect(isLoading(afterWeek, 'month:project:2026-11-28')).toBe(true);
    expect(requests[1]).toEqual({ since: '2026-10-30', by: 'project' });

    const month = makeUsageLocal({ since: '2026-10-30' });
    pending[1]?.resolve(month);
    await settle();
    expect(loader.getSnapshot().entries.get('month:project:2026-11-28')?.data?.usage).toBe(month);
    expect(isLoading(loader.getSnapshot(), 'month:project:2026-11-28')).toBe(false);
  });

  it('fetches only the newest of several choices made while one is in flight', async () => {
    const { loader, requests, pending } = harness();
    loader.show(localQuery(WEEK, NOW));
    loader.show(localQuery(MONTH, NOW));
    loader.show(localQuery(ALL, NOW));
    expect(isLoading(loader.getSnapshot(), 'month:project:2026-11-28')).toBe(false);
    expect(isLoading(loader.getSnapshot(), 'all:model:2026-11-28')).toBe(true);
    pending[0]?.resolve(makeUsageLocal());
    await settle();
    expect(requests).toEqual([
      { since: '2026-11-22', by: 'project' },
      { since: null, by: 'model' },
    ]);
  });

  it('shows a cached choice without fetching it again and refetches it on refresh', async () => {
    const { loader, requests, pending } = harness();
    loader.show(localQuery(WEEK, NOW));
    pending[0]?.resolve(makeUsageLocal());
    await settle();
    loader.show(localQuery(WEEK, NOW));
    expect(requests).toHaveLength(1);
    loader.refresh(localQuery(WEEK, NOW));
    expect(requests).toHaveLength(2);
    loader.refresh(localQuery(WEEK, NOW));
    expect(requests).toHaveLength(2);
  });

  it('keeps the last good result beside a failed refresh', async () => {
    const { loader, pending } = harness();
    const first = makeUsageLocal();
    loader.show(localQuery(WEEK, NOW));
    pending[0]?.resolve(first);
    await settle();
    loader.refresh(localQuery(WEEK, NOW));
    pending[1]?.reject({ kind: 'timeout', message: 'slow', exit_code: null, stderr_tail: null });
    await settle();
    expect(loader.getSnapshot().entries.get('week:project:2026-11-28')).toEqual({
      data: { usage: first, today: '2026-11-28' },
      error: { kind: 'timeout', message: 'slow', exit_code: null, stderr_tail: null },
    });
  });

  it('fetches the same choice again under the next UTC day’s key', async () => {
    const { loader, requests, pending } = harness();
    loader.show(localQuery(WEEK, NOW));
    pending[0]?.resolve(makeUsageLocal());
    await settle();
    loader.show(localQuery(WEEK, new Date(Date.UTC(2026, 10, 29, 0, 5))));
    expect(requests).toEqual([
      { since: '2026-11-22', by: 'project' },
      { since: '2026-11-23', by: 'project' },
    ]);
  });
});
