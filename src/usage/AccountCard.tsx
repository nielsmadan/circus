import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type {
  Account,
  CircusError,
  ProviderResult,
  ProviderSetup,
  QuotaWindow,
  ResultData,
  SubscriptionData,
} from '../api/types';
import { errorDetail } from '../lib/text';
import type { CardEntry } from './accountStore';
import { autoRefreshNote, type AutoRefresh } from './autoRefresh';
import {
  canReplaceKey,
  clampPercent,
  CLAUDE_REFRESH,
  displayName,
  isKnownAccount,
  isUnsigned,
  momentText,
  planText,
  refreshFailed,
  reportProblem,
  resultProblem,
  shownDiagnostic,
  UNSIGNED_PROBLEM,
  windowReset,
  type KeyMode,
  type Problem,
} from './diagnostics';
import { ACTION_CLASS, Details } from './controls';
import { FOCUS_FILL, HOVER_FILL } from '../ui/colors';

export interface CardActions {
  readonly onRefresh: (account: Account) => void;
  readonly onReplaceKey: (account: Account, mode: KeyMode) => void;
  readonly onRemove: (account: Account) => void;
  readonly onSignIn: (account: Account) => void;
  readonly onCheckSignIn: (account: Account) => void;
  readonly onAutoRefresh: (account: Account) => void;
}

export interface AccountCardProps {
  readonly account: Account;
  readonly entry: CardEntry | null;
  readonly loading: boolean;
  readonly removing: boolean;
  readonly providers: readonly ProviderSetup[];
  readonly nowMs: number;
  readonly autoRefresh: AutoRefresh;
  readonly actions: CardActions;
}

interface MenuItem {
  readonly label: string;
  readonly onSelect: () => void;
}

export const CARD_CLASS =
  'flex min-w-0 flex-col gap-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800';
const MENU_ITEM_CLASS = `block w-full px-3 py-1 text-left text-sm focus:outline-none ${HOVER_FILL} ${FOCUS_FILL}`;

function CardMenu({
  label,
  items,
  disabled,
}: {
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly disabled: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const entries = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    const index = entries.findIndex((entry) => entry === document.activeElement);
    entries[(index + step + entries.length) % entries.length]?.focus();
  }

  return (
    <div
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${label}`}
        onClick={() => setOpen((current) => !current)}
        className="rounded px-1.5 text-sm leading-5 opacity-70 hover:bg-neutral-500/15"
      >
        ⋯
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${label}`}
          className="absolute right-0 z-10 mt-1 w-40 rounded border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                buttonRef.current?.focus();
                setOpen(false);
                item.onSelect();
              }}
              className={MENU_ITEM_CLASS}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const barTone = (percent: number): string =>
  percent >= 90
    ? 'bg-red-500 dark:bg-red-400'
    : percent >= 70
      ? 'bg-amber-500 dark:bg-amber-400'
      : 'bg-blue-500 dark:bg-blue-400';

function WindowBar({
  window,
  nowMs,
}: {
  readonly window: QuotaWindow;
  readonly nowMs: number;
}): ReactElement {
  const percent = window.used_percent === null ? null : clampPercent(window.used_percent);
  const reset = windowReset(window, nowMs);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex justify-between gap-2 text-xs">
        <span className="truncate">{window.label}</span>
        <span className="tabular-nums">{percent === null ? '—' : `${Math.round(percent)}%`}</span>
      </div>
      <div
        role="meter"
        aria-label={window.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={percent === null ? 'Unknown' : `${Math.round(percent)}% used`}
        className="h-1.5 overflow-hidden rounded bg-neutral-200 dark:bg-neutral-800"
      >
        {percent !== null && (
          <div className={`h-full ${barTone(percent)}`} style={{ width: `${percent}%` }} />
        )}
      </div>
      {reset.state === 'pending' && (
        <p className="text-xs opacity-60" title={`Resets at ${reset.at}`}>
          Resets {reset.countdown}
        </p>
      )}
      {reset.state === 'elapsed' && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Reset at {reset.at} · these numbers are from before
        </p>
      )}
    </div>
  );
}

const subscriptionData = (data: ResultData | null): SubscriptionData | null =>
  data !== null && 'windows' in data && Array.isArray(data.windows) ? data : null;

function ProblemBlock({
  problem,
  account,
  actions,
}: {
  readonly problem: Problem;
  readonly account: Account;
  readonly actions: CardActions;
}): ReactElement {
  return (
    <div className="text-sm">
      <p>{problem.text}</p>
      {problem.detail !== null && <Details text={problem.detail} />}
      {problem.action === 'sign_in' && (
        <div className="mt-1.5 flex gap-2">
          <button type="button" onClick={() => actions.onSignIn(account)} className={ACTION_CLASS}>
            Sign in
          </button>
          <button
            type="button"
            onClick={() => actions.onCheckSignIn(account)}
            className={ACTION_CLASS}
          >
            Check sign-in
          </button>
        </div>
      )}
      {problem.action === 'refresh' && (
        <button
          type="button"
          onClick={() => actions.onRefresh(account)}
          className={`${ACTION_CLASS} mt-1.5`}
        >
          Refresh
        </button>
      )}
      {problem.action === 'replace_key' && (
        <button
          type="button"
          onClick={() => actions.onReplaceKey(account, 'replace')}
          className={`${ACTION_CLASS} mt-1.5`}
        >
          Replace key
        </button>
      )}
    </div>
  );
}

function cardProblem(
  account: Account,
  entry: CardEntry | null,
  result: ProviderResult | null,
  nowMs: number,
): Problem | null {
  if (isUnsigned(account)) return UNSIGNED_PROBLEM;
  const top = entry?.report?.diagnostic ?? null;
  if (top !== null) return reportProblem(top);
  const diagnostic = result === null ? null : shownDiagnostic(result);
  return diagnostic === null ? null : resultProblem(diagnostic, account, nowMs);
}

function menuItems(account: Account, actions: CardActions): MenuItem[] {
  return [
    { label: 'Refresh', onSelect: () => actions.onRefresh(account) },
    ...(canReplaceKey(account)
      ? [{ label: 'Replace key', onSelect: () => actions.onReplaceKey(account, 'replace') }]
      : []),
    { label: 'Auto-refresh…', onSelect: () => actions.onAutoRefresh(account) },
    {
      label: account.origin === 'detected' ? 'Hide' : 'Remove',
      onSelect: () => actions.onRemove(account),
    },
  ];
}

export function CardHeader({
  account,
  subtitle,
  actions,
  removing,
}: {
  readonly account: Account;
  readonly subtitle: string;
  readonly actions: CardActions;
  readonly removing: boolean;
}): ReactElement {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-medium" title={account.label}>
          {account.label}
        </h3>
        <p className="truncate text-xs opacity-60">{subtitle}</p>
      </div>
      {account.origin === 'detected' && (
        <span
          title="Found on this Mac"
          className="shrink-0 rounded bg-neutral-500/15 px-1.5 py-0.5 text-xs"
        >
          Detected
        </span>
      )}
      <CardMenu label={account.label} items={menuItems(account, actions)} disabled={removing} />
    </div>
  );
}

export function LoadError({ error }: { readonly error: CircusError }): ReactElement {
  return (
    <div role="alert" className="text-sm text-red-700 dark:text-red-400">
      <p>Couldn’t load usage for this account.</p>
      <Details text={errorDetail(error)} />
    </div>
  );
}

export function CardFooter({
  fetchedAt,
  stale,
  loading,
  refreshing,
  nowMs,
  autoRefresh,
}: {
  readonly fetchedAt: string | number | null;
  readonly stale: boolean;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly nowMs: number;
  readonly autoRefresh: AutoRefresh;
}): ReactElement | null {
  if (fetchedAt === null && !loading) return null;
  return (
    <p className="mt-auto flex flex-wrap items-center gap-x-2 text-xs opacity-60">
      {fetchedAt !== null && (
        <span>
          As of {momentText(fetchedAt, nowMs)} · {autoRefreshNote(autoRefresh)}
        </span>
      )}
      {stale && (
        <span className="rounded bg-amber-500/15 px-1 text-amber-800 dark:text-amber-300">
          Out of date
        </span>
      )}
      {refreshing && <span role="status">Refreshing…</span>}
    </p>
  );
}

export function NeutralCard({
  account,
  entry,
  loading,
  actions,
  removing,
}: Omit<AccountCardProps, 'providers' | 'nowMs' | 'autoRefresh'>): ReactElement {
  const result = entry?.report?.results[0] ?? null;
  const diagnostic = entry?.report?.diagnostic ?? result?.diagnostic ?? null;
  const status = entry?.report?.diagnostic?.code ?? result?.status ?? null;
  return (
    <article aria-label={account.label} className={CARD_CLASS}>
      <CardHeader
        account={account}
        subtitle={account.provider}
        actions={actions}
        removing={removing}
      />
      <p className="text-sm">
        {status === null ? (loading ? 'Loading…' : 'No status yet') : `Status: ${status}`}
      </p>
      {diagnostic !== null && <Details text={`${diagnostic.message} (${diagnostic.code})`} />}
      {entry?.error != null && <Details text={errorDetail(entry.error)} />}
    </article>
  );
}

export function AccountCard(props: AccountCardProps): ReactElement {
  const { account, entry, loading, providers, nowMs, autoRefresh, actions, removing } = props;
  if (!isKnownAccount(account)) return <NeutralCard {...props} />;
  const result = entry?.report?.results[0] ?? null;
  const data = subscriptionData(result?.data ?? null);
  const problem = cardProblem(account, entry, result, nowMs);
  const plan = planText(data?.plan ?? null);
  const name = displayName(account.provider, providers);
  const claude = account.credential === 'claude_profile';
  const elapsed = (data?.windows ?? []).some(
    (window) => windowReset(window, nowMs).state === 'elapsed',
  );
  const stale = result !== null && (claude ? result.stale : refreshFailed(result));
  const fetchedAt = result?.fetched_at ?? null;

  return (
    <article aria-label={account.label} aria-busy={loading} className={CARD_CLASS}>
      <CardHeader
        account={account}
        subtitle={plan === null ? name : `${name} · ${plan}`}
        actions={actions}
        removing={removing}
      />
      {removing && <p className="text-sm opacity-60">Removing…</p>}
      {entry === null && loading && problem === null && (
        <p className="text-sm opacity-60">Loading…</p>
      )}
      {problem !== null && <ProblemBlock problem={problem} account={account} actions={actions} />}
      {entry?.error != null && <LoadError error={entry.error} />}
      {data !== null && data.windows.length > 0 && (
        <div className="flex flex-col gap-2">
          {data.windows.map((window) => (
            <WindowBar key={window.key} window={window} nowMs={nowMs} />
          ))}
        </div>
      )}
      {data !== null && data.windows.length === 0 && problem === null && (
        <p className="text-sm opacity-60">No limits reported for this account.</p>
      )}
      {claude && data !== null && (stale || elapsed) && (
        <p className="text-xs opacity-70">{CLAUDE_REFRESH}</p>
      )}
      <CardFooter
        fetchedAt={fetchedAt}
        stale={stale}
        loading={loading}
        refreshing={loading && entry !== null}
        nowMs={nowMs}
        autoRefresh={autoRefresh}
      />
    </article>
  );
}
