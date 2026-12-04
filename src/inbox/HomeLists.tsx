import { memo, type ReactElement } from 'react';
import type { SessionRow } from '../api/types';
import { spanText } from './age';
import { NO_WAKE_DATE } from './timeFormats';

export interface WakingSoonProps {
  readonly rows: readonly SessionRow[];
  readonly now: string;
}

export const WakingSoon = memo(function WakingSoon({
  rows,
  now,
}: WakingSoonProps): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="waking-soon-heading" className="space-y-2.5">
      <h2 id="waking-soon-heading" className="text-sm font-semibold">
        Waking soon
      </h2>
      <ul className="divide-y divide-[#d6dfd8] border-y border-[#d6dfd8] text-sm dark:divide-[#2e3936] dark:border-[#2e3936]">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-4 py-2.5">
            <span className="min-w-0 wrap-anywhere">{row.label}</span>
            <span className="shrink-0 text-xs text-[#56685f] tabular-nums dark:text-[#aebfb5]">
              {row.snoozed_until === null ? NO_WAKE_DATE : `in ${spanText(now, row.snoozed_until)}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
});
