import { defineMain } from '@storybook/react-vite/node';
import type { Plugin } from 'vite';

const TAILWIND_IMPORT = "@import 'tailwindcss';";

const themeToggle: Plugin = {
  name: 'circus:storybook-theme-toggle',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replace(/\?.*$/, '').endsWith('/src/index.css')) return null;
    if (!code.includes(TAILWIND_IMPORT)) {
      throw new Error('src/index.css no longer imports tailwindcss; update .storybook/main.ts');
    }
    return code.replace(
      TAILWIND_IMPORT,
      `${TAILWIND_IMPORT}
@custom-variant dark (&:where([data-theme='dark'], [data-theme='dark'] *));
:root[data-theme='light'] { color-scheme: light; }
:root[data-theme='dark'] { color-scheme: dark; }`,
    );
  },
};

export default defineMain({
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-themes'],
  core: { disableTelemetry: true },
  viteFinal: (config) => ({ ...config, plugins: [themeToggle, ...(config.plugins ?? [])] }),
});
