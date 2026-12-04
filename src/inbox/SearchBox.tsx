import { memo, type KeyboardEvent, type ReactElement, type RefObject } from 'react';
import { inboxListContext } from '../shortcuts/contexts';
import { useShortcuts } from '@shortcutkit/react';

export interface SearchBoxProps {
  readonly id: string;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onDone: () => void;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}

export const SearchBox = memo(function SearchBox({
  id,
  query,
  onQuery,
  onDone,
  inputRef,
}: SearchBoxProps): ReactElement {
  const label = useShortcuts(inboxListContext, 'search').labels[0];
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    onDone();
  };
  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        type="search"
        aria-label="Search sessions"
        placeholder="Search sessions"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-full rounded border border-[#c6d1c9] bg-transparent px-2.5 py-1.5 pr-7 text-sm outline-none focus:border-[#63846f] dark:border-[#455650] dark:focus:border-[#9bbca7]"
      />
      {label && query === '' && (
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-xs opacity-60">
          {label}
        </kbd>
      )}
    </div>
  );
});
