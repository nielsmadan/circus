import preview from '../../.storybook/preview';
import { AppScene, world } from './scenes';

const meta = preview.meta({
  title: 'Screens/Setup',
  render: (_args, { loaded }) => <AppScene loaded={loaded} />,
});

export const FirstRun = meta.story({
  loaders: [world({ setup: { state: 'missing', onboarded: false } })],
});

export const UpdateRequired = meta.story({
  loaders: [world({ setup: { state: 'too_old', onboarded: true } })],
});

export const UpdateOffered = meta.story({
  loaders: [world({ setup: { state: 'outdated', onboarded: true } })],
});
