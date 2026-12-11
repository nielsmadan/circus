import '../scripts/design/clock.js';
import '../src/index.css';
import type { ShortcutRegistry } from '@shortcutkit/core';
import { ShortcutKitProvider } from '@shortcutkit/react';
import addonThemes, { withThemeByDataAttribute } from '@storybook/addon-themes';
import { definePreview } from '@storybook/react-vite';
import { createShortcutRegistry } from '../src/shortcuts/contexts';

const VIEWPORTS = {
  wide: {
    name: 'Wide 1440 × 960',
    styles: { width: '1440px', height: '960px' },
    type: 'desktop',
  },
  window: {
    name: 'Default window 1440 × 900',
    styles: { width: '1440px', height: '900px' },
    type: 'desktop',
  },
  compact: {
    name: 'Minimum window 900 × 560',
    styles: { width: '900px', height: '560px' },
    type: 'desktop',
  },
} as const;

export default definePreview({
  addons: [addonThemes()],
  parameters: {
    layout: 'fullscreen',
    viewport: { options: VIEWPORTS },
  },
  initialGlobals: { viewport: { value: 'wide', isRotated: false } },
  loaders: [async () => ({ registry: await createShortcutRegistry() })],
  decorators: [
    (Story, { loaded }) => (
      <ShortcutKitProvider registry={loaded.registry as ShortcutRegistry}>
        <Story />
      </ShortcutKitProvider>
    ),
    withThemeByDataAttribute({
      themes: { light: 'light', dark: 'dark' },
      defaultTheme: 'light',
      attributeName: 'data-theme',
      parentSelector: 'html',
    }),
  ],
});
