import { memo, type ReactElement } from 'react';
import type { OrdinarySplit } from '../workspace';

const OPTIONS = [
  ['today', 'Today'],
  ['recent', 'Recent'],
  ['woke', 'Woke'],
  ['all', 'All'],
] as const satisfies readonly (readonly [OrdinarySplit, string])[];

export const TimeFilter = memo(function TimeFilter({
  split,
  onSplit,
}: {
  readonly split: OrdinarySplit;
  readonly onSplit: (split: OrdinarySplit) => void;
}): ReactElement {
  return (
    <label className="flex items-center gap-2 text-xs">
      Time filter
      <select
        value={split}
        onChange={(event) => {
          const next = OPTIONS.find(([value]) => value === event.currentTarget.value);
          if (next !== undefined) onSplit(next[0]);
        }}
        className="rounded border border-[#c6d1c9] px-1.5 py-1 dark:border-[#455650]"
      >
        {OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
});
