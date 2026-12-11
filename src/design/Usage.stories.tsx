import { userEvent, within } from 'storybook/test';
import preview from '../../.storybook/preview';
import { AppScene, inPage, settled, world } from './scenes';

const meta = preview.meta({
  title: 'Screens/Usage',
  render: (_args, { loaded }) => <AppScene loaded={loaded} />,
  loaders: [world()],
});

async function openUsage(canvasElement: HTMLElement, section: string): Promise<void> {
  await settled(canvasElement);
  const nav = within(canvasElement).getByRole('navigation', { name: 'Workspace' });
  await userEvent.click(within(nav).getByRole('button', { name: 'Usage' }));
  const tabs = await within(canvasElement).findByRole('tablist', { name: 'Usage sections' });
  await userEvent.click(within(tabs).getByRole('tab', { name: section }));
}

export const Local = meta.story({
  play: ({ canvasElement }) => openUsage(canvasElement, 'Local'),
});

export const Subscription = meta.story({
  play: ({ canvasElement }) => openUsage(canvasElement, 'Subscription'),
});

export const Token = meta.story({
  play: ({ canvasElement }) => openUsage(canvasElement, 'Token'),
});

export const AddKeyDialog = meta.story({
  play: async ({ canvasElement }) => {
    await openUsage(canvasElement, 'Token');
    await userEvent.click(await within(canvasElement).findByRole('button', { name: /Add key/ }));
    await inPage(canvasElement).findByRole('dialog');
  },
});
