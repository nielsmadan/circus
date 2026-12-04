import {
  createRegistry,
  defineContext,
  memoryStore,
  type RegistrySnapshot,
  type ShortcutContext,
  type ShortcutRegistry,
} from '@shortcutkit/core';

export const appContext = defineContext({
  id: 'app',
  displayName: 'App',
  actions: {
    goInbox: { displayName: 'Go to Inbox', defaults: 'mod+1' },
    goArchive: { displayName: 'Go to Archive', defaults: 'mod+2' },
    goHarvests: { displayName: 'Go to Harvests', defaults: 'mod+3' },
    goUsage: { displayName: 'Go to Usage', defaults: 'mod+4' },
    goOverview: { displayName: 'Go to Overview' },
    openPalette: { displayName: 'Command palette', defaults: 'mod+k' },
  },
});

export const inboxListContext = defineContext({
  id: 'inbox.list',
  displayName: 'Inbox',
  actions: {
    next: { displayName: 'Next session', defaults: ['j', 'down'] },
    previous: { displayName: 'Previous session', defaults: ['k', 'up'] },
    first: { displayName: 'First session', defaults: 'home' },
    last: { displayName: 'Last session', defaults: 'end' },
    extendDown: { displayName: 'Extend the selection down', defaults: ['shift+j', 'shift+down'] },
    extendUp: { displayName: 'Extend the selection up', defaults: ['shift+k', 'shift+up'] },
    extendToFirst: {
      displayName: 'Extend the selection to the first session',
      defaults: 'shift+home',
    },
    extendToLast: {
      displayName: 'Extend the selection to the last session',
      defaults: 'shift+end',
    },
    harvestArchive: { displayName: 'Harvest, then archive', defaults: 'e', allowsKeyRepeat: false },
    archive: {
      displayName: 'Archive without harvesting',
      defaults: 'shift+e',
      allowsKeyRepeat: false,
    },
    delete: { displayName: 'Delete', defaults: 'shift+3', allowsKeyRepeat: false },
    snooze: { displayName: 'Snooze…', defaults: 'h', allowsKeyRepeat: false },
    keep: { displayName: 'Keep long-term', defaults: 's', allowsKeyRepeat: false },
    keepGoing: { displayName: 'Keep going (mark reviewed)', defaults: 'r', allowsKeyRepeat: false },
    unkeep: { displayName: 'Return to inbox', defaults: 'u', allowsKeyRepeat: false },
    wake: { displayName: 'Wake now', defaults: 'w', allowsKeyRepeat: false },
    resume: { displayName: 'Resume in terminal', defaults: ['o', 'enter'], allowsKeyRepeat: false },
    triageWithAgent: {
      displayName: 'Triage the project with an agent',
      defaults: 't',
      allowsKeyRepeat: false,
    },
    undo: { displayName: 'Undo', defaults: 'z', allowsKeyRepeat: false },
    toggleCurrent: { displayName: 'Select or deselect', defaults: 'x' },
    toggleAll: {
      displayName: 'Select or deselect all',
      defaults: 'shift+8',
      allowsKeyRepeat: false,
    },
    selectAll: { displayName: 'Select all', defaults: 'mod+a', allowsKeyRepeat: false },
    search: { displayName: 'Search', defaults: 'slash' },
    back: { displayName: 'Back', defaults: 'escape' },
    rescan: { displayName: 'Rescan sessions' },
    sidebarRepos: { displayName: 'Show the sidebar by repo' },
    sidebarFolders: { displayName: 'Show the sidebar by folder' },
    sidebarTree: { displayName: 'Show the sidebar as a folder tree' },
    sidebarDates: { displayName: 'Show the sidebar by date' },
  },
});

export const queueSplitContext = defineContext({
  id: 'queue.split',
  displayName: 'Inbox',
  actions: {
    nextSplit: { displayName: 'Next split', defaults: 'tab' },
    previousSplit: { displayName: 'Previous split', defaults: 'shift+tab' },
  },
});

export const workspaceFocusContext = defineContext({
  id: 'workspace.focus',
  displayName: 'Workspace',
  actions: {
    nextRegion: { displayName: 'Focus next workspace region', defaults: 'f6' },
    previousRegion: { displayName: 'Focus previous workspace region', defaults: 'shift+f6' },
  },
});

export const readerMoreContext = defineContext({
  id: 'reader.more',
  displayName: 'Session actions',
  actions: {
    close: { displayName: 'Close more actions', defaults: 'escape', allowsKeyRepeat: false },
  },
});

export const navigationDrawerContext = defineContext({
  id: 'navigation.drawer',
  displayName: 'Navigation',
  actions: {
    close: { displayName: 'Close navigation', defaults: 'escape', allowsKeyRepeat: false },
  },
});

export const snoozeDialogContext = defineContext({
  id: 'snooze.dialog',
  displayName: 'Snooze',
  actions: {
    close: { displayName: 'Close', defaults: 'escape' },
    confirm: { displayName: 'Snooze', defaults: 'mod+enter' },
  },
});

export const confirmDialogContext = defineContext({
  id: 'confirm.dialog',
  displayName: 'Confirm',
  actions: {
    close: { displayName: 'Cancel', defaults: 'escape' },
  },
});

export const accountDialogContext = defineContext({
  id: 'account.dialog',
  displayName: 'Account',
  actions: {
    close: { displayName: 'Close', defaults: 'escape' },
  },
});

export const agentPickerContext = defineContext({
  id: 'agent.picker',
  displayName: 'Choose an agent',
  actions: {
    close: { displayName: 'Close', defaults: 'escape' },
  },
});

export const paletteContext = defineContext({
  id: 'palette',
  displayName: 'Palette',
  actions: {
    close: { displayName: 'Close palette', defaults: ['escape', 'mod+k'] },
    selectAll: { displayName: 'Select command search text', defaults: 'mod+a' },
  },
});

export type InboxListAction = (typeof inboxListContext.actionIds)[number];
export type QueueSplitAction = (typeof queueSplitContext.actionIds)[number];

export const MODAL_CONTEXT_IDS: ReadonlySet<string> = new Set(
  [
    navigationDrawerContext,
    snoozeDialogContext,
    agentPickerContext,
    confirmDialogContext,
    accountDialogContext,
  ].map((context) => context.id),
);

export function isModalOpen(snapshot: RegistrySnapshot, allowNavigationDrawer = false): boolean {
  return snapshot.activations.some(
    ({ contextId }) =>
      MODAL_CONTEXT_IDS.has(contextId) &&
      (!allowNavigationDrawer || contextId !== navigationDrawerContext.id),
  );
}

export const ALL_CONTEXTS: readonly ShortcutContext[] = [
  appContext,
  inboxListContext,
  queueSplitContext,
  workspaceFocusContext,
  readerMoreContext,
  navigationDrawerContext,
  snoozeDialogContext,
  agentPickerContext,
  confirmDialogContext,
  accountDialogContext,
  paletteContext,
];

export function createShortcutRegistry(): Promise<ShortcutRegistry> {
  return createRegistry({ contexts: ALL_CONTEXTS, platform: 'mac', store: memoryStore() });
}
