import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createCircusApi, type CircusApi } from './api/client';
import type { SetupStatus } from './api/types';
import type { MemoryApi } from './dev/memoryApi';
import { createShortcutRegistry } from './shortcuts/contexts';
import { ShortcutKitProvider } from '@shortcutkit/react';
import './index.css';

declare global {
  interface Window {
    circusFake?: MemoryApi;
  }
}

async function createApi(): Promise<CircusApi> {
  if (import.meta.env.VITE_FAKE_API !== '1') return createCircusApi();
  const { createFakeWorld } = await import('./dev/fakeWorld');
  const env = import.meta.env;
  const visual = env.VITE_FAKE_FIXTURE === 'visual';
  const api = createFakeWorld(
    {
      rows: Number(env.VITE_FAKE_ROWS ?? 2000),
      latencyMs: Number(env.VITE_FAKE_LATENCY_MS ?? 150),
      cache: env.VITE_FAKE_CACHE !== '0',
      setup:
        env.VITE_FAKE_SETUP === undefined
          ? null
          : { state: env.VITE_FAKE_SETUP as SetupStatus['state'], onboarded: false },
      visual,
      scene: visual ? new URLSearchParams(location.search).get('scene') : null,
    },
    Date.now(),
  );
  window.circusFake = api;
  return api;
}

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

const [registry, api] = await Promise.all([createShortcutRegistry(), createApi()]);

createRoot(root).render(
  <StrictMode>
    <ShortcutKitProvider registry={registry}>
      <App api={api} />
    </ShortcutKitProvider>
  </StrictMode>,
);
