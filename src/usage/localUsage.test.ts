import { describe, expect, it } from 'vitest';
import { formatCost } from './format';
import { dayBars, localQuery, rankRows, sinceFor } from './localUsage';

const NOW = new Date(Date.UTC(2026, 10, 28, 0, 30));

describe('sinceFor', () => {
  it('starts each period so that it ends on the UTC today', () => {
    expect(sinceFor('week', NOW)).toBe('2026-11-22');
    expect(sinceFor('month', NOW)).toBe('2026-10-30');
    expect(sinceFor('all', NOW)).toBeNull();
  });
});

describe('UTC days', () => {
  it('takes the day from the UTC date, not the local one', () => {
    const lateEvening = new Date(Date.UTC(2026, 10, 27, 23, 30));
    expect(sinceFor('week', lateEvening)).toBe('2026-11-21');
    expect(localQuery({ period: 'week', by: 'day' }, lateEvening).today).toBe('2026-11-27');
  });
});

describe('localQuery', () => {
  it('keys the request by period and grouping and records the UTC day', () => {
    expect(localQuery({ period: 'month', by: 'source' }, NOW)).toEqual({
      key: 'month:source:2026-11-28',
      request: { since: '2026-10-30', by: 'source' },
      today: '2026-11-28',
    });
  });
});

describe('dayBars', () => {
  it('fills every day from the start of the period to today', () => {
    expect(dayBars({ '2026-11-26': 5, '2026-11-28': 9 }, '2026-11-25', '2026-11-28')).toEqual([
      { day: '2026-11-25', tokens: 0, unit: 'day' },
      { day: '2026-11-26', tokens: 5, unit: 'day' },
      { day: '2026-11-27', tokens: 0, unit: 'day' },
      { day: '2026-11-28', tokens: 9, unit: 'day' },
    ]);
  });

  it('starts all time at the earliest recorded day', () => {
    expect(dayBars({ '2026-11-27': 3 }, null, '2026-11-28')).toEqual([
      { day: '2026-11-27', tokens: 3, unit: 'day' },
      { day: '2026-11-28', tokens: 0, unit: 'day' },
    ]);
  });

  it('shows today alone when nothing was recorded in all time', () => {
    expect(dayBars({}, null, '2026-11-28')).toEqual([
      { day: '2026-11-28', tokens: 0, unit: 'day' },
    ]);
  });
});

describe('dayBars bucketing', () => {
  const longRange = (days: number) => {
    const since = new Date(Date.UTC(2026, 10, 28) - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return dayBars({ [since]: 2, '2026-11-28': 3 }, since, '2026-11-28');
  };

  it('keeps one bar per day up to 120 days', () => {
    expect(longRange(120)).toHaveLength(120);
  });

  it('groups by week above 120 days, each bucket starting on its Monday', () => {
    const bars = longRange(121);
    expect(bars).toHaveLength(18);
    expect(bars[0]).toEqual({ day: '2026-07-27', tokens: 2, unit: 'week' });
    expect(bars[1]?.day).toBe('2026-08-03');
    expect(bars.at(-1)).toEqual({ day: '2026-11-23', tokens: 3, unit: 'week' });
    expect(bars.reduce((sum, bar) => sum + bar.tokens, 0)).toBe(5);
  });

  it('still groups by week at exactly two years', () => {
    const bars = longRange(730);
    expect(bars[0]?.unit).toBe('week');
    expect(bars.at(-1)).toEqual({ day: '2026-11-23', tokens: 3, unit: 'week' });
  });

  it('groups by month above two years, each bucket starting on the 1st', () => {
    const bars = longRange(731);
    expect(bars[0]).toEqual({ day: '2024-11-01', tokens: 2, unit: 'month' });
    expect(bars[1]?.day).toBe('2024-12-01');
    expect(bars.at(-1)).toEqual({ day: '2026-11-01', tokens: 3, unit: 'month' });
    expect(bars).toHaveLength(25);
  });
});

describe('rankRows', () => {
  it('ranks by tokens, then by key', () => {
    const rows = [
      { key: 'b', tokens: 5, records: 1 },
      { key: 'c', tokens: 9, records: 1 },
      { key: 'a', tokens: 5, records: 1 },
    ];
    expect(rankRows(rows, 'tokens').map((row) => row.key)).toEqual(['c', 'a', 'b']);
  });

  it('ranks by cost with unpriced rows last, then by tokens', () => {
    const rows = [
      { key: 'unpriced', tokens: 99, records: 1 },
      { key: 'cheap', tokens: 50, records: 1, cost: 0.5 },
      { key: 'dear', tokens: 5, records: 1, cost: 3 },
      { key: 'cheap-big', tokens: 80, records: 1, cost: 0.5 },
    ];
    expect(rankRows(rows, 'cost').map((row) => row.key)).toEqual([
      'dear',
      'cheap-big',
      'cheap',
      'unpriced',
    ]);
  });
});

describe('formatCost', () => {
  it('writes dollars and floors tiny amounts', () => {
    expect(formatCost(12.3)).toBe('$12.30');
    expect(formatCost(0.004)).toBe('<$0.01');
    expect(formatCost(0)).toBe('$0.00');
  });
});
