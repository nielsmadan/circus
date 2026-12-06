import { describe, expect, it } from 'vitest';
import {
  autoRefreshFor,
  type AutoRefresh,
  isDue,
  parseAutoRefresh,
  serializeAutoRefresh,
} from './autoRefresh';

const MIN = 60_000;
const NOW = Date.parse('2026-12-06T12:00:00Z');

describe('isDue', () => {
  it('is due once the interval has passed since the last report', () => {
    const base = { every: 5, attemptedMs: null, nowMs: NOW } as const;
    expect(isDue({ ...base, fetchedMs: NOW - 5 * MIN + 1 })).toBe(false);
    expect(isDue({ ...base, fetchedMs: NOW - 5 * MIN })).toBe(true);
  });

  it('counts from a later refresh attempt that brought no newer report', () => {
    const due = (attemptedMs: number) =>
      isDue({ every: 5, fetchedMs: NOW - 60 * MIN, attemptedMs, nowMs: NOW });
    expect(due(NOW - 2 * MIN)).toBe(false);
    expect(due(NOW - 5 * MIN)).toBe(true);
  });

  it('is due right away for an account that has never reported', () => {
    expect(isDue({ every: 60, fetchedMs: null, attemptedMs: null, nowMs: NOW })).toBe(true);
  });

  it('is never due when auto-refresh is off', () => {
    expect(isDue({ every: 'off', fetchedMs: null, attemptedMs: null, nowMs: NOW })).toBe(false);
  });
});

describe('stored choices', () => {
  it('round-trips the chosen intervals', () => {
    const chosen = new Map<string, AutoRefresh>([
      ['a', 'off'],
      ['b', 15],
    ]);
    expect(parseAutoRefresh(serializeAutoRefresh(chosen))).toEqual(chosen);
  });

  it('reads damaged storage as nothing chosen', () => {
    expect(parseAutoRefresh('{not json')).toEqual(new Map());
    expect(parseAutoRefresh('[5]')).toEqual(new Map());
    expect(parseAutoRefresh('null')).toEqual(new Map());
  });

  it('falls back to every 5 minutes for a missing or unknown value', () => {
    const chosen = parseAutoRefresh('{"a":7,"b":"5","c":30,"d":0}');
    expect(autoRefreshFor(chosen, 'a')).toBe(5);
    expect(autoRefreshFor(chosen, 'b')).toBe(5);
    expect(autoRefreshFor(chosen, 'c')).toBe(30);
    expect(autoRefreshFor(chosen, 'd')).toBe(5);
    expect(autoRefreshFor(chosen, 'missing')).toBe(5);
  });
});
