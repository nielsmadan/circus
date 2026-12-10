import type { UsageGrouping, UsageLocalRequest, UsageLocalRow } from '../api/types';
import { DAY_MS } from '../localDay';
import { isoDay } from '../lib/isoDay';
import { dayNumber } from './format';

export const PERIODS = ['week', 'month', 'all'] as const;
export type LocalPeriod = (typeof PERIODS)[number];
export type LocalGroup = Exclude<UsageGrouping, 'session'>;
export const GROUPS = [
  'project',
  'repo',
  'model',
  'day',
  'source',
] as const satisfies readonly LocalGroup[];

export interface LocalChoice {
  readonly period: LocalPeriod;
  readonly by: LocalGroup;
}

export type BarUnit = 'day' | 'week' | 'month';

export interface DayBar {
  readonly day: string;
  readonly tokens: number;
  readonly unit: BarUnit;
}

const WEEKLY_ABOVE_DAYS = 120;
const MONTHLY_ABOVE_DAYS = 730;

export const DEFAULT_LOCAL_CHOICE: LocalChoice = { period: 'week', by: 'project' };

export const PERIOD_LABELS: Readonly<Record<LocalPeriod, string>> = {
  week: '7 days',
  month: '30 days',
  all: 'All time',
};

export const GROUP_LABELS: Readonly<Record<LocalGroup, string>> = {
  project: 'Directory',
  repo: 'Repo',
  model: 'Model',
  day: 'Day',
  source: 'Agent',
};

const PERIOD_DAYS: Readonly<Record<Exclude<LocalPeriod, 'all'>, number>> = { week: 7, month: 30 };

const utcDayNumber = (at: Date): number => Math.floor(at.getTime() / DAY_MS);

export function sinceFor(period: LocalPeriod, now: Date): string | null {
  return period === 'all' ? null : isoDay(utcDayNumber(now) - PERIOD_DAYS[period] + 1);
}

const choiceKey = (choice: LocalChoice, today: string): string =>
  `${choice.period}:${choice.by}:${today}`;

const utcToday = (now: Date): string => isoDay(utcDayNumber(now));

export interface LocalQuery {
  readonly key: string;
  readonly request: UsageLocalRequest;
  readonly today: string;
}

export function localQuery(choice: LocalChoice, now: Date): LocalQuery {
  const today = utcToday(now);
  return {
    key: choiceKey(choice, today),
    request: { since: sinceFor(choice.period, now), by: choice.by },
    today,
  };
}

export function dayBars(
  perDay: Readonly<Record<string, number>>,
  since: string | null,
  today: string,
): DayBar[] {
  const days = dailyBars(perDay, since, today);
  if (days.length > MONTHLY_ABOVE_DAYS)
    return groupBars(days, 'month', (day) => `${day.slice(0, 7)}-01`);
  if (days.length > WEEKLY_ABOVE_DAYS) {
    return groupBars(days, 'week', weekStart);
  }
  return days;
}

const MONDAY_OFFSET_DAYS = 3;

const weekStart = (iso: string): string => {
  const day = dayNumber(iso);
  return isoDay(day - ((day + MONDAY_OFFSET_DAYS) % 7));
};

function groupBars(
  days: readonly DayBar[],
  unit: BarUnit,
  startOf: (day: string) => string,
): DayBar[] {
  const buckets = new Map<string, DayBar>();
  days.forEach((bar) => {
    const bucket = startOf(bar.day);
    const existing = buckets.get(bucket);
    buckets.set(bucket, {
      day: bucket,
      tokens: (existing?.tokens ?? 0) + bar.tokens,
      unit,
    });
  });
  return [...buckets.values()];
}

function dailyBars(
  perDay: Readonly<Record<string, number>>,
  since: string | null,
  today: string,
): DayBar[] {
  const recorded = Object.keys(perDay).map(dayNumber).filter(Number.isFinite);
  const end = Math.max(dayNumber(today), ...recorded);
  const start = since === null ? Math.min(end, ...recorded) : dayNumber(since);
  return Array.from({ length: Math.max(end - start + 1, 0) }, (_, at) => {
    const day = isoDay(start + at);
    return { day, tokens: perDay[day] ?? 0, unit: 'day' };
  });
}

export const SORTS = ['tokens', 'cost'] as const;
export type LocalSort = (typeof SORTS)[number];

const byTokens = (a: UsageLocalRow, b: UsageLocalRow): number =>
  b.tokens - a.tokens || a.key.localeCompare(b.key);

const byCost = (a: UsageLocalRow, b: UsageLocalRow): number =>
  (b.cost ?? -1) - (a.cost ?? -1) || byTokens(a, b);

export function rankRows(rows: readonly UsageLocalRow[], sort: LocalSort): UsageLocalRow[] {
  return [...rows].sort(sort === 'cost' ? byCost : byTokens);
}

export function emptyText(period: LocalPeriod): string {
  return period === 'all'
    ? 'No usage recorded yet.'
    : `No usage in the last ${PERIOD_LABELS[period]}.`;
}
