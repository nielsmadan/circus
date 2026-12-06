import { useId, type KeyboardEvent, type ReactElement } from 'react';
import { AUTO_REFRESH_CHOICES, AUTO_REFRESH_LABELS, type AutoRefresh } from './autoRefresh';

export const ACTION_CLASS =
  'shrink-0 rounded border border-neutral-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-neutral-700';

const ARROW_STEP: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

export function arrowStep(key: string): number | undefined {
  return ARROW_STEP[key];
}

export function Choices<T extends string | number>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}): ReactElement {
  const labelId = useId();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = arrowStep(event.key);
    if (step === undefined) return;
    event.preventDefault();
    const next = options[(options.indexOf(value) + step + options.length) % options.length];
    if (next === undefined) return;
    onChange(next);
    const buttons = event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
    buttons[options.indexOf(next)]?.focus();
  }

  return (
    <div className="flex items-center gap-1.5">
      <span id={labelId} className="text-xs opacity-60">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="inline-flex overflow-hidden rounded border border-neutral-300 dark:border-neutral-700"
      >
        {options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === value}
            tabIndex={option === value ? 0 : -1}
            onClick={() => onChange(option)}
            className="border-l border-neutral-300 px-2 py-0.5 text-xs first:border-l-0 aria-checked:bg-neutral-800 aria-checked:text-white dark:border-neutral-700 dark:aria-checked:bg-neutral-200 dark:aria-checked:text-neutral-900"
          >
            {labels[option]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AutoRefreshChoices({
  value,
  onChange,
}: {
  readonly value: AutoRefresh;
  readonly onChange: (every: AutoRefresh) => void;
}): ReactElement {
  return (
    <Choices
      label="Auto-refresh"
      options={AUTO_REFRESH_CHOICES}
      labels={AUTO_REFRESH_LABELS}
      value={value}
      onChange={onChange}
    />
  );
}

export function Details({ text }: { readonly text: string }): ReactElement {
  return (
    <details className="mt-0.5 text-xs opacity-70">
      <summary className="cursor-default">Details</summary>
      <p className="break-words whitespace-pre-wrap">{text}</p>
    </details>
  );
}

export function ErrorBanner({
  text,
  detail,
  onRetry,
  retryDisabled = false,
}: {
  readonly text: string;
  readonly detail: string;
  readonly onRetry: () => void;
  readonly retryDisabled?: boolean;
}): ReactElement {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm dark:border-red-800 dark:bg-red-950"
    >
      <div className="flex-1">
        <p>{text}</p>
        <Details text={detail} />
      </div>
      <button
        type="button"
        disabled={retryDisabled}
        onClick={onRetry}
        className={`${ACTION_CLASS} border-red-400 dark:border-red-700`}
      >
        Retry
      </button>
    </div>
  );
}
