import { memo, type ReactElement } from 'react';
import type { Split } from './inbox/derive';
import { KeepFocusButton } from './inbox/KeepFocusButton';
import {
  NOT_BUILT,
  PARKED_SPLIT,
  isQueueDestination,
  type WorkspaceDestination,
  type WorkspaceNavigationProps,
} from './workspace';

const DESTINATIONS: readonly WorkspaceDestination[] = [
  'Inbox',
  'Snoozed',
  'Kept',
  'Archive',
  'Harvests',
  'Usage',
  'Overview',
];

interface RailEntry {
  readonly parked: Split | null;
  readonly count: number | null;
  readonly pending: boolean;
  readonly notBuilt: boolean;
}

function parkedSplit(name: WorkspaceDestination): Split | null {
  return name === 'Snoozed' || name === 'Kept' ? PARKED_SPLIT[name] : null;
}

function countFor(
  name: WorkspaceDestination,
  parked: Split | null,
  counts: WorkspaceNavigationProps['counts'],
): number | null {
  if (counts === null) return null;
  if (parked !== null) return counts[parked];
  return name === 'Inbox' ? counts.all : null;
}

// Until the list lands, Snoozed and Kept hold their place but cannot be opened yet.
function railEntry(
  name: WorkspaceDestination,
  availableSplits: readonly Split[],
  counts: WorkspaceNavigationProps['counts'],
): RailEntry | null {
  const parked = parkedSplit(name);
  const pending = parked !== null && counts === null;
  if (parked !== null && !pending && !availableSplits.includes(parked)) return null;
  return { parked, count: countFor(name, parked, counts), pending, notBuilt: NOT_BUILT.has(name) };
}

function description(entry: RailEntry): string | undefined {
  if (entry.notBuilt) return 'Not built yet';
  if (entry.pending) return 'Loading';
  if (entry.count === null) return undefined;
  return `${entry.count} ${entry.count === 1 ? 'session' : 'sessions'}`;
}

export const WorkspaceNavigation = memo(function WorkspaceNavigation({
  destination,
  currentId,
  availableSplits,
  counts,
  onDestination,
  onSplit,
}: WorkspaceNavigationProps): ReactElement {
  return (
    <nav aria-label="Workspace" className="flex shrink-0 flex-col gap-0.5 px-3 pb-3">
      {DESTINATIONS.map((name) => {
        const entry = railEntry(name, availableSplits, counts);
        if (entry === null) return null;
        const { parked, count, pending, notBuilt } = entry;
        return (
          <KeepFocusButton
            key={name}
            id={name === destination ? currentId : undefined}
            aria-current={name === destination ? 'page' : undefined}
            aria-controls={isQueueDestination(name) ? 'workspace-queue' : `workspace-${name}`}
            aria-description={description(entry)}
            aria-disabled={pending || undefined}
            onClick={() => {
              if (pending) return;
              if (parked === null) onDestination(name);
              else onSplit(parked);
            }}
            className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-emerald-900/5 aria-disabled:opacity-60 aria-[current=page]:bg-[#dce9df] aria-[current=page]:font-medium dark:text-[#c0cdc6] dark:hover:bg-white/5 dark:aria-[current=page]:bg-[#263b31] dark:aria-[current=page]:text-[#edf6ee]"
          >
            <span className={notBuilt ? 'opacity-60' : undefined}>{name}</span>
            {notBuilt && (
              <span aria-hidden="true" className="text-[11px] opacity-50">
                soon
              </span>
            )}
            {count !== null && (
              <span aria-hidden="true" className="text-xs tabular-nums">
                {count}
              </span>
            )}
          </KeepFocusButton>
        );
      })}
    </nav>
  );
});
