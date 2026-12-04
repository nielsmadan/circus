import { useEffect, useLayoutEffect, type KeyboardEvent, type RefObject } from 'react';

const FOCUSABLE =
  'input:not([type="hidden"]), button, select, textarea, a[href], summary, [tabindex], [contenteditable="true"]';

export type FocusReturn = readonly (Element | string | null)[];

export function captureFocusReturn(
  opener: Element | null,
  { preferMarked = false } = {},
): FocusReturn {
  const ids = (marker: string) =>
    opener?.closest(`[${marker}]`)?.getAttribute(marker)?.trim().split(/\s+/) ?? [];
  const marked = ids('data-focus-return');
  const fallback = ids('data-focus-fallback');
  return preferMarked ? [...marked, opener, ...fallback] : [opener, ...marked, ...fallback];
}

function canFocus(element: Element | null): element is HTMLElement {
  if (
    !(element instanceof HTMLElement) ||
    element === document.body ||
    !element.isConnected ||
    element.matches(':disabled') ||
    element.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]') !== null
  )
    return false;
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ visibilityProperty: true });
  }
  if (getComputedStyle(element).visibility !== 'visible') return false;
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

export function restoreFocus(targets: FocusReturn, { ifLost = false } = {}): void {
  if (ifLost && canFocus(document.activeElement)) return;
  const target = targets
    .map((candidate) =>
      typeof candidate === 'string' ? document.getElementById(candidate) : candidate,
    )
    .find(canFocus);
  target?.focus({ preventScroll: true });
}

function tabbable(panel: HTMLElement | null): HTMLElement[] {
  return Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
    (control) => control.tabIndex >= 0 && canFocus(control),
  );
}

function nextFocus(
  controls: readonly HTMLElement[],
  active: Element | null,
  backwards: boolean,
): HTMLElement | undefined {
  const first = controls[0];
  const last = controls[controls.length - 1];
  const index = controls.findIndex((control) => control === active);
  if (index === -1) return backwards ? last : first;
  if (backwards) return index === 0 ? last : undefined;
  return index === controls.length - 1 ? first : undefined;
}

export function useModalFocus(
  panelRef: RefObject<HTMLElement | null>,
  active: boolean,
  returnTo: FocusReturn | null,
  initialFocus?: RefObject<HTMLElement | null>,
): (event: KeyboardEvent<HTMLElement>) => void {
  useLayoutEffect(() => {
    if (!active) return;
    const preferred = initialFocus?.current ?? null;
    const panel = panelRef.current;
    const target = canFocus(preferred) ? preferred : (tabbable(panel)[0] ?? panel);
    target?.focus();
  }, [active, panelRef, initialFocus]);

  useEffect(() => {
    if (!active || returnTo === null) return undefined;
    const panel = panelRef.current;
    return () => {
      if (panel?.isConnected && panel.getAttribute('aria-modal') === 'true') return;
      restoreFocus(returnTo, { ifLost: true });
    };
  }, [active, panelRef, returnTo]);

  return (event) => {
    if (!active) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = tabbable(panelRef.current);
    const target = nextFocus(controls, document.activeElement, event.shiftKey);
    if (target !== undefined || controls.length === 0) {
      event.preventDefault();
      target?.focus();
    }
  };
}
