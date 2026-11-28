import { DAY_MS } from '../localDay';

export const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const FULL = new Intl.NumberFormat('en-US');
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const DAY_LABEL = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const MONTH_LABEL = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export const compactTokens = (tokens: number): string => COMPACT.format(tokens);
export const fullTokens = (tokens: number): string => FULL.format(tokens);

export const monthLabel = (iso: string): string =>
  MONTH_LABEL.format(new Date(dayNumber(iso) * DAY_MS));
export const dayLabel = (iso: string): string =>
  DAY_LABEL.format(new Date(dayNumber(iso) * DAY_MS));

export function formatCost(cost: number): string {
  return cost > 0 && cost < 0.01 ? '<$0.01' : USD.format(cost);
}
