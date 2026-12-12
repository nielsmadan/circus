import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactElement,
} from 'react';
import type { CircusError, SessionRow, TailItem } from '../api/types';
import { FOCUS_RING, MUTED_TEXT, SECONDARY_OUTLINE } from '../ui/colors';
import { chunkTail } from './tails';
import { parseTurns, type Segment, type Turn, type TurnRole } from './turns';

export interface ConversationProps {
  readonly row: SessionRow;
  readonly item: TailItem | undefined;
  readonly error: CircusError | null;
  readonly onRetry: () => void;
}

const SKELETON_WIDTHS = ['92%', '78%', '85%', '64%', '88%', '52%'] as const;

const CHUNK_STYLE = {
  contentVisibility: 'auto',
  containIntrinsicSize: 'auto 600px',
} as const;

function Skeleton(): ReactElement {
  return (
    <div aria-busy="true" className="flex flex-col gap-2 py-2">
      <span className="sr-only">Loading conversation…</span>
      {SKELETON_WIDTHS.map((width, at) => (
        <div
          key={at}
          aria-hidden="true"
          className="h-3 rounded bg-neutral-300/60 dark:bg-neutral-700/60"
          style={{ width }}
        />
      ))}
    </div>
  );
}

function Problem({
  text,
  detail,
}: {
  readonly text: string;
  readonly detail: string;
}): ReactElement {
  return (
    <div
      role="group"
      aria-label={text}
      tabIndex={0}
      className="min-h-0 max-h-32 overflow-y-auto overscroll-contain text-sm"
    >
      <p>{text}</p>
      <details className="text-xs opacity-70">
        <summary className="cursor-default">Details</summary>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{detail}</p>
      </details>
    </div>
  );
}

const ROLE_LABEL: Readonly<Record<TurnRole, string>> = { user: 'User', assistant: 'Assistant' };

const TURN_CLASS: Readonly<Record<TurnRole | 'none', string>> = {
  user: 'border-[#9bbca7] dark:border-[#4f6a5c]',
  assistant: 'border-transparent',
  none: 'border-transparent',
};

const PROSE_CLASS =
  'max-w-[75ch] font-sans text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]';
const CODE_CLASS =
  'overflow-x-auto rounded bg-neutral-500/10 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre';
const TOOLS_CLASS = `font-sans text-xs italic ${MUTED_TEXT}`;

function SegmentView({
  segment,
  last,
}: {
  readonly segment: Segment;
  readonly last: boolean;
}): ReactElement {
  if (segment.kind === 'tools') return <p className={TOOLS_CLASS}>Tools: {segment.text}</p>;
  const className = segment.kind === 'code' ? CODE_CLASS : PROSE_CLASS;
  const chunks = chunkTail(segment.text);
  // a short segment would be held at the 600px estimate while off-screen
  const deferred = (at: number) => chunks.length > 1 && !(last && at === chunks.length - 1);
  return (
    <>
      {chunks.map((chunk, at) => (
        <pre key={at} className={className} style={deferred(at) ? CHUNK_STYLE : undefined}>
          {chunk}
        </pre>
      ))}
    </>
  );
}

function TurnView({ turn, last }: { readonly turn: Turn; readonly last: boolean }): ReactElement {
  const heading = useId();
  return (
    <article
      aria-labelledby={turn.role === null ? undefined : heading}
      className={`flex flex-col gap-2 border-l-2 pl-3 ${TURN_CLASS[turn.role ?? 'none']}`}
    >
      {turn.role !== null && (
        <h3
          id={heading}
          className={`text-[11px] font-semibold tracking-wide uppercase ${MUTED_TEXT}`}
        >
          {ROLE_LABEL[turn.role]}
        </h3>
      )}
      {turn.segments.map((segment, at) => (
        <SegmentView key={at} segment={segment} last={last && at === turn.segments.length - 1} />
      ))}
    </article>
  );
}

function Transcript({ item }: { readonly item: TailItem }): ReactElement {
  const turns = useMemo(() => parseTurns(item.text, item.truncated), [item]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    // The reversed scroll container has its origin at the latest message.
    if (element !== null) element.scrollTop = 0;
  }, [item]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {item.truncated && (
        <p className="text-xs opacity-70">
          Showing the last {item.max_chars.toLocaleString('en-US')} characters — older messages
          aren’t shown here
        </p>
      )}
      <div
        ref={scrollRef}
        data-testid="conversation-scroll"
        role="group"
        aria-label="Transcript"
        tabIndex={0}
        className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain rounded-sm pr-3 pb-2 [overflow-anchor:none]"
      >
        <div className="mb-auto flex shrink-0 flex-col gap-5">
          {turns.map((turn, at) => (
            <TurnView key={at} turn={turn} last={at === turns.length - 1} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Failure({
  text,
  error,
  onRetry,
}: {
  readonly text: string;
  readonly error: CircusError;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <div role="status" className="flex flex-col gap-2">
      <Problem text={text} detail={error.message} />
      <button
        type="button"
        onClick={onRetry}
        className={`w-fit rounded px-2.5 py-1 text-xs ${SECONDARY_OUTLINE} ${FOCUS_RING}`}
      >
        Retry
      </button>
    </div>
  );
}

function ConversationBody({ row, item, error, onRetry }: ConversationProps): ReactElement {
  if (item === undefined) {
    if (error !== null) {
      return <Failure text="Couldn’t load the conversation" error={error} onRetry={onRetry} />;
    }
    return <Skeleton />;
  }
  const stale = item.mtime !== row.mtime || item.file_fingerprint !== row.file_fingerprint;
  return (
    <>
      {error !== null && (
        <Failure text="Couldn’t refresh the conversation" error={error} onRetry={onRetry} />
      )}
      {stale && (
        <p className="text-xs opacity-70">
          May be out of date — the session changed since this was read
        </p>
      )}
      {item.unavailable === null ? (
        <Transcript item={item} />
      ) : (
        <Problem text="Conversation unavailable" detail={item.unavailable} />
      )}
    </>
  );
}

export const Conversation = memo(
  function Conversation(props: ConversationProps): ReactElement {
    const sectionRef = useRef<HTMLElement | null>(null);
    const { onRetry } = props;
    // Retry unmounts its own button, so focus moves to a target that stays
    const retry = useCallback(() => {
      sectionRef.current?.focus();
      onRetry();
    }, [onRetry]);
    return (
      <section
        ref={sectionRef}
        aria-label="Conversation"
        tabIndex={-1}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 border-t border-[#d6dfd8] pt-3 outline-none dark:border-[#2e3936]"
      >
        <p className={`text-xs font-semibold ${MUTED_TEXT}`}>Conversation</p>
        <ConversationBody {...props} onRetry={retry} />
      </section>
    );
  },
  (before, after) =>
    before.item === after.item &&
    before.error === after.error &&
    before.onRetry === after.onRetry &&
    before.row.session_id === after.row.session_id &&
    before.row.mtime === after.row.mtime &&
    before.row.file_fingerprint === after.row.file_fingerprint,
);
