import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { makeKeptRow, makeList, makeSnoozedRow } from '../test/fixtures';
import { pressShortcut, shortcutHarness } from '../test/shortcuts';
import { createMemoryApi } from './memoryApi';
import { syntheticRows } from './synthetic';
import { visualApi, visualRows } from './visualFixture';

const NOW = Date.UTC(2026, 9, 16, 12);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('visual API fixtures', () => {
  it('keeps the first transcript stale through startup refreshes until deliberate reselection', async () => {
    const harness = await shortcutHarness();
    const rows = visualRows(syntheticRows(12, NOW), NOW, 'stale');
    const memory = createMemoryApi(makeList(rows));
    const tails = vi.spyOn(memory, 'tails');
    render(<App api={visualApi(memory, 'stale')} />, { wrapper: harness.wrapper });
    await advance(20);
    await advance(200);
    expect(screen.getByText(/^May be out of date/)).toBeVisible();
    await advance(200);
    await advance(200);
    expect(tails.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByText(/^May be out of date/)).toBeVisible();

    const list = screen.getByRole('listbox', { name: 'Sessions' });
    const [first, second] = within(list).getAllByRole('option');
    act(() => list.focus());
    pressShortcut('KeyJ');
    expect(list.getAttribute('aria-activedescendant')).toBe(second?.id);
    await advance(50);
    pressShortcut('KeyK');
    expect(list.getAttribute('aria-activedescendant')).toBe(first?.id);
    await advance(220);
    expect(screen.getByRole('group', { name: 'Transcript' })).toBeVisible();
    expect(screen.queryByText(/^May be out of date/)).toBeNull();
  });

  it('returns all legacy wakes in the next seven days in timestamp order', async () => {
    const row = (id: string, snoozed_until: string | null) => makeSnoozedRow({ id, snoozed_until });
    const latest = row('boundary', '2026-10-23T12:00:00Z');
    const first = row('first', '2026-10-16T15:00:00+02:00');
    const third = row('third', '2026-10-19T12:00:00Z');
    const second = makeKeptRow({
      id: 'kept',
      snoozed_at: '2026-10-15T12:00:00Z',
      snoozed_until: '2026-10-17T12:00:00Z',
    });
    const seed = makeList([], {
      kept: [second],
      snoozed: [
        row('too late', '2026-10-23T12:00:01Z'),
        latest,
        row('already awake', '2026-10-16T12:00:00Z'),
        third,
        row('open ended', null),
        first,
      ],
    });
    const reply = visualApi(createMemoryApi(seed), 'legacy').list();
    await vi.advanceTimersByTimeAsync(150);
    const list = await reply;
    const expected = [first, second, third, latest];
    expect(list.home?.waking_soon).toEqual(expected.map(({ id }) => id));
    expect(list.home?.rows).toEqual(expected);
  });
});
