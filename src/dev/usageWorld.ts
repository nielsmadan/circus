import type {
  Account,
  ActivityRow,
  ProviderResult,
  QuotaWindow,
  RemoteReport,
  ReportMode,
  ResultData,
  ResultScope,
  UsageAccountCode,
  UsageAccountOutcome,
  UsageAccounts,
  UsageDiagnostic,
  UsageGrouping,
  UsageLocal,
  UsageLocalRequest,
  UsageLocalRow,
  UsageSubscriptionRequest,
  UsageTokenRequest,
} from '../api/types';
import { DAY_MS } from '../localDay';
import { accountRef, CLAUDE_ID, makeProviderSetups } from '../test/usageSeed';
import { isoDay } from '../lib/isoDay';

export interface UsageWorld {
  readonly accounts: readonly Account[];
  readonly fetched: Readonly<Record<string, string>>;
  readonly serial: number;
}

interface Settled<T> {
  readonly world: UsageWorld;
  readonly value: T;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const CAPTURE_STALE_MS = 10 * MINUTE_MS;
const RETRY_MS = 5 * MINUTE_MS;
const MAX_LABEL = 64;
const MAX_SECRET = 4096;
const ACCOUNT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SECRET = /^[\x21\x23-\x5b\x5d-\x7e]+$/;
const LOCAL_DAYS_WITHOUT_START = 90;
const LOCAL_SOURCES = ['claude', 'codex', 'droid'];

const CODEX_ID = 'codex-8a41d0c6e2b9';
const DROID_ID = 'a1b2c3d4e5f60718';
const VERCEL_ID = 'b2c3d4e5f6071829';
const OPENROUTER_ID = 'openrouter-5c7e90ab1d34';
const SECOND_CODEX_ID = '0f1e2d3c4b5a6978';
const TEAM_ID = '9a8b7c6d5e4f3021';

const RATE_LIMITED_ID = DROID_ID;

function account(fields: Partial<Account> & Pick<Account, 'id' | 'label' | 'provider'>): Account {
  const detected = fields.origin === 'detected';
  return {
    origin: 'added',
    scope: fields.provider === 'openrouter' ? 'token' : 'subscription',
    credential: 'token',
    signed_in: null,
    hidden: false,
    created_at: detected ? null : '2026-11-20T09:00:00+00:00',
    ...fields,
  };
}

export function seedUsageWorld(nowMs: number): UsageWorld {
  const at = (ageMs: number) => new Date(nowMs - ageMs).toISOString();
  return {
    accounts: [
      account({
        id: CLAUDE_ID,
        label: 'Claude Code',
        provider: 'claude',
        origin: 'detected',
        credential: 'claude_profile',
      }),
      account({
        id: CODEX_ID,
        label: 'Codex',
        provider: 'codex',
        origin: 'detected',
        credential: 'codex_home',
        signed_in: true,
      }),
      account({
        id: SECOND_CODEX_ID,
        label: 'Second home',
        provider: 'codex',
        credential: 'codex_home',
        signed_in: false,
      }),
      account({ id: DROID_ID, label: 'Factory key', provider: 'droid' }),
      account({ id: VERCEL_ID, label: 'Vercel key', provider: 'vercel-token-pass' }),
      account({
        id: OPENROUTER_ID,
        label: 'OpenRouter (environment)',
        provider: 'openrouter',
        origin: 'detected',
        credential: 'environment',
      }),
      account({ id: TEAM_ID, label: 'Team key', provider: 'openrouter' }),
    ],
    fetched: {
      [CLAUDE_ID]: at(90_000),
      [CODEX_ID]: at(20 * MINUTE_MS),
      [DROID_ID]: at(2 * HOUR_MS),
      [VERCEL_ID]: at(15 * MINUTE_MS),
      [OPENROUTER_ID]: at(10 * MINUTE_MS),
    },
    serial: 0,
  };
}

const PROVIDER_ORDER = [
  'claude',
  'codex',
  'droid',
  'opencode-go',
  'vercel-token-pass',
  'openrouter',
];

function ordered(accounts: readonly Account[]): Account[] {
  const rank = (entry: Account) => PROVIDER_ORDER.indexOf(entry.provider);
  return [...accounts].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(a.origin !== 'detected') - Number(b.origin !== 'detected') ||
      a.label.localeCompare(b.label),
  );
}

export function listAccounts(world: UsageWorld, all: boolean): UsageAccounts {
  return {
    version: 1,
    kind: 'usage_accounts',
    accounts: ordered(world.accounts).filter((entry) => all || !entry.hidden),
    providers: makeProviderSetups(),
  };
}

function refusal(code: UsageAccountCode, message: string): UsageAccountOutcome {
  return { version: 1, kind: 'usage_account', status: 'refused', account: null, code, message };
}

function accepted(entry: Account, message: string): UsageAccountOutcome {
  return {
    version: 1,
    kind: 'usage_account',
    status: 'ok',
    account: entry,
    code: 'ok',
    message,
  };
}

function labelProblem(label: string): boolean {
  return (
    [...label].length < 1 ||
    [...label].length > MAX_LABEL ||
    label.startsWith('-') ||
    label !== label.trim() ||
    /[\p{C}\p{Z}]/u.test(label.replaceAll(' ', ''))
  );
}

function secretRefusal(
  fields: readonly string[],
  given: Readonly<Record<string, string>>,
  kept: readonly string[],
  requiredNames: readonly string[],
): UsageAccountOutcome | null {
  if (Object.keys(given).some((name) => !fields.includes(name))) {
    return refusal('invalid_input', 'The request names a field this provider does not take.');
  }
  if (Object.values(given).some((value) => value.length > MAX_SECRET || !SECRET.test(value))) {
    return refusal('invalid_secret', 'A secret is not in the accepted form.');
  }
  const present = [...Object.keys(given), ...kept];
  if (requiredNames.some((name) => !present.includes(name)) || present.length === 0) {
    return refusal('missing_secret', 'A required secret is missing.');
  }
  return null;
}

function presentSecrets(secrets: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(secrets).filter(([, value]) => value !== ''));
}

function findAccount(
  world: UsageWorld,
  id: string,
): { entry: Account } | { refused: UsageAccountOutcome } {
  if (!ACCOUNT_ID.test(id)) return { refused: refusal('invalid_account_id', 'Not an account id.') };
  const entry = world.accounts.find((candidate) => candidate.id === id);
  return entry === undefined
    ? { refused: refusal('unknown_account', 'No account has that id.') }
    : { entry };
}

function addedId(provider: string, label: string, serial: number): string {
  const text = `${provider}/${label}/${serial}`;
  const hash = [...text].reduce((h, char) => Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0, 1);
  return `${hash.toString(16).padStart(8, '0')}${serial.toString(16).padStart(8, '0')}`;
}

export function addAccount(
  world: UsageWorld,
  request: { provider: string; label: string; secrets: Readonly<Record<string, string>> },
  nowMs: number,
): Settled<UsageAccountOutcome> {
  const setup = makeProviderSetups().find((candidate) => candidate.provider === request.provider);
  const refuse = (outcome: UsageAccountOutcome) => ({ world, value: outcome });
  if (setup === undefined) {
    return refuse(refusal('unknown_provider', 'Accounts cannot be added for this provider.'));
  }
  if (labelProblem(request.label)) {
    return refuse(refusal('invalid_label', 'That label is not allowed.'));
  }
  if (setup.credential === 'token') {
    const refused = secretRefusal(
      setup.fields.map((field) => field.name),
      presentSecrets(request.secrets),
      [],
      setup.fields.filter((field) => !field.optional).map((field) => field.name),
    );
    if (refused !== null) return refuse(refused);
  }
  const taken = world.accounts.some(
    (entry) =>
      entry.provider === request.provider &&
      entry.label.toLowerCase() === request.label.toLowerCase(),
  );
  if (taken) {
    return refuse(refusal('duplicate_label', 'Another account of this provider has that label.'));
  }
  const added = account({
    id: addedId(request.provider, request.label, world.serial),
    label: request.label,
    provider: request.provider,
    credential: setup.credential,
    signed_in: setup.credential === 'codex_home' ? false : null,
    created_at: new Date(nowMs).toISOString(),
  });
  return {
    world: { ...world, accounts: [...world.accounts, added], serial: world.serial + 1 },
    value: accepted(added, `added ${added.label} (${added.id})`),
  };
}

export function updateAccount(
  world: UsageWorld,
  request: { id: string; secrets: Readonly<Record<string, string>> },
): UsageAccountOutcome {
  const found = findAccount(world, request.id);
  if ('refused' in found) return found.refused;
  const { entry } = found;
  if (entry.origin !== 'added' || entry.credential !== 'token') {
    return refusal('not_updatable', 'Only added key accounts take replacement secrets.');
  }
  const setup = makeProviderSetups().find((candidate) => candidate.provider === entry.provider);
  const given = presentSecrets(request.secrets);
  const refused = secretRefusal(
    (setup?.fields ?? []).map((field) => field.name),
    given,
    (setup?.fields ?? []).map((field) => field.name),
    [],
  );
  if (refused !== null) return refused;
  if (Object.keys(given).length === 0) {
    return refusal('missing_secret', 'There is no replacement secret.');
  }
  return accepted(entry, `updated ${entry.label}`);
}

export function removeAccount(world: UsageWorld, id: string): Settled<UsageAccountOutcome> {
  const found = findAccount(world, id);
  if ('refused' in found) return { world, value: found.refused };
  const { entry } = found;
  if (entry.origin === 'detected') {
    const hidden = { ...entry, hidden: true };
    return {
      world: { ...world, accounts: world.accounts.map((a) => (a.id === id ? hidden : a)) },
      value: accepted(hidden, `hid ${entry.label}`),
    };
  }
  const fetched = Object.fromEntries(Object.entries(world.fetched).filter(([key]) => key !== id));
  return {
    world: { ...world, accounts: world.accounts.filter((a) => a.id !== id), fetched },
    value: accepted(entry, `removed ${entry.label}`),
  };
}

export function unhideAccount(world: UsageWorld, id: string): Settled<UsageAccountOutcome> {
  const found = findAccount(world, id);
  if ('refused' in found) return { world, value: found.refused };
  const shown = { ...found.entry, hidden: false };
  return {
    world: { ...world, accounts: world.accounts.map((a) => (a.id === id ? shown : a)) },
    value: accepted(shown, `showed ${shown.label}`),
  };
}

export function signInAccount(world: UsageWorld, id: string): UsageWorld {
  return {
    ...world,
    accounts: world.accounts.map((entry) =>
      entry.id === id && entry.credential === 'codex_home' ? { ...entry, signed_in: true } : entry,
    ),
  };
}

function windowsFor(provider: string, nowMs: number): QuotaWindow[] {
  const reset = (ms: number) => new Date(nowMs + ms).toISOString();
  const window = (
    key: string,
    label: string,
    percent: number | null,
    minutes: number | null,
    resetMs: number,
  ): QuotaWindow => ({
    key,
    label,
    used_percent: percent,
    duration_minutes: minutes,
    resets_at: reset(resetMs),
  });
  switch (provider) {
    case 'codex':
      return [
        window('primary', '5-hour', 27, 300, 3 * HOUR_MS),
        window('secondary', 'Weekly', 61, 10_080, 2 * DAY_MS),
      ];
    case 'droid':
      return [
        window('standard:fiveHour', 'Standard 5-hour', 18, 300, 4 * HOUR_MS),
        window('standard:weekly', 'Standard weekly', 35, 10_080, 3 * DAY_MS),
        window('core:fiveHour', 'Droid Core 5-hour', 72, 300, 2 * HOUR_MS),
        window('core:monthly', 'Droid Core monthly', 44, null, 12 * DAY_MS),
      ];
    case 'opencode-go':
      return [
        window('rolling', 'Rolling', 12, 300, 4 * HOUR_MS),
        window('weekly', 'Weekly', 48, 10_080, 4 * DAY_MS),
        window('monthly', 'Monthly', 30, null, 20 * DAY_MS),
      ];
    case 'vercel-token-pass':
      return [
        window('rolling', '5-hour', 36, 300, 2 * HOUR_MS),
        window('monthly', 'Monthly', null, null, 18 * DAY_MS),
      ];
    default:
      return [
        window('five_hour', '5-hour', 42, 300, HOUR_MS),
        window('seven_day', 'Weekly', 10, 10_080, 5 * DAY_MS),
      ];
  }
}

function planFor(provider: string): string | null {
  return (
    {
      codex: 'pro',
      droid: 'Standard',
      'opencode-go': 'Go',
      'vercel-token-pass': 'Token Pass',
    }[provider] ?? null
  );
}

function failure(code: string, retryAt: string | null = null): UsageDiagnostic {
  return { code, message: `${code} (fake)`, retry_at: retryAt };
}

function baseResult(
  entry: Account,
  scope: ResultScope,
  fields: Partial<ProviderResult>,
): ProviderResult {
  return {
    provider: entry.provider,
    scope,
    account: accountRef(entry),
    identity: null,
    status: 'ok',
    fetched_at: null,
    cached: false,
    stale: false,
    data: null,
    diagnostic: null,
    ...fields,
  };
}

interface Fetched {
  readonly results: ProviderResult[];
  readonly fetched: string | null;
}

function remote(
  entry: Account,
  scopes: readonly ResultScope[],
  mode: ReportMode,
  world: UsageWorld,
  nowMs: number,
  dataFor: (scope: ResultScope) => ResultData,
): Fetched {
  const saved = world.fetched[entry.id] ?? null;
  const now = new Date(nowMs).toISOString();
  const each = (build: (scope: ResultScope) => Partial<ProviderResult>) =>
    scopes.map((scope) => baseResult(entry, scope, build(scope)));
  const fresh = each((scope) => ({ fetched_at: now, data: dataFor(scope) }));
  const cachedHit = each((scope) => ({
    fetched_at: saved,
    cached: true,
    data: dataFor(scope),
  }));
  if (mode === 'cached') {
    return saved === null
      ? {
          results: each(() => ({ status: 'uncached', diagnostic: failure('cache_miss') })),
          fetched: saved,
        }
      : { results: cachedHit, fetched: saved };
  }
  if (mode === 'default' && saved !== null) return { results: cachedHit, fetched: saved };
  if (entry.id === RATE_LIMITED_ID) {
    const limited = failure('rate_limited', new Date(nowMs + RETRY_MS).toISOString());
    return {
      results: each((scope) => ({
        status: 'error',
        fetched_at: saved,
        cached: saved !== null,
        stale: saved !== null,
        data: saved === null ? null : dataFor(scope),
        diagnostic: limited,
      })),
      fetched: saved,
    };
  }
  return { results: fresh, fetched: now };
}

function withFetched(world: UsageWorld, id: string, fetched: string | null): UsageWorld {
  return fetched === null || world.fetched[id] === fetched
    ? world
    : { ...world, fetched: { ...world.fetched, [id]: fetched } };
}

function topDiagnostic(
  kind: 'subscription' | 'token',
  code: string,
  entry: Account | null,
): RemoteReport {
  return {
    version: 1,
    kind,
    account: entry === null ? null : accountRef(entry),
    diagnostic: failure(code),
    results: [],
  };
}

function reportAccount(
  world: UsageWorld,
  id: string,
  kind: 'subscription' | 'token',
): { entry: Account } | { report: RemoteReport } {
  if (!ACCOUNT_ID.test(id)) return { report: topDiagnostic(kind, 'invalid_account_id', null) };
  const entry = world.accounts.find((candidate) => candidate.id === id);
  if (entry === undefined) return { report: topDiagnostic(kind, 'unknown_account', null) };
  if ((entry.scope === 'token') !== (kind === 'token')) {
    return { report: topDiagnostic(kind, 'wrong_scope', entry) };
  }
  return { entry };
}

export function subscriptionReport(
  world: UsageWorld,
  request: UsageSubscriptionRequest,
  nowMs: number,
): Settled<RemoteReport> {
  const found = reportAccount(world, request.account, 'subscription');
  if ('report' in found) return { world, value: found.report };
  const { entry } = found;
  const report = (results: ProviderResult[]): RemoteReport => ({
    version: 1,
    kind: 'subscription',
    account: accountRef(entry),
    diagnostic: null,
    results,
  });
  if (entry.credential === 'claude_profile') {
    const captured = world.fetched[entry.id] ?? null;
    if (captured === null) {
      const missing = baseResult(entry, 'subscription', {
        status: 'not_configured',
        diagnostic: failure('no_capture'),
      });
      return { world, value: report([missing]) };
    }
    const stale = nowMs - Date.parse(captured) > CAPTURE_STALE_MS;
    const result = baseResult(entry, 'subscription', {
      fetched_at: captured,
      cached: true,
      stale,
      data: { plan: null, account_label: null, windows: windowsFor('claude', nowMs) },
    });
    return { world, value: report([result]) };
  }
  if (entry.credential === 'codex_home' && entry.signed_in === false) {
    const result = baseResult(entry, 'subscription', {
      status: 'not_configured',
      diagnostic: failure('not_signed_in'),
    });
    return { world, value: report([result]) };
  }
  const { results, fetched } = remote(
    entry,
    ['subscription'],
    request.mode ?? 'default',
    world,
    nowMs,
    () => ({
      plan: planFor(entry.provider),
      account_label: null,
      windows: windowsFor(entry.provider, nowMs),
    }),
  );
  return { world: withFetched(world, entry.id, fetched), value: report(results) };
}

function activityRows(until: number, days: number): ActivityRow[] {
  const models = [
    ['anthropic/claude-sonnet-5.5', 'Anthropic', 1000, 200, 0.42],
    ['openai/gpt-5.5', 'OpenAI', 800, 150, 0.31],
  ] as const;
  return Array.from({ length: days }, (_, back) => back).flatMap((back) =>
    models.map(([model, provider, prompt, completion, usd], index) => ({
      date: isoDay(until - back),
      model,
      model_permaslug: `${model}-20261001`,
      provider_name: provider,
      endpoint_id: `ep-${index + 1}`,
      prompt_tokens: prompt + back * 40,
      completion_tokens: completion + back * 10,
      cached_tokens: 0,
      reasoning_tokens: 0,
      requests: 3 + back,
      usage_usd: Math.round((usd + back * 0.03) * 100) / 100,
      byok_usage_usd: 0,
    })),
  );
}

export function tokenReport(
  world: UsageWorld,
  request: UsageTokenRequest,
  nowMs: number,
): Settled<RemoteReport> {
  const found = reportAccount(world, request.account, 'token');
  if ('report' in found) return { world, value: found.report };
  const { entry } = found;
  const wanted = request.report ?? 'all';
  const scopes: ResultScope[] = wanted === 'all' ? ['key', 'activity', 'credits'] : [wanted];
  const days = request.days ?? 30;
  const until = Math.floor(nowMs / DAY_MS) - 1;
  const dataFor = (scope: ResultScope): ResultData => {
    switch (scope) {
      case 'key':
        return {
          usage_usd: 12.5,
          usage_daily_usd: 0.5,
          usage_weekly_usd: 3,
          usage_monthly_usd: 9,
          byok_usage_usd: 0,
          byok_usage_daily_usd: 0,
          byok_usage_weekly_usd: 0,
          byok_usage_monthly_usd: 0,
          limit_usd: 50,
          limit_remaining_usd: 37.5,
          limit_reset: 'monthly',
          include_byok_in_limit: false,
        };
      case 'activity':
        return {
          since: isoDay(until - days + 1),
          until: isoDay(until),
          timezone: 'UTC',
          account_scope: 'Management key scope (account or workspace)',
          rows: activityRows(until, days),
        };
      default:
        return { total_credits_usd: 20, total_usage_usd: 7.25, balance_usd: 12.75 };
    }
  };
  const { results, fetched } = remote(
    entry,
    scopes,
    request.mode ?? 'default',
    world,
    nowMs,
    dataFor,
  );
  return {
    world: withFetched(world, entry.id, fetched),
    value: {
      version: 1,
      kind: 'token',
      account: accountRef(entry),
      diagnostic: null,
      results,
    },
  };
}

const LOCAL_GROUPS: Record<Exclude<UsageGrouping, 'day'>, readonly string[]> = {
  project: ['circus', 'ringleader', 'notes', 'dotfiles'],
  repo: ['github.com/acme/circus', 'github.com/acme/ringleader', '/Users/sam/notes'],
  model: ['claude-sonnet-5.5', 'gpt-5.5', 'claude-haiku-4.5'],
  session: ['claude-code:7f3a', 'codex:b21c', 'claude-code:09de', 'droid:4a77', 'codex:e5d1'],
  source: LOCAL_SOURCES,
};

function dayTokens(dayNumber: number): number {
  return 40_000 + ((dayNumber * 7919) % 9) * 22_000 + (dayNumber % 7 === 0 ? 0 : 61_000);
}

function weightedSplit(total: number, keys: readonly string[]): number[] {
  const weights = keys.map((_, index) => keys.length - index);
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((weight) => Math.floor((total * weight) / sum));
  const [first = 0, ...rest] = parts;
  return [first + total - parts.reduce((a, b) => a + b, 0), ...rest];
}

function localRow(key: string, tokens: number): UsageLocalRow {
  return {
    key,
    tokens,
    records: Math.max(1, Math.round(tokens / 9_000)),
    cost: Math.round(tokens * 0.0000031 * 100) / 100,
  };
}

export function localUsage(request: UsageLocalRequest, nowMs: number): UsageLocal {
  const today = Math.floor(nowMs / DAY_MS);
  const start =
    request.since === null
      ? today - LOCAL_DAYS_WITHOUT_START + 1
      : Math.min(today, Date.parse(`${request.since}T00:00:00Z`) / DAY_MS);
  const days = Array.from({ length: today - start + 1 }, (_, index) => start + index);
  const perDay = Object.fromEntries(days.map((day) => [isoDay(day), dayTokens(day)]));
  const total = Object.values(perDay).reduce((a, b) => a + b, 0);
  const keyed: [string, number][] =
    request.by === 'day'
      ? Object.entries(perDay)
      : (() => {
          const keys = LOCAL_GROUPS[request.by];
          const split = weightedSplit(total, keys);
          return keys.map((key, index): [string, number] => [key, split[index] ?? 0]);
        })();
  const rows = keyed
    .map(([key, tokens]) => localRow(key, tokens))
    .sort((a, b) => b.tokens - a.tokens || a.key.localeCompare(b.key));
  return {
    version: 1,
    kind: 'usage_local',
    since: request.since,
    until: null,
    sources: LOCAL_SOURCES,
    total_tokens: total,
    total_cost: Math.round(total * 0.0000031 * 100) / 100,
    cost_partial: false,
    by: request.by,
    per_day: perDay,
    rows,
  };
}
