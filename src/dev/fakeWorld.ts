import type { ListResponse, SetupStatus } from '../api/types';
import golden from '../test/golden/contract-list.json';
import { createMemoryApi, type MemoryApi } from './memoryApi';
import { keepEvery, snoozeEvery, syntheticRows } from './synthetic';
import { visualApi, visualRows } from './visualFixture';

export interface FakeWorldConfig {
  readonly rows: number;
  readonly latencyMs: number;
  readonly cache: boolean;
  readonly setup: { readonly state: SetupStatus['state']; readonly onboarded: boolean } | null;
  readonly visual: boolean;
  readonly scene: string | null;
}

export function createFakeWorld(config: FakeWorldConfig, nowMs: number): MemoryApi {
  const scene = config.visual ? config.scene : null;
  const rows = syntheticRows(scene === 'empty' ? 0 : config.rows, nowMs);
  const base = golden as unknown as ListResponse;
  const seed: ListResponse = {
    ...base,
    ...(scene === 'empty' ? { roundup: { ...base.roundup, stale: false } } : {}),
    ...snoozeEvery(
      keepEvery(config.visual ? visualRows(rows, nowMs, scene) : rows, 50, nowMs),
      100,
      nowMs,
    ),
  };
  const fake = createMemoryApi(seed, {
    latencyMs: scene === 'loading' ? Math.max(config.latencyMs, 3000) : config.latencyMs,
    cache: config.cache && scene !== 'loading' && scene !== 'error',
    ...(config.setup === null
      ? {}
      : { setup: config.setup.state, onboarded: config.setup.onboarded }),
  });
  return config.visual ? visualApi(fake, scene) : fake;
}
