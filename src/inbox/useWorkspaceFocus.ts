import { useSyncExternalStore, type RefObject } from 'react';
import { useShortcutContext } from '@shortcutkit/react';
import { workspaceFocusContext } from '../shortcuts/contexts';

const CONTROL =
  'button, input, select, textarea, a[href], summary, [contenteditable], [role="separator"], [tabindex="0"]';
const HIDDEN = '[hidden], [inert]';
const REGION = '[data-workspace-region]';
const REGION_TARGET =
  'button[aria-current="page"], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]';

type FocusOwner = 'list' | 'search' | 'control' | 'overlay' | 'background';

function subscribeFocus(update: () => void): () => void {
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', update);
  return () => {
    document.removeEventListener('focusin', update);
    document.removeEventListener('focusout', update);
  };
}

function focusRegion(workspace: HTMLElement, delta: number): void {
  const regions = Array.from(workspace.querySelectorAll<HTMLElement>(REGION)).flatMap((region) => {
    if (region.closest(HIDDEN) !== null) return [];
    const target =
      region.querySelector<HTMLElement>('button[aria-current="page"]') ??
      Array.from(region.querySelectorAll<HTMLElement>(REGION_TARGET)).find(
        (candidate) => candidate.closest(HIDDEN) === null,
      ) ??
      (region.tabIndex === 0 ? region : undefined);
    return target === undefined ? [] : [{ region, target }];
  });
  if (regions.length === 0) return;
  const current = document.activeElement?.closest(REGION);
  const at = regions.findIndex(({ region }) => region === current);
  const start = at < 0 && delta < 0 ? 0 : at;
  regions[(start + delta + regions.length) % regions.length]?.target.focus();
}

export function useWorkspaceFocus(
  workspace: RefObject<HTMLDivElement | null>,
  list: RefObject<HTMLDivElement | null>,
  search: RefObject<HTMLInputElement | null>,
  queueVisible: boolean,
  blocked: boolean,
): FocusOwner {
  const owner = useSyncExternalStore(subscribeFocus, (): FocusOwner => {
    const focused = document.activeElement;
    if (focused === null || focused.closest(HIDDEN) !== null) return 'background';
    if (focused.closest('[aria-modal="true"]') !== null) return 'overlay';
    if (!queueVisible) return 'background';
    if (focused === list.current) return 'list';
    if (focused === search.current) return 'search';
    if (focused.closest(CONTROL) !== null) return 'control';
    return 'background';
  });

  useShortcutContext(
    workspaceFocusContext,
    (action) => {
      if (workspace.current !== null)
        focusRegion(workspace.current, action === 'nextRegion' ? 1 : -1);
    },
    { enabled: !blocked && owner !== 'overlay' },
  );
  return owner;
}
