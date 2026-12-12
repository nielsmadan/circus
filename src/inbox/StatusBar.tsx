import { memo, type ReactElement } from 'react';
import type { OutboxEntry } from './outbox';

export interface StatusBarProps {
  readonly entries: readonly OutboxEntry[];
  readonly scanning: boolean;
  readonly undoKey: string | null;
}

export function statusParts(
  entries: readonly OutboxEntry[],
  scanning: boolean,
  undoKey: string | null,
): string[] {
  const sending = entries.filter((entry) => entry.state === 'sending');
  const harvesting = sending.filter((entry) => entry.decision.action === 'harvest');
  const otherSending = sending.length - harvesting.length;
  const waiting = entries.length - sending.length;
  const labels = harvesting.map((entry) => `“${entry.decision.row.label}”`).join(', ');
  return [
    harvesting.length > 0 ? `Harvesting ${harvesting.length}… ${labels}` : null,
    otherSending > 0 ? `Sending ${otherSending}…` : null,
    waiting > 0 ? `${waiting} waiting${undoKey === null ? '' : ` (${undoKey} to undo)`}` : null,
    scanning ? 'Scanning…' : null,
  ].filter((part): part is string => part !== null);
}

export const StatusBar = memo(function StatusBar({
  entries,
  scanning,
  undoKey,
}: StatusBarProps): ReactElement {
  const parts = statusParts(entries, scanning, undoKey?.toLowerCase() ?? null);
  return (
    <footer
      role="status"
      aria-label="Workspace status"
      className="flex h-7 shrink-0 items-center gap-4 border-t border-[#d6dfd8] bg-[#f3f6f3] px-3 text-xs text-[#43584b] dark:border-[#2e3936] dark:bg-[#171e20] dark:text-[#c0cdc6]"
    >
      {parts.map((part) => (
        <span key={part} className="truncate">
          {part}
        </span>
      ))}
    </footer>
  );
});
