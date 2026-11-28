import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { CircusError, UsageLocal, UsageLocalRow } from '../api/types';
import { errorDetail } from '../lib/text';
import { compactTokens, dayLabel, formatCost, fullTokens, monthLabel } from './format';
import {
  type BarUnit,
  type DayBar,
  dayBars,
  emptyText,
  GROUP_LABELS,
  GROUPS,
  PERIOD_LABELS,
  PERIODS,
  rankRows,
  type LocalGroup,
} from './localUsage';
import type { LocalResult } from './localLoader';
import { ACTION_CLASS, Choices, ErrorBanner } from './controls';
import type { LocalUsage } from './useLocalUsage';

const STILL_INDEXING_MS = 4000;
const PARTIAL_TITLE = 'Some of this usage has no known price';
const UNIT_LABELS: Readonly<Record<BarUnit, string>> = {
  day: '',
  week: 'Week of ',
  month: '',
};
const CHART_LABELS: Readonly<Record<BarUnit, string>> = {
  day: 'Tokens per day',
  week: 'Tokens per week',
  month: 'Tokens per month',
};

function LoadingNote(): ReactElement {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), STILL_INDEXING_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="p-6 text-center text-sm opacity-60">
      {late ? 'Still indexing sessions… The first count can take a while.' : 'Loading usage…'}
    </p>
  );
}

function errorText(error: CircusError): string {
  if (error.kind === 'rl_too_old') return 'Usage needs an update to Circus’s companion tools.';
  if (error.kind === 'timeout') return 'Counting usage took too long';
  return 'Couldn’t load usage';
}

function Cost({
  cost,
  partial,
}: {
  readonly cost: number | null | undefined;
  readonly partial: boolean;
}): ReactElement {
  if (cost === null || cost === undefined) {
    return <span title="No known price">—</span>;
  }
  return (
    <span>
      {formatCost(cost)}
      {partial && (
        <span title={PARTIAL_TITLE} className="ml-1 text-xs text-amber-700 dark:text-amber-400">
          partial
        </span>
      )}
    </span>
  );
}

const barText = (bar: DayBar): string =>
  `${UNIT_LABELS[bar.unit]}${bar.unit === 'month' ? monthLabel(bar.day) : dayLabel(bar.day)}: ${fullTokens(bar.tokens)} tokens`;

function DayBars({ data }: { readonly data: LocalResult }): ReactElement {
  const { usage, today } = data;
  const bars = useMemo(
    () => dayBars(usage.per_day, usage.since, today),
    [usage.per_day, usage.since, today],
  );
  const peak = Math.max(1, ...bars.map((bar) => bar.tokens));
  const first = bars[0];
  return (
    <figure className="flex flex-col gap-1">
      <div
        role="list"
        aria-label={CHART_LABELS[first?.unit ?? 'day']}
        className="flex h-24 items-end gap-px"
      >
        {bars.map((bar) => (
          <div
            key={bar.day}
            role="listitem"
            aria-label={barText(bar)}
            title={barText(bar)}
            className="flex h-full min-w-0 flex-1 items-end"
          >
            <div
              className="w-full rounded-t-sm bg-blue-500/70 dark:bg-blue-400/70"
              style={{ height: `${(bar.tokens / peak) * 100}%` }}
            />
          </div>
        ))}
      </div>
      {first !== undefined && (
        <figcaption className="flex justify-between text-xs opacity-60">
          <span>{dayLabel(first.day)}</span>
          <span>Days in UTC</span>
          <span>{dayLabel(today)}</span>
        </figcaption>
      )}
    </figure>
  );
}

function RankedTable({
  rows,
  by,
}: {
  readonly rows: readonly UsageLocalRow[];
  readonly by: LocalGroup;
}): ReactElement {
  const ranked = useMemo(() => rankRows(rows), [rows]);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-neutral-200 text-left text-xs opacity-70 dark:border-neutral-800">
          <th scope="col" className="w-full py-1 pr-2 font-medium">
            {GROUP_LABELS[by]}
          </th>
          <th scope="col" className="py-1 pr-2 text-right font-medium whitespace-nowrap">
            Tokens
          </th>
          <th scope="col" className="py-1 text-right font-medium whitespace-nowrap">
            Est. cost
          </th>
        </tr>
      </thead>
      <tbody>
        {ranked.map((row) => (
          <tr key={row.key} className="border-b border-neutral-100 dark:border-neutral-900">
            <th scope="row" className="max-w-0 truncate py-1 pr-2 text-left font-normal">
              <span title={row.key}>{row.key}</span>
            </th>
            <td
              className="py-1 pr-2 text-right whitespace-nowrap tabular-nums"
              title={fullTokens(row.tokens)}
            >
              {compactTokens(row.tokens)}
            </td>
            <td className="py-1 text-right whitespace-nowrap tabular-nums">
              <Cost cost={row.cost} partial={row.cost_partial === true} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Summary({ data }: { readonly data: UsageLocal }): ReactElement {
  return (
    <p className="text-sm">
      <span className="text-lg font-medium tabular-nums" title={fullTokens(data.total_tokens)}>
        {compactTokens(data.total_tokens)}
      </span>{' '}
      tokens
      {data.total_cost !== null && (
        <>
          {' · est. '}
          <Cost cost={data.total_cost} partial={data.cost_partial} />
        </>
      )}
    </p>
  );
}

export function LocalSection({ local }: { readonly local: LocalUsage }): ReactElement {
  const { choice, entry, loading } = local;
  const data = entry?.data ?? null;
  const error = entry?.error ?? null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Choices
          label="Period"
          options={PERIODS}
          labels={PERIOD_LABELS}
          value={choice.period}
          onChange={local.setPeriod}
        />
        <Choices
          label="Group by"
          options={GROUPS}
          labels={GROUP_LABELS}
          value={choice.by}
          onChange={local.setGroup}
        />
        <div className="flex-1" />
        <button type="button" disabled={loading} onClick={local.refresh} className={ACTION_CLASS}>
          {loading && data !== null ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {error !== null && (
        <ErrorBanner text={errorText(error)} detail={errorDetail(error)} onRetry={local.refresh} />
      )}
      {data === null ? (
        loading && <LoadingNote key={`${choice.period}:${choice.by}`} />
      ) : data.usage.rows.length === 0 ? (
        <p className="p-6 text-center text-sm opacity-60">{emptyText(choice.period)}</p>
      ) : (
        <>
          <Summary data={data.usage} />
          <DayBars data={data} />
          <RankedTable rows={data.usage.rows} by={choice.by} />
        </>
      )}
    </div>
  );
}
