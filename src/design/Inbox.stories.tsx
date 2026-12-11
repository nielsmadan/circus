import { userEvent, waitFor } from 'storybook/test';
import preview from '../../.storybook/preview';
import type { MemoryApi } from '../dev/memoryApi';
import { AppScene, inPage, openRow, settled, world } from './scenes';

const NEVER_MS = 3_600_000;

const meta = preview.meta({
  title: 'Screens/Inbox',
  render: (_args, { loaded }) => <AppScene loaded={loaded} />,
});

const COMPACT = { viewport: { value: 'compact', isRotated: false } } as const;

export const Populated = meta.story({
  loaders: [world()],
  play: ({ canvasElement }) => openRow(canvasElement),
});

export const Compact = meta.story({
  loaders: [world()],
  globals: COMPACT,
  play: ({ canvasElement }) => openRow(canvasElement),
});

export const NavigationDrawer = meta.story({
  loaders: [world()],
  globals: COMPACT,
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    const page = inPage(canvasElement);
    await userEvent.click(page.getByRole('button', { name: 'Navigation' }));
    await page.findByRole('dialog');
  },
});

export const Loading = meta.story({ loaders: [world({ scene: 'loading', latencyMs: NEVER_MS })] });

export const LoadError = meta.story({
  loaders: [world({ scene: 'error' })],
  play: async ({ canvasElement }) => {
    await inPage(canvasElement).findByRole('button', { name: 'Retry' }, { timeout: 5000 });
  },
});

export const Empty = meta.story({
  loaders: [world({ scene: 'empty' })],
  play: ({ canvasElement }) => settled(canvasElement),
});

export const LongContent = meta.story({
  loaders: [world({ scene: 'long' })],
  globals: COMPACT,
  play: ({ canvasElement }) => openRow(canvasElement),
});

export const ConversationTruncated = meta.story({
  loaders: [world({ scene: 'truncated' })],
  play: ({ canvasElement }) => openRow(canvasElement),
});

export const ConversationError = meta.story({
  loaders: [world({ scene: 'tail-error' })],
  play: async ({ canvasElement }) => {
    await settled(canvasElement);
    await inPage(canvasElement).findByText(/Synthetic conversation request failed/, undefined, {
      timeout: 5000,
    });
  },
});

export const ConversationUnavailable = meta.story({
  loaders: [world({ scene: 'tail-unavailable' })],
  play: ({ canvasElement }) => settled(canvasElement),
});

export const DecisionWithUndo = meta.story({
  loaders: [world({ latencyMs: 0 })],
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('{Shift>}e{/Shift}');
    await inPage(canvasElement).findByRole('button', { name: 'Undo' });
  },
});

export const ConfirmBatchArchive = meta.story({
  loaders: [world()],
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('xjx{Shift>}e{/Shift}');
    await inPage(canvasElement).findByRole('alertdialog');
  },
});

export const SnoozeDialog = meta.story({
  loaders: [world()],
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('h');
    await inPage(canvasElement).findByRole('dialog');
  },
});

export const AgentPicker = meta.story({
  loaders: [world()],
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('t');
    await inPage(canvasElement).findByRole('dialog');
  },
});

export const CommandPalette = meta.story({
  loaders: [world()],
  play: async ({ canvasElement }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('{Meta>}k{/Meta}');
    await inPage(canvasElement).findByRole('dialog');
  },
});

export const FinishingOverlay = meta.story({
  loaders: [world({}, true)],
  parameters: {
    docs: { description: { story: 'Decisions never settle, so the overlay stays open.' } },
  },
  play: async ({ canvasElement, loaded }) => {
    await openRow(canvasElement);
    await userEvent.keyboard('{Shift>}e{/Shift}');
    (loaded.api as MemoryApi).requestClose();
    await waitFor(() => inPage(canvasElement).getByText(/Finishing/), { timeout: 5000 });
  },
});
