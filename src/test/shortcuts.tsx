import type { ShortcutRegistry } from '@shortcutkit/core';
import type { ReactNode } from 'react';
import { act } from '@testing-library/react';
import { createShortcutRegistry } from '../shortcuts/contexts';
import { ShortcutKitProvider } from '@shortcutkit/react';

export interface ShortcutHarness {
  readonly registry: ShortcutRegistry;
  readonly wrapper: (props: { children: ReactNode }) => ReactNode;
}

export async function shortcutHarness(): Promise<ShortcutHarness> {
  const registry = await createShortcutRegistry();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ShortcutKitProvider registry={registry}>{children}</ShortcutKitProvider>
  );
  return { registry, wrapper };
}

export function pressShortcut(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
  act(() => (document.activeElement ?? document.body).dispatchEvent(event));
  return event;
}
