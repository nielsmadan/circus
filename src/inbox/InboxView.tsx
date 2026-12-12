import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import {
  toCircusError,
  type DecisionAction,
  type ListResponse,
  type NextStep,
  type SessionRow,
} from '../api/types';
import { localDayBounds } from '../localDay';
import { InboxPaletteCommands } from '../palette/CommandPalette';
import { WorkspaceNavigation } from '../WorkspaceNavigation';
import {
  destinationForSplit,
  isQueueDestination,
  PARKED_SPLIT,
  type InboxViewProps,
  type OrdinarySplit,
  type WorkspaceDestination,
} from '../workspace';
import { AgentPicker } from './AgentPicker';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MUTED_TEXT } from '../ui/colors';
import { captureFocusReturn, useModalFocus, type FocusReturn } from '../ui/useModalFocus';
import {
  inboxListContext,
  isModalOpen,
  navigationDrawerContext,
  paletteContext,
  queueSplitContext,
  readerMoreContext,
  type InboxListAction,
  type QueueSplitAction,
} from '../shortcuts/contexts';
import { isEditingText } from '@shortcutkit/dom';
import type { RegistrySnapshot } from '@shortcutkit/core';
import {
  useRegistry,
  useRegistrySnapshot,
  useShortcutContext,
  useShortcuts,
} from '@shortcutkit/react';
import { SnoozeDialog } from '../snooze/SnoozeDialog';
import { Banners } from './Banners';
import { Conversation } from './Conversation';
import {
  acceptsAny,
  availableSplits,
  DECISION_FOR,
  indexRows,
  isParkedSplit,
  listedRows,
  narrowRows,
  nextSelection,
  parseMtime,
  positions,
  projectCounts,
  splitCounts,
  splitRows,
  filterByScope,
  mtimeOf,
  sourcesOf,
  type Split,
  type SplitSources,
} from './derive';
import {
  blockedToast,
  bulkConfirmText,
  isConfirmedAction,
  launchedToast,
  oneProjectToast,
  oneResumeToast,
  resumeFailedToast,
  sessions,
  type ConfirmedAction,
} from './messages';
import { errorDetail, quote } from '../lib/text';
import { Overview, type OverviewData } from './Overview';
import { clearSelect, hasSelectMark, markPaint, markSelect } from './perfMarks';
import { ReadingPane } from './ReadingPane';
import { effectiveViewport, ROW_HEIGHT, scrollToShow } from './rowWindow';
import { SearchBox } from './SearchBox';
import { SessionList, type RowGesture } from './SessionList';
import { TimeFilter } from './TimeFilter';
import { StatusBar } from './StatusBar';
import { Toasts } from './Toasts';
import type { InboxController } from './useInbox';
import { useMarks } from './useMarks';
import { targetRows, type Cursor, type ShownRows } from './marks';
import { useStableCallback } from './useStableCallback';
import { usePresenceInstall } from './usePresenceInstall';
import { useTails } from './useTails';
import { scopeProject, triageChoice } from './targets';
import { useTriageHandoff } from './useTriageHandoff';
import { inScope, scopeKey, scopeNoun, sameScope, type Scope, type SidebarView } from './scope';
import { Sidebar } from './Sidebar';
import { resolvePeriod, type SidebarEntry } from './sidebarGroups';
import { shownWidth, WIDE_WORKSPACE_WIDTH } from './sidebarWidth';
import { Splitter } from './Splitter';
import { useSidebarContent } from './useSidebarContent';
import { useSidebarScope } from './useSidebarScope';
import { useSidebarWidth, useViewportWidth } from './useSidebarWidth';
import { useWorkspaceFocus } from './useWorkspaceFocus';

interface View {
  readonly selectedId: string | null;
  readonly scrollTop: number;
  readonly anchored: boolean;
}

type Motion = 'move' | 'extend';

interface PendingConfirm {
  readonly action: ConfirmedAction;
  readonly rows: readonly SessionRow[];
}

const NO_ROWS: readonly SessionRow[] = Object.freeze([]);
const SIDEBAR_ACTION_VIEWS = {
  sidebarRepos: 'repos',
  sidebarFolders: 'folders',
  sidebarTree: 'tree',
  sidebarDates: 'dates',
} as const satisfies Partial<Record<InboxListAction, SidebarView>>;
const INITIAL_VIEW: View = Object.freeze({ selectedId: null, scrollTop: 0, anchored: false });
const currentTime = () => new Date();

function countText(split: Split, count: number, recentDays: number): string {
  switch (split) {
    case 'today':
      return `${count} from today`;
    case 'recent':
      return `${count} from the last ${recentDays} days`;
    case 'woke':
      return `${count} woke up`;
    case 'all':
    case 'snoozed':
    case 'kept':
      return sessions(count);
  }
}

function queueStatus(
  list: ListResponse | null,
  failed: boolean,
  split: Split,
  count: number,
): string {
  if (list !== null) return countText(split, count, list.recent_days);
  return failed ? 'Couldn’t load sessions' : 'Loading…';
}

function emptyText(
  split: Split,
  recentDays: number,
  query: string,
  scope: Scope | null,
  following: SidebarEntry | null,
  remaining: number,
): string {
  if (query.trim() !== '') return `No sessions match “${query}”`;
  if (scope !== null) {
    const noun = scopeNoun(scope);
    if (following !== null) {
      const waiting = isParkedSplit(split) ? split : 'waiting';
      return `This ${noun} is done. Next: ${following.scope.label} (${following.count} ${waiting}) — Enter`;
    }
    return remaining > 0
      ? `This ${noun} is done. Esc shows all ${noun}s`
      : `This ${noun} is done — all caught up. Esc shows all ${noun}s`;
  }
  switch (split) {
    case 'today':
      return 'Nothing from today is waiting';
    case 'recent':
      return `Nothing from the last ${recentDays} days is waiting`;
    case 'woke':
      return 'No snoozed sessions have woken up';
    case 'all':
      return 'Inbox zero';
    case 'snoozed':
      return 'No snoozed sessions';
    case 'kept':
      return 'No kept sessions';
  }
}

function reconcileView(
  view: View,
  before: readonly SessionRow[],
  after: readonly SessionRow[],
  viewport: number,
): View {
  const selectedId = nextSelection(before, after, view.selectedId);
  const index = selectedId === null ? -1 : after.findIndex((row) => row.id === selectedId);
  const wasAt = before.findIndex((row) => row.id === view.selectedId);
  const maxTop = Math.max(0, after.length * ROW_HEIGHT - effectiveViewport(viewport));
  const clamped = Math.min(view.scrollTop, maxTop);
  const moved = selectedId !== view.selectedId || index !== wasAt;
  const scrollTop = moved && index >= 0 ? scrollToShow(index, clamped, viewport) : clamped;
  if (selectedId === view.selectedId && scrollTop === view.scrollTop) return view;
  return { selectedId, scrollTop, anchored: view.anchored && selectedId === view.selectedId };
}

function nextSplit(split: Split, delta: number, splits: readonly Split[]): Split {
  const at = splits.indexOf(split);
  return splits[(at + delta + splits.length) % splits.length] ?? split;
}

function pick(ids: readonly string[], byId: ReadonlyMap<string, SessionRow>): SessionRow[] {
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row === undefined ? [] : [row];
  });
}

function rowsById(list: InboxController['list']): ReadonlyMap<string, SessionRow> {
  const all = [...listedRows(list), ...(list?.home?.rows ?? NO_ROWS)];
  return new Map(all.map((row) => [row.id, row]));
}

function paletteActive(snapshot: RegistrySnapshot): boolean {
  return snapshot.activations.some(({ contextId }) => contextId === paletteContext.id);
}

function WorkspaceChips({
  environment,
  cached,
}: {
  readonly environment: string | null;
  readonly cached: string | null;
}): ReactElement | null {
  if (environment === null && cached === null) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {environment !== null && (
        <span className="rounded bg-amber-300 px-1.5 py-0.5 font-semibold tracking-wide text-neutral-950">
          {environment.toUpperCase()}
        </span>
      )}
      {cached !== null && <span className="opacity-70">{cached}</span>}
    </div>
  );
}

export function InboxView({
  controller,
  api,
  location,
  onDestination,
  updateBanner,
  secondaryContent,
}: InboxViewProps): ReactElement {
  const [ordinarySplit, setOrdinarySplit] = useState<OrdinarySplit>('recent');
  const sidebar = useSidebarScope();
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const resizeFocusFrom = useRef<'rail' | 'opener' | null>(null);
  const rememberNavigationFocus = useCallback((width: number) => {
    const active = document.activeElement;
    resizeFocusFrom.current =
      width < WIDE_WORKSPACE_WIDTH && railRef.current?.contains(active) === true
        ? 'rail'
        : width >= WIDE_WORKSPACE_WIDTH && active === openerRef.current
          ? 'opener'
          : null;
  }, []);
  const viewportWidth = useViewportWidth(rememberNavigationFocus);
  const wide = viewportWidth >= WIDE_WORKSPACE_WIDTH;
  const [drawerReturn, setDrawerReturn] = useState<FocusReturn | null>(null);
  if ((wide || controller.closing) && drawerReturn !== null) setDrawerReturn(null);
  const drawerOpen = drawerReturn !== null && !wide && !controller.closing;
  const drawerId = useId();
  const drawerTitleId = useId();
  const openerId = useId();
  const currentNavId = useId();
  const closeDrawer = useCallback(() => setDrawerReturn(null), []);
  const trapDrawerTab = useModalFocus(railRef, drawerOpen, drawerReturn, closeRef);
  useShortcutContext(navigationDrawerContext, closeDrawer, { enabled: drawerOpen });
  useLayoutEffect(() => {
    const from = resizeFocusFrom.current;
    resizeFocusFrom.current = null;
    const active = document.activeElement;
    const focusLost = active === null || active === document.body;
    if (!wide && from === 'rail' && (focusLost || railRef.current?.contains(active) === true))
      openerRef.current?.focus({ preventScroll: true });
    if (wide && from === 'opener' && (focusLost || active === openerRef.current))
      document.getElementById(currentNavId)?.focus({ preventScroll: true });
  }, [wide, currentNavId]);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(INITIAL_VIEW);
  const [viewport, setViewport] = useState(0);
  const [snoozeTargets, setSnoozeTargets] = useState<readonly SessionRow[] | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const { list, rows, keptRows, snoozedRows, notify, rescan, loadError } = controller;
  const splits = availableSplits(list);
  const [previousSplit, setPreviousSplit] = useState<Split>('recent');
  const requested = location.queue === 'Inbox' ? ordinarySplit : PARKED_SPLIT[location.queue];
  const lostParkedSplit =
    location.queue === 'Inbox' && isParkedSplit(previousSplit) && !splits.includes(previousSplit);
  const split = !lostParkedSplit && splits.includes(requested) ? requested : 'recent';
  if (split !== requested && ordinarySplit !== 'recent') setOrdinarySplit('recent');
  const visible = isQueueDestination(location.destination);
  const destination = visible ? destinationForSplit(split) : location.destination;
  const overviewVisible = destination === 'Overview';
  const listed = useMemo(() => listedRows(list), [list]);
  const index = useMemo(() => indexRows(listed), [listed]);
  const sources = useMemo(
    (): SplitSources => ({ sessions: rows, kept: keptRows, snoozed: snoozedRows }),
    [rows, keptRows, snoozedRows],
  );
  const generatedAt = list?.generated_at ?? null;
  const nowMs = useMemo(
    () => (generatedAt === null ? null : parseMtime(generatedAt)),
    [generatedAt],
  );
  const today = useMemo(() => (nowMs === null ? null : localDayBounds(nowMs)), [nowMs]);
  const inSplit = useMemo(
    () => splitRows(sources, split, index, today),
    [sources, split, index, today],
  );
  if (split !== previousSplit) {
    setPreviousSplit(split);
    sidebar.updateAll((current) => {
      const live = current === null ? null : resolvePeriod(current, nowMs);
      return live !== null && inSplit.some((row) => inScope(row, live, mtimeOf(row, index)))
        ? current
        : null;
    });
  }
  const homeDir = controller.info?.home_dir ?? null;
  const projects = useMemo(() => projectCounts(inSplit, index), [inSplit, index]);
  const { content, scope } = useSidebarContent(
    sidebar.view,
    { projects, rows: inSplit, index, home: homeDir, nowMs },
    sidebar.selected,
  );
  const shown = useMemo(
    () => narrowRows(inSplit, scope, query, index),
    [inSplit, scope, query, index],
  );
  const shownPositions = useMemo(() => positions(shown), [shown]);
  const shownRows = useMemo(
    (): ShownRows => ({ rows: shown, positions: shownPositions }),
    [shown, shownPositions],
  );
  const marks = useMarks(shownRows, `${split}|${scopeKey(scope)}`);
  const { markedRows } = marks;
  const counts = useMemo(() => splitCounts(sources, index, today), [sources, index, today]);
  const following = useMemo(
    () =>
      shown.length === 0 && content.kind === 'list'
        ? (content.entries.find((entry) => !sameScope(entry.scope, scope)) ?? null)
        : null,
    [shown, content, scope],
  );
  const byId = useMemo(() => rowsById(list), [list]);
  const allProjects = useMemo(
    () => new Map(projectCounts(rows, index).map((project) => [project.key, project])),
    [rows, index],
  );
  const overviewData = useMemo((): OverviewData => {
    if (list === null) return { kind: loadError === null ? 'loading' : 'error' };
    const { home } = list;
    if (home === undefined) return { kind: 'unavailable' };
    return {
      kind: 'ready',
      context: {
        home,
        queueCounts: counts,
        roundup: list.roundup,
        recentDays: list.recent_days,
        now: list.generated_at,
        rowFor: (id) => byId.get(id) ?? null,
        projectFor: (key) => allProjects.get(key) ?? null,
      },
      keptCount: list.kept === undefined ? home.counts.kept : counts.kept,
      wakingSoon: list.snoozed === undefined ? pick(home.waking_soon, byId) : NO_ROWS,
    };
  }, [list, loadError, byId, allProjects, counts]);
  const installedAgents = useMemo(
    () => (list?.agents ?? []).filter((agent) => agent.installed),
    [list],
  );
  const presence = usePresenceInstall(api, notify, rescan);
  const handoff = useTriageHandoff(api, notify, installedAgents);
  const registry = useRegistry();
  const shortcutState = useRegistrySnapshot();
  const modalOpen = isModalOpen(shortcutState);
  const paletteOpen = paletteActive(shortcutState);
  const moreOpen = shortcutState.activations.some(
    ({ contextId }) => contextId === readerMoreContext.id,
  );
  const canNavigate = (fromDrawer = false) =>
    !controller.closing &&
    (!drawerOpen || fromDrawer) &&
    !isModalOpen(registry.getSnapshot(), fromDrawer);
  const canUseQueue = (fromDrawer = false) => visible && canNavigate(fromDrawer);
  const canUseReader = () => canUseQueue() && !paletteActive(registry.getSnapshot());
  const canUseBanners = () => (visible || overviewVisible) && canNavigate();
  const onInstallPresence = useStableCallback(() => {
    if (canUseBanners()) presence.install();
  });
  const onRetryList = useStableCallback(() => {
    if (canUseBanners()) controller.refresh();
  });
  const onSidebarScope = useStableCallback((next: Scope | null) => {
    if (!canUseQueue(drawerOpen)) return;
    if (next === null) sidebar.clear();
    else sidebar.select(next);
    if (drawerOpen) closeDrawer();
  });
  const onSidebarView = useStableCallback((next: SidebarView) => {
    if (canUseQueue(drawerOpen)) sidebar.showView(next);
  });
  const onTreeOpen = useStableCallback((path: string, open: boolean) => {
    if (canUseQueue(drawerOpen)) sidebar.setTreeOpen(path, open);
  });

  const [prevShown, setPrevShown] = useState<readonly SessionRow[]>(NO_ROWS);
  if (shown !== prevShown || split !== previousSplit) {
    setPrevShown(shown);
    setView((current) =>
      reconcileView(split === previousSplit ? current : INITIAL_VIEW, prevShown, shown, viewport),
    );
  }

  const selectedIndex = view.selectedId === null ? undefined : shownPositions.get(view.selectedId);
  const selectedRow = selectedIndex === undefined ? null : (shown[selectedIndex] ?? null);
  const { selectedId: cursorId, anchored } = view;
  const chosen = useMemo(
    () => targetRows(markedRows, marks.state, { id: cursorId, anchored }, selectedRow),
    [markedRows, marks.state, cursorId, anchored, selectedRow],
  );
  const chosenIds = useMemo(() => new Set(chosen.map((row) => row.id)), [chosen]);
  const selection = useMemo(
    () => ({ targets: chosen, markedCount: markedRows.length }),
    [chosen, markedRows.length],
  );
  const tail = useTails(api, shown, shownPositions, selectedRow, list === null ? null : listed);
  const conversation = useMemo(
    () =>
      selectedRow === null ? null : (
        <Conversation row={selectedRow} item={tail.item} error={tail.error} onRetry={tail.retry} />
      ),
    [selectedRow, tail.item, tail.error, tail.retry],
  );

  const viewRef = useRef(view);
  const shownRef = useRef(shown);
  const positionsRef = useRef(shownPositions);
  const viewportRef = useRef(viewport);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const searchId = useId();
  const focusQueueOnEntry = useRef(false);
  const blocked = modalOpen || drawerOpen || controller.closing;
  const focusOwner = useWorkspaceFocus(workspaceRef, listRef, searchRef, visible, blocked);
  useLayoutEffect(() => {
    viewRef.current = view;
    shownRef.current = shown;
    positionsRef.current = shownPositions;
  });
  useLayoutEffect(() => {
    if (!visible || !focusQueueOnEntry.current) return;
    focusQueueOnEntry.current = false;
    listRef.current?.focus({ preventScroll: true });
  }, [visible]);

  const onSelect = useCallback(
    (id: string) =>
      setView((current) =>
        current.selectedId === id ? current : { ...current, selectedId: id, anchored: false },
      ),
    [],
  );
  const placeCursor = (id: string) =>
    setView((current) =>
      current.selectedId === id && current.anchored
        ? current
        : { ...current, selectedId: id, anchored: true },
    );
  const onScroll = useCallback(
    (scrollTop: number) =>
      setView((current) => (current.scrollTop === scrollTop ? current : { ...current, scrollTop })),
    [],
  );
  const onResize = useCallback((height: number) => {
    viewportRef.current = height;
    setViewport(height);
  }, []);
  const changeSplit = useStableCallback((next: Split, fromDrawer: boolean = false) => {
    if (!canNavigate(fromDrawer) || !splits.includes(next)) return;
    if (!isParkedSplit(next)) setOrdinarySplit(next);
    const queue = destinationForSplit(next);
    if (location.destination !== queue) {
      onDestination(queue, fromDrawer ? 'navigation-drawer' : undefined);
    }
  });
  const onRailSplit = useStableCallback((next: Split) => {
    if (!canNavigate(drawerOpen) || !splits.includes(next)) return;
    changeSplit(next, drawerOpen);
    if (drawerOpen) closeDrawer();
  });
  const onRailDestination = useStableCallback((next: WorkspaceDestination) => {
    if (next === 'Inbox') {
      onRailSplit(ordinarySplit);
      return;
    }
    if (!canNavigate(drawerOpen)) return;
    onDestination(next, drawerOpen ? 'navigation-drawer' : undefined);
    if (drawerOpen) closeDrawer();
  });
  const inCurrentView = (row: SessionRow): boolean =>
    narrowRows(splitRows(sourcesOf(row), split, index, today), scope, query, index).length > 0;
  const onPreviewWidth = useCallback((width: number | null) => {
    if (width === null) gridRef.current?.style.removeProperty('--rail-preview-width');
    else gridRef.current?.style.setProperty('--rail-preview-width', `${width}px`);
  }, []);
  const onSearchDone = useCallback(() => listRef.current?.focus(), []);
  const onClearSelection = useStableCallback(() => {
    if (!canUseReader() || markedRows.length === 0) return;
    marks.clear();
    listRef.current?.focus({ preventScroll: true });
  });

  const selectedId = view.selectedId;
  useEffect(() => {
    if (selectedId === null) return undefined;
    const frame =
      hasSelectMark(selectedId) && typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => markPaint(selectedId))
        : null;
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      clearSelect(selectedId);
    };
  }, [selectedId]);

  const moveTo = (pick: (at: number | undefined, count: number) => number, motion: Motion) => {
    const rowsNow = shownRef.current;
    if (rowsNow.length === 0) return;
    const current = viewRef.current;
    const at =
      current.selectedId === null ? undefined : positionsRef.current.get(current.selectedId);
    const target = Math.min(Math.max(pick(at, rowsNow.length), 0), rowsNow.length - 1);
    const row = rowsNow[target];
    if (row === undefined || row.id === current.selectedId) return;
    if (motion === 'extend') {
      marks.extendTo(row.id, { id: current.selectedId, anchored: current.anchored });
    }
    const next = {
      selectedId: row.id,
      scrollTop: scrollToShow(target, current.scrollTop, viewportRef.current),
      anchored: motion === 'extend',
    };
    viewRef.current = next;
    setView(next);
    markSelect(row.id);
  };
  const move = (delta: number, motion: Motion) =>
    moveTo((at) => (at === undefined ? 0 : at + delta), motion);
  const moveToEdge = (edge: 'first' | 'last', motion: Motion) =>
    moveTo((_, count) => (edge === 'first' ? 0 : count - 1), motion);

  const shownRow = (id: string | null): SessionRow | null => {
    const at = id === null ? undefined : positionsRef.current.get(id);
    return at === undefined ? null : (shownRef.current[at] ?? null);
  };
  const cursorNow = (): Cursor => ({
    id: viewRef.current.selectedId,
    anchored: viewRef.current.anchored,
  });
  const selectedNow = (): SessionRow | null => shownRow(viewRef.current.selectedId);
  const targetsNow = (): readonly SessionRow[] =>
    targetRows(markedRows, marks.state, cursorNow(), selectedNow());

  const resume = (row: SessionRow) => {
    api.resume(row.id).then(
      (launch) => notify(launchedToast(launch, quote(row.label))),
      (error: unknown) => notify(resumeFailedToast(row.label, errorDetail(toCircusError(error)))),
    );
  };

  const onPointer = useStableCallback((id: string, gesture: RowGesture) => {
    if (!canUseQueue()) return;
    if (gesture === 'open') {
      const row = shownRow(id);
      if (row !== null) resume(row);
      return;
    }
    const cursor = cursorNow();
    if (gesture === 'only') marks.selectOnly(id);
    else if (gesture === 'toggle') marks.toggleRow(id, cursor);
    else marks.extendTo(id, cursor);
    placeCursor(id);
    listRef.current?.focus({ preventScroll: true });
  });

  const goTo = (target: Scope, within: Split) => {
    changeSplit(within);
    sidebar.select(target);
    if (within !== split || !sameScope(target, scope) || query !== '') setView(INITIAL_VIEW);
  };

  const openStepQueue = (within: OrdinarySplit, target: Scope | null = null) => {
    setQuery('');
    focusQueueOnEntry.current = true;
    if (target === null) {
      sidebar.clear();
      changeSplit(within);
    } else {
      goTo(target, within);
    }
  };

  const onStep = useStableCallback((step: NextStep) => {
    if (!overviewVisible || !canNavigate()) return;
    switch (step.kind) {
      case 'woke':
      case 'recent':
        if (counts[step.kind] > 0) openStepQueue(step.kind);
        return;
      case 'project': {
        const project = allProjects.get(step.project_key);
        if (project !== undefined) {
          openStepQueue('all', { kind: 'repo', key: project.key, label: project.label });
        }
        return;
      }
      case 'publish':
        onDestination('Harvests');
        return;
      case 'resume': {
        const row = byId.get(step.id);
        if (row !== undefined) resume(row);
        return;
      }
      case 'roundup':
        return;
    }
  });

  const back = () => {
    const input = searchRef.current;
    if (input !== null && document.activeElement === input) {
      setQuery('');
      input.blur();
      listRef.current?.focus();
      return;
    }
    if (markedRows.length > 0) marks.clear();
    else if (query !== '') setQuery('');
    else if (scope !== null) sidebar.clear();
  };

  const unlessBlocked = (open: () => void) => {
    const blocked = controller.decisionsBlocked;
    if (blocked === null) open();
    else notify(blockedToast(blocked));
  };

  const decideOn = (decision: DecisionAction, targets: readonly SessionRow[]) => {
    if (!acceptsAny(decision, targets)) {
      controller.decideMany(decision, targets);
      return;
    }
    if (decision === 'snooze') {
      unlessBlocked(() => setSnoozeTargets(targets));
      return;
    }
    const offCursor = targets.some((row) => row.id !== viewRef.current.selectedId);
    const refused = decision === 'harvest' && targets.length > 1;
    if (offCursor && !refused && isConfirmedAction(decision)) {
      unlessBlocked(() => setPendingConfirm({ action: decision, rows: targets }));
      return;
    }
    if (controller.decideMany(decision, targets)) marks.clear();
  };

  const resumeTargets = (targets: readonly SessionRow[]) => {
    const [only, ...others] = targets;
    if (only === undefined) {
      if (following !== null && scope !== null) {
        goTo(following.scope, isParkedSplit(split) ? split : 'all');
      }
      return;
    }
    if (others.length > 0) notify(oneResumeToast());
    else resume(only);
  };

  const triageTargets = (targets: readonly SessionRow[]) => {
    const choice = triageChoice(scopeProject(scope, filterByScope(inSplit, scope, index)), targets);
    if (choice.kind === 'several') notify(oneProjectToast());
    else if (choice.kind === 'target') handoff.triage(choice.target);
  };

  const onAction = useStableCallback((action: InboxListAction, fromReader = false) => {
    if (fromReader ? !canUseReader() : !canUseQueue()) return;
    switch (action) {
      case 'next':
        move(1, 'move');
        return;
      case 'previous':
        move(-1, 'move');
        return;
      case 'extendDown':
        move(1, 'extend');
        return;
      case 'extendUp':
        move(-1, 'extend');
        return;
      case 'first':
      case 'last':
        moveToEdge(action, 'move');
        return;
      case 'extendToFirst':
        moveToEdge('first', 'extend');
        return;
      case 'extendToLast':
        moveToEdge('last', 'extend');
        return;
      case 'selectAll': {
        const focused = document.activeElement;
        if (!isEditingText(focused)) marks.selectAll();
        else if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
          focused.select();
        }
        return;
      }
      case 'undo': {
        const newest = controller.undo().at(-1);
        if (newest !== undefined && inCurrentView(newest.row)) onSelect(newest.row.id);
        return;
      }
      case 'search':
        searchRef.current?.focus();
        return;
      case 'back':
        back();
        return;
      case 'rescan':
        controller.rescan();
        return;
      case 'sidebarRepos':
      case 'sidebarFolders':
      case 'sidebarTree':
      case 'sidebarDates':
        sidebar.showView(SIDEBAR_ACTION_VIEWS[action]);
        return;
      case 'toggleAll':
        marks.toggleAll();
        return;
      case 'toggleCurrent': {
        const row = selectedNow();
        if (row !== null) marks.toggleMark(row.id);
        return;
      }
      default:
        break;
    }
    const targets = targetsNow();
    if (fromReader && targets.length === 0) return;
    if (action === 'triageWithAgent') {
      triageTargets(targets);
      return;
    }
    if (action === 'resume') {
      resumeTargets(targets);
      return;
    }
    const decision = DECISION_FOR[action];
    if (decision !== undefined && targets.length > 0) decideOn(decision, targets);
  });
  const onReaderAction = useCallback(
    (action: InboxListAction) => onAction(action, true),
    [onAction],
  );

  const onSplitAction = useStableCallback((action: QueueSplitAction) => {
    if (canUseQueue()) changeSplit(nextSplit(split, action === 'nextSplit' ? 1 : -1, splits));
  });

  const queueEnabled = visible && !blocked;
  const queueKeysEnabled = queueEnabled && !moreOpen && !paletteOpen;
  const listKeysEnabled = queueKeysEnabled && focusOwner !== 'control' && focusOwner !== 'overlay';
  const undoLabel = useShortcuts(inboxListContext, 'undo').labels[0];
  const undoKey = listKeysEnabled && focusOwner !== 'search' ? (undoLabel ?? null) : null;
  useShortcutContext(inboxListContext, onAction, { enabled: listKeysEnabled });
  useShortcutContext(queueSplitContext, onSplitAction, {
    enabled: queueKeysEnabled && focusOwner === 'list',
  });
  const paletteCommands = useMemo(
    () => (queueEnabled ? { onAction, onSplit: onSplitAction } : null),
    [queueEnabled, onAction, onSplitAction],
  );

  const envLabel = controller.info?.environment_label ?? null;
  const cacheLabel = controller.listStale
    ? loadError === null
      ? 'Cached · refreshing…'
      : 'Cached'
    : null;
  return (
    <div ref={workspaceRef} className="flex min-h-0 flex-1 flex-col">
      <div inert={drawerOpen} className="shrink-0">
        {updateBanner}
        <div
          hidden={wide}
          data-workspace-region="navigation"
          className="flex items-center justify-between gap-3 border-b border-[#d6dfd8] bg-[#f3f6f3] px-4 py-2 dark:border-[#2e3936] dark:bg-[#171e20]"
        >
          <button
            ref={openerRef}
            id={openerId}
            type="button"
            aria-haspopup="dialog"
            aria-controls={drawerId}
            aria-expanded={drawerOpen}
            data-focus-return={`${openerId} ${currentNavId}`}
            disabled={controller.closing}
            onClick={(event) => {
              if (!wide && canNavigate() && !paletteActive(registry.getSnapshot())) {
                setDrawerReturn(captureFocusReturn(event.currentTarget));
              }
            }}
            className="rounded-md border border-[#cbd8ce] px-2.5 py-1 text-sm font-medium hover:bg-emerald-900/5 dark:border-[#3a4943] dark:hover:bg-white/5"
          >
            Navigation
          </button>
          {!wide && !drawerOpen && <WorkspaceChips environment={envLabel} cached={cacheLabel} />}
        </div>
      </div>
      <div
        ref={gridRef}
        data-wide={wide ? '' : undefined}
        className="workspace-grid grid min-h-0 flex-1"
        style={
          wide
            ? ({ '--rail-width': `${shownWidth(sidebarWidth, viewportWidth)}px` } as CSSProperties)
            : undefined
        }
      >
        <div
          hidden={!wide && !drawerOpen}
          className={wide ? 'min-h-0 min-w-0' : 'fixed inset-0 z-50 bg-black/30'}
          onClick={(event) => {
            if (drawerOpen && event.target === event.currentTarget) closeDrawer();
          }}
        >
          <aside
            ref={railRef}
            id={drawerId}
            data-workspace-region="navigation"
            data-focus-fallback={`${openerId} ${currentNavId}`}
            role={drawerOpen ? 'dialog' : undefined}
            aria-modal={drawerOpen ? true : undefined}
            aria-labelledby={drawerOpen ? drawerTitleId : undefined}
            tabIndex={drawerOpen ? -1 : undefined}
            onKeyDown={trapDrawerTab}
            className={`relative flex h-full min-h-0 min-w-0 flex-col border-r border-[#d6dfd8] bg-[#f3f6f3] dark:border-[#2e3936] dark:bg-[#171e20] ${wide ? '' : 'w-80 max-w-[90vw] shadow-xl'}`}
          >
            <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-3">
              <p className="text-base font-semibold">Circus</p>
              <h2 id={drawerTitleId} hidden={!drawerOpen} className="sr-only">
                Navigation
              </h2>
              <button
                ref={closeRef}
                type="button"
                hidden={!drawerOpen}
                aria-label="Close navigation"
                onClick={closeDrawer}
                className="rounded-md px-2 py-1 text-sm text-[#43584b] hover:bg-emerald-900/5 dark:text-[#c0cdc6] dark:hover:bg-white/5"
              >
                Close
              </button>
            </div>
            <WorkspaceNavigation
              destination={destination}
              currentId={currentNavId}
              availableSplits={splits}
              counts={list === null ? null : counts}
              onDestination={onRailDestination}
              onSplit={onRailSplit}
            />
            {(envLabel !== null || cacheLabel !== null) && (
              <div className="px-4 pb-3">
                <WorkspaceChips environment={envLabel} cached={cacheLabel} />
              </div>
            )}
            <div
              hidden={!visible}
              className="min-h-0 flex-1 overflow-y-auto border-t border-[#d6dfd8] px-3 py-3 dark:border-[#2e3936]"
            >
              <Sidebar
                view={sidebar.view}
                onView={onSidebarView}
                total={list === null ? null : inSplit.length}
                scope={scope}
                onScope={onSidebarScope}
                content={content}
                treeChoices={sidebar.treeChoices}
                onTreeOpen={onTreeOpen}
              />
            </div>
            <Splitter
              width={sidebarWidth}
              viewport={viewportWidth}
              onPreview={onPreviewWidth}
              onCommit={setSidebarWidth}
            />
          </aside>
        </div>
        <main inert={drawerOpen} className="flex min-h-0 min-w-0 flex-col dark:bg-[#131819]">
          <Banners
            visible={visible || overviewVisible}
            decisionsBlocked={controller.decisionsBlocked}
            list={list}
            installingPresence={presence.installing}
            onInstallPresence={onInstallPresence}
            loadError={loadError === null ? null : errorDetail(loadError)}
            onRetry={onRetryList}
          />
          <section
            aria-label={destinationForSplit(split)}
            id="workspace-queue"
            hidden={!visible}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="grid min-h-0 flex-1 grid-cols-[clamp(280px,32%,23rem)_minmax(0,1fr)]">
              <div className="flex min-h-0 min-w-0 flex-col border-r border-[#d6dfd8] dark:border-[#2e3936]">
                <header
                  data-workspace-region="controls"
                  className="grid shrink-0 gap-2 border-b border-[#d6dfd8] p-4 dark:border-[#2e3936]"
                >
                  <div className="min-w-0">
                    <h1 className="text-base font-semibold">{destinationForSplit(split)}</h1>
                    <p className={`flex min-w-0 items-baseline gap-1 text-xs ${MUTED_TEXT}`}>
                      {scope !== null && (
                        <>
                          <span className="truncate" title={scope.label}>
                            {scope.label}
                          </span>
                          <span aria-hidden="true">{' · '}</span>
                        </>
                      )}
                      <span className="shrink-0">
                        {queueStatus(list, loadError !== null, split, shown.length)}
                      </span>
                    </p>
                  </div>
                  <SearchBox
                    id={searchId}
                    query={query}
                    onQuery={setQuery}
                    onDone={onSearchDone}
                    inputRef={searchRef}
                  />
                  {!isParkedSplit(split) && <TimeFilter split={split} onSplit={changeSplit} />}
                </header>
                <div data-workspace-region="list" className="min-h-0 flex-1">
                  {list === null ? (
                    <p className="p-6 text-center text-sm opacity-60">
                      {loadError === null ? 'Loading sessions…' : ''}
                    </p>
                  ) : (
                    <SessionList
                      rows={shown}
                      cursorId={view.selectedId}
                      selection={chosenIds}
                      scrollTop={view.scrollTop}
                      viewport={viewport}
                      onScroll={onScroll}
                      onResize={onResize}
                      onPointer={onPointer}
                      listRef={listRef}
                      visible={visible}
                      empty={emptyText(
                        split,
                        list.recent_days,
                        query,
                        scope,
                        following,
                        inSplit.length,
                      )}
                    />
                  )}
                </div>
              </div>
              <div data-workspace-region="reader" className="min-h-0 min-w-0">
                <ReadingPane
                  row={selectedRow}
                  conversation={conversation}
                  selection={selection}
                  activeQueue={queueEnabled && !paletteOpen ? destinationForSplit(split) : null}
                  focusFallbackId={searchId}
                  onAction={onReaderAction}
                  onClearSelection={onClearSelection}
                />
              </div>
            </div>
          </section>
          <Overview data={overviewData} onStep={onStep} visible={overviewVisible} />
          <InboxPaletteCommands.Provider value={paletteCommands}>
            {secondaryContent}
          </InboxPaletteCommands.Provider>
        </main>
      </div>
      <div inert={drawerOpen} className="shrink-0">
        <StatusBar entries={controller.entries} scanning={controller.scanning} undoKey={undoKey} />
      </div>
      {handoff.choice !== null && (
        <AgentPicker
          projectLabel={handoff.choice.target.label}
          agents={installedAgents}
          preferred={handoff.choice.preferred}
          onPick={(agent) => {
            if (!controller.closing) handoff.pick(agent);
          }}
          onClose={() => {
            if (!controller.closing) handoff.closePicker();
          }}
        />
      )}
      {pendingConfirm !== null && (
        <ConfirmDialog
          {...bulkConfirmText(pendingConfirm.action, pendingConfirm.rows.length)}
          onConfirm={() => {
            setPendingConfirm(null);
            if (controller.decideMany(pendingConfirm.action, pendingConfirm.rows)) marks.clear();
          }}
          onClose={() => setPendingConfirm(null)}
        />
      )}
      {snoozeTargets !== null && (
        <SnoozeDialog
          sessionLabel={
            snoozeTargets.length === 1
              ? (snoozeTargets[0]?.label ?? '')
              : sessions(snoozeTargets.length)
          }
          now={currentTime}
          onConfirm={(at) => {
            setSnoozeTargets(null);
            if (controller.decideMany('snooze', snoozeTargets, at.toISOString())) marks.clear();
          }}
          onClose={() => setSnoozeTargets(null)}
        />
      )}
      <div inert={drawerOpen}>
        <Toasts
          controller={controller}
          onUndo={visible ? () => onAction('undo') : controller.undo}
          undoKey={undoKey}
        />
      </div>
    </div>
  );
}
