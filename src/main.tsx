import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createCircusApi, type CircusApi } from './api/client';
import type { ListResponse, SetupStatus } from './api/types';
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
  const [{ createMemoryApi }, { keepEvery, snoozeEvery, syntheticRows }, golden] =
    await Promise.all([
      import('./dev/memoryApi'),
      import('./dev/synthetic'),
      import('./test/golden/contract-list.json'),
    ]);
  const env = import.meta.env;
  const nowMs = Date.now();
  const visual = env.VITE_FAKE_FIXTURE === 'visual' ? await import('./dev/visualFixture') : null;
  const scene = visual === null ? null : new URLSearchParams(location.search).get('scene');
  const rows = syntheticRows(scene === 'empty' ? 0 : Number(env.VITE_FAKE_ROWS ?? 2000), nowMs);
  const base = golden.default as unknown as ListResponse;
  const seed: ListResponse = {
    ...base,
    ...(scene === 'empty' ? { roundup: { ...base.roundup, stale: false } } : {}),
    ...snoozeEvery(
      keepEvery(visual === null ? rows : visual.visualRows(rows, nowMs, scene), 50, nowMs),
      100,
      nowMs,
    ),
  };
  const latency = Number(env.VITE_FAKE_LATENCY_MS ?? 150);
  const fake = createMemoryApi(seed, {
    latencyMs: scene === 'loading' ? Math.max(latency, 3000) : latency,
    cache: env.VITE_FAKE_CACHE !== '0' && scene !== 'loading' && scene !== 'error',
    ...(env.VITE_FAKE_SETUP === undefined
      ? {}
      : { setup: env.VITE_FAKE_SETUP as SetupStatus['state'], onboarded: false }),
  });
  const api = visual === null ? fake : visual.visualApi(fake, scene);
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
