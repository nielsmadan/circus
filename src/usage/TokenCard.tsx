import type { ReactElement } from 'react';
import type {
  Account,
  ActivityData,
  ActivityRow,
  CreditsData,
  KeySpendData,
  ProviderResult,
  RemoteReport,
  ResultData,
} from '../api/types';
import {
  CARD_CLASS,
  CardFooter,
  CardHeader,
  LoadError,
  NeutralCard,
  type AccountCardProps,
} from './AccountCard';
import {
  displayName,
  isKnownAccount,
  newestFetch,
  refreshFailed,
  reportProblem,
  shownDiagnostic,
  tokenPartProblem,
  type Problem,
  type TokenPart,
  type KeyMode,
} from './diagnostics';
import { dayLabel, formatCost, fullTokens } from './format';
import { isoDay } from '../lib/isoDay';
import { DAY_MS } from '../localDay';
import { ACTION_CLASS, Details } from './controls';

const PARTS: readonly TokenPart[] = ['key', 'credits', 'activity'];
const PART_TITLE: Readonly<Record<TokenPart, string>> = {
  key: 'Key spend',
  credits: 'Credits',
  activity: 'Activity',
};
const DAY_ISO = /^\d{4}-\d{2}-\d{2}$/;

const keyData = (data: ResultData | null): KeySpendData | null =>
  data !== null && 'usage_daily_usd' in data ? data : null;
const creditsData = (data: ResultData | null): CreditsData | null =>
  data !== null && 'balance_usd' in data ? data : null;
const activityData = (data: ResultData | null): ActivityData | null =>
  data !== null && 'rows' in data && Array.isArray(data.rows) ? data : null;

function Figures({
  label,
  figures,
}: {
  readonly label: string;
  readonly figures: readonly (readonly [string, string])[];
}): ReactElement {
  return (
    <dl aria-label={label} className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
      {figures.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="opacity-70">{name}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const limitText = (data: KeySpendData): string =>
  data.limit_usd === null
    ? 'No limit'
    : `${formatCost(data.limit_usd)}${data.limit_reset === null ? '' : ` ${data.limit_reset}`}`;

const REMAINING_LABELS: Readonly<Record<string, string>> = {
  daily: 'Remaining today',
  weekly: 'Remaining this week',
  monthly: 'Remaining this month',
};

const remainingLabel = (data: KeySpendData): string =>
  data.limit_reset === null ? 'Remaining' : (REMAINING_LABELS[data.limit_reset] ?? 'Remaining');

const monthStart = (atMs: number): string => `${isoDay(Math.floor(atMs / DAY_MS)).slice(0, 7)}-01`;

function KeySpend({
  data,
  atMs,
}: {
  readonly data: KeySpendData;
  readonly atMs: number;
}): ReactElement {
  return (
    <Figures
      label="Key spend"
      figures={[
        ['Today (UTC)', formatCost(data.usage_daily_usd)],
        ['Since Monday', formatCost(data.usage_weekly_usd)],
        [`Since ${dayLabel(monthStart(atMs))}`, formatCost(data.usage_monthly_usd)],
        ['Limit', limitText(data)],
        ...(data.limit_remaining_usd === null
          ? []
          : [[remainingLabel(data), formatCost(data.limit_remaining_usd)] as const]),
      ]}
    />
  );
}

function Credits({ data }: { readonly data: CreditsData }): ReactElement {
  return (
    <Figures
      label="Credits"
      figures={[
        ['Purchased', formatCost(data.total_credits_usd)],
        ['Used', formatCost(data.total_usage_usd)],
        ['Balance', formatCost(data.balance_usd)],
      ]}
    />
  );
}

const newestFirst = (rows: readonly ActivityRow[]): ActivityRow[] =>
  [...rows].sort((a, b) => b.date.localeCompare(a.date) || a.model.localeCompare(b.model));

const dayOf = (day: string): string => (DAY_ISO.test(day) ? dayLabel(day) : day);
const periodText = (data: ActivityData): string =>
  data.since === data.until ? dayOf(data.since) : `${dayOf(data.since)} to ${dayOf(data.until)}`;

function Activity({ data }: { readonly data: ActivityData }): ReactElement {
  if (data.rows.length === 0)
    return <p className="text-sm opacity-60">No activity from {periodText(data)}.</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs opacity-60">{periodText(data)}</p>
      <div className="max-h-64 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-white dark:bg-neutral-950">
            <tr className="opacity-70">
              <th scope="col" className="py-0.5 pr-2 font-normal">
                Date
              </th>
              <th scope="col" className="py-0.5 pr-2 font-normal">
                Model
              </th>
              <th scope="col" className="py-0.5 pr-2 text-right font-normal">
                Requests
              </th>
              <th scope="col" className="py-0.5 pr-2 text-right font-normal">
                Tokens
              </th>
              <th scope="col" className="py-0.5 text-right font-normal">
                USD
              </th>
            </tr>
          </thead>
          <tbody>
            {newestFirst(data.rows).map((row) => (
              <tr key={`${row.date}|${row.model}|${row.endpoint_id}`}>
                <td className="py-0.5 pr-2 whitespace-nowrap">
                  {DAY_ISO.test(row.date) ? dayLabel(row.date) : row.date}
                </td>
                <td className="max-w-48 truncate py-0.5 pr-2" title={row.model}>
                  {row.model.slice(row.model.indexOf('/') + 1)}
                </td>
                <td className="py-0.5 pr-2 text-right tabular-nums">{fullTokens(row.requests)}</td>
                <td className="py-0.5 pr-2 text-right tabular-nums">
                  {fullTokens(row.prompt_tokens + row.completion_tokens)}
                </td>
                <td className="py-0.5 text-right tabular-nums">{formatCost(row.usage_usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PartBody({
  part,
  result,
  nowMs,
}: {
  readonly part: TokenPart;
  readonly result: ProviderResult;
  readonly nowMs: number;
}): ReactElement | null {
  const key = part === 'key' ? keyData(result.data) : null;
  const credits = part === 'credits' ? creditsData(result.data) : null;
  const activity = part === 'activity' ? activityData(result.data) : null;
  if (key !== null) {
    const fetched = result.fetched_at === null ? Number.NaN : Date.parse(result.fetched_at);
    return <KeySpend data={key} atMs={Number.isNaN(fetched) ? nowMs : fetched} />;
  }
  if (credits !== null) return <Credits data={credits} />;
  if (activity !== null) return <Activity data={activity} />;
  return null;
}

function PartSection({
  part,
  result,
  problem,
  nowMs,
}: {
  readonly part: TokenPart;
  readonly result: ProviderResult;
  readonly problem: Problem | null;
  readonly nowMs: number;
}): ReactElement {
  return (
    <section aria-label={PART_TITLE[part]} className="flex flex-col gap-1">
      <h4 className="text-xs font-medium opacity-70">{PART_TITLE[part]}</h4>
      {problem !== null && <ProblemText problem={problem} />}
      <PartBody part={part} result={result} nowMs={nowMs} />
    </section>
  );
}

function CardButtons({
  problems,
  onRefresh,
  onReplaceKey,
  keyLabel,
}: {
  readonly problems: readonly Problem[];
  readonly keyLabel: string;
  readonly onRefresh: () => void;
  readonly onReplaceKey: () => void;
}): ReactElement | null {
  const wantsKey = problems.some((problem) => problem.action === 'replace_key');
  const wantsRefresh = problems.some((problem) => problem.action === 'refresh');
  if (!wantsKey && !wantsRefresh) return null;
  return (
    <div className="flex gap-2">
      {wantsKey && (
        <button type="button" onClick={onReplaceKey} className={ACTION_CLASS}>
          {keyLabel}
        </button>
      )}
      {wantsRefresh && (
        <button type="button" onClick={onRefresh} className={ACTION_CLASS}>
          Refresh
        </button>
      )}
    </div>
  );
}

interface PartView {
  readonly part: TokenPart;
  readonly result: ProviderResult;
  readonly problem: Problem | null;
}

export interface TokenCardModel {
  readonly topProblem: Problem | null;
  readonly emptyProblem: Problem | null;
  readonly sharedProblem: Problem | null;
  readonly parts: readonly PartView[];
  readonly problems: readonly Problem[];
  readonly keyMode: KeyMode;
  readonly fetchedAt: number | null;
  readonly stale: boolean;
}

const EMPTY: Problem = { text: 'Nothing to show yet.', action: 'refresh', detail: null };

const isMissing = (view: PartView): boolean => shownDiagnostic(view.result)?.code === 'missing_key';

const keyModeOf = (parts: readonly PartView[]): KeyMode =>
  parts.length > 0 && parts.every(isMissing) ? 'add_first' : 'replace';

const coveredParts = (parts: readonly PartView[]): readonly PartView[] =>
  parts.some((view) => !isMissing(view)) ? parts.filter((view) => !isMissing(view)) : parts;

export function tokenCardModel(
  account: Account,
  report: RemoteReport | null,
  nowMs: number,
): TokenCardModel {
  const results = report?.results ?? [];
  const top = report?.diagnostic ?? null;
  const topProblem = top === null ? null : reportProblem(top);
  const allParts: PartView[] =
    top === null && report !== null
      ? PARTS.flatMap((part) => {
          const result = results.find((candidate) => candidate.scope === part);
          if (result === undefined) return [];
          const diagnostic = shownDiagnostic(result);
          const problem =
            diagnostic === null ? null : tokenPartProblem(part, diagnostic, account, nowMs);
          return [{ part, result, problem }];
        })
      : [];
  const parts = coveredParts(allParts);
  const first = parts[0]?.problem ?? null;
  const sharedProblem =
    parts.length > 1 &&
    parts.every((view) => view.problem !== null && view.problem.text === first?.text) &&
    parts.every((view) => view.result.data === null)
      ? first
      : null;
  const emptyProblem = top === null && report !== null && parts.length === 0 ? EMPTY : null;
  return {
    topProblem,
    emptyProblem,
    sharedProblem,
    parts,
    problems: [
      ...(topProblem === null ? [] : [topProblem]),
      ...(emptyProblem === null ? [] : [emptyProblem]),
      ...parts.flatMap((view) => view.problem ?? []),
    ],
    keyMode: keyModeOf(parts),
    fetchedAt: newestFetch(report),
    stale: results.some(refreshFailed),
  };
}

function ProblemText({ problem }: { readonly problem: Problem }): ReactElement {
  return (
    <div className="text-sm">
      <p>{problem.text}</p>
      {problem.detail !== null && <Details text={problem.detail} />}
    </div>
  );
}

export function TokenCard(props: AccountCardProps): ReactElement {
  const { account, entry, loading, providers, nowMs, autoRefresh, actions, removing } = props;
  if (!isKnownAccount(account)) return <NeutralCard {...props} />;
  const model = tokenCardModel(account, entry?.report ?? null, nowMs);

  return (
    <article aria-label={account.label} aria-busy={loading} className={`${CARD_CLASS} gap-3`}>
      <CardHeader
        account={account}
        subtitle={displayName(account.provider, providers)}
        actions={actions}
        removing={removing}
      />
      {removing && <p className="text-sm opacity-60">Removing…</p>}
      {entry === null && loading && <p className="text-sm opacity-60">Loading…</p>}
      {model.topProblem !== null && <ProblemText problem={model.topProblem} />}
      {model.emptyProblem !== null && <p className="text-sm">{model.emptyProblem.text}</p>}
      {model.sharedProblem !== null && <ProblemText problem={model.sharedProblem} />}
      {model.sharedProblem === null &&
        model.parts.map((view) => (
          <PartSection
            key={view.part}
            part={view.part}
            result={view.result}
            problem={view.problem}
            nowMs={nowMs}
          />
        ))}
      {entry?.error != null && <LoadError error={entry.error} />}
      <CardButtons
        problems={model.problems}
        keyLabel={model.keyMode === 'replace' ? 'Replace key' : 'Add key'}
        onRefresh={() => actions.onRefresh(account)}
        onReplaceKey={() => actions.onReplaceKey(account, model.keyMode)}
      />
      <CardFooter
        fetchedAt={model.fetchedAt}
        stale={model.stale}
        loading={loading}
        refreshing={loading && entry !== null}
        nowMs={nowMs}
        autoRefresh={autoRefresh}
      />
    </article>
  );
}
