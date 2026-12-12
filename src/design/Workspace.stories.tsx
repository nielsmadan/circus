import preview from '../../.storybook/preview';
import type { WorkspaceDestination } from '../workspace';
import { AppScene, goTo, world } from './scenes';

const meta = preview.meta({
  title: 'Screens/Workspace',
  render: (_args, { loaded }) => <AppScene loaded={loaded} />,
});

function visit(destination: WorkspaceDestination) {
  return ({ canvasElement }: { canvasElement: HTMLElement }) => goTo(canvasElement, destination);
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
