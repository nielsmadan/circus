import { memo, useId, useState, type ReactElement } from 'react';
import type { SessionRow } from '../api/types';
import type { ReadingPaneProps } from '../workspace';
import { isSnoozed } from './derive';
import { plural } from './messages';
import { SessionActions } from './SessionActions';
import { DAY_FORMAT, formatted, MOMENT_FORMAT, NO_WAKE_DATE } from './timeFormats';

function parked(row: SessionRow): string | null {
  if (row.kept_at !== null) return `kept since ${formatted(DAY_FORMAT, row.kept_at)}`;
  if (!isSnoozed(row)) return null;
  return row.snoozed_until === null
    ? `snoozed, ${NO_WAKE_DATE}`
    : `snoozed until ${formatted(MOMENT_FORMAT, row.snoozed_until)}`;
}

function fields(row: SessionRow): readonly (readonly [string, string | null])[] {
  return [
    ['Title', row.label],
    ['Project', row.project_short],
    ['Agent', row.agent],
    ['Status', row.status],
    ['What it is', row.what_it_is],
    ['Last prompt', row.last_prompt],
    ['Branch', row.git_branch],
    ['Session', row.session_id],
    ['File', row.file],
    ['Size', row.size_human],
    ['Messages', String(row.message_count)],
    ['Activity', row.age_human],
    ['Parked', parked(row)],
  ];
}

const SessionDetails = memo(function SessionDetails({
  row,
}: {
  readonly row: SessionRow;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const metricsId = `${id}-metrics`;
  const metrics = [plural(row.message_count, 'message'), row.size_human]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="min-w-0 shrink-0 border-t border-[#d6dfd8] pt-1.5 dark:border-[#2e3936]">
      <button
        type="button"
        aria-describedby={metricsId}
        aria-expanded={expanded}
        aria-controls={id}
        aria-label="Session details"
        onClick={() => setExpanded((current) => !current)}
        className="flex max-w-full items-center gap-1.5 rounded py-1 text-left text-xs text-[#56685f] hover:text-[#263e32] dark:text-[#aebfb5] dark:hover:text-[#e8f0ea]"
      >
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
        <span className="shrink-0 font-medium">Session details</span>
        <span aria-hidden="true">·</span>
        <span id={metricsId} className="truncate tabular-nums">
          {metrics}
        </span>
      </button>
      <div
        key={row.id}
        id={id}
        role="group"
        aria-label="Session metadata"
        hidden={!expanded}
        tabIndex={expanded ? 0 : undefined}
        className="max-h-[min(9rem,25dvh)] overflow-y-auto overscroll-contain py-2 pr-3"
      >
        {expanded && (
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            {fields(row).map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-[#56685f] dark:text-[#aebfb5]">{name}</dt>
                <dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {value === null || value === '' ? '—' : value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
});

export const ReadingPane = memo(function ReadingPane({
  row,
  conversation,
  selection,
  activeQueue,
  focusFallbackId,
  onAction,
  onClearSelection,
}: ReadingPaneProps): ReactElement {
  return (
    <section
      aria-label="Reading pane"
      className={
        row === null
          ? 'p-6 text-sm opacity-60'
          : 'flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden px-4 py-3 lg:px-7 lg:py-5'
      }
    >
      {row === null ? (
        'No session selected'
      ) : (
        <header className="min-w-0 shrink-0 space-y-1">
          <h2 title={row.label} className="truncate text-lg leading-tight font-semibold lg:text-xl">
            {row.label}
          </h2>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-[#56685f] dark:text-[#aebfb5]">
            <span title={row.project_short} className="min-w-0 truncate">
              {row.project_short}
            </span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate">{row.agent}</span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate first-letter:uppercase">{row.status}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{row.age_human}</span>
          </p>
          {row.what_it_is && (
            <p className="line-clamp-2 text-sm text-[#43584b] [overflow-wrap:anywhere] dark:text-[#c0cdc6]">
              {row.what_it_is}
            </p>
          )}
        </header>
      )}
      <SessionActions
        row={row}
        selection={selection}
        activeQueue={activeQueue}
        focusFallbackId={focusFallbackId}
        onAction={onAction}
        onClearSelection={onClearSelection}
      />
      {conversation}
      {row !== null && <SessionDetails row={row} />}
    </section>
  );
});
