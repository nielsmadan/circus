import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { useShortcutContext, useShortcuts } from '@shortcutkit/react';
import type { SessionRow } from '../api/types';
import { inboxListContext, readerMoreContext, type InboxListAction } from '../shortcuts/contexts';
import type { QueueDestination, ReaderSelection, ReadingPaneProps } from '../workspace';
import { offers } from './derive';
import { KeepFocusButton } from './KeepFocusButton';

const LABELS = {
  harvestArchive: 'Harvest & archive',
  archive: 'Archive',
  delete: 'Delete',
  snooze: 'Snooze',
  keep: 'Keep',
  keepGoing: 'Keep going',
  unkeep: 'Return to inbox',
  wake: 'Wake now',
  resume: 'Resume',
} as const satisfies Partial<Record<InboxListAction, string>>;

type SessionAction = keyof typeof LABELS;

const PARKED_ACTIONS: readonly SessionAction[] = ['unkeep', 'wake'];
const MORE_ACTIONS: readonly SessionAction[] = ['archive', 'delete', 'keep', 'keepGoing'];
const SINGLE_ONLY: readonly SessionAction[] = ['harvestArchive', 'resume'];
const BUTTON =
  'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#517765] disabled:opacity-45 dark:focus-visible:outline-[#9bbca7]';
const SECONDARY =
  'border border-[#cbd8ce] enabled:hover:bg-[#eff5f0] dark:border-[#3a4943] dark:enabled:hover:bg-[#202d27]';
const PRIMARY =
  'border border-transparent bg-[#315845] font-medium text-white enabled:hover:bg-[#264938] dark:bg-[#adc8b7] dark:text-[#14261d] dark:enabled:hover:bg-[#bfd5c7]';
const OVERFLOW =
  'w-full justify-between text-left enabled:hover:bg-[#eff5f0] dark:enabled:hover:bg-[#202d27]';

function preventRepeatedActivation(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
}

function availableActions(targets: readonly SessionRow[], inspected: SessionRow | null) {
  const applicable = (action: SessionAction) =>
    inspected === null
      ? targets.some((target) => offers(action, target))
      : offers(action, inspected);
  const parked = PARKED_ACTIONS.filter(applicable);
  const multi = targets.length > 1;
  const primary: readonly SessionAction[] = multi
    ? [...parked, 'archive', 'snooze', 'keep']
    : [parked[0] ?? 'harvestArchive', 'snooze', 'resume'];
  const more: readonly SessionAction[] = multi
    ? ['delete', 'keepGoing']
    : parked.length > 0
      ? ['harvestArchive', ...MORE_ACTIONS]
      : MORE_ACTIONS;
  return { primary: primary.filter(applicable), more: more.filter(applicable) };
}

const ActionButton = memo(function ActionButton({
  action,
  kind,
  disabled = false,
  description,
  onAction,
}: {
  readonly action: SessionAction;
  readonly kind: 'primary' | 'secondary' | 'overflow';
  readonly disabled?: boolean;
  readonly description?: string;
  readonly onAction: (action: InboxListAction) => void;
}): ReactElement {
  const shortcut = useShortcuts(inboxListContext, action).labels[0];
  const style = kind === 'primary' ? PRIMARY : kind === 'secondary' ? SECONDARY : OVERFLOW;
  return (
    <KeepFocusButton
      disabled={disabled}
      aria-describedby={description}
      onClick={() => onAction(action)}
      onKeyDown={preventRepeatedActivation}
      className={`${BUTTON} ${style}`}
    >
      {LABELS[action]}
      {shortcut && (
        <kbd aria-hidden="true" className="font-mono text-xs opacity-70">
          {shortcut}
        </kbd>
      )}
    </KeepFocusButton>
  );
});

interface OpenMore {
  readonly targets: ReaderSelection['targets'];
  readonly queue: QueueDestination;
}

type SessionActionsProps = Omit<ReadingPaneProps, 'conversation'>;

export const SessionActions = memo(function SessionActions({
  row,
  selection: { targets, markedCount },
  activeQueue,
  focusFallbackId,
  onAction,
  onClearSelection,
}: SessionActionsProps): ReactElement | null {
  const [disclosure, setDisclosure] = useState<OpenMore | null>(null);
  const open =
    row !== null &&
    disclosure !== null &&
    disclosure.targets === targets &&
    disclosure.queue === activeQueue;
  if (disclosure !== null && !open) setDisclosure(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const moreFocus = useRef<HTMLElement | null>(null);
  const moreId = useId();
  const triggerId = useId();
  const singleOnlyId = useId();
  const closeWithFocus = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true });
    setDisclosure(null);
  }, []);
  useShortcutContext(readerMoreContext, closeWithFocus, { enabled: open });
  useLayoutEffect(() => {
    const activeElement = document.activeElement;
    if (open) {
      moreFocus.current =
        activeElement instanceof HTMLElement && moreRef.current?.contains(activeElement)
          ? activeElement
          : null;
      return;
    }
    const focused = moreFocus.current;
    moreFocus.current = null;
    if (activeQueue === null || focused === null) return;
    if (activeElement !== document.body && activeElement !== focused) return;
    if (focused.isConnected && !focused.matches(':disabled')) return;
    const trigger = triggerRef.current;
    const target = trigger?.disabled === false ? trigger : document.getElementById(focusFallbackId);
    target?.focus({ preventScroll: true });
  }, [open, activeQueue, focusFallbackId]);
  useEffect(() => {
    if (!open) return undefined;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !moreRef.current?.contains(event.target)) {
        moreFocus.current = null;
        setDisclosure(null);
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [open]);
  const onMoreAction = useCallback(
    (action: InboxListAction) => {
      closeWithFocus();
      onAction(action);
    },
    [closeWithFocus, onAction],
  );

  const noTarget = targets.length === 0;
  const multi = targets.length > 1;
  const inspected = noTarget ? row : null;
  const { primary, more } = useMemo(
    () => availableActions(targets, inspected),
    [targets, inspected],
  );
  if (row === null) return null;
  const only = targets.length === 1 && targets[0]?.id !== row.id ? targets[0] : undefined;
  return (
    <div role="group" aria-label="Session actions" className="min-w-0 shrink-0 space-y-1.5">
      {markedCount > 0 && (
        <div className="flex min-w-0 items-center gap-2 text-xs text-[#315845] dark:text-[#bbd3c4]">
          <span className="shrink-0 font-semibold tabular-nums">{markedCount} selected</span>
          <button
            type="button"
            onClick={onClearSelection}
            className="shrink-0 rounded px-1 py-0.5 underline-offset-2 hover:underline"
          >
            Clear selection
          </button>
        </div>
      )}
      {only !== undefined && (
        <p
          className="truncate text-xs text-[#56685f] dark:text-[#aebfb5]"
          title={`${only.label} · ${only.project_label} · ${only.session_id}`}
        >
          Actions for <span className="font-semibold">{only.label}</span>
        </p>
      )}
      <div className="relative flex w-fit max-w-full flex-wrap gap-1.5">
        {primary.map((action, at) => (
          <ActionButton
            key={action}
            action={action}
            kind={at === 0 ? 'primary' : 'secondary'}
            disabled={noTarget}
            onAction={onAction}
          />
        ))}
        <div
          ref={moreRef}
          className="contents"
          data-focus-return={`${triggerId} ${focusFallbackId}`}
          onFocus={(event) => {
            if (open) moreFocus.current = event.target;
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next === null || event.currentTarget.contains(next)) return;
            moreFocus.current = null;
            if (open) setDisclosure(null);
          }}
        >
          <button
            ref={triggerRef}
            id={triggerId}
            type="button"
            aria-expanded={open}
            aria-controls={moreId}
            disabled={noTarget}
            onClick={(event) => {
              if (activeQueue === null || noTarget) return;
              event.currentTarget.focus({ preventScroll: true });
              setDisclosure(open ? null : { targets, queue: activeQueue });
            }}
            onKeyDown={preventRepeatedActivation}
            className={`${BUTTON} ${SECONDARY}`}
          >
            More <span aria-hidden="true">▾</span>
          </button>
          <div
            id={moreId}
            role="group"
            aria-label="More session actions"
            hidden={!open}
            className="absolute top-full right-0 z-10 mt-1 max-h-[min(18rem,36dvh)] w-56 max-w-full overflow-y-auto overscroll-contain rounded-md border border-[#cbd8ce] bg-white p-1 shadow-lg dark:border-[#3a4943] dark:bg-[#1b2425]"
          >
            {open && (
              <>
                {more.map((action) => (
                  <ActionButton
                    key={action}
                    action={action}
                    kind="overflow"
                    onAction={onMoreAction}
                  />
                ))}
                {multi && (
                  <>
                    {SINGLE_ONLY.map((action) => (
                      <ActionButton
                        key={action}
                        action={action}
                        kind="overflow"
                        disabled
                        description={singleOnlyId}
                        onAction={onMoreAction}
                      />
                    ))}
                    <p
                      id={singleOnlyId}
                      className="px-2.5 py-1 text-xs text-[#56685f] dark:text-[#aebfb5]"
                    >
                      Harvest and resume work on one session at a time.
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
