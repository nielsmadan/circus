import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { InboxController } from './inbox/useInbox';
import { createFakeApi, okOutcome, type FakeApi } from './test/fakeApi';
import { makeKeptRow, makeList, makeRow } from './test/fixtures';
import { pressShortcut, shortcutHarness, type ShortcutHarness } from './test/shortcuts';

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
  window.localStorage.clear();
  harness = await shortcutHarness();
  api = createFakeApi(makeList([rowA, rowB]));
});

const renderApp = () => render(<App api={api} />, { wrapper: harness.wrapper });
const navigation = () => screen.getByRole('navigation', { name: 'Workspace' });
const destination = (name: string) => within(navigation()).getByRole('button', { name });
const panel = (name: string) => screen.getByRole('region', { name });
const listbox = () => screen.getByRole('listbox', { name: 'Sessions' });
const search = () => screen.getByRole('searchbox', { name: 'Search sessions' });
const timeFilter = () => screen.getByRole('combobox', { name: 'Time filter' });

function controller(): InboxController {
  if (captured.controller === null) throw new Error('App has not rendered');
  return captured.controller;
}

describe('App shell', () => {
  it('lists every destination in order while the list loads, with Inbox selected', () => {
    renderApp();
    expect(within(navigation()).getAllByRole('button')).toEqual([
      destination('Inbox'),
      destination('Snoozed'),
      destination('Kept'),
      destination('Archive'),
      destination('Harvests'),
      destination('Usage'),
      destination('Overview'),
    ]);
    expect(destination('Inbox')).toHaveAttribute('aria-current', 'page');
    expect(destination('Snoozed')).toHaveAttribute('aria-disabled', 'true');
    expect(destination('Kept')).toHaveAttribute('aria-description', 'Loading');
    expect(panel('Inbox')).toBeVisible();
    expect(within(panel('Inbox')).getByText('Loading…')).toBeVisible();
  });

  it('switches to a placeholder while keeping the same Inbox panel mounted', async () => {
    renderApp();
    const inbox = panel('Inbox');
    await userEvent.click(destination('Archive'));
    const archive = panel('Archive');
    expect(within(archive).getByText('Not built yet')).toBeVisible();
    expect(within(archive).getByText('rl session search --archived <name>')).toBeVisible();
    expect(within(archive).getByText('rl session unarchive <id>')).toBeVisible();
    expect(destination('Archive')).toHaveAttribute('aria-description', 'Not built yet');
    expect(inbox).toBeInTheDocument();
    expect(inbox).not.toBeVisible();
    expect(destination('Archive')).toHaveAttribute('aria-current', 'page');
    await userEvent.click(destination('Inbox'));
    expect(panel('Inbox')).toBe(inbox);
  });

  it('uses native Tab and Enter on rail controls', async () => {
    renderApp();
    await act(async () => {});
    await userEvent.tab();
    expect(destination('Inbox')).toHaveFocus();
    await userEvent.tab();
    expect(destination('Archive')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(panel('Archive')).toBeVisible();
    expect(api.count('resume')).toBe(0);
  });

  it('switches destinations with ⌘2, ⌘3, ⌘4 and ⌘1', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}2{/Meta}');
    expect(destination('Archive')).toHaveAttribute('aria-current', 'page');
    await userEvent.keyboard('{Meta>}3{/Meta}');
    expect(destination('Harvests')).toHaveAttribute('aria-current', 'page');
    await userEvent.keyboard('{Meta>}4{/Meta}');
    expect(destination('Usage')).toHaveAttribute('aria-current', 'page');
    expect(panel('Usage')).toBeVisible();
    await userEvent.keyboard('{Meta>}1{/Meta}');
    expect(destination('Inbox')).toHaveAttribute('aria-current', 'page');
  });

  it('uses the remembered ordinary split when returning to Inbox from Kept', async () => {
    api.setList(makeList([rowA, rowB], { kept: [makeKeptRow()], snoozed: [] }));
    renderApp();
    await act(async () => {});
    expect(destination('Snoozed')).toHaveAttribute('aria-description', '0 sessions');
    await userEvent.selectOptions(timeFilter(), 'all');
    await userEvent.click(destination('Kept'));
    expect(panel('Kept')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Time filter' })).toBeNull();
    await userEvent.keyboard('{Meta>}1{/Meta}');
    expect(destination('Inbox')).toHaveAttribute('aria-current', 'page');
    expect(timeFilter()).toHaveValue('all');
    await userEvent.click(destination('Snoozed'));
    await userEvent.click(destination('Inbox'));
    expect(timeFilter()).toHaveValue('all');
  });

  it('cycles workspace regions in both directions and skips hidden queue regions', async () => {
    renderApp();
    await act(async () => {});
    pressShortcut('F6');
    expect(destination('Inbox')).toHaveFocus();
    pressShortcut('F6');
    expect(search()).toHaveFocus();
    pressShortcut('F6');
    expect(listbox()).toHaveFocus();
    pressShortcut('F6');
    expect(within(panel('Reading pane')).getByRole('button', { name: /^Harvest/ })).toHaveFocus();
    pressShortcut('F6', { shiftKey: true });
    expect(listbox()).toHaveFocus();
    pressShortcut('Digit4', { metaKey: true });
    pressShortcut('F6');
    expect(destination('Usage')).toHaveFocus();
    pressShortcut('F6', { shiftKey: true });
    expect(destination('Usage')).toHaveFocus();
  });

  it('gives native selects arrows, Enter, typeahead and Tab', async () => {
    renderApp();
    await act(async () => {});
    const user = userEvent.setup();
    const grouping = screen.getByRole('combobox', { name: 'Group sessions by' });
    const before = listbox().getAttribute('aria-activedescendant');
    act(() => grouping.focus());
    expect(pressShortcut('ArrowDown', { key: 'ArrowDown' }).defaultPrevented).toBe(false);
    expect(pressShortcut('Enter', { key: 'Enter' }).defaultPrevented).toBe(false);
    expect(pressShortcut('KeyJ', { key: 'j' }).defaultPrevented).toBe(false);
    expect(listbox()).toHaveAttribute('aria-activedescendant', before);
    await user.selectOptions(grouping, 'folders');
    await user.tab();
    expect(
      within(screen.getByRole('navigation', { name: 'Folders' })).getByRole('button', {
        name: /^All folders/,
      }),
    ).toHaveFocus();
    act(() => timeFilter().focus());
    expect(pressShortcut('ArrowUp', { key: 'ArrowUp' }).defaultPrevented).toBe(false);
    await user.selectOptions(timeFilter(), 'all');
    await user.tab();
    expect(listbox()).toHaveFocus();
    await user.tab({ shift: true });
    expect(timeFilter()).toHaveValue('woke');
    expect(listbox()).toHaveFocus();
    expect(api.count('resume')).toBe(0);
  });

  it('lets a focused reader button handle Enter before Inbox actions', async () => {
    renderApp();
    await act(async () => {});
    act(() =>
      within(panel('Reading pane'))
        .getByRole('button', { name: /^Snooze/ })
        .focus(),
    );
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: /^Snooze/ })).toBeVisible();
    expect(api.count('resume')).toBe(0);
  });

  it('opens the command palette with ⌘K', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument();
  });

  it('runs Go to Usage and the unbound Go to Overview from the command palette', async () => {
    renderApp();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const palette = screen.getByRole('dialog', { name: 'Command palette' });
    await userEvent.click(within(palette).getByRole('option', { name: /Go to Usage/ }));
    expect(destination('Usage')).toHaveAttribute('aria-current', 'page');
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const commands = within(screen.getByRole('dialog', { name: 'Command palette' }));
    expect(commands.getAllByRole('option')).toHaveLength(5);
    await userEvent.click(commands.getByRole('option', { name: /Go to Overview/ }));
    expect(destination('Overview')).toHaveAttribute('aria-current', 'page');
    expect(panel('Overview')).toBeVisible();
  });

  it('loads usage in the background once the inbox has loaded', async () => {
    const cached = api.defer('cachedList');
    const list = api.defer('list');
    api.defer('scan');
    renderApp();
    await act(async () => cached.resolve(null));
    expect(api.count('usageSupported')).toBe(0);
    await act(async () => list.resolve(makeList([rowA, rowB])));
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(1);
    expect(api.count('usageAccounts')).toBe(1);
    await userEvent.click(destination('Usage'));
    await act(async () => {});
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(1);
    expect(
      within(panel('Usage')).getByRole('rowheader', {
        name: 'alpha',
      }),
    ).toBeInTheDocument();
  });

  it('retains the Usage panel, local period and cached group when navigating away', async () => {
    renderApp();
    await userEvent.click(destination('Usage'));
    const usage = panel('Usage');
    await userEvent.click(within(usage).getByRole('radio', { name: '30 days' }));
    await userEvent.click(within(usage).getByRole('radio', { name: 'Model' }));
    const report = within(usage).getByRole('table');
    expect(api.count('usageLocal')).toBe(3);
    await userEvent.click(destination('Harvests'));
    await userEvent.click(destination('Usage'));
    expect(panel('Usage')).toBe(usage);
    expect(within(usage).getByRole('table')).toBe(report);
    expect(within(usage).getByRole('radio', { name: '30 days' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(usage).getByRole('radio', { name: 'Model' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(3);
  });

  it('leaves the inbox view alone while the Usage view loads and changes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      renderApp();
      fireEvent.click(destination('Usage'));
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

  it('blocks destination shortcuts and rail navigation while an Inbox modal is open', async () => {
    renderApp();
    await act(async () => {});
    pressShortcut('KeyH');
    const dialog = screen.getByRole('dialog', { name: /^Snooze/ });
    pressShortcut('Digit4', { metaKey: true });
    fireEvent.click(destination('Archive'));
    expect(destination('Inbox')).toHaveAttribute('aria-current', 'page');
    expect(within(dialog).getByRole('textbox')).toHaveFocus();
    pressShortcut('Escape');
    pressShortcut('Digit4', { metaKey: true });
    expect(destination('Usage')).toHaveAttribute('aria-current', 'page');
  });

  it('blocks destination navigation while the Usage account dialog is open', async () => {
    renderApp();
    await userEvent.click(destination('Usage'));
    await userEvent.click(screen.getByRole('tab', { name: 'Subscription' }));
    const add = screen.getByRole('button', { name: /^Add (a subscription )?account$/ });
    await userEvent.click(add);
    const dialog = screen.getByRole('dialog', { name: 'Add an account' });
    pressShortcut('Digit1', { metaKey: true });
    fireEvent.click(destination('Overview'));
    expect(destination('Usage')).toHaveAttribute('aria-current', 'page');
    expect(dialog).toBeVisible();
    pressShortcut('Escape');
    expect(add).toHaveFocus();
    pressShortcut('Digit1', { metaKey: true });
    expect(panel('Inbox')).toBeVisible();
  });

  it('shows the finishing overlay on close and exits once the sent change finishes', async () => {
    renderApp();
    await act(async () => {});
    const inbox = destination('Inbox');
    const usage = destination('Usage');
    const archive = api.defer('decide');
    act(() => {
      controller().decide('archive', rowA);
      controller().decide('keep', rowB);
    });
    await act(async () => api.emitCloseRequested(450_000));
    pressShortcut('Digit4', { metaKey: true });
    fireEvent.click(usage);
    expect(inbox).toHaveAttribute('aria-current', 'page');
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

  it('lets the keyboard activate toast Undo from Overview', async () => {
    renderApp();
    await act(async () => {});
    act(() => {
      controller().decide('archive', rowA);
    });
    const user = userEvent.setup();
    await user.click(destination('Overview'));
    const status = screen.getByRole('status', { name: 'Workspace status' });
    expect(status).toHaveTextContent(/^1 waiting$/);
    expect(pressShortcut('KeyZ', { key: 'z' }).defaultPrevented).toBe(false);
    act(() => screen.getByRole('separator').focus());
    await user.tab();
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Undid archive “fix flaky login”')).toBeVisible();
    await user.click(destination('Inbox'));
    expect(within(listbox()).getByRole('option', { name: /fix flaky login/ })).toBeVisible();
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
