import { memo, type ReactElement } from 'react';
import type { Home, NextStep, SessionRow } from '../api/types';
import { WakingSoon } from './HomeLists';
import { NextSteps, type StepContext } from './NextSteps';

export type OverviewData =
  | { readonly kind: 'loading' | 'error' | 'unavailable' }
  | {
      readonly kind: 'ready';
      readonly context: StepContext;
      readonly keptCount: number;
      readonly wakingSoon: readonly SessionRow[];
    };

interface OverviewProps {
  readonly data: OverviewData;
  readonly visible: boolean;
  readonly onStep: (step: NextStep) => void;
}

const MUTED = 'text-sm text-[#56685f] dark:text-[#aebfb5]';

function countsText(counts: Home['counts'], waiting: number, kept: number): string {
  const secondary = [
    { label: 'live', count: counts.live },
    { label: 'unclassified', count: counts.unclassified },
    { label: 'blocked', count: counts.blocked },
    { label: 'stale', count: counts.stale },
    { label: 'kept', count: kept },
  ];
  return [
    `${waiting} waiting`,
    ...secondary.flatMap(({ label, count }) => (count > 0 ? [`${count} ${label}`] : [])),
  ].join(' · ');
}

export const Overview = memo(function Overview({
  data,
  visible,
  onStep,
}: OverviewProps): ReactElement {
  return (
    <section
      aria-labelledby="overview-heading"
      id="workspace-Overview"
      hidden={!visible}
      data-workspace-region="overview"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#63846f] dark:focus-visible:outline-[#9bbca7]"
    >
      <div className="mx-auto w-full max-w-4xl space-y-7 px-6 py-6 sm:px-8">
        <header className="space-y-2">
          <h1 id="overview-heading" className="text-xl font-semibold">
            Overview
          </h1>
          {data.kind === 'ready' && (
            <p className={`${MUTED} tabular-nums`}>
              {countsText(data.context.home.counts, data.context.queueCounts.all, data.keptCount)}
            </p>
          )}
        </header>
        {data.kind === 'loading' && (
          <p role="status" className={MUTED}>
            Loading sessions…
          </p>
        )}
        {data.kind === 'unavailable' && (
          <p className={MUTED}>Overview data is unavailable for this session list.</p>
        )}
        {data.kind === 'ready' && (
          <>
            <NextSteps context={data.context} onStep={onStep} />
            <WakingSoon rows={data.wakingSoon} now={data.context.now} />
          </>
        )}
      </div>
    </section>
  );
});
