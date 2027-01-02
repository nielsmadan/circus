import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, ProviderResult, RemoteReport, UsageAccountOutcome } from '../api/types';
import { createFakeApi, type FakeApi } from '../test/fakeApi';
import {
  makeAccount,
  makeAccountOutcome,
  makeReport,
  makeResult,
  makeSubscriptionData,
  makeDiagnostic,
} from '../test/fixtures';
import { settle } from '../test/settle';
import {
  AccountsSectionHost,
  card,
  menu,
  providerNames,
  withAccounts,
} from '../test/accountsSection';
import { shortcutHarness, type ShortcutHarness } from '../test/shortcuts';
import { FOCUS_CHECK_MS, NOW_TICK_MS } from './AccountsSection';

const CLAUDE = makeAccount();
const CODEX = makeAccount({
  id: 'codex-8a41d0c6e2b9',
  label: 'Codex',
  provider: 'codex',
  credential: 'codex_home',
  signed_in: true,
});
const WORK = makeAccount({
  id: '0f1e2d3c4b5a6978',
  label: 'Work',
  provider: 'codex',
  origin: 'added',
  credential: 'codex_home',
  signed_in: false,
  created_at: '2026-11-20T09:00:00+00:00',
});
const FACTORY = makeAccount({
  id: 'a1b2c3d4e5f60718',
  label: 'Factory key',
  provider: 'droid',
  origin: 'added',
  credential: 'token',
  created_at: '2026-11-20T09:00:00+00:00',
});
const VERCEL = makeAccount({
  id: 'b2c3d4e5f6071829',
  label: 'Vercel key',
  provider: 'vercel-token-pass',
  origin: 'added',
  credential: 'token',
  created_at: '2026-11-20T09:00:00+00:00',
});
const STRANGER = makeAccount({
  id: 'cursor-1234567890ab',
  label: 'Cursor',
  provider: 'cursor',
  credential: 'cursor_profile',
});

const failed = (account: Account, overrides: Partial<ProviderResult>): RemoteReport =>
  makeReport(account, [makeResult(account, { status: 'error', data: null, ...overrides })]);

let api: FakeApi;
let harness: ShortcutHarness;
let reports: Map<string, RemoteReport>;

async function renderSection(accounts: Account[]) {
  withAccounts(api, accounts);
  const view = render(<AccountsSectionHost kind="subscription" api={api} />, {
    wrapper: harness.wrapper,
  });
  await settle();
  return view;
}

beforeEach(async () => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
  api = createFakeApi();
  harness = await shortcutHarness();
  reports = new Map();
  api.setDefault('usageSubscription', ({ account }) =>
    Promise.resolve(reports.get(account) ?? makeReport(CLAUDE)),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AccountsSection subscription cards', () => {
  it('shows each window with its share, reset countdown, plan, time and detected badge', async () => {
    reports.set(
      CODEX.id,
      makeReport(CODEX, [
        makeResult(CODEX, { data: makeSubscriptionData({ plan: 'pro' }), cached: true }),
      ]),
    );
    await renderSection([CODEX]);
    expect(api.argsOf('usageSubscription')).toEqual([[{ account: CODEX.id, mode: 'cached' }]]);
    const codex = within(card('Codex'));
    expect(codex.getByText('Codex · Pro')).toBeInTheDocument();
    expect(codex.getByText('Detected')).toBeInTheDocument();
    expect(codex.getByRole('meter', { name: '5-hour' })).toHaveAttribute('aria-valuenow', '42');
    expect(codex.getByText('42%')).toBeInTheDocument();
    expect(codex.getByText('Resets in 1h')).toBeInTheDocument();
    expect(codex.getByText('Resets in 3d 21h')).toBeInTheDocument();
    expect(codex.getByText(/^As of /)).toBeInTheDocument();
  });

  it('shows Vercel Token Pass with an unknown percent when granted is absent', async () => {
    reports.set(
      VERCEL.id,
      makeReport(VERCEL, [
        makeResult(VERCEL, {
          cached: true,
          data: makeSubscriptionData({
            plan: 'Token Pass',
            windows: [
              {
                key: 'rolling',
                label: '5-hour',
                used_percent: 36,
                duration_minutes: 300,
                resets_at: '2026-11-28T14:00:00+00:00',
              },
              {
                key: 'monthly',
                label: 'Monthly',
                used_percent: null,
                duration_minutes: null,
                resets_at: '2026-12-16T12:00:00+00:00',
              },
            ],
          }),
        }),
      ]),
    );
    await renderSection([VERCEL]);
    const vercel = within(card('Vercel key'));
    expect(vercel.getByText('Vercel Token Pass · Token Pass')).toBeInTheDocument();
    expect(vercel.getByRole('meter', { name: '5-hour' })).toHaveAttribute('aria-valuenow', '36');
    const monthly = vercel.getByRole('meter', { name: 'Monthly' });
    expect(monthly).toHaveAttribute('aria-valuetext', 'Unknown');
    expect(monthly.getAttribute('aria-valuenow')).toBeNull();
    expect(vercel.getByText('—')).toBeInTheDocument();
  });

  it('shows Vercel Token Pass without limits when no pass is active', async () => {
    reports.set(
      VERCEL.id,
      makeReport(VERCEL, [
        makeResult(VERCEL, {
          cached: true,
          data: makeSubscriptionData({ plan: null, windows: [] }),
        }),
      ]),
    );
    await renderSection([VERCEL]);
    const vercel = within(card('Vercel key'));
    expect(vercel.getByText('Vercel Token Pass')).toBeInTheDocument();
    expect(vercel.getByText('No limits reported for this account.')).toBeInTheDocument();
    expect(vercel.queryAllByRole('meter')).toEqual([]);
  });

  it('marks an old Claude capture and its elapsed windows and says when it refreshes', async () => {
    reports.set(
      CLAUDE.id,
      makeReport(CLAUDE, [
        makeResult(CLAUDE, {
          stale: true,
          fetched_at: '2026-11-28T10:00:00+00:00',
          data: makeSubscriptionData({
            windows: [
              {
                key: 'five_hour',
                label: '5-hour',
                used_percent: 80,
                duration_minutes: 300,
                resets_at: '2026-11-28T11:00:00+00:00',
              },
            ],
          }),
        }),
      ]),
    );
    await renderSection([CLAUDE]);
    const claude = within(card('Claude Code'));
    expect(claude.getByText('Out of date')).toBeInTheDocument();
    expect(claude.getByText(/^Reset at .* these numbers are from before$/)).toBeInTheDocument();
    expect(
      claude.getByText('Claude’s numbers refresh after your next Claude Code reply.'),
    ).toBeInTheDocument();
  });

  it('says Claude’s limits appear after the next reply, without a sign-in or key action', async () => {
    reports.set(
      CLAUDE.id,
      makeReport(CLAUDE, [
        makeResult(CLAUDE, {
          status: 'not_configured',
          data: null,
          fetched_at: null,
          diagnostic: makeDiagnostic('no_capture'),
        }),
      ]),
    );
    await renderSection([CLAUDE]);
    const claude = within(card('Claude Code'));
    expect(
      claude.getByText('Claude’s limits show up here after your next Claude Code reply.'),
    ).toBeInTheDocument();
    expect(claude.queryAllByRole('button').map((button) => button.textContent)).toEqual(['⋯']);
    fireEvent.click(claude.getByRole('button', { name: 'Actions for Claude Code' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Refresh',
      'Auto-refresh…',
      'Hide',
    ]);
  });

  it('gives each diagnostic its own words, with the raw detail behind Details', async () => {
    const LIMITED = { ...FACTORY, id: 'limited', label: 'Limited' };
    const BUSY = { ...CODEX, id: 'busy', label: 'Busy' };
    const ODD = { ...FACTORY, id: 'odd', label: 'Odd' };
    const OFF = { ...CODEX, id: 'off', label: 'Off' };
    const MISS = { ...FACTORY, id: 'miss', label: 'Miss' };
    reports.set(
      LIMITED.id,
      failed(LIMITED, {
        diagnostic: makeDiagnostic('rate_limited', { retry_at: '2026-11-28T12:05:00+00:00' }),
      }),
    );
    const FACTORY_BUSY = { ...FACTORY, id: 'busy-factory', label: 'Factory busy' };
    reports.set(BUSY.id, failed(BUSY, { diagnostic: makeDiagnostic('busy') }));
    reports.set(FACTORY_BUSY.id, failed(FACTORY_BUSY, { diagnostic: makeDiagnostic('busy') }));
    reports.set(ODD.id, failed(ODD, { diagnostic: makeDiagnostic('brand_new_code') }));
    reports.set(
      OFF.id,
      failed(OFF, { status: 'not_configured', diagnostic: makeDiagnostic('opt_in_required') }),
    );
    reports.set(
      MISS.id,
      failed(MISS, {
        status: 'uncached',
        fetched_at: null,
        diagnostic: makeDiagnostic('cache_miss'),
      }),
    );
    await renderSection([LIMITED, BUSY, FACTORY_BUSY, ODD, OFF, MISS]);
    expect(
      within(card('Limited')).getByText(/^Factory asked Circus to slow down\. Try again after /),
    ).toBeInTheDocument();
    expect(
      within(card('Busy')).getByText('Codex is busy with another check. Try again in a moment.'),
    ).toBeInTheDocument();
    expect(
      within(card('Factory busy')).getByText(
        'Factory is busy with another check. Try again in a moment.',
      ),
    ).toBeInTheDocument();
    expect(
      within(card('Odd')).getByText('Couldn’t get usage for this account.'),
    ).toBeInTheDocument();
    expect(
      within(card('Odd')).getByText('brand_new_code message (brand_new_code)'),
    ).not.toBeVisible();
    expect(
      within(card('Off')).getByText(
        'Usage for your default Codex sign-in is turned off, and that setting lives outside Circus. You can add a separate Codex profile with + instead.',
      ),
    ).toBeInTheDocument();
    expect(within(card('Miss')).getByText('No usage fetched yet.')).toBeInTheDocument();
    expect(within(card('Miss')).getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('says an account that no longer exists is gone', async () => {
    reports.set(FACTORY.id, {
      ...makeReport(FACTORY, []),
      account: null,
      diagnostic: makeDiagnostic('unknown_account'),
    });
    await renderSection([FACTORY]);
    expect(
      within(card('Factory key')).getByText('This account no longer exists.'),
    ).toBeInTheDocument();
  });

  it('shows a neutral card with the raw status for a provider it does not know', async () => {
    reports.set(STRANGER.id, makeReport(STRANGER, [makeResult(STRANGER, { status: 'ok' })]));
    await renderSection([STRANGER]);
    const stranger = within(card('Cursor'));
    expect(stranger.getByText('Status: ok')).toBeInTheDocument();
    expect(stranger.getByText('cursor')).toBeInTheDocument();
    fireEvent.click(stranger.getByRole('button', { name: 'Actions for Cursor' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Refresh',
      'Auto-refresh…',
      'Hide',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
    await settle();
    expect(api.argsOf('usageSubscription').at(-1)).toEqual([
      { account: STRANGER.id, mode: 'refresh' },
    ]);
  });

  it('keeps the last report and says so when loading a card fails', async () => {
    await renderSection([CLAUDE]);
    api.fail('usageSubscription', {
      kind: 'timeout',
      message: 'slow',
      exit_code: null,
      stderr_tail: null,
    });
    menu('Claude Code', 'Refresh');
    await settle();
    const claude = within(card('Claude Code'));
    expect(
      within(claude.getByRole('alert')).getByText('Couldn’t load usage for this account.'),
    ).toBeInTheDocument();
    expect(claude.getByRole('meter', { name: '5-hour' })).toBeInTheDocument();
  });

  it('refreshes every card from the header', async () => {
    await renderSection([CLAUDE, FACTORY]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh all' }));
    await settle();
    expect(api.argsOf('usageSubscription').slice(2)).toEqual([
      [{ account: CLAUDE.id, mode: 'refresh' }],
      [{ account: FACTORY.id, mode: 'refresh' }],
    ]);
  });

  it('names no companion tool anywhere', async () => {
    const view = await renderSection([CLAUDE, CODEX, WORK, FACTORY]);
    fireEvent.click(screen.getByRole('button', { name: /Add account/ }));
    expect(view.baseElement.textContent).not.toMatch(/ringleader|\brl\b/i);
  });
});

describe('AccountsSection subscription Codex sign-in', () => {
  it('signs in an unsigned profile and checks again on request', async () => {
    reports.set(
      WORK.id,
      failed(WORK, { status: 'not_configured', diagnostic: makeDiagnostic('not_signed_in') }),
    );
    await renderSection([WORK]);
    const work = within(card('Work'));
    expect(work.getByText('This Codex profile isn’t signed in.')).toBeInTheDocument();
    fireEvent.click(work.getByRole('button', { name: 'Sign in' }));
    await settle();
    expect(api.argsOf('launchUsageSignIn')).toEqual([[WORK.id]]);
    expect(
      screen.getByText(
        'Opened the Codex sign-in in iTerm2. Circus checks again when you come back.',
      ),
    ).toBeInTheDocument();

    withAccounts(api, [{ ...WORK, signed_in: true }]);
    reports.set(WORK.id, makeReport(WORK));
    fireEvent.click(work.getByRole('button', { name: 'Check sign-in' }));
    await settle();
    expect(api.count('usageAccounts')).toBe(2);
    expect(api.argsOf('usageSubscription').at(-1)).toEqual([{ account: WORK.id, mode: 'refresh' }]);
    expect(within(card('Work')).getByRole('meter', { name: '5-hour' })).toBeInTheDocument();
  });

  it('checks again when the window regains focus, only while a profile is unsigned', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
    await renderSection([WORK]);
    withAccounts(api, [{ ...WORK, signed_in: true }]);
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      vi.advanceTimersByTime(FOCUS_CHECK_MS);
    });
    await settle();
    expect(api.count('usageAccounts')).toBe(2);
    expect(api.argsOf('usageSubscription').at(-1)).toEqual([{ account: WORK.id, mode: 'refresh' }]);

    act(() => window.dispatchEvent(new Event('focus')));
    await act(async () => {
      vi.advanceTimersByTime(FOCUS_CHECK_MS);
    });
    await settle();
    expect(api.count('usageAccounts')).toBe(2);
  });

  it('says when the sign-in could not open', async () => {
    api.fail('launchUsageSignIn', {
      kind: 'launch',
      message: 'no terminal',
      exit_code: null,
      stderr_tail: null,
    });
    await renderSection([WORK]);
    fireEvent.click(within(card('Work')).getByRole('button', { name: 'Sign in' }));
    await settle();
    expect(
      within(screen.getByRole('alert')).getByText('Couldn’t open the Codex sign-in.'),
    ).toBeInTheDocument();
  });
});

describe('AccountsSection subscription account changes', () => {
  async function openAdd() {
    fireEvent.click(screen.getByRole('button', { name: /Add account|Add a subscription account/ }));
    return within(screen.getByRole('dialog', { name: 'Add an account' }));
  }

  it('offers only subscription providers, with steps and a console button', async () => {
    await renderSection([CLAUDE]);
    const dialog = await openAdd();
    expect(providerNames(dialog)).toEqual([
      'Codex',
      'Droid (Factory)',
      'OpenCode Go',
      'Vercel Token Pass',
    ]);
    expect(
      dialog.getByText(
        'After you add it: Choose Sign in and a terminal window opens to sign in to Codex.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    expect(
      dialog.getByText('Open Factory’s console and create an API key. It starts with fk-.'),
    ).toBeInTheDocument();
    expect(
      dialog.getByText(
        'Paste it below. Circus stores it in the macOS Keychain and never shows it again.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Open console' }));
    await settle();
    expect(api.argsOf('openUrl')).toEqual([['https://app.factory.ai/settings/api-keys']]);
    const key = dialog.getByLabelText('Factory API key');
    expect(key).toHaveAttribute('type', 'password');
    expect(key).toHaveAttribute('autocomplete', 'off');
    expect(key).toHaveAttribute('autocorrect', 'off');
    expect(key).toHaveAttribute('spellcheck', 'false');
    fireEvent.click(dialog.getByRole('radio', { name: 'Vercel Token Pass' }));
    expect(
      dialog.getByText('Open Vercel’s AI Gateway API keys and create a key.'),
    ).toBeInTheDocument();
    expect(dialog.getByLabelText('Vercel AI Gateway API key')).toHaveAttribute('type', 'password');
    fireEvent.click(dialog.getByRole('button', { name: 'Open console' }));
    await settle();
    expect(api.argsOf('openUrl').at(-1)).toEqual([
      'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
    ]);
  });

  it('adds a key account, closes and refreshes its card', async () => {
    await renderSection([CLAUDE]);
    const added = { ...FACTORY, id: 'fresh0000000001', label: 'Team' };
    api.reply('addUsageAccount', makeAccountOutcome({ account: added }));
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: ' Team ' } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    withAccounts(api, [CLAUDE, added]);
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(api.argsOf('addUsageAccount')).toEqual([
      [{ provider: 'droid', label: 'Team', secrets: { api_key: 'fk-secret' } }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.argsOf('usageSubscription')).toContainEqual([
      { account: added.id, mode: 'refresh' },
    ]);
    expect(card('Team')).toBeInTheDocument();
  });

  it('shows a refusal inline and keeps the key', async () => {
    await renderSection([CLAUDE]);
    api.reply(
      'addUsageAccount',
      makeAccountOutcome({
        status: 'refused',
        code: 'duplicate_label',
        account: null,
        message: 'label taken',
      }),
    );
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Team' } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    const alert = within(dialog.getByRole('alert'));
    expect(
      alert.getByText('Another Droid (Factory) account already has that label.'),
    ).toBeInTheDocument();
    expect(alert.getByText('label taken')).not.toBeVisible();
    expect(dialog.getByLabelText('Factory API key')).toHaveValue('fk-secret');
  });

  it('keeps the dialog open on Cancel and Escape while an add is pending', async () => {
    await renderSection([CLAUDE]);
    let finish: (outcome: UsageAccountOutcome) => void = () => undefined;
    api.setDefault('addUsageAccount', () => new Promise((resolve) => (finish = resolve)));
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Team' } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await settle();
    expect(screen.getByRole('dialog', { name: 'Add an account' })).toBeInTheDocument();
    await act(async () => finish(makeAccountOutcome({ account: FACTORY })));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape', async () => {
    await renderSection([CLAUDE]);
    await openAdd();
    await userEvent.keyboard('{Escape}');
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers the Codex sign-in right after adding a profile', async () => {
    await renderSection([CLAUDE]);
    api.reply('addUsageAccount', makeAccountOutcome({ account: WORK }));
    const dialog = await openAdd();
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Work' } });
    withAccounts(api, [CLAUDE, WORK]);
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(api.argsOf('addUsageAccount')).toEqual([
      [{ provider: 'codex', label: 'Work', secrets: {} }],
    ]);
    const signIn = within(screen.getByRole('dialog', { name: 'Sign in to Codex' }));
    fireEvent.click(signIn.getByRole('button', { name: 'Sign in' }));
    await settle();
    expect(api.argsOf('launchUsageSignIn')).toEqual([[WORK.id]]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(card('Work')).getByRole('button', { name: 'Check sign-in' })).toBeInTheDocument();
  });

  it('replaces an unreadable key and refreshes the card', async () => {
    reports.set(
      FACTORY.id,
      failed(FACTORY, { diagnostic: makeDiagnostic('credential_unreadable') }),
    );
    await renderSection([FACTORY]);
    const factory = within(card('Factory key'));
    expect(
      factory.getByText('Couldn’t read the stored key from the Keychain.'),
    ).toBeInTheDocument();
    fireEvent.click(factory.getByRole('button', { name: 'Replace key' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Replace the key for “Factory key”' }),
    );
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-new' } });
    reports.set(FACTORY.id, makeReport(FACTORY));
    fireEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    await settle();
    expect(api.argsOf('updateUsageAccount')).toEqual([
      [{ id: FACTORY.id, secrets: { api_key: 'fk-new' } }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.argsOf('usageSubscription').at(-1)).toEqual([
      { account: FACTORY.id, mode: 'refresh' },
    ]);
    expect(within(card('Factory key')).getByRole('meter', { name: '5-hour' })).toBeInTheDocument();
  });

  it('puts focus in the key field when the replace dialog opens', async () => {
    await renderSection([FACTORY]);
    menu('Factory key', 'Replace key');
    const dialog = within(
      screen.getByRole('dialog', { name: 'Replace the key for “Factory key”' }),
    );
    expect(dialog.getByLabelText('Factory API key')).toHaveFocus();
  });

  it('clears an earlier error notice when a later account action succeeds', async () => {
    await renderSection([CLAUDE, FACTORY]);
    api.reply(
      'removeUsageAccount',
      makeAccountOutcome({ status: 'refused', code: 'busy', account: null }),
    );
    menu('Factory key', 'Remove');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await settle();
    expect(
      within(screen.getByRole('alert')).getByText(
        'Another change to your accounts is in progress. Try again in a moment.',
      ),
    ).toBeInTheDocument();

    const added = { ...FACTORY, id: 'fresh0000000002', label: 'Team' };
    api.reply('addUsageAccount', makeAccountOutcome({ account: added }));
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Team' } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    withAccounts(api, [CLAUDE, FACTORY, added]);
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Another change to your accounts/)).toBeNull();
  });

  it('removes an added account after confirming', async () => {
    await renderSection([CLAUDE, FACTORY]);
    api.reply('removeUsageAccount', makeAccountOutcome({ account: FACTORY }));
    menu('Factory key', 'Remove');
    const confirm = within(screen.getByRole('alertdialog', { name: 'Remove “Factory key”?' }));
    expect(
      confirm.getByText('Circus deletes its key from the Keychain and stops showing its usage.'),
    ).toBeInTheDocument();
    withAccounts(api, [CLAUDE]);
    fireEvent.click(confirm.getByRole('button', { name: 'Remove' }));
    await settle();
    expect(api.argsOf('removeUsageAccount')).toEqual([[FACTORY.id]]);
    expect(screen.getAllByRole('article').map((entry) => entry.getAttribute('aria-label'))).toEqual(
      ['Claude Code'],
    );
  });

  it('removes the card but warns when the key could not be deleted', async () => {
    await renderSection([FACTORY]);
    api.reply(
      'removeUsageAccount',
      makeAccountOutcome({ status: 'refused', code: 'credential_store_failed', account: null }),
    );
    menu('Factory key', 'Remove');
    withAccounts(api, []);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await settle();
    expect(screen.queryAllByRole('article')).toEqual([]);
    expect(
      within(screen.getByRole('status')).getByText(
        'The account is gone, but some of its stored data couldn’t be deleted. Circus will try again.',
      ),
    ).toBeInTheDocument();
  });

  it('hides a detected account and shows it again from Show hidden', async () => {
    await renderSection([CLAUDE, CODEX]);
    const hidden = { ...CODEX, hidden: true };
    api.reply('removeUsageAccount', makeAccountOutcome({ account: hidden }));
    menu('Codex', 'Hide');
    withAccounts(api, [CLAUDE, hidden]);
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Hide “Codex”?' })).getByRole('button', {
        name: 'Hide',
      }),
    );
    await settle();
    expect(screen.getByText('Hid “Codex”. Show hidden brings it back.')).toBeInTheDocument();
    expect(screen.getAllByRole('article').map((entry) => entry.getAttribute('aria-label'))).toEqual(
      ['Claude Code'],
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show hidden (1)' }));
    api.reply('unhideUsageAccount', makeAccountOutcome({ account: CODEX }));
    withAccounts(api, [CLAUDE, CODEX]);
    const show = screen.getByRole('button', { name: 'Show Codex again' });
    show.focus();
    fireEvent.click(show);
    await settle();
    expect(api.argsOf('unhideUsageAccount')).toEqual([[CODEX.id]]);
    expect(card('Codex')).toBeInTheDocument();
    expect(card('Claude Code').closest('[tabindex="-1"]')).toHaveFocus();
  });
});

describe('AccountsSection subscription failures and focus', () => {
  const crash = {
    kind: 'failed',
    message: 'it exited with code 1',
    exit_code: 1,
    stderr_tail: null,
  };

  async function openAdd() {
    fireEvent.click(screen.getByRole('button', { name: /Add account|Add a subscription account/ }));
    return within(screen.getByRole('dialog', { name: 'Add an account' }));
  }

  async function fillFactory(label: string) {
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: label } });
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-secret' } });
    return dialog;
  }

  it('counts a reset down as time passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
    await renderSection([CLAUDE]);
    expect(within(card('Claude Code')).getAllByText('Resets in 1h')[0]).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(NOW_TICK_MS);
    });
    expect(within(card('Claude Code')).getAllByText('Resets in 59m')[0]).toBeInTheDocument();
  });

  it('refreshes the countdowns as soon as the tab is shown again', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
    withAccounts(api, [CLAUDE]);
    const tree = (visible: boolean) => (
      <AccountsSectionHost kind="subscription" api={api} visible={visible} />
    );
    const view = render(tree(true), { wrapper: harness.wrapper });
    await settle();
    expect(within(card('Claude Code')).getAllByText('Resets in 1h')[0]).toBeInTheDocument();
    view.rerender(tree(false));
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12, 50)));
    view.rerender(tree(true));
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(within(card('Claude Code')).getAllByText('Resets in 10m')[0]).toBeInTheDocument();
  });

  it('refuses a label that breaks the rules before sending anything', async () => {
    await renderSection([CLAUDE]);
    const dialog = await fillFactory('-dash');
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(
      within(dialog.getByRole('alert')).getByText(
        'Use 1 to 64 characters for the label, with no leading “-” and no spaces at either end.',
      ),
    ).toBeInTheDocument();
    expect(api.count('addUsageAccount')).toBe(0);
  });

  it('says an add failed when the call itself fails', async () => {
    await renderSection([CLAUDE]);
    api.fail('addUsageAccount', crash);
    const dialog = await fillFactory('Team');
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(
      within(dialog.getByRole('alert')).getByText('Couldn’t add the account.'),
    ).toBeInTheDocument();
  });

  it('says the browser could not open', async () => {
    await renderSection([CLAUDE]);
    api.fail('openUrl', { ...crash, kind: 'launch', message: 'The browser could not be opened.' });
    const dialog = await openAdd();
    fireEvent.click(dialog.getByRole('radio', { name: 'Droid (Factory)' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Open console' }));
    await settle();
    expect(
      within(dialog.getByRole('alert')).getByText('Couldn’t open the browser.'),
    ).toBeInTheDocument();
  });

  it('says a key replacement failed when the call itself fails', async () => {
    reports.set(FACTORY.id, failed(FACTORY, { diagnostic: makeDiagnostic('auth_denied') }));
    await renderSection([FACTORY]);
    fireEvent.click(within(card('Factory key')).getByRole('button', { name: 'Replace key' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Replace the key for “Factory key”' }),
    );
    fireEvent.change(dialog.getByLabelText('Factory API key'), { target: { value: 'fk-new' } });
    api.fail('updateUsageAccount', crash);
    fireEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    await settle();
    expect(
      within(dialog.getByRole('alert')).getByText('Couldn’t replace the key.'),
    ).toBeInTheDocument();
  });

  it('says a remove or a show failed, and Dismiss clears the notice', async () => {
    await renderSection([CLAUDE, FACTORY, { ...CODEX, hidden: true }]);
    api.fail('removeUsageAccount', crash);
    menu('Factory key', 'Remove');
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Remove “Factory key”?' })).getByRole(
        'button',
        { name: 'Remove' },
      ),
    );
    await settle();
    expect(
      within(screen.getByRole('alert')).getByText('Couldn’t remove the account.'),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show hidden (1)' }));
    api.fail('unhideUsageAccount', crash);
    fireEvent.click(screen.getByRole('button', { name: 'Show Codex again' }));
    await settle();
    expect(
      within(screen.getByRole('alert')).getByText('Couldn’t show the account again.'),
    ).toBeVisible();
  });

  it('shows the accounts loading, then a list failure that Retry recovers from', async () => {
    const list = api.defer('usageAccounts');
    render(<AccountsSectionHost kind="subscription" api={api} />, { wrapper: harness.wrapper });
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('Loading accounts…');
    list.reject({ ...crash, kind: 'rl_error', message: 'the account list is unreadable' });
    await settle();
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText('Couldn’t load your accounts')).toBeInTheDocument();
    withAccounts(api, [CLAUDE]);
    fireEvent.click(alert.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(card('Claude Code')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the sign-in command on a dry run', async () => {
    reports.set(
      WORK.id,
      failed(WORK, { status: 'not_configured', diagnostic: makeDiagnostic('not_signed_in') }),
    );
    api.reply('launchUsageSignIn', {
      command: `rl usage account sign-in -- ${WORK.id}`,
      launched: false,
      via: 'iterm2',
    });
    await renderSection([WORK]);
    fireEvent.click(within(card('Work')).getByRole('button', { name: 'Sign in' }));
    await settle();
    const notice = within(screen.getByRole('status'));
    expect(notice.getByText('Dry run — would open the Codex sign-in')).toBeInTheDocument();
    expect(notice.getByText(`rl usage account sign-in -- ${WORK.id}`)).not.toBeVisible();
  });

  it('says an account removed while its report was fetched is gone, without a Refresh', async () => {
    reports.set(CODEX.id, failed(CODEX, { diagnostic: makeDiagnostic('unknown_account') }));
    await renderSection([CODEX]);
    const codex = within(card('Codex'));
    expect(codex.getByText('This account no longer exists.')).toBeInTheDocument();
    expect(codex.getAllByRole('button').map((button) => button.textContent)).toEqual(['⋯']);
  });

  it('keeps focus in the section after a hidden account disappears', async () => {
    await renderSection([CLAUDE, CODEX]);
    const hidden = { ...CODEX, hidden: true };
    api.reply('removeUsageAccount', makeAccountOutcome({ account: hidden }));
    menu('Codex', 'Hide');
    withAccounts(api, [CLAUDE, hidden]);
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Hide “Codex”?' })).getByRole('button', {
        name: 'Hide',
      }),
    );
    await settle();
    const section = card('Claude Code').closest('[tabindex="-1"]');
    expect(section).toHaveFocus();
  });
});
