import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecideRequest, SessionRow } from '../api/types';
import { makeKeptRow, makeList, makeRow, makeSnoozedRow } from '../test/fixtures';
import { createMemoryApi } from './memoryApi';

const rowA = makeRow({ id: 'claude-code:a', session_id: 'a', last_prompt: 'fix the login flake' });
const rowEmpty = makeRow({
  id: 'claude-code:e',
  session_id: 'e',
  project_short: '…/work/proj-00',
});
const rowOther = makeRow({ id: 'codex:o', session_id: 'o', project_short: '…/work/proj-01' });
const seed = makeList([rowA, rowEmpty, rowOther]);

function request(row: SessionRow, overrides: Partial<DecideRequest> = {}): DecideRequest {
  return {
    action: 'archive',
    id: row.id,
    mtime: row.mtime,
    fingerprint: row.file_fingerprint,
    until: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 16, 14, 30));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createMemoryApi', () => {
  it('answers a scan with the current list and a scan summary', async () => {
    const api = createMemoryApi(seed, { latencyMs: 150 });
    const scan = api.scan();
    await vi.advanceTimersByTimeAsync(300);
    const doc = await scan;
    expect(doc.kind).toBe('list');
    expect(doc.sessions.map((row) => row.id)).toEqual([rowA.id, rowEmpty.id, rowOther.id]);
    expect(doc.scan).toEqual({
      scanned_at: doc.generated_at,
      added: 0,
      removed: 0,
      unavailable_sources: [],
    });
  });

  it('returns tails in request order after the latency', async () => {
    const api = createMemoryApi(seed, { latencyMs: 150 });
    let settled = false;
    const tails = api.tails([rowA.id, 'claude-code:nope']).then((doc) => {
      settled = true;
      return doc;
    });
    await vi.advanceTimersByTimeAsync(149);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const [first, second] = (await tails).items;
    expect(first).toMatchObject({ id: rowA.id, mtime: rowA.mtime, unavailable: null });
    expect(first?.text).toContain('## USER\nfix the login flake');
    expect(first?.text.length).toBeGreaterThan(11_000);
    expect(second).toEqual({
      id: 'claude-code:nope',
      text: '',
      max_chars: 50_000,
      truncated: false,
      unavailable: 'no longer in the registry',
      mtime: null,
      file_fingerprint: null,
    });
  });

  it('serves the cached seed after 5 ms', async () => {
    const api = createMemoryApi(seed);
    const cached = api.cachedList();
    await vi.advanceTimersByTimeAsync(5);
    const list = await cached;
    expect(list?.sessions.map((row) => row.id)).toEqual([rowA.id, rowEmpty.id, rowOther.id]);
    expect(list?.generated_at).toBe(new Date(Date.now() - 3_600_000).toISOString());
  });

  it('has no cache when disabled', async () => {
    const api = createMemoryApi(seed, { cache: false });
    const cached = api.cachedList();
    await vi.advanceTimersByTimeAsync(5);
    expect(await cached).toBeNull();
  });

  it('archives a valid row and drops it from the next list', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const decided = api.decide(request(rowA));
    await vi.advanceTimersByTimeAsync(10);
    expect(await decided).toMatchObject({ status: 'ok', wrote: true, action: 'archive' });
    const listed = api.list();
    await vi.advanceTimersByTimeAsync(10);
    const list = await listed;
    expect(list.sessions.map((row) => row.id)).toEqual([rowEmpty.id, rowOther.id]);
    expect(list.registry).toBe('/fake/world/xdg-data/ringleader/registry.json');
  });

  it('refuses an archive with a stale mtime', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const decided = api.decide(request(rowA, { mtime: '2026-01-01T00:00:00+00:00' }));
    await vi.advanceTimersByTimeAsync(10);
    expect(await decided).toMatchObject({
      status: 'refused',
      reason: 'changed since you looked',
      wrote: false,
    });
  });

  it('finds nothing worth harvesting in proj-00', async () => {
    const api = createMemoryApi(seed, { harvestDelayMs: 1_500 });
    const decided = api.decide(request(rowEmpty, { action: 'harvest' }));
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await decided).toMatchObject({ status: 'empty', wrote: false });
  });

  it('keeps going on a running row, as ringleader does not revalidate it', async () => {
    const running = makeRow({ id: 'claude-code:r', running: true });
    const api = createMemoryApi(makeList([running]), { latencyMs: 10 });
    const archive = api.decide(request(running));
    const keepGoing = api.decide(request(running, { action: 'keep_going' }));
    await vi.advanceTimersByTimeAsync(10);
    expect((await archive).status).toBe('refused');
    expect((await keepGoing).status).toBe('ok');
  });

  async function decided(api: ReturnType<typeof createMemoryApi>, req: DecideRequest) {
    const pending = api.decide(req);
    await vi.advanceTimersByTimeAsync(2_000);
    return pending;
  }

  async function listed(api: ReturnType<typeof createMemoryApi>) {
    const pending = api.list();
    await vi.advanceTimersByTimeAsync(2_000);
    return pending;
  }

  it('moves a kept row into the kept list and an unkept one back to the inbox', async () => {
    const snoozed = makeRow({
      id: 'claude-code:z',
      snoozed_at: '2026-10-10T09:00:00+00:00',
      snoozed_until: '2026-10-12T09:00:00+00:00',
      reviewed_at_mtime: '2026-10-10T09:00:00+00:00',
      badges: ['snoozed'],
    });
    const api = createMemoryApi(makeList([rowA, snoozed]), { latencyMs: 10 });
    const keptAt = new Date(Date.now() + 10).toISOString();
    expect(await decided(api, request(snoozed, { action: 'keep' }))).toMatchObject({
      status: 'ok',
      wrote: true,
    });
    const afterKeep = await listed(api);
    expect(afterKeep.sessions.map((row) => row.id)).toEqual([rowA.id]);
    expect(afterKeep.kept).toEqual([
      expect.objectContaining({
        id: snoozed.id,
        decision: 'keep',
        kept_at: keptAt,
        badges: ['snoozed', 'kept'],
      }),
    ]);
    expect(afterKeep.home?.counts.kept).toBe(1);

    expect(await decided(api, request(snoozed, { action: 'unkeep' }))).toMatchObject({
      status: 'ok',
      action: 'unkeep',
      wrote: true,
    });
    const afterUnkeep = await listed(api);
    expect(afterUnkeep.kept).toEqual([]);
    expect(afterUnkeep.sessions.find((row) => row.id === snoozed.id)).toMatchObject({
      decision: null,
      kept_at: null,
      snoozed_at: null,
      snoozed_until: null,
      reviewed_at_mtime: null,
      badges: [],
    });
  });

  it('writes nothing when unkeeping a row that is not kept', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    expect(await decided(api, request(rowA, { action: 'unkeep' }))).toMatchObject({
      status: 'ok',
      wrote: false,
      message: `${rowA.label} is not kept`,
    });
  });

  it('fails to unkeep a session that left the registry', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const gone = makeRow({ id: 'claude-code:gone' });
    expect(await decided(api, request(gone, { action: 'unkeep' }))).toMatchObject({
      status: 'failed',
      code: 'gone',
    });
  });

  it('moves a snoozed row into the snoozed list and a woken one back to the inbox', async () => {
    const reviewed = { ...rowA, reviewed_at_mtime: rowA.mtime };
    const api = createMemoryApi(makeList([reviewed, rowOther]), { latencyMs: 10 });
    const until = '2026-10-20T09:00:00.000Z';
    expect(await decided(api, request(reviewed, { action: 'snooze', until }))).toMatchObject({
      status: 'ok',
      wrote: true,
    });
    const afterSnooze = await listed(api);
    expect(afterSnooze.sessions.map((row) => row.id)).toEqual([rowOther.id]);
    expect(afterSnooze.snoozed).toEqual([
      expect.objectContaining({ id: rowA.id, snoozed_until: until, badges: ['snoozed'] }),
    ]);

    expect(await decided(api, request(reviewed, { action: 'wake' }))).toMatchObject({
      status: 'ok',
      action: 'wake',
      wrote: true,
    });
    const afterWake = await listed(api);
    expect(afterWake.snoozed).toEqual([]);
    expect(afterWake.sessions.find((row) => row.id === rowA.id)).toMatchObject({
      snoozed_at: null,
      snoozed_until: null,
      reviewed_at_mtime: null,
      badges: [],
    });
  });

  it('writes nothing when waking a row that is not snoozed', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    expect(await decided(api, request(rowA, { action: 'wake' }))).toMatchObject({
      status: 'ok',
      wrote: false,
      message: `${rowA.label} is not snoozed`,
    });
  });

  it('fails to wake a session that left the registry', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const gone = makeRow({ id: 'claude-code:gone' });
    expect(await decided(api, request(gone, { action: 'wake' }))).toMatchObject({
      status: 'failed',
      code: 'gone',
    });
  });

  it('lists a snooze that has run out as a woken inbox row', async () => {
    const expired = makeSnoozedRow({
      id: 'claude-code:x',
      snoozed_until: '2026-10-01T09:00:00+00:00',
    });
    const api = createMemoryApi(makeList([rowA], { snoozed: [expired] }), { latencyMs: 10 });
    const list = await listed(api);
    expect(list.snoozed).toEqual([]);
    expect(list.sessions.find((row) => row.id === expired.id)).toMatchObject({ woke: true });
    expect((await decided(api, request(expired, { action: 'wake' }))).wrote).toBe(false);
  });

  it('keeps an open-ended snooze snoozed and wakes it', async () => {
    const open = makeSnoozedRow({ id: 'claude-code:open', snoozed_until: null });
    const api = createMemoryApi(makeList([rowA], { snoozed: [open] }), { latencyMs: 10 });
    expect((await listed(api)).snoozed?.map((row) => row.id)).toEqual([open.id]);
    expect((await decided(api, request(open, { action: 'wake' }))).wrote).toBe(true);
  });

  it('snoozes and wakes a kept row without moving it out of the kept list', async () => {
    const kept = makeKeptRow({ id: 'claude-code:kept' });
    const api = createMemoryApi(makeList([rowA], { kept: [kept] }), { latencyMs: 10 });
    const until = '2026-10-20T09:00:00.000Z';
    await decided(api, request(kept, { action: 'snooze', until }));
    const snoozed = await listed(api);
    expect(snoozed.snoozed).toEqual([]);
    expect(snoozed.kept).toEqual([expect.objectContaining({ id: kept.id, snoozed_until: until })]);
    expect((await decided(api, request(kept, { action: 'wake' }))).wrote).toBe(true);
    expect((await listed(api)).kept).toEqual([
      expect.objectContaining({ id: kept.id, snoozed_at: null, snoozed_until: null }),
    ]);
  });

  it('keeps a snoozed row in the kept list', async () => {
    const snoozed = makeSnoozedRow({ id: 'claude-code:sn' });
    const api = createMemoryApi(makeList([rowA], { snoozed: [snoozed] }), { latencyMs: 10 });
    expect((await decided(api, request(snoozed, { action: 'keep' }))).status).toBe('ok');
    const list = await listed(api);
    expect(list.snoozed).toEqual([]);
    expect(list.kept).toEqual([expect.objectContaining({ id: snoozed.id, decision: 'keep' })]);
  });

  it('archives a kept row out of the kept list', async () => {
    const kept = makeKeptRow({ id: 'claude-code:k' });
    const api = createMemoryApi(makeList([rowA], { kept: [kept] }), { latencyMs: 10 });
    expect((await decided(api, request(kept))).status).toBe('ok');
    const list = await listed(api);
    expect(list.kept).toEqual([]);
    expect(list.sessions.map((row) => row.id)).toEqual([rowA.id]);
  });

  it('refuses destructive actions on a session that left the registry, and fails the rest', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const gone = makeRow({ id: 'claude-code:gone', session_id: 'gone' });
    expect(await decided(api, request(gone))).toMatchObject({
      status: 'refused',
      reason: 'no longer in the registry',
      message: 'claude-code:gone: no longer in the registry',
    });
    expect(await decided(api, request(gone, { action: 'harvest' }))).toMatchObject({
      status: 'refused',
      reason: 'no longer in the registry',
      message: 'no longer in the registry',
    });
    expect(await decided(api, request(gone, { action: 'keep' }))).toMatchObject({
      status: 'failed',
      reason: null,
      message: 'claude-code:gone: no longer in the registry',
    });
  });

  it.each([null, 'fp-1', '1:2:3:4'])(
    'refuses a destructive action with fingerprint %s before reading the registry',
    async (fingerprint) => {
      const api = createMemoryApi(seed, { latencyMs: 10 });
      const gone = makeRow({ id: 'claude-code:gone' });
      for (const action of ['archive', 'delete', 'harvest'] as const) {
        expect(await decided(api, request(gone, { action, fingerprint }))).toMatchObject({
          status: 'refused',
          reason: 'changed since you looked: no fingerprint, rescan',
        });
      }
    },
  );

  it('refuses a lifecycle-blocked row first, naming the action', async () => {
    const blocked = makeRow({
      id: 'opencode:b',
      label: 'blocked',
      running: true,
      lifecycle_block:
        'cannot archive opencode session b: the source has no filesystem transcript lifecycle',
    });
    const api = createMemoryApi(makeList([blocked]), { latencyMs: 10 });
    for (const action of ['archive', 'delete', 'harvest'] as const) {
      expect(
        await decided(api, request(blocked, { action, mtime: '2026-01-01T00:00:00+00:00' })),
      ).toMatchObject({
        status: 'refused',
        reason: `cannot ${action} opencode session b: the source has no filesystem transcript lifecycle`,
      });
    }
  });

  it('refuses a changed row before a running one', async () => {
    const running = makeRow({ id: 'claude-code:r', label: 'busy', running: true });
    const api = createMemoryApi(makeList([running]), { latencyMs: 10 });
    const stale = { mtime: '2026-01-01T00:00:00+00:00' };
    expect(await decided(api, request(running, stale))).toMatchObject({
      status: 'refused',
      reason: 'changed since you looked',
      message: 'busy: changed since you looked',
    });
    expect(await decided(api, request(running, { ...stale, action: 'harvest' }))).toMatchObject({
      reason: 'changed since you looked',
      message: 'changed since you looked',
    });
  });

  it('treats unknown presence as running', async () => {
    const unknown = makeRow({ id: 'claude-code:u', label: 'unsure', running: null });
    const api = createMemoryApi(makeList([unknown]), { latencyMs: 10 });
    expect(await decided(api, request(unknown, { action: 'delete' }))).toMatchObject({
      status: 'refused',
      reason:
        "can't tell whether unsure is running — install presence with rl data presence install",
    });
  });

  it.each([
    ['2026-13-45T99:99:99+00:00', "--until is not an ISO 8601 time: '2026-13-45T99:99:99+00:00'"],
    ['2026-10-20T09:00:00', '--until needs a timezone offset'],
    ['2026-10-01T09:00:00+00:00', 'snooze time must be in the future'],
  ])('refuses a snooze until %s', async (until, reason) => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    expect(await decided(api, request(rowA, { action: 'snooze', until }))).toMatchObject({
      status: 'refused',
      reason,
    });
  });

  it('rejects a snooze without until as Rust does, and snoozes a future one', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    await expect(
      api.decide(request(rowA, { action: 'snooze', until: null })),
    ).rejects.toMatchObject({ kind: 'invalid_argument' });
    expect(
      await decided(api, request(rowA, { action: 'snooze', until: '2026-10-20T07:00:00.000Z' })),
    ).toMatchObject({ status: 'ok' });
  });

  it('invokes the registered close handler on requestClose', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const handler = vi.fn();
    const registered = api.onCloseRequested(handler);
    await vi.advanceTimersByTimeAsync(10);
    await registered;
    api.requestClose();
    expect(handler.mock.calls).toEqual([[450_000]]);
  });
});

describe('createMemoryApi refusal codes', () => {
  async function decide(api: ReturnType<typeof createMemoryApi>, req: DecideRequest) {
    const pending = api.decide(req);
    await vi.advanceTimersByTimeAsync(2_000);
    return (await pending).code;
  }

  it('codes each destructive refusal as ringleader does', async () => {
    const running = makeRow({ id: 'claude-code:r', running: true });
    const unsure = makeRow({ id: 'claude-code:u', running: null });
    const blocked = makeRow({ id: 'opencode:b', lifecycle_block: 'not a plain file' });
    const api = createMemoryApi(makeList([rowA, running, unsure, blocked]), { latencyMs: 10 });
    const gone = makeRow({ id: 'claude-code:gone' });
    expect(
      await Promise.all([
        decide(api, request(rowA, { fingerprint: null })),
        decide(api, request(gone)),
        decide(api, request(blocked)),
        decide(api, request(rowA, { mtime: '2026-01-01T00:00:00+00:00' })),
        decide(api, request(running)),
        decide(api, request(unsure)),
      ]),
    ).toEqual([
      'no_fingerprint',
      'gone',
      'lifecycle_blocked',
      'changed',
      'running',
      'presence_unknown',
    ]);
  });

  it('codes each snooze refusal', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const snooze = (until: string) => request(rowA, { action: 'snooze', until });
    expect(
      await Promise.all([
        decide(api, snooze('2026-13-45T99:99:99+00:00')),
        decide(api, snooze('2026-10-20T09:00:00')),
        decide(api, snooze('2026-10-01T09:00:00+00:00')),
      ]),
    ).toEqual(['until_invalid', 'until_naive', 'until_past']);
  });
});

describe('createMemoryApi hand-off', () => {
  const preview = async (
    api: ReturnType<typeof createMemoryApi>,
    project_key: string,
    agent: string,
  ) => {
    const pending = api.previewHandoff({ project_key, agent });
    await vi.advanceTimersByTimeAsync(10);
    return pending;
  };

  it('plans a hand-off of a project whose only session has woken from its snooze', async () => {
    const expired = makeSnoozedRow({
      id: 'claude-code:x',
      project_key: '/u/work/woken',
      snoozed_until: '2026-10-01T09:00:00+00:00',
    });
    const api = createMemoryApi(makeList([rowA], { snoozed: [expired] }), { latencyMs: 10 });
    expect(await preview(api, '/u/work/woken', 'codex')).toMatchObject({ status: 'ok' });
  });

  it('plans a hand-off of a waiting project to an installed agent', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    expect(await preview(api, rowA.project_key, 'codex')).toEqual({
      version: 1,
      kind: 'handoff',
      purpose: 'triage',
      status: 'ok',
      code: null,
      reason: null,
      source: 'codex',
      agent: 'codex',
      project_key: rowA.project_key,
      cwd: rowA.project_key,
      argv: ['codex', 'triage prompt'],
    });
  });

  it('refuses a project with nothing waiting before an agent that is not installed', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    expect(await preview(api, '/nowhere', 'pi')).toMatchObject({
      status: 'refused',
      code: 'nothing_to_triage',
      cwd: null,
      argv: null,
    });
    expect(await preview(api, rowA.project_key, 'pi')).toMatchObject({
      status: 'refused',
      code: 'agent_not_installed',
      agent: 'pi',
    });
  });

  it('launches nothing and returns the command it would run', async () => {
    const api = createMemoryApi(seed, { latencyMs: 10 });
    const launch = api.launchHandoff({ project_key: '/p', agent: 'codex' });
    await vi.advanceTimersByTimeAsync(10);
    expect(await launch).toEqual({
      command: 'rl handoff triage --project=/p --agent=codex',
      launched: false,
      via: 'iterm2',
    });
  });
});

describe('createMemoryApi setup', () => {
  const settle = async <T>(pending: Promise<T>) => {
    await vi.advanceTimersByTimeAsync(2_000);
    return pending;
  };

  it('reports the install state it was started in', async () => {
    const states = await Promise.all(
      (['missing', 'too_old', 'outdated', 'current'] as const).map((setup) =>
        settle(createMemoryApi(seed, { setup }).setupStatus()),
      ),
    );
    expect(states.map((status) => [status.state, status.installed])).toEqual([
      ['missing', null],
      ['too_old', '0.1.0'],
      ['outdated', '0.2.0'],
      ['current', '0.3.0'],
    ]);
  });

  it('installs the latest version and keeps the saved answers', async () => {
    const api = createMemoryApi(seed, { setup: 'missing', onboarded: false });
    expect(await settle(api.installRingleader())).toMatchObject({
      state: 'current',
      installed: '0.3.0',
    });
    expect(await settle(api.setupPrefs())).toEqual({ onboarded: false, prompt_updates: true });
    await settle(api.saveSetupPrefs({ onboarded: true, prompt_updates: false }));
    expect(await settle(api.setupPrefs())).toEqual({ onboarded: true, prompt_updates: false });
  });
});

describe('createMemoryApi usage', () => {
  const NOW = new Date(2026, 10, 28, 12, 0).getTime();
  const LATENCY_MS = 10;
  let api: ReturnType<typeof createMemoryApi>;

  beforeEach(() => {
    vi.setSystemTime(NOW);
    api = createMemoryApi(seed, { latencyMs: LATENCY_MS });
  });

  const run = async <T>(pending: Promise<T>) => {
    await vi.advanceTimersByTimeAsync(50);
    return pending;
  };
  const accounts = async (all = false) => (await run(api.usageAccounts({ all }))).accounts;
  const idOf = async (label: string) => {
    const found = (await accounts(true)).find((entry) => entry.label === label);
    if (found === undefined) throw new Error(`no seeded account ${label}`);
    return found.id;
  };

  it('lists the seeded accounts in provider order', async () => {
    const doc = await run(api.usageAccounts());
    expect(doc.accounts.map((a) => [a.provider, a.label, a.origin, a.credential])).toEqual([
      ['claude', 'Claude Code', 'detected', 'claude_profile'],
      ['codex', 'Codex', 'detected', 'codex_home'],
      ['codex', 'Second home', 'added', 'codex_home'],
      ['droid', 'Factory key', 'added', 'token'],
      ['vercel-token-pass', 'Vercel key', 'added', 'token'],
      ['openrouter', 'OpenRouter (environment)', 'detected', 'environment'],
      ['openrouter', 'Team key', 'added', 'token'],
    ]);
    expect(doc.accounts.find((a) => a.label === 'Second home')?.signed_in).toBe(false);
    expect(doc.providers.map((p) => p.provider)).toEqual([
      'codex',
      'droid',
      'opencode-go',
      'vercel-token-pass',
      'openrouter',
    ]);
  });

  it('reports Vercel Token Pass with a null monthly percent when granted is absent', async () => {
    const id = await idOf('Vercel key');
    const [result] = (await run(api.usageSubscription({ account: id, mode: 'cached' }))).results;
    expect(result).toMatchObject({
      status: 'ok',
      cached: true,
      data: {
        plan: 'Token Pass',
        windows: [
          expect.objectContaining({ key: 'rolling', label: '5-hour', used_percent: 36 }),
          expect.objectContaining({
            key: 'monthly',
            label: 'Monthly',
            used_percent: null,
            duration_minutes: null,
          }),
        ],
      },
    });
  });

  it('reports Claude from its capture, unchanged by a refresh', async () => {
    const id = await idOf('Claude Code');
    const first = (await run(api.usageSubscription({ account: id, mode: 'refresh' }))).results[0];
    const second = (await run(api.usageSubscription({ account: id, mode: 'refresh' }))).results[0];
    expect(first).toMatchObject({ status: 'ok', cached: true, stale: false });
    expect(second?.fetched_at).toBe(first?.fetched_at);
    expect(first?.fetched_at).toBe(new Date(NOW - 90_000).toISOString());
  });

  it('marks the Claude capture stale once it is older than ten minutes', async () => {
    const id = await idOf('Claude Code');
    vi.setSystemTime(NOW + 11 * 60_000);
    const [result] = (await run(api.usageSubscription({ account: id, mode: 'cached' }))).results;
    expect(result).toMatchObject({ status: 'ok', cached: true, stale: true });
  });

  it('moves fetched_at on a refresh and reuses the saved report otherwise', async () => {
    const id = await idOf('Codex');
    const before = (await run(api.usageSubscription({ account: id, mode: 'cached' }))).results[0];
    expect(before).toMatchObject({
      cached: true,
      fetched_at: new Date(NOW - 1_200_000).toISOString(),
    });
    vi.setSystemTime(NOW + 60_000);
    const reused = (await run(api.usageSubscription({ account: id }))).results[0];
    expect(reused?.fetched_at).toBe(before?.fetched_at);
    const issued = Date.now();
    const refreshed = (await run(api.usageSubscription({ account: id, mode: 'refresh' })))
      .results[0];
    expect(refreshed).toMatchObject({
      cached: false,
      fetched_at: new Date(issued + LATENCY_MS).toISOString(),
    });
    const after = (await run(api.usageSubscription({ account: id, mode: 'cached' }))).results[0];
    expect(after?.fetched_at).toBe(refreshed?.fetched_at);
  });

  it('answers a Codex home without a login as not signed in', async () => {
    const id = await idOf('Second home');
    const [result] = (await run(api.usageSubscription({ account: id, mode: 'refresh' }))).results;
    expect(result).toMatchObject({
      status: 'not_configured',
      data: null,
      diagnostic: { code: 'not_signed_in' },
    });
  });

  it('rate limits the Factory key on a fetch but serves its saved report cached', async () => {
    const id = await idOf('Factory key');
    const issued = Date.now();
    const [limited] = (await run(api.usageSubscription({ account: id, mode: 'refresh' }))).results;
    expect(limited).toMatchObject({
      status: 'error',
      cached: true,
      stale: true,
      diagnostic: {
        code: 'rate_limited',
        retry_at: new Date(issued + LATENCY_MS + 300_000).toISOString(),
      },
    });
    expect(limited?.data).not.toBeNull();
    const [saved] = (await run(api.usageSubscription({ account: id, mode: 'cached' }))).results;
    expect(saved).toMatchObject({ status: 'ok', cached: true, stale: false });
  });

  it('reports an account with no saved report as uncached, then fetches it', async () => {
    const id = await idOf('Team key');
    const cached = (await run(api.usageToken({ account: id, mode: 'cached' }))).results;
    expect(cached.map((r) => [r.scope, r.status, r.diagnostic?.code])).toEqual([
      ['key', 'uncached', 'cache_miss'],
      ['activity', 'uncached', 'cache_miss'],
      ['credits', 'uncached', 'cache_miss'],
    ]);
    const fetched = (await run(api.usageToken({ account: id, report: 'credits' }))).results;
    expect(fetched.map((r) => [r.scope, r.status])).toEqual([['credits', 'ok']]);
  });

  it('refuses a report for an unknown account or the wrong scope', async () => {
    const droid = await idOf('Factory key');
    const unknown = await run(api.usageSubscription({ account: 'nope' }));
    expect(unknown).toMatchObject({
      account: null,
      results: [],
      diagnostic: { code: 'unknown_account' },
    });
    const invalid = await run(api.usageSubscription({ account: '-bad' }));
    expect(invalid.diagnostic?.code).toBe('invalid_account_id');
    const wrong = await run(api.usageToken({ account: droid }));
    expect(wrong).toMatchObject({ results: [], diagnostic: { code: 'wrong_scope' } });
  });

  it('adds a key account that then reports through the same api', async () => {
    const added = await run(
      api.addUsageAccount({
        provider: 'opencode-go',
        label: 'Side',
        secrets: { api_key: 'oc-123' },
      }),
    );
    expect(added).toMatchObject({ status: 'ok', code: 'ok' });
    const id = added.account?.id ?? '';
    expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    const [result] = (await run(api.usageSubscription({ account: id }))).results;
    expect(result?.data).toMatchObject({ plan: 'Go' });
    expect((await accounts()).map((a) => a.label)).toContain('Side');
  });

  it('adds a Codex home that is not signed in', async () => {
    const added = await run(
      api.addUsageAccount({ provider: 'codex', label: 'Fresh', secrets: {} }),
    );
    expect(added.account).toMatchObject({ credential: 'codex_home', signed_in: false });
  });

  it('refuses an add the way the real list does, leaving the accounts as they were', async () => {
    const before = await accounts(true);
    const outcome = await run(
      api.addUsageAccount({ provider: 'droid', label: 'factory KEY', secrets: { api_key: 'k' } }),
    );
    expect(outcome).toMatchObject({ status: 'refused', account: null, code: 'duplicate_label' });
    expect(await accounts(true)).toEqual(before);
  });

  it('updates an added key account and refuses a detected one', async () => {
    const droid = await idOf('Factory key');
    expect(
      await run(api.updateUsageAccount({ id: droid, secrets: { api_key: 'new' } })),
    ).toMatchObject({
      status: 'ok',
      account: { id: droid },
    });
    const refused = await run(
      api.updateUsageAccount({ id: await idOf('Claude Code'), secrets: { api_key: 'x' } }),
    );
    expect(refused).toMatchObject({ status: 'refused', code: 'not_updatable' });
  });

  it('hides a removed detected account and shows it again on unhide', async () => {
    const id = await idOf('Claude Code');
    const removed = await run(api.removeUsageAccount(id));
    expect(removed).toMatchObject({ status: 'ok', account: { id, hidden: true } });
    expect((await accounts()).map((a) => a.label)).not.toContain('Claude Code');
    expect((await accounts(true)).find((a) => a.id === id)?.hidden).toBe(true);
    const shown = await run(api.unhideUsageAccount(id));
    expect(shown.account?.hidden).toBe(false);
    expect((await accounts()).map((a) => a.label)).toContain('Claude Code');
  });

  it('deletes a removed added account and then does not know it', async () => {
    const id = await idOf('Team key');
    expect((await run(api.removeUsageAccount(id))).status).toBe('ok');
    expect((await accounts(true)).map((a) => a.id)).not.toContain(id);
    expect(await run(api.removeUsageAccount(id))).toMatchObject({
      status: 'refused',
      code: 'unknown_account',
    });
    expect(await run(api.unhideUsageAccount('nope'))).toMatchObject({ code: 'unknown_account' });
  });

  it('returns the sign-in command without launching it and treats the profile as signed in', async () => {
    const id = await idOf('Second home');
    expect(await run(api.launchUsageSignIn(id))).toMatchObject({ launched: false, via: 'iterm2' });
    expect((await accounts(false)).find((a) => a.id === id)?.signed_in).toBe(true);
    expect(await run(api.usageSupported())).toBe(true);
  });

  it('groups local usage per request and ends the period today', async () => {
    const week = await run(api.usageLocal({ since: '2026-11-22', by: 'project' }));
    expect(Object.keys(week.per_day)).toEqual([
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
    ]);
    expect(week.rows.reduce((sum, row) => sum + row.tokens, 0)).toBe(week.total_tokens);
    expect(week.by).toBe('project');
    const byDay = await run(api.usageLocal({ since: '2026-11-22', by: 'day' }));
    expect(byDay.rows.map((row) => row.key).sort()).toEqual(Object.keys(byDay.per_day));
    const all = await run(api.usageLocal({ since: null, by: 'model' }));
    expect(Object.keys(all.per_day).length).toBeGreaterThan(30);
  });
});
