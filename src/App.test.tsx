import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { InboxController } from './inbox/useInbox';
import { createFakeApi, okOutcome, type FakeApi } from './test/fakeApi';
import { makeList, makeRow } from './test/fixtures';
import { shortcutHarness, type ShortcutHarness } from './test/shortcuts';

const captured = vi.hoisted(() => ({
  controller: null as InboxController | null,
  inboxRenders: 0,
}));

vi.mock('./inbox/InboxView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./inbox/InboxView')>();
  return {
    ...actual,
    InboxView: (...args: Parameters<typeof actual.InboxView>) => {
      captured.inboxRenders += 1;
      return actual.InboxView(...args);
    },
  };
});

vi.mock('./inbox/useInbox', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./inbox/useInbox')>();
  return {
    ...actual,
    useInbox: (...args: Parameters<typeof actual.useInbox>) => {
      const controller = actual.useInbox(...args);
      captured.controller = controller;
      return controller;
    },
  };
});

let harness: ShortcutHarness;
let api: FakeApi;

const rowA = makeRow({ id: 'claude-code:a', session_id: 'a', label: 'fix flaky login' });
const rowB = makeRow({ id: 'claude-code:b', session_id: 'b', label: 'fix parser' });

beforeEach(async () => {
  harness = await shortcutHarness();
  api = createFakeApi(makeList([rowA, rowB]));
});

const renderApp = () => render(<App api={api} />, { wrapper: harness.wrapper });

function controller(): InboxController {
  if (captured.controller === null) throw new Error('App has not rendered');
  return captured.controller;
}

describe('App shell', () => {
  it('lists the tabs in order with Inbox selected and visible', () => {
    renderApp();
    const tabs = within(screen.getByRole('tablist', { name: 'Sections' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Inbox', 'Archive', 'Harvests', 'Usage']);
    expect(screen.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Inbox' })).toBeVisible();
  });

  it('styles the selected section tab as selected', async () => {
    renderApp();
    const selectedStyle = 'aria-selected:bg-blue-500/15';
    expect(screen.getByRole('tab', { name: 'Inbox' })).toHaveClass(selectedStyle);
    await userEvent.click(screen.getByRole('tab', { name: 'Archive' }));
    expect(screen.getByRole('tab', { name: 'Archive' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Archive' })).toHaveClass(selectedStyle);
  });

  it('switches to a stub while keeping the Inbox panel mounted', async () => {
    renderApp();
    await userEvent.click(screen.getByRole('tab', { name: 'Archive' }));
    const archive = screen.getByRole('tabpanel', { name: 'Archive' });
    expect(within(archive).getByText('Not built yet')).toBeVisible();
    const inbox = screen
      .getAllByRole('tabpanel', { hidden: true })
      .find((p) => p.id === 'panel-Inbox');
    expect(inbox).toBeInTheDocument();
    expect(inbox).not.toBeVisible();
  });

  it('activates a focused section tab with Enter', async () => {
    renderApp();
    await act(async () => {});
    fireEvent.keyDown(document.body, { key: '/', code: 'Slash' });
    expect(screen.getByRole('searchbox', { name: 'Search sessions' })).toHaveFocus();
    await userEvent.tab({ shift: true });
    const usage = screen.getByRole('tab', { name: 'Usage' });
    expect(usage).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(usage).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Usage' })).toBeVisible();
    expect(api.count('resume')).toBe(0);
  });

  it('switches tabs with ⌘2, ⌘3, ⌘4 and ⌘1', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}2{/Meta}');
    expect(screen.getByRole('tab', { name: 'Archive' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Meta>}3{/Meta}');
    expect(screen.getByRole('tab', { name: 'Harvests' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Meta>}4{/Meta}');
    expect(screen.getByRole('tab', { name: 'Usage' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Usage' })).toBeVisible();
    await userEvent.keyboard('{Meta>}1{/Meta}');
    expect(screen.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens the command palette with ⌘K', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument();
  });

  it('lists Go to Usage in the command palette and runs it', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const palette = screen.getByRole('dialog', { name: 'Command palette' });
    await userEvent.click(within(palette).getByRole('option', { name: /Go to Usage/ }));
    expect(screen.getByRole('tab', { name: 'Usage' })).toHaveAttribute('aria-selected', 'true');
  });

  it('asks for usage only once the Usage tab is first opened', async () => {
    renderApp();
    await act(async () => {});
    expect(api.count('usageSupported')).toBe(0);
    await userEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    await act(async () => {});
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(1);
    expect(
      within(screen.getByRole('tabpanel', { name: 'Usage' })).getByRole('rowheader', {
        name: 'alpha',
      }),
    ).toBeInTheDocument();
  });

  it('leaves the inbox view alone while the Usage view loads and changes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      renderApp();
      fireEvent.click(screen.getByRole('tab', { name: 'Usage' }));
      for (let i = 0; i < 10; i += 1) await act(async () => {});
      const before = captured.inboxRenders;
      fireEvent.click(screen.getByRole('radio', { name: '30 days' }));
      for (let i = 0; i < 10; i += 1) await act(async () => {});
      expect(api.count('usageLocal')).toBe(2);
      expect(captured.inboxRenders).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the finishing overlay on close and exits once the sent change finishes', async () => {
    renderApp();
    await act(async () => {});
    const archive = api.defer('decide');
    act(() => {
      controller().decide('archive', rowA);
      controller().decide('keep', rowB);
    });
    await act(async () => api.emitCloseRequested(450_000));
    const overlay = screen.getByRole('alertdialog', { name: 'Finishing 2 changes…' });
    expect(overlay).toHaveTextContent(
      /Circus quits at \d\d:\d\d:\d\d.* even if work remains\. 1 change not sent by then is dropped and will be back on the next launch\. Changes already being sent finish in the background\./,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Discard unsent (1)' }));
    expect(screen.getByRole('alertdialog', { name: 'Finishing 1 change…' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Discard unsent/ })).toBeNull();
    expect(api.count('exit')).toBe(0);
    await act(async () => archive.resolve(okOutcome(api.decideRequest(0))));
    expect(api.count('exit')).toBe(1);
    expect(api.argsOf('decide').map(([request]) => request.action)).toEqual(['archive']);
  });

  it('shows a decision toast with an undo button labelled z', async () => {
    renderApp();
    await act(async () => {});
    act(() => {
      controller().decide('archive', rowA);
    });
    const toast = screen.getByText('Archive “fix flaky login”').parentElement;
    expect(toast).not.toBeNull();
    const undo = within(toast as HTMLElement).getByRole('button', { name: /Undo/ });
    expect(within(undo).getByText('Z')).toBeInTheDocument();
    await userEvent.click(undo);
    expect(screen.getByText('Undid archive “fix flaky login”')).toBeInTheDocument();
    expect(screen.queryByText('Archive “fix flaky login”')).toBeNull();
  });

  it('offers Undo only on the toast of the newest unsent decision', async () => {
    renderApp();
    await act(async () => {});
    act(() => {
      controller().decide('delete', rowA);
    });
    act(() => {
      controller().decide('archive', rowB);
    });
    const toastOf = (text: string) => screen.getByText(text).parentElement as HTMLElement;
    expect(
      within(toastOf('Deleting “fix flaky login” in 10 s')).queryByRole('button', { name: /Undo/ }),
    ).toBeNull();
    await userEvent.click(
      within(toastOf('Archive “fix parser”')).getByRole('button', { name: /Undo/ }),
    );
    expect(screen.getByText('Undid archive “fix parser”')).toBeInTheDocument();
    await userEvent.click(
      within(toastOf('Deleting “fix flaky login” in 10 s')).getByRole('button', { name: /Undo/ }),
    );
    expect(screen.getByText('Undid delete “fix flaky login”')).toBeInTheDocument();
  });
});
