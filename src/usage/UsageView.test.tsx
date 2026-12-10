import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../test/settle';
import { createFakeApi, type FakeApi } from '../test/fakeApi';
import { makeUsageLocal } from '../test/fixtures';
import type { UsageUpdate } from '../setup/useSetup';
import { UsageView } from './UsageView';

let api: FakeApi;

beforeEach(() => {
  window.localStorage.clear();
  api = createFakeApi();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderVisible(update: UsageUpdate | null = null) {
  const view = render(
    <UsageView api={api} visible prefetch={false} installedVersion="0.5.0" update={update} />,
  );
  await settle();
  return view;
}

const choose = (group: string, label: string) =>
  fireEvent.click(
    within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name: label }),
  );

describe('UsageView', () => {
  it('fetches nothing until it is first visible, then loads the last 7 days by project', async () => {
    const view = render(
      <UsageView
        api={api}
        visible={false}
        prefetch={false}
        installedVersion="0.5.0"
        update={null}
      />,
    );
    await settle();
    expect(api.count('usageSupported')).toBe(0);
    expect(api.count('usageLocal')).toBe(0);

    view.rerender(
      <UsageView api={api} visible prefetch={false} installedVersion="0.5.0" update={null} />,
    );
    await settle();
    expect(api.count('usageSupported')).toBe(1);
    expect(api.argsOf('usageLocal')).toEqual([[{ since: '2026-11-22', by: 'project' }]]);

    view.rerender(
      <UsageView
        api={api}
        visible={false}
        prefetch={false}
        installedVersion="0.5.0"
        update={null}
      />,
    );
    view.rerender(
      <UsageView api={api} visible prefetch={false} installedVersion="0.5.0" update={null} />,
    );
    await settle();
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(1);
  });

  it('loads Local and the accounts in the background once asked to prefetch', async () => {
    const view = render(
      <UsageView api={api} visible={false} prefetch installedVersion="0.5.0" update={null} />,
    );
    await settle();
    expect(api.count('usageSupported')).toBe(1);
    expect(api.argsOf('usageLocal')).toEqual([[{ since: '2026-11-22', by: 'project' }]]);
    expect(api.count('usageAccounts')).toBe(1);

    view.rerender(<UsageView api={api} visible prefetch installedVersion="0.5.0" update={null} />);
    await settle();
    expect(screen.getByRole('columnheader', { name: 'Directory' })).toBeInTheDocument();
    expect(api.count('usageSupported')).toBe(1);
    expect(api.count('usageLocal')).toBe(1);
  });

  it('asks for an update in its own words when usage is not supported', async () => {
    api.setDefault('usageSupported', () => Promise.resolve(false));
    const onUpdate = vi.fn();
    const view = await renderVisible({ updating: false, disabled: false, error: null, onUpdate });
    expect(screen.getByRole('heading', { name: 'Usage needs an update' })).toBeInTheDocument();
    expect(
      screen.getByText('Circus’s companion tools need an update before Usage can show anything.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(api.count('usageLocal')).toBe(0);
    expect(view.container.textContent).not.toMatch(/ringleader|\brl\b/i);
  });

  it('shows a running update as busy and a failed one with its detail', async () => {
    api.setDefault('usageSupported', () => Promise.resolve(false));
    const view = await renderVisible({
      updating: true,
      disabled: true,
      error: null,
      onUpdate: vi.fn(),
    });
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
    view.rerender(
      <UsageView
        api={api}
        visible
        prefetch={false}
        installedVersion="0.5.0"
        update={{
          updating: false,
          disabled: false,
          error: { kind: 'failed', message: 'uv failed', exit_code: 1, stderr_tail: null },
          onUpdate: vi.fn(),
        }}
      />,
    );
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText('Couldn’t update')).toBeInTheDocument();
    expect(alert.getByText('uv failed')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Update' })).toBeEnabled();
  });

  it('points to a newer Circus when no update is on offer', async () => {
    api.setDefault('usageSupported', () => Promise.resolve(false));
    await renderVisible(null);
    expect(screen.getByText(/A newer version of Circus will bring it\./)).toBeInTheDocument();
  });

  it('checks again after the companion tools change', async () => {
    api.setDefault('usageSupported', () => Promise.resolve(false));
    const view = await renderVisible(null);
    api.setDefault('usageSupported', () => Promise.resolve(true));
    view.rerender(
      <UsageView api={api} visible prefetch={false} installedVersion="0.5.1" update={null} />,
    );
    await settle();
    expect(api.count('usageSupported')).toBe(2);
    expect(screen.getByRole('tab', { name: 'Local' })).toHaveAttribute('aria-selected', 'true');
  });

  it('passes the chosen period and grouping', async () => {
    await renderVisible();
    choose('Period', '30 days');
    await settle();
    choose('Group by', 'Agent');
    await settle();
    choose('Period', 'All time');
    await settle();
    choose('Group by', 'Model');
    await settle();
    choose('Group by', 'Repo');
    await settle();
    choose('Group by', 'Directory');
    await settle();
    expect(api.argsOf('usageLocal').map(([request]) => request)).toEqual([
      { since: '2026-11-22', by: 'project' },
      { since: '2026-10-30', by: 'project' },
      { since: '2026-10-30', by: 'source' },
      { since: null, by: 'source' },
      { since: null, by: 'model' },
      { since: null, by: 'repo' },
      { since: null, by: 'project' },
    ]);
  });

  it('keeps showing the newest choice when an older request lands late', async () => {
    const week = api.defer('usageLocal');
    const month = api.defer('usageLocal');
    await renderVisible();
    choose('Period', '30 days');
    await act(async () =>
      week.resolve(makeUsageLocal({ rows: [{ key: 'weekly', tokens: 5, records: 1 }] })),
    );
    expect(screen.queryByRole('rowheader', { name: 'weekly' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Loading usage…');
    await act(async () =>
      month.resolve(makeUsageLocal({ rows: [{ key: 'monthly', tokens: 9, records: 1 }] })),
    );
    expect(screen.getByRole('rowheader', { name: 'monthly' })).toBeInTheDocument();

    choose('Period', '7 days');
    expect(screen.getByRole('rowheader', { name: 'weekly' })).toBeInTheDocument();
    expect(api.count('usageLocal')).toBe(2);
  });

  it('ranks rows and marks a partly priced cost', async () => {
    api.reply(
      'usageLocal',
      makeUsageLocal({
        total_cost: 3.5,
        cost_partial: true,
        rows: [
          { key: 'small', tokens: 10, records: 1, cost: 0.5 },
          { key: 'big', tokens: 2_400_000, records: 3, cost: 3, cost_partial: true },
          { key: 'unpriced', tokens: 4, records: 1, cost_partial: true },
        ],
      }),
    );
    await renderVisible();
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      'big2.4M$3.00partial',
      'small10$0.50',
      'unpriced4—',
    ]);
    expect(screen.getByText(/tokens · est\./).textContent).toBe('1.9K tokens · est. $3.50partial');
    expect(within(rows[0] as HTMLElement).getByText('partial')).toHaveAttribute(
      'title',
      'Some of this usage has no known price',
    );
  });

  it('sorts by estimated cost when its column is chosen', async () => {
    api.reply(
      'usageLocal',
      makeUsageLocal({
        rows: [
          { key: 'busy', tokens: 900, records: 1, cost: 0.5 },
          { key: 'dear', tokens: 10, records: 1, cost: 4 },
          { key: 'unpriced', tokens: 50, records: 1 },
        ],
      }),
    );
    await renderVisible();
    const keys = () =>
      within(screen.getByRole('table'))
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent);
    expect(keys()).toEqual(['busy', 'unpriced', 'dear']);
    expect(screen.getByRole('columnheader', { name: /Tokens/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    fireEvent.click(screen.getByRole('button', { name: /Est\. cost/ }));
    expect(keys()).toEqual(['dear', 'busy', 'unpriced']);
    expect(screen.getByRole('columnheader', { name: /Est\. cost/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('shows a bar’s tokens in a tooltip while it is hovered', async () => {
    await renderVisible();
    const chart = screen.getByRole('list', { name: 'Tokens per day' });
    const bars = within(chart).getAllByRole('listitem');
    fireEvent.mouseEnter(bars[6] as HTMLElement);
    expect(screen.getByText('Nov 28: 1,247 tokens')).toBeInTheDocument();
    fireEvent.mouseEnter(bars[5] as HTMLElement);
    expect(screen.getByText('Nov 27: 670 tokens')).toBeInTheDocument();
    fireEvent.mouseLeave(chart);
    expect(screen.queryByText('Nov 27: 670 tokens')).toBeNull();
  });

  it('draws a bar for every day of the period', async () => {
    await renderVisible();
    const bars = within(screen.getByRole('list', { name: 'Tokens per day' })).getAllByRole(
      'listitem',
    );
    expect(bars).toHaveLength(7);
    expect(bars[5]).toHaveAccessibleName('Nov 27: 670 tokens');
    expect(bars[6]).toHaveAccessibleName('Nov 28: 1,247 tokens');
  });

  it('buckets a long range by Monday weeks and ends the chart on today', async () => {
    api.setDefault('usageLocal', () =>
      Promise.resolve(
        makeUsageLocal({
          since: null,
          per_day: { '2026-07-30': 2, '2026-11-28': 3 },
          rows: [{ key: 'p', tokens: 5, records: 1 }],
        }),
      ),
    );
    await renderVisible();
    choose('Period', 'All time');
    await settle();
    const bars = within(screen.getByRole('list', { name: 'Tokens per week' })).getAllByRole(
      'listitem',
    );
    expect(bars[0]).toHaveAccessibleName('Week of Jul 27: 2 tokens');
    expect(bars.at(-1)).toHaveAccessibleName('Week of Nov 23: 3 tokens');
    expect(screen.getByRole('figure').lastElementChild?.lastElementChild).toHaveTextContent(
      'Nov 28',
    );
  });

  it('buckets a very long range by calendar month', async () => {
    api.setDefault('usageLocal', () =>
      Promise.resolve(
        makeUsageLocal({
          since: null,
          per_day: { '2024-11-28': 2, '2026-11-28': 3 },
          rows: [{ key: 'p', tokens: 5, records: 1 }],
        }),
      ),
    );
    await renderVisible();
    choose('Period', 'All time');
    await settle();
    const bars = within(screen.getByRole('list', { name: 'Tokens per month' })).getAllByRole(
      'listitem',
    );
    expect(bars[0]).toHaveAccessibleName('Nov 2024: 2 tokens');
    expect(bars.at(-1)).toHaveAccessibleName('Nov 2026: 3 tokens');
  });

  it('says when a period has no usage', async () => {
    api.reply('usageLocal', makeUsageLocal({ total_tokens: 0, per_day: {}, rows: [] }));
    await renderVisible();
    expect(screen.getByText('No usage in the last 7 days.')).toBeInTheDocument();
  });

  it('says it is still indexing when the first count takes a while', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 28, 12)));
    api.defer('usageLocal');
    render(<UsageView api={api} visible prefetch={false} installedVersion="0.5.0" update={null} />);
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('Loading usage…');
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Still indexing sessions… The first count can take a while.',
    );
  });

  it('shows a failure in its own words and retries', async () => {
    api.fail('usageLocal', {
      kind: 'rl_error',
      message: 'rl usage local failed',
      exit_code: 1,
      stderr_tail: 'boom',
    });
    await renderVisible();
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Couldn’t load usage')).toBeInTheDocument();
    expect(within(alert).getByText(/boom/)).not.toBeVisible();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(api.count('usageLocal')).toBe(2);
    expect(screen.getByRole('rowheader', { name: 'alpha' })).toBeInTheDocument();
  });

  it('remembers the chosen section', async () => {
    const view = await renderVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Token' }));
    expect(screen.getByRole('tab', { name: 'Token' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Token' })).toBeVisible();
    view.unmount();
    await renderVisible();
    expect(screen.getByRole('tab', { name: 'Token' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens on Local when the remembered section is unreadable', async () => {
    window.localStorage.setItem('circus.usage.section', 'Elsewhere');
    await renderVisible();
    expect(screen.getByRole('tab', { name: 'Local' })).toHaveAttribute('aria-selected', 'true');
  });

  it('moves and selects with the arrow keys within one tab stop', async () => {
    await renderVisible();
    const group = screen.getByRole('radiogroup', { name: 'Period' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
    radios[0]?.focus();
    fireEvent.keyDown(radios[0] as HTMLElement, { key: 'ArrowRight' });
    await settle();
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveFocus();
    expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(radios[1] as HTMLElement, { key: 'ArrowLeft' });
    fireEvent.keyDown(radios[0] as HTMLElement, { key: 'ArrowLeft' });
    await settle();
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
  });

  it('moves between sections with the arrow keys within one tab stop', async () => {
    await renderVisible();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    tabs[0]?.focus();
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: 'ArrowRight' });
    await settle();
    expect(screen.getByRole('tab', { name: 'Subscription' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Subscription' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Subscription' }), { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Local' }), { key: 'ArrowLeft' });
    await settle();
    expect(screen.getByRole('tab', { name: 'Token' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('fetches the account list once for both account sections', async () => {
    await renderVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Subscription' }));
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: 'Token' }));
    await settle();
    expect(api.count('usageAccounts')).toBe(1);
  });

  it('labels the chart days as UTC', async () => {
    await renderVisible();
    expect(screen.getByText('Days in UTC')).toBeInTheDocument();
  });

  it('retries after the support check fails', async () => {
    api.setDefault('usageSupported', () =>
      Promise.reject({ kind: 'rl_error', message: 'x', exit_code: 1, stderr_tail: 'nope' }),
    );
    await renderVisible();
    expect(screen.getByRole('heading', { name: 'Couldn’t open Usage' })).toBeInTheDocument();
    api.setDefault('usageSupported', () => Promise.resolve(true));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(screen.getByRole('rowheader', { name: 'alpha' })).toBeInTheDocument();
  });

  it('says a timeout took too long', async () => {
    api.fail('usageLocal', {
      kind: 'timeout',
      message: 'slow',
      exit_code: null,
      stderr_tail: null,
    });
    await renderVisible();
    expect(
      within(screen.getByRole('alert')).getByText('Counting usage took too long'),
    ).toBeInTheDocument();
  });

  it('asks for an update when the Local report finds the companion too old', async () => {
    api.fail('usageLocal', {
      kind: 'rl_too_old',
      message: 'old',
      exit_code: null,
      stderr_tail: null,
    });
    await renderVisible({ updating: false, disabled: false, error: null, onUpdate: vi.fn() });
    expect(screen.getByRole('heading', { name: 'Usage needs an update' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update' })).toBeEnabled();
  });

  it('loads the sections again after the companion changes', async () => {
    api.fail('usageLocal', {
      kind: 'rl_too_old',
      message: 'old',
      exit_code: null,
      stderr_tail: null,
    });
    const view = await renderVisible();
    view.rerender(
      <UsageView api={api} visible prefetch={false} installedVersion="0.5.1" update={null} />,
    );
    await settle();
    expect(screen.getByRole('rowheader', { name: 'alpha' })).toBeInTheDocument();
    expect(api.count('usageLocal')).toBe(2);
  });

  it('asks for an update when the account list finds the companion too old', async () => {
    window.localStorage.setItem('circus.usage.section', 'Subscription');
    api.fail('usageAccounts', {
      kind: 'rl_too_old',
      message: 'old',
      exit_code: null,
      stderr_tail: null,
    });
    await renderVisible();
    expect(screen.getByRole('heading', { name: 'Usage needs an update' })).toBeInTheDocument();
  });

  it('asks for an update when an account report finds the companion too old', async () => {
    window.localStorage.setItem('circus.usage.section', 'Subscription');
    api.setDefault('usageSubscription', () =>
      Promise.reject({ kind: 'rl_too_old', message: 'old', exit_code: null, stderr_tail: null }),
    );
    await renderVisible();
    expect(screen.getByRole('heading', { name: 'Usage needs an update' })).toBeInTheDocument();
  });

  it('disables Refresh while a refresh is running', async () => {
    await renderVisible();
    const pending = api.defer('usageLocal');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await settle();
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeDisabled();
    await act(async () => pending.resolve(makeUsageLocal()));
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });
});
