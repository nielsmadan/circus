import {
  filterKeyBindings,
  shortcutLabel,
  type KeyBindingEntry,
  type KeyBindings,
} from '@shortcutkit/core';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  appContext,
  inboxListContext,
  MODAL_CONTEXT_IDS,
  paletteContext,
  queueSplitContext,
  readerMoreContext,
  workspaceFocusContext,
  type InboxListAction,
  type QueueSplitAction,
} from '../shortcuts/contexts';
import { useShortcutContext, useRegistry, useRegistrySnapshot } from '@shortcutkit/react';
import { captureFocusReturn, restoreFocus } from '../ui/useModalFocus';
import { ARIA_SELECTED_FILL } from '../ui/colors';

export interface PaletteProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

interface PaletteItem {
  readonly entry: KeyBindingEntry;
  readonly group: string;
  readonly label: string | null;
}

const HIDDEN_GROUPS: ReadonlySet<string> = new Set([
  ...MODAL_CONTEXT_IDS,
  paletteContext.id,
  readerMoreContext.id,
  workspaceFocusContext.id,
]);

interface InboxCommands {
  readonly onAction: (action: InboxListAction) => void;
  readonly onSplit: (action: QueueSplitAction) => void;
}

export const InboxPaletteCommands = createContext<InboxCommands | null>(null);

function paletteBindings(bindings: KeyBindings): KeyBindings {
  const groups = bindings.groups
    .filter((group) => !HIDDEN_GROUPS.has(group.contextId))
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) => !(entry.contextId === appContext.id && entry.actionId === 'openPalette'),
      ),
    }));
  return { groups };
}

function paletteItems(bindings: KeyBindings, query: string): PaletteItem[] {
  return filterKeyBindings(paletteBindings(bindings), query).groups.flatMap((group) =>
    group.entries.map((entry) => {
      const first = entry.shortcuts[0];
      return {
        entry,
        group: group.displayName,
        label: first ? shortcutLabel(first, { platform: 'mac' }) : null,
      };
    }),
  );
}

const OWNED_KEYS: ReadonlySet<string> = new Set(['ArrowDown', 'ArrowUp', 'Enter', 'Tab']);

export function CommandPalette(props: PaletteProps): ReactElement | null {
  return props.open ? <PaletteBody onClose={props.onClose} /> : null;
}

function PaletteBody({ onClose }: { readonly onClose: () => void }): ReactElement {
  const registry = useRegistry();
  useRegistrySnapshot();
  const inbox = useContext(InboxPaletteCommands);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [returnTargets] = useState(() =>
    captureFocusReturn(document.activeElement, { preferMarked: true }),
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useShortcutContext(paletteContext, (action) => {
    if (action === 'close') onClose();
    else inputRef.current?.select();
  });
  useEffect(() => {
    const node = dialogRef.current;
    return () => {
      if (node?.isConnected) return;
      restoreFocus(returnTargets, { ifLost: true });
    };
  }, [returnTargets]);
  const active = registry.activeBindings();
  const bindings =
    inbox === null
      ? active
      : registry.bindings([
          ...active.groups.map((group) => group.contextId),
          inboxListContext.id,
          queueSplitContext.id,
        ]);
  const items = paletteItems(bindings, query);
  const current = Math.min(highlight, Math.max(items.length - 1, 0));

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    inputRef.current?.blur();
    restoreFocus(returnTargets);
    const { contextId, actionId } = item.entry;
    if (inbox !== null && contextId === inboxListContext.id) {
      const action = inboxListContext.actionIds.find((candidate) => candidate === actionId);
      if (action !== undefined) inbox.onAction(action);
    } else if (inbox !== null && contextId === queueSplitContext.id) {
      const action = queueSplitContext.actionIds.find((candidate) => candidate === actionId);
      if (action !== undefined) inbox.onSplit(action);
    } else registry.dispatchRef({ contextId, actionId });
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!OWNED_KEYS.has(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const count = items.length;
    if (event.key === 'ArrowDown' && count > 0) setHighlight((current + 1) % count);
    if (event.key === 'ArrowUp' && count > 0) setHighlight((current - 1 + count) % count);
    if (event.key === 'Enter') run(items[current]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-24"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
        className="w-[32rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border bg-white shadow-xl dark:bg-neutral-900"
      >
        <input
          ref={inputRef}
          type="text"
          aria-label="Search commands"
          placeholder="Type a command…"
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={onKeyDown}
          className="w-full border-b bg-transparent px-4 py-3 outline-none"
        />
        {items.length === 0 ? (
          <p className="px-4 py-3 text-sm opacity-70">No matching commands</p>
        ) : (
          <ul role="listbox" aria-label="Commands" className="max-h-80 overflow-y-auto py-1">
            {items.map((item, index) => (
              <li
                key={item.entry.id}
                role="option"
                aria-selected={index === current}
                ref={
                  index === current
                    ? (element) => element?.scrollIntoView?.({ block: 'nearest' })
                    : undefined
                }
                onClick={() => run(item)}
                className={`flex cursor-pointer items-center gap-3 px-4 py-2 text-sm ${ARIA_SELECTED_FILL}`}
              >
                <span className="flex-1">{item.entry.displayName}</span>
                <span className="text-xs opacity-60">{item.group}</span>
                {item.label && <kbd className="font-mono text-xs">{item.label}</kbd>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
