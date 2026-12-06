import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Account,
  ActivityData,
  CreditsData,
  KeySpendData,
  ProviderResult,
  RemoteReport,
  ResultScope,
  ResultData,
} from '../api/types';
import { createFakeApi, type FakeApi } from '../test/fakeApi';
import {
  makeAccount,
  makeAccountOutcome,
  makeReport,
  makeResult,
  makeUsageAccounts,
  makeDiagnostic,
} from '../test/fixtures';
import { settle } from '../test/settle';
import { AccountsSectionHost, card } from '../test/accountsSection';
import { shortcutHarness, type ShortcutHarness } from '../test/shortcuts';

const ENV = makeAccount({
  id: 'openrouter-5c7e90ab1d34',
  label: 'OpenRouter (environment)',
  provider: 'openrouter',
  scope: 'token',
  credential: 'environment',
});
const TEAM = makeAccount({
  id: '0a1b2c3d4e5f6071',
  label: 'Team key',
  provider: 'openrouter',
  origin: 'added',
  scope: 'token',
  credential: 'token',
  created_at: '2026-11-20T09:00:00+00:00',
});
const CLAUDE = makeAccount();
const STRANGER = makeAccount({
  id: 'mystery-1234567890ab',
  label: 'Mystery',
  provider: 'mystery',
  scope: 'token',
  credential: 'token',
});

const KEY: KeySpendData = {
  usage_usd: 12.5,
  usage_daily_usd: 0.5,
  usage_weekly_usd: 3,
  usage_monthly_usd: 9,
  byok_usage_usd: 0,
  byok_usage_daily_usd: 0,
  byok_usage_weekly_usd: 0,
  byok_usage_monthly_usd: 0,
  limit_usd: 50,
  limit_remaining_usd: 37.5,
  limit_reset: 'monthly',
  include_byok_in_limit: false,
};
const CREDITS: CreditsData = { total_credits_usd: 20, total_usage_usd: 7.25, balance_usd: 12.75 };
const ACTIVITY: ActivityData = {
  since: '2026-11-26',
  until: '2026-11-27',
  timezone: 'UTC',
  account_scope: 'Management key scope',
  rows: [
    {
      date: '2026-11-26',
      model: 'openai/gpt-5.5',
      model_permaslug: 'openai/gpt-5.5-1',
      provider_name: 'OpenAI',
      endpoint_id: 'ep-2',
      prompt_tokens: 800,
      completion_tokens: 150,
      cached_tokens: 0,
      reasoning_tokens: 0,
      requests: 3,
      usage_usd: 0.31,
      byok_usage_usd: 0,
    },
    {
      date: '2026-11-27',
      model: 'anthropic/claude-sonnet-5.5',
      model_permaslug: 'anthropic/claude-sonnet-5.5-1',
      provider_name: 'Anthropic',
      endpoint_id: 'ep-1',
      prompt_tokens: 12_000,
      completion_tokens: 3_400,
      cached_tokens: 0,
      reasoning_tokens: 0,
      requests: 12,
      usage_usd: 1.2,
      byok_usage_usd: 0,
    },
  ],
};

const part = (
  account: Account,
  scope: ResultScope,
  data: ResultData | null,
  overrides: Partial<ProviderResult> = {},
): ProviderResult => makeResult(account, { scope, data, ...overrides });

const full = (account: Account): RemoteReport =>
  makeReport(account, [
    part(account, 'key', KEY),
    part(account, 'activity', ACTIVITY),
    part(account, 'credits', CREDITS),
  ]);

const missing = (account: Account, scope: ResultScope): ProviderResult =>
  part(account, scope, null, {
    status: 'not_configured',
    fetched_at: null,
    diagnostic: makeDiagnostic('missing_key'),
  });

let api: FakeApi;
let harness: ShortcutHarness;
let reports: Map<string, RemoteReport>;

async function renderSection(accounts: Account[]) {
  api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts(accounts)));
  render(<AccountsSectionHost kind="token" api={api} />, { wrapper: harness.wrapper });
  await settle();
}

beforeEach(async () => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
  api = createFakeApi();
  harness = await shortcutHarness();
  reports = new Map();
  api.setDefault('usageToken', ({ account }) =>
    Promise.resolve(reports.get(account) ?? full(TEAM)),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AccountsSection token cards', () => {
  it('shows key spend, credits and the activity table, newest day first', async () => {
    reports.set(ENV.id, full(ENV));
    await renderSection([CLAUDE, ENV]);
    expect(api.argsOf('usageToken')).toEqual([
      [{ account: ENV.id, mode: 'cached', report: 'all', days: 7 }],
    ]);
    const env = within(card('OpenRouter (environment)'));
    expect(env.getByText('OpenRouter')).toBeInTheDocument();
    expect(env.getByText('Detected')).toBeInTheDocument();
    const spend = within(env.getByRole('region', { name: 'Key spend' }));
    expect(spend.getAllByRole('definition').map((value) => value.textContent)).toEqual([
      '$0.50',
      '$3.00',
      '$9.00',
      '$50.00 monthly',
      '$37.50',
    ]);
    expect(
      within(env.getByRole('region', { name: 'Credits' }))
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Purchased', 'Used', 'Balance']);
    expect(
      within(env.getByRole('region', { name: 'Credits' }))
        .getAllByRole('definition')
        .map((value) => value.textContent),
    ).toEqual(['$20.00', '$7.25', '$12.75']);
    const rows = within(env.getByRole('table')).getAllByRole('row');
    expect(rows.map((row) => row.textContent)).toEqual([
      'DateModelRequestsTokensUSD',
      'Nov 27anthropic/claude-sonnet-5.51215,400$1.20',
      'Nov 26openai/gpt-5.53950$0.31',
    ]);
    expect(env.getByText(/^As of /)).toBeInTheDocument();
  });

  it('shows only key spend on a card with just an API key', async () => {
    reports.set(
      TEAM.id,
      makeReport(TEAM, [
        part(TEAM, 'key', KEY),
        missing(TEAM, 'activity'),
        missing(TEAM, 'credits'),
      ]),
    );
    await renderSection([TEAM]);
    const team = within(card('Team key'));
    expect(team.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual([
      'Key spend',
    ]);
    expect(team.getByRole('region', { name: 'Key spend' })).toHaveTextContent('$37.50');
    expect(team.queryByRole('button', { name: 'Add key' })).toBeNull();
  });

  it('shows only credits and activity on a card with just a management key', async () => {
    reports.set(
      TEAM.id,
      makeReport(TEAM, [
        missing(TEAM, 'key'),
        part(TEAM, 'activity', ACTIVITY),
        part(TEAM, 'credits', CREDITS),
      ]),
    );
    await renderSection([TEAM]);
    const team = within(card('Team key'));
    expect(team.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual([
      'Credits',
      'Activity',
    ]);
  });

  it('says a key without management rights cannot read activity', async () => {
    reports.set(
      TEAM.id,
      makeReport(TEAM, [
        part(TEAM, 'key', KEY),
        part(TEAM, 'activity', null, {
          status: 'error',
          diagnostic: makeDiagnostic('scope_denied'),
        }),
        part(TEAM, 'credits', CREDITS),
      ]),
    );
    await renderSection([TEAM]);
    expect(
      within(card('Team key')).getByText(
        'This key isn’t a management key, so it can’t read your account’s activity.',
      ),
    ).toBeInTheDocument();
  });

  it('offers no key action on a detected environment account', async () => {
    reports.set(
      ENV.id,
      makeReport(ENV, [part(ENV, 'key', KEY), missing(ENV, 'activity'), missing(ENV, 'credits')]),
    );
    await renderSection([ENV]);
    expect(
      within(card('OpenRouter (environment)')).queryByRole('button', { name: 'Replace key' }),
    ).toBeNull();
  });

  it('reports an account-level refusal', async () => {
    reports.set(TEAM.id, makeReport(TEAM, [], { diagnostic: makeDiagnostic('unknown_account') }));
    await renderSection([TEAM]);
    expect(
      within(card('Team key')).getByText('This account no longer exists.'),
    ).toBeInTheDocument();
  });

  it('says when there was no activity', async () => {
    reports.set(TEAM.id, makeReport(TEAM, [part(TEAM, 'activity', { ...ACTIVITY, rows: [] })]));
    await renderSection([TEAM]);
    expect(
      within(card('Team key')).getByText('No activity from Nov 26 to Nov 27.'),
    ).toBeInTheDocument();
  });

  it('keeps data and marks it out of date when a part fails', async () => {
    reports.set(
      TEAM.id,
      makeReport(TEAM, [
        part(TEAM, 'key', KEY, {
          status: 'error',
          stale: true,
          diagnostic: makeDiagnostic('rate_limited'),
        }),
      ]),
    );
    await renderSection([TEAM]);
    const team = within(card('Team key'));
    expect(team.getByRole('region', { name: 'Key spend' })).toHaveTextContent('$37.50');
    expect(team.getByText('Out of date')).toBeInTheDocument();
  });

  it('does not call a report out of date just for being past the cache window', async () => {
    reports.set(TEAM.id, makeReport(TEAM, [part(TEAM, 'key', KEY, { stale: true, cached: true })]));
    await renderSection([TEAM]);
    const footer = within(card('Team key')).getByText(/^As of /).parentElement as HTMLElement;
    expect(footer.children).toHaveLength(1);
  });

  it('says the remaining limit is for the current reset period', async () => {
    reports.set(TEAM.id, makeReport(TEAM, [part(TEAM, 'key', { ...KEY, limit_reset: 'daily' })]));
    await renderSection([TEAM]);
    const spend = within(within(card('Team key')).getByRole('region', { name: 'Key spend' }));
    expect(spend.getByText('Remaining today')).toBeInTheDocument();
  });

  it('shows no limit and no remaining row for an unlimited key', async () => {
    reports.set(
      TEAM.id,
      makeReport(TEAM, [
        part(TEAM, 'key', {
          ...KEY,
          limit_usd: null,
          limit_remaining_usd: null,
          limit_reset: null,
        }),
      ]),
    );
    await renderSection([TEAM]);
    const spend = within(within(card('Team key')).getByRole('region', { name: 'Key spend' }));
    expect(spend.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Today (UTC)',
      'Since Monday',
      'Since Nov 1',
      'Limit',
    ]);
    expect(spend.getByText('No limit')).toBeInTheDocument();
  });

  it('says once that nothing was fetched yet instead of once per part', async () => {
    const miss = (scope: ResultScope) =>
      part(TEAM, scope, null, {
        status: 'error',
        fetched_at: null,
        diagnostic: makeDiagnostic('cache_miss'),
      });
    reports.set(TEAM.id, makeReport(TEAM, [miss('key'), miss('activity'), miss('credits')]));
    await renderSection([TEAM]);
    const team = within(card('Team key'));
    expect(team.getAllByText('No usage fetched yet.')).toHaveLength(1);
    expect(team.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('offers a refresh when a report has nothing to show', async () => {
    reports.set(TEAM.id, makeReport(TEAM, []));
    await renderSection([TEAM]);
    const team = within(card('Team key'));
    expect(team.getByText('Nothing to show yet.')).toBeInTheDocument();
    expect(team.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('refreshes, hides and removes from a token card', async () => {
    reports.set(TEAM.id, makeReport(TEAM, []));
    await renderSection([TEAM]);
    fireEvent.click(within(card('Team key')).getByRole('button', { name: 'Refresh' }));
    await settle();
    expect(api.argsOf('usageToken').at(-1)).toEqual([
      { account: TEAM.id, mode: 'refresh', report: 'all', days: 7 },
    ]);
    fireEvent.click(within(card('Team key')).getByRole('button', { name: /menu|actions/i }));
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
  });

  it('shows a neutral card for a provider it does not know', async () => {
    reports.set(
      STRANGER.id,
      makeReport(STRANGER, [
        part(STRANGER, 'key', null, { status: 'error', diagnostic: makeDiagnostic('weird_code') }),
      ]),
    );
    await renderSection([STRANGER]);
    const stranger = within(card('Mystery'));
    expect(stranger.getByText('Status: error')).toBeInTheDocument();
    expect(stranger.queryByRole('region')).toBeNull();
  });

  it('lists only token accounts, not subscription ones', async () => {
    await renderSection([CLAUDE, TEAM]);
    expect(screen.queryByRole('article', { name: 'Claude Code' })).toBeNull();
    expect(card('Team key')).toBeInTheDocument();
  });
});

describe('AccountsSection token account changes', () => {
  it('adds a key from the add card, offering token providers only', async () => {
    await renderSection([TEAM]);
    fireEvent.click(screen.getByRole('button', { name: 'Add key' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add an account' }));
    expect(dialog.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'OpenRouter API key',
      'OpenRouter management key',
    ]);
    expect(dialog.queryByLabelText(/^Management key/)).toBeNull();
    const added = { ...TEAM, id: 'fresh0000000001', label: 'Spare' };
    api.reply('addUsageAccount', makeAccountOutcome({ account: added }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Spare' } });
    fireEvent.change(dialog.getByLabelText(/^API key/), { target: { value: 'sk-or-secret' } });
    api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([TEAM, added])));
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(api.argsOf('addUsageAccount')).toEqual([
      [{ provider: 'openrouter', label: 'Spare', secrets: { api_key: 'sk-or-secret' } }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.argsOf('usageToken')).toContainEqual([
      { account: added.id, mode: 'refresh', report: 'all', days: 7 },
    ]);
    expect(card('Spare')).toBeInTheDocument();
  });

  it('titles the dialog for adding when no key is set yet, without the keep-current line', async () => {
    reports.set(TEAM.id, makeReport(TEAM, [missing(TEAM, 'key'), missing(TEAM, 'activity')]));
    await renderSection([TEAM]);
    fireEvent.click(within(card('Team key')).getByRole('button', { name: 'Add key' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add a key for “Team key”' }));
    expect(dialog.getByRole('button', { name: 'Add key' })).toBeInTheDocument();
    expect(dialog.queryByText('Leave a field empty to keep its current key.')).toBeNull();
  });

  it('adds a management key as an account of its own', async () => {
    await renderSection([TEAM]);
    fireEvent.click(screen.getByRole('button', { name: 'Add key' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add an account' }));
    fireEvent.click(dialog.getByRole('radio', { name: 'OpenRouter management key' }));
    expect(dialog.getByText(/create a management key/)).toBeInTheDocument();
    expect(dialog.queryByLabelText(/^API key/)).toBeNull();
    const added = { ...TEAM, id: 'fresh0000000002', label: 'Billing' };
    api.reply('addUsageAccount', makeAccountOutcome({ account: added }));
    fireEvent.change(dialog.getByLabelText('Label'), { target: { value: 'Billing' } });
    fireEvent.change(dialog.getByLabelText(/^Management key/), { target: { value: 'sk-mgmt' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await settle();
    expect(api.argsOf('addUsageAccount')).toEqual([
      [{ provider: 'openrouter', label: 'Billing', secrets: { management_key: 'sk-mgmt' } }],
    ]);
  });
});
