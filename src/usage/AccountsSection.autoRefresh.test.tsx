import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../api/types';
import { createFakeApi, type FakeApi } from '../test/fakeApi';
import { makeAccount, makeAccountOutcome, makeReport } from '../test/fixtures';
import { settle } from '../test/settle';
import { AccountsSectionHost, card, menu, withAccounts } from '../test/accountsSection';
import { shortcutHarness, type ShortcutHarness } from '../test/shortcuts';
import type { AccountsKind } from './accountStore';

const MIN = 60_000;
const STORAGE_KEY = 'circus.usage.auto-refresh';
const CLAUDE = makeAccount();
const FACTORY = makeAccount({
  id: 'a1b2c3d4e5f60718',
  label: 'Factory key',
  provider: 'droid',
  origin: 'added',
  credential: 'token',
  created_at: '2026-11-20T09:00:00+00:00',
});
const TEAM = makeAccount({
  id: 'b2c3d4e5f6071829',
  label: 'Team key',
  provider: 'openrouter',
  origin: 'added',
  scope: 'token',
  credential: 'token',
  created_at: '2026-11-20T09:00:00+00:00',
});

let api: FakeApi;
let harness: ShortcutHarness;

async function renderSection(
  accounts: Account[],
  { visible = true, kind = 'subscription' }: { visible?: boolean; kind?: AccountsKind } = {},
) {
  withAccounts(api, accounts);
  const view = render(<AccountsSectionHost kind={kind} api={api} visible={visible} />, {
    wrapper: harness.wrapper,
  });
  await settle();
  return view;
}

const refreshes = (method: 'usageSubscription' | 'usageToken' = 'usageSubscription') =>
  api.argsOf(method).filter(([request]) => request.mode === 'refresh').length;

async function pass(ms: number): Promise<void> {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
  await settle();
}

const footer = (label: string) => within(card(label)).getByText(/^As of /);

beforeEach(async () => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
  api = createFakeApi();
  harness = await shortcutHarness();
  api.setDefault('usageSubscription', ({ account }) =>
    Promise.resolve(makeReport(account === FACTORY.id ? FACTORY : CLAUDE)),
  );
  api.setDefault('usageToken', () => Promise.resolve(makeReport(TEAM)));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AccountsSection auto-refresh', () => {
  it('refreshes a card on its own every five minutes by default', async () => {
    await renderSection([CLAUDE]);
    expect(footer('Claude Code')).toHaveTextContent(/· Every 5 min$/);
    await pass(4 * MIN);
    expect(refreshes()).toBe(0);
    await pass(MIN);
    expect(refreshes()).toBe(1);
  });

  it('refreshes token cards on the same schedule', async () => {
    await renderSection([TEAM], { kind: 'token' });
    expect(footer('Team key')).toHaveTextContent(/· Every 5 min$/);
    await pass(5 * MIN);
    expect(refreshes('usageToken')).toBe(1);
  });

  it('keeps refreshing while the Usage tab is hidden', async () => {
    await renderSection([CLAUDE], { visible: false });
    await pass(5 * MIN);
    expect(refreshes()).toBe(1);
  });

  it('stops its timer when the section goes away', async () => {
    const first = await renderSection([CLAUDE]);
    first.unmount();
    await renderSection([CLAUDE]);
    await pass(5 * MIN);
    expect(refreshes()).toBe(1);
  });

  it('catches up as soon as the window regains focus', async () => {
    await renderSection([CLAUDE]);
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12, 10)));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(refreshes()).toBe(1);
  });

  it('catches up as soon as the window becomes visible again', async () => {
    await renderSection([CLAUDE]);
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12, 10)));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    expect(refreshes()).toBe(0);
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    expect(refreshes()).toBe(1);
    visibility.mockRestore();
  });

  it('turns auto-refresh off from the card menu', async () => {
    await renderSection([CLAUDE]);
    menu('Claude Code', 'Auto-refresh…');
    const dialog = within(screen.getByRole('dialog', { name: 'Auto-refresh for “Claude Code”' }));
    expect(dialog.getByRole('radio', { name: '5 min' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(dialog.getByRole('radio', { name: 'Off' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(footer('Claude Code')).toHaveTextContent(/· Auto-refresh off$/);
    await pass(60 * MIN);
    expect(refreshes()).toBe(0);
  });

  it('keeps the old interval when the dialog is cancelled', async () => {
    await renderSection([CLAUDE]);
    menu('Claude Code', 'Auto-refresh…');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('radio', { name: 'Off' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(footer('Claude Code')).toHaveTextContent(/· Every 5 min$/);
  });

  it('uses the interval saved by an earlier session', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ [CLAUDE.id]: 60 }));
    await renderSection([CLAUDE]);
    expect(footer('Claude Code')).toHaveTextContent(/· Every hour$/);
    menu('Claude Code', 'Auto-refresh…');
    expect(
      within(screen.getByRole('dialog')).getByRole('radio', { name: '1 hour' }),
    ).toHaveAttribute('aria-checked', 'true');
    await pass(30 * MIN);
    expect(refreshes()).toBe(0);
  });

  it('sets the interval chosen while adding an account', async () => {
    await renderSection([CLAUDE]);
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add an account' }));
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Factory key' } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    fireEvent.click(dialog.getByRole('radio', { name: '15 min' }));
    api.reply('addUsageAccount', makeAccountOutcome({ account: FACTORY }));
    withAccounts(api, [CLAUDE, FACTORY]);
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(footer('Factory key')).toHaveTextContent(/· Every 15 min$/);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '')).toEqual({
      [FACTORY.id]: 15,
    });
  });
});
