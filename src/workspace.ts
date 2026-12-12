import type { ReactNode } from 'react';
import type { CircusApi } from './api/client';
import type { SessionRow } from './api/types';
import type { Split } from './inbox/derive';
import type { InboxController } from './inbox/useInbox';
import type { InboxListAction } from './shortcuts/contexts';

export type QueueDestination = 'Inbox' | 'Snoozed' | 'Kept';
export type WorkspaceDestination = QueueDestination | 'Archive' | 'Harvests' | 'Usage' | 'Overview';

export interface WorkspaceLocation {
  readonly destination: WorkspaceDestination;
  readonly queue: QueueDestination;
}

export type OrdinarySplit = Exclude<Split, 'snoozed' | 'kept'>;

export interface ReaderSelection {
  readonly targets: readonly SessionRow[];
  readonly markedCount: number;
}

export interface InboxViewProps {
  readonly controller: InboxController;
  readonly api: CircusApi;
  readonly location: WorkspaceLocation;
  readonly onDestination: (destination: WorkspaceDestination, source?: 'navigation-drawer') => void;
  readonly updateBanner?: ReactNode;
  readonly secondaryContent: ReactNode;
}

export interface WorkspaceNavigationProps {
  readonly destination: WorkspaceDestination;
  readonly currentId: string;
  readonly availableSplits: readonly Split[];
  readonly counts: Readonly<Record<Split, number>> | null;
  readonly onDestination: (destination: WorkspaceDestination) => void;
  readonly onSplit: (split: Split) => void;
}

export interface ReadingPaneProps {
  readonly row: SessionRow | null;
  readonly conversation: ReactNode;
  readonly selection: ReaderSelection;
  readonly activeQueue: QueueDestination | null;
  readonly focusFallbackId: string;
  readonly onAction: (action: InboxListAction) => void;
  readonly onClearSelection: () => void;
}

export const isQueueDestination = (
  destination: WorkspaceDestination,
): destination is QueueDestination =>
  destination === 'Inbox' || destination === 'Snoozed' || destination === 'Kept';

export const PARKED_SPLIT = { Snoozed: 'snoozed', Kept: 'kept' } as const;

export const NOT_BUILT: ReadonlySet<WorkspaceDestination> = new Set(['Archive', 'Harvests']);

export function destinationForSplit(split: Split): QueueDestination {
  if (split === 'snoozed') return 'Snoozed';
  if (split === 'kept') return 'Kept';
  return 'Inbox';
}
