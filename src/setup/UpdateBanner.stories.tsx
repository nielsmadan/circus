import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import { UpdateBanner } from './UpdateBanner';

const meta = preview.meta({
  title: 'Components/UpdateBanner',
  component: UpdateBanner,
  parameters: { layout: 'padded' },
  args: {
    status: {
      state: 'outdated',
      installed: '0.2.0',
      minimum: '0.2.0',
      latest: '0.3.0',
      uv_available: true,
      can_install: true,
      latest_supports_usage: true,
    },
    updating: false,
    disabled: false,
    error: null,
    onUpdate: fn(),
    onLater: fn(),
    onStopAsking: fn(),
  },
});

export const Offered = meta.story();

export const Updating = meta.story({ args: { updating: true, disabled: true } });

export const Failed = meta.story({
  args: {
    error: {
      kind: 'rl_error',
      message: 'The update could not be installed.',
      exit_code: 1,
      stderr_tail: null,
    },
  },
});
