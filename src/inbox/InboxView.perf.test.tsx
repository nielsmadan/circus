import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { syntheticRows } from '../dev/synthetic';
import { ShortcutKitProvider } from '@shortcutkit/react';
import { createFakeApi } from '../test/fakeApi';
import { makeList } from '../test/fixtures';
import { pressShortcut as press, shortcutHarness, type ShortcutHarness } from '../test/shortcuts';
import { RowRenderProbe } from './SessionList';

let harness: ShortcutHarness;

beforeEach(async () => {
  harness = await shortcutHarness();
});

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => {});
};

const selectedIds = () =>
  within(screen.getByRole('listbox', { name: 'Sessions' }))
    .getAllByRole('option', { selected: true })
    .map((option) => option.dataset.rowId);

async function renderAll(renders: string[]) {
  const api = createFakeApi(makeList(syntheticRows(5000, Date.UTC(2026, 9, 16, 12))));
  render(
    <RowRenderProbe.Provider value={(id) => renders.push(id)}>
      <ShortcutKitProvider registry={harness.registry}>
        <App api={api} />
      </ShortcutKitProvider>
    </RowRenderProbe.Provider>,
  );
  await settle();
  act(() => screen.getByRole('listbox', { name: 'Sessions' }).focus());
  press('Tab');
  press('Tab');
  await settle();
}

describe('InboxView re-render budget', () => {
  it('re-renders at most 3 rows for one j while several rows are selected', async () => {
    const renders: string[] = [];
    await renderAll(renders);
    const list = screen.getByRole('listbox', { name: 'Sessions' });
    const options = within(list).getAllByRole('option');
    const firstFour = options.slice(0, 4).map((option) => option.dataset.rowId);
    press('KeyJ', { shiftKey: true });
    press('KeyJ', { shiftKey: true });
    press('KeyJ', { shiftKey: true });
    expect(selectedIds()).toEqual(firstFour);

    renders.length = 0;
    press('KeyJ');

    expect(list.getAttribute('aria-activedescendant')).toBe(options[4]?.id);
    expect(selectedIds()).toEqual(firstFour);
    expect(renders.length).toBeLessThanOrEqual(3);
  });

  it('re-renders at most 3 rows for one j over 5 000 rows', async () => {
    const api = createFakeApi(makeList(syntheticRows(5000, Date.UTC(2026, 9, 16, 12))));
    const renders: string[] = [];
    render(
      <RowRenderProbe.Provider value={(id) => renders.push(id)}>
        <ShortcutKitProvider registry={harness.registry}>
          <App api={api} />
        </ShortcutKitProvider>
      </RowRenderProbe.Provider>,
    );
    await settle();
    act(() => screen.getByRole('listbox', { name: 'Sessions' }).focus());
    press('Tab');
    press('Tab');
    await settle();
    expect(screen.getByRole('combobox', { name: 'Time filter' })).toHaveValue('all');
    const options = within(screen.getByRole('listbox', { name: 'Sessions' })).getAllByRole(
      'option',
    );
    const [first, second] = options.map((option) => option.dataset.rowId);
    expect(selectedIds()).toEqual([first]);

    renders.length = 0;
    press('KeyJ');

    expect(selectedIds()).toEqual([second]);
    expect(renders.length).toBeLessThanOrEqual(3);
    expect([...renders].sort()).toEqual([first, second].sort());
  });
});
