export const AUTO_REFRESH_CHOICES = ['off', 1, 5, 15, 30, 60] as const;
export type AutoRefresh = (typeof AUTO_REFRESH_CHOICES)[number];
type AutoRefreshMinutes = Exclude<AutoRefresh, 'off'>;
export type ChosenAutoRefresh = ReadonlyMap<string, AutoRefresh>;

export const DEFAULT_AUTO_REFRESH: AutoRefresh = 5;
const MINUTE_MS = 60_000;

const AUTO_REFRESH_TEXT: Readonly<
  Record<AutoRefresh, { readonly label: string; readonly note: string }>
> = {
  off: { label: 'Off', note: 'Auto-refresh off' },
  1: { label: '1 min', note: 'Every 1 min' },
  5: { label: '5 min', note: 'Every 5 min' },
  15: { label: '15 min', note: 'Every 15 min' },
  30: { label: '30 min', note: 'Every 30 min' },
  60: { label: '1 hour', note: 'Every hour' },
};

export const AUTO_REFRESH_LABELS: Readonly<Record<AutoRefresh, string>> = Object.fromEntries(
  AUTO_REFRESH_CHOICES.map((every) => [every, AUTO_REFRESH_TEXT[every].label]),
) as Record<AutoRefresh, string>;

export const autoRefreshNote = (every: AutoRefresh): string => AUTO_REFRESH_TEXT[every].note;

const isAutoRefresh = (value: unknown): value is AutoRefresh =>
  AUTO_REFRESH_CHOICES.some((choice) => choice === value);

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseAutoRefresh(raw: string | null): ChosenAutoRefresh {
  const parsed = raw === null ? null : parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return new Map();
  return new Map(
    Object.entries(parsed).filter((entry): entry is [string, AutoRefresh] =>
      isAutoRefresh(entry[1]),
    ),
  );
}

export const serializeAutoRefresh = (chosen: ChosenAutoRefresh): string =>
  JSON.stringify(Object.fromEntries(chosen));

export const autoRefreshFor = (chosen: ChosenAutoRefresh, id: string): AutoRefresh =>
  chosen.get(id) ?? DEFAULT_AUTO_REFRESH;

export function isDue({
  every,
  fetchedMs,
  attemptedMs,
  nowMs,
}: {
  readonly every: AutoRefresh;
  readonly fetchedMs: number | null;
  readonly attemptedMs: number | null;
  readonly nowMs: number;
}): boolean {
  if (every === 'off') return false;
  const minutes: AutoRefreshMinutes = every;
  const last = Math.max(fetchedMs ?? -Infinity, attemptedMs ?? -Infinity);
  return nowMs - last >= minutes * MINUTE_MS;
}
