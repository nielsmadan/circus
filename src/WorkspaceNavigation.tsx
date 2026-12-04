import { memo, type ReactElement } from 'react';
import { KeepFocusButton } from './inbox/KeepFocusButton';
import {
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
        const parked = name === 'Snoozed' || name === 'Kept' ? PARKED_SPLIT[name] : null;
        if (parked !== null && !availableSplits.includes(parked)) return null;
        const count = parked !== null ? counts[parked] : name === 'Inbox' ? counts.all : null;
        return (
          <KeepFocusButton
            key={name}
            id={name === destination ? currentId : undefined}
            aria-current={name === destination ? 'page' : undefined}
            aria-controls={isQueueDestination(name) ? 'workspace-queue' : `workspace-${name}`}
            aria-description={
              count === null ? undefined : `${count} ${count === 1 ? 'session' : 'sessions'}`
            }
            onClick={() => (parked === null ? onDestination(name) : onSplit(parked))}
            className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-emerald-900/5 aria-[current=page]:bg-[#dce9df] aria-[current=page]:font-medium dark:text-[#c0cdc6] dark:hover:bg-white/5 dark:aria-[current=page]:bg-[#293e35] dark:aria-[current=page]:text-[#edf6ee]"
          >
            {name}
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
