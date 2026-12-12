import { memo, type ReactElement } from 'react';
import { Entry } from './Entry';
import { FolderTree } from './FolderTree';
import { SIDEBAR_VIEWS, sameScope, type Scope, type SidebarView } from './scope';
import type { SidebarContent } from './sidebarGroups';

const VIEW_TEXT: Readonly<
  Record<SidebarView, { readonly label: string; readonly nav: string; readonly all: string }>
> = {
  repos: { label: 'Repos', nav: 'Repos', all: 'All repos' },
  folders: { label: 'Folders', nav: 'Folders', all: 'All folders' },
  tree: { label: 'Tree', nav: 'Folder tree', all: 'All folders' },
  dates: { label: 'Dates', nav: 'Dates', all: 'All dates' },
};

export interface SidebarProps {
  readonly view: SidebarView;
  readonly onView: (view: SidebarView) => void;
  readonly total: number | null;
  readonly scope: Scope | null;
  readonly onScope: (scope: Scope | null) => void;
  readonly content: SidebarContent;
  readonly treeChoices: ReadonlyMap<string, boolean>;
  readonly onTreeOpen: (path: string, open: boolean) => void;
}

export const Sidebar = memo(function Sidebar({
  view,
  onView,
  total,
  scope,
  onScope,
  content,
  treeChoices,
  onTreeOpen,
}: SidebarProps): ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center justify-between gap-2 px-2 text-xs">
        Group sessions by
        <select
          value={view}
          onChange={(event) => {
            const next = SIDEBAR_VIEWS.find((candidate) => candidate === event.currentTarget.value);
            if (next !== undefined) onView(next);
          }}
          className="min-w-0 rounded border border-[#c6d1c9] px-1.5 py-1 dark:border-[#455650]"
        >
          {SIDEBAR_VIEWS.map((candidate) => (
            <option key={candidate} value={candidate}>
              {VIEW_TEXT[candidate].label}
            </option>
          ))}
        </select>
      </label>
      <nav aria-label={VIEW_TEXT[view].nav}>
        <ul className="flex flex-col gap-px">
          <li>
            <Entry
              label={VIEW_TEXT[view].all}
              detail={null}
              count={total}
              current={scope === null}
              onClick={() => onScope(null)}
            />
          </li>
          {content.kind === 'tree' ? (
            <FolderTree
              roots={content.roots}
              scope={scope}
              choices={treeChoices}
              onScope={onScope}
              onOpen={onTreeOpen}
            />
          ) : (
            content.entries.map((entry) => (
              <li key={entry.scope.key}>
                <Entry
                  label={entry.label}
                  detail={entry.detail}
                  count={entry.count}
                  current={sameScope(entry.scope, scope)}
                  title={entry.scope.key}
                  onClick={() => onScope(sameScope(entry.scope, scope) ? null : entry.scope)}
                />
              </li>
            ))
          )}
        </ul>
      </nav>
    </div>
  );
});
