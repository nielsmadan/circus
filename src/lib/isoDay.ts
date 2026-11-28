import { DAY_MS } from '../localDay';

export const isoDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
