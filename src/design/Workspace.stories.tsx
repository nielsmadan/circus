import { userEvent, within } from 'storybook/test';
import preview from '../../.storybook/preview';
import { AppScene, settled, world } from './scenes';

const meta = preview.meta({
  title: 'Screens/Workspace',
  render: (_args, { loaded }) => <AppScene loaded={loaded} />,
});

function visit(destination: string) {
  return async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    await settled(canvasElement);
    const nav = within(canvasElement).getByRole('navigation', { name: 'Workspace' });
    await userEvent.click(within(nav).getByRole('button', { name: destination }));
  };
}

export const Overview = meta.story({ loaders: [world()], play: visit('Overview') });

export const OverviewWithoutSummary = meta.story({
  loaders: [world({ scene: 'no-home' })],
  play: visit('Overview'),
});

export const OverviewLegacyList = meta.story({
  loaders: [world({ scene: 'legacy' })],
  play: visit('Overview'),
});

export const Snoozed = meta.story({ loaders: [world()], play: visit('Snoozed') });

export const Kept = meta.story({ loaders: [world()], play: visit('Kept') });

export const Placeholder = meta.story({ loaders: [world()], play: visit('Archive') });
