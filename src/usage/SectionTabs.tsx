import type { KeyboardEvent, ReactElement } from 'react';
import { arrowStep } from './controls';
import { ARIA_SELECTED_FILL } from '../ui/colors';

export const SECTIONS = ['Local', 'Subscription', 'Token'] as const;
export type Section = (typeof SECTIONS)[number];

export function parseSection(stored: string | null): Section {
  return SECTIONS.find((section) => section === stored) ?? 'Local';
}

export interface SectionTabsProps {
  readonly section: Section;
  readonly onSection: (section: Section) => void;
}

export function SectionTabs({ section, onSection }: SectionTabsProps): ReactElement {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = arrowStep(event.key);
    if (step === undefined) return;
    event.preventDefault();
    const at = SECTIONS.indexOf(section);
    const next = SECTIONS[(at + step + SECTIONS.length) % SECTIONS.length] ?? section;
    onSection(next);
    event.currentTarget.querySelector<HTMLElement>(`#usage-tab-${next}`)?.focus();
  }

  return (
    <div role="tablist" aria-label="Usage sections" onKeyDown={onKeyDown} className="flex gap-1">
      {SECTIONS.map((candidate) => (
        <button
          key={candidate}
          type="button"
          role="tab"
          id={`usage-tab-${candidate}`}
          aria-selected={candidate === section}
          aria-controls={`usage-panel-${candidate}`}
          tabIndex={candidate === section ? 0 : -1}
          onClick={() => onSection(candidate)}
          className={`rounded px-2 py-1 text-sm aria-selected:font-medium ${ARIA_SELECTED_FILL}`}
        >
          {candidate}
        </button>
      ))}
    </div>
  );
}
