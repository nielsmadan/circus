import type { ReactElement } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { App } from '../App';
import type { MemoryApi } from '../dev/memoryApi';
import { createFakeWorld, type FakeWorldConfig } from '../dev/fakeWorld';
import type { WorkspaceDestination } from '../workspace';

export const SELECTED_ROW = 'claude-code:s0';

const WORLD: FakeWorldConfig = {
  rows: 2000,
  latencyMs: 150,
  cache: true,
  setup: null,
  visual: true,
  scene: null,
};

export function world(overrides: Partial<FakeWorldConfig> = {}, stallDecisions = false) {
  return async () => {
    const api = createFakeWorld({ ...WORLD, ...overrides }, Date.now());
    return { api: stallDecisions ? { ...api, decide: () => new Promise<never>(() => {}) } : api };
  };
}

export function AppScene({ loaded }: { readonly loaded: Record<string, unknown> }): ReactElement {
  return <App api={loaded.api as MemoryApi} />;
}

export async function settled(canvasElement: HTMLElement): Promise<void> {
  await waitFor(
    () => {
      const text = canvasElement.textContent ?? '';
      expect(text).toContain('FAKE');
      expect(text).not.toContain('Cached · refreshing');
      expect(text).not.toContain('Scanning…');
    },
    { timeout: 5000 },
  );
}

export async function goTo(
  canvasElement: HTMLElement,
  destination: WorkspaceDestination,
): Promise<void> {
  await settled(canvasElement);
  const page = within(canvasElement);
  const drawer = page.queryByRole('button', { name: /^Navigation$/ });
  if (drawer !== null) await userEvent.click(drawer);
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  await userEvent.click(within(nav).getByRole('button', { name: destination }));
}

export function findRow(canvasElement: HTMLElement, id = SELECTED_ROW): Promise<HTMLElement> {
  return waitFor(
    () => {
      const found = canvasElement.querySelector<HTMLElement>(`[data-row-id="${id}"]`);
      if (found === null) throw new Error(`Row ${id} is not rendered yet`);
      return found;
    },
    { timeout: 5000 },
  );
}

export async function openRow(canvasElement: HTMLElement, id = SELECTED_ROW): Promise<void> {
  (await findRow(canvasElement, id)).click();
  await settled(canvasElement);
  await waitFor(
    () => expect(canvasElement.querySelector('[aria-label="Transcript"] pre')).toBeTruthy(),
    {
      timeout: 5000,
    },
  );
}

export function inPage(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}
