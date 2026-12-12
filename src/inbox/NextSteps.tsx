import { memo, useId, type ReactElement } from 'react';
import type { Home, ListResponse, NextStep, SessionRow } from '../api/types';
import { spanText } from './age';
import type { ProjectCount, Split } from './derive';
import { MUTED_TEXT } from '../ui/colors';
import { plural, unknownValue } from './messages';

interface TerminalHint {
  readonly lead: string;
  readonly command: string;
  readonly effect: string;
}

interface StepView {
  readonly text: string;
  readonly buttonLabel: string | null;
  readonly hint: TerminalHint | null;
}

const ROUNDUP_HINT: TerminalHint = {
  lead: 'Clean up from a terminal:',
  command: 'rl roundup --preview',
  effect: 'shows the plan first',
};

export interface StepContext {
  readonly home: Home;
  readonly queueCounts: Readonly<Record<Split, number>>;
  readonly roundup: ListResponse['roundup'];
  readonly recentDays: number;
  readonly now: string;
  readonly rowFor: (id: string) => SessionRow | null;
  readonly projectFor: (key: string) => ProjectCount | null;
}

function stepView(step: NextStep, context: StepContext): StepView | null {
  const { queueCounts } = context;
  switch (step.kind) {
    case 'roundup':
      return {
        text:
          context.roundup.age_human === null
            ? 'Sessions have never been cleaned up'
            : `Sessions were last cleaned up ${context.roundup.age_human}`,
        buttonLabel: null,
        hint: ROUNDUP_HINT,
      };
    case 'woke':
      return queueCounts.woke === 0
        ? null
        : {
            text: `${plural(queueCounts.woke, 'snoozed session')} woke up`,
            buttonLabel: 'Review',
            hint: null,
          };
    case 'recent':
      return queueCounts.recent === 0
        ? null
        : {
            text: `${plural(queueCounts.recent, 'session')} from the last ${context.recentDays} days`,
            buttonLabel: 'Triage',
            hint: null,
          };
    case 'publish':
      return {
        text: `${plural(step.count, 'harvest')} to publish`,
        buttonLabel: 'Open Harvests',
        hint: null,
      };
    case 'project': {
      const project = context.projectFor(step.project_key);
      if (project === null) return null;
      const oldest = spanText(project.oldestMtime, context.now);
      return {
        text: `${project.label} · ${project.pending} waiting · Oldest ${oldest}`,
        buttonLabel: 'Triage',
        hint: null,
      };
    }
    case 'resume': {
      const row = context.rowFor(step.id);
      return row === null
        ? { text: 'Suggested session is unavailable', buttonLabel: null, hint: null }
        : {
            text: `Pick up “${row.label}” (${row.agent}, ${row.age_human})`,
            buttonLabel: 'Resume',
            hint: null,
          };
    }
    default:
      return unknownValue(step);
  }
}

export interface NextStepsProps {
  readonly context: StepContext;
  readonly onStep: (step: NextStep) => void;
}

export const NextSteps = memo(function NextSteps({
  context,
  onStep,
}: NextStepsProps): ReactElement {
  const headingId = useId();
  const { home, queueCounts } = context;
  const caughtUp = queueCounts.all === 0 && home.pending_harvests === 0;
  const shown = home.next_steps.flatMap((step) => {
    const view = stepView(step, context);
    return view === null ? [] : [{ step, view }];
  });
  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <h2 id={headingId} className="text-sm font-semibold">
        Next steps
      </h2>
      {shown.length === 0 ? (
        <p className={`text-sm ${MUTED_TEXT}`}>
          {caughtUp ? 'All caught up' : 'No next steps available'}
        </p>
      ) : (
        <ol className="divide-y divide-[#d6dfd8] border-y border-[#d6dfd8] text-sm dark:divide-[#2e3936] dark:border-[#2e3936]">
          {shown.map(({ step, view }, position) => {
            const descriptionId = `${headingId}-${position}`;
            return (
              <li
                key={`${step.kind}:${step.project_key ?? step.id ?? ''}`}
                className="flex min-h-14 items-center justify-between gap-4 py-2"
              >
                <span id={descriptionId} className="min-w-0 wrap-anywhere">
                  {view.text}
                  {view.hint !== null && (
                    <span className={`block text-xs ${MUTED_TEXT}`}>
                      {view.hint.lead} <code className="font-mono">{view.hint.command}</code>{' '}
                      {view.hint.effect}
                    </span>
                  )}
                </span>
                {view.buttonLabel !== null && (
                  <button
                    type="button"
                    aria-describedby={descriptionId}
                    onClick={() => onStep(step)}
                    onKeyDown={(event) => {
                      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                      }
                    }}
                    className="shrink-0 rounded border border-[#c6d1c9] px-3 py-1.5 font-medium text-[#355647] hover:bg-[#dce9df] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#63846f] dark:border-[#455650] dark:text-[#bbd3c4] dark:hover:bg-[#293e35] dark:focus-visible:outline-[#9bbca7]"
                  >
                    {view.buttonLabel}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
});
