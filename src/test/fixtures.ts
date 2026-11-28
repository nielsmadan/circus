import type {
  Account,
  Home,
  ListResponse,
  NextStep,
  ProviderResult,
  RemoteReport,
  ScanSummary,
  SessionRow,
  SubscriptionData,
  UsageAccountOutcome,
  UsageAccounts,
  UsageDiagnostic,
  UsageLocal,
} from '../api/types';
import { accountRef, CLAUDE_ID, makeProviderSetups } from './usageSeed';

const BASE_ROW: SessionRow = {
  id: 'claude-code:s0',
  source: 'claude-code',
  agent: 'claude',
  session_id: 's0',
  label: 'fix flaky login',
  project: '/u/work/proj-00',
  project_short: '…/work/proj-00',
  project_key: '/u/work/proj-00',
  project_label: 'proj-00',
  git_project_key: null,
  git_project_label: null,
  git_branch: null,
  last_prompt: null,
  what_it_is: null,
  status: 'unclassified',
  mtime: '2026-10-10T12:00:00+00:00',
  age_days: 6,
  age_human: '6d ago',
  size_bytes: 4096,
  size_human: '4.0KB',
  message_count: 4,
  file: '/u/.claude/projects/-u-work-proj-00/s0.jsonl',
  decision: null,
  reviewed_at_mtime: null,
  snoozed_at: null,
  snoozed_until: null,
  kept_at: null,
  finish_on_exit: false,
  file_fingerprint: '1:4:4096:1791892800000000000:1791892800000000000',
  running: false,
  in_recent: true,
  woke: false,
  lifecycle_block: null,
  badges: [],
};

export function makeRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return { ...BASE_ROW, badges: [], ...overrides };
}

export function makeSnoozedRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return makeRow({
    snoozed_at: '2026-10-15T09:00:00+00:00',
    snoozed_until: '2026-10-20T09:00:00+00:00',
    in_recent: false,
    badges: ['snoozed'],
    ...overrides,
  });
}

export function makeKeptRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return makeRow({
    decision: 'keep',
    kept_at: '2026-10-01T09:00:00+00:00',
    in_recent: false,
    badges: ['kept'],
    ...overrides,
  });
}

export function makeList(
  rows: readonly SessionRow[],
  overrides: Partial<ListResponse> = {},
): ListResponse {
  return {
    version: 1,
    kind: 'list',
    generated_at: '2026-10-16T12:00:00+00:00',
    registry: '/u/.local/share/ringleader/registry.json',
    recent_days: 7,
    presence: { state: 'ok', problem: null },
    roundup: { last_at: null, age_human: null, stale: false, stale_hours: 8 },
    scan: null,
    sessions: [...rows],
    ...overrides,
  };
}

export function makeStep(
  kind: NextStep['kind'],
  overrides: { count?: number; project_key?: string; id?: string } = {},
): NextStep {
  return {
    kind,
    deletes: kind === 'roundup',
    costs_model: kind === 'roundup',
    count: null,
    project_key: null,
    id: null,
    ...overrides,
  } as NextStep;
}

export function makeHome(overrides: Partial<Home> = {}): Home {
  return {
    counts: {
      triage_total: 0,
      live: 0,
      unclassified: 0,
      blocked: 0,
      stale: 0,
      kept: 0,
      projects: 0,
      spread_projects: 0,
    },
    pending_harvests: 0,
    projects: [],
    waking_soon: [],
    in_flight: [],
    rows: [],
    next_steps: [],
    ...overrides,
  };
}

export function makeScanSummary(overrides: Partial<ScanSummary> = {}): ScanSummary {
  return {
    scanned_at: '2026-10-16T12:30:00+00:00',
    added: 0,
    removed: 0,
    unavailable_sources: [],
    ...overrides,
  };
}

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: CLAUDE_ID,
    label: 'Claude Code',
    provider: 'claude',
    origin: 'detected',
    scope: 'subscription',
    credential: 'claude_profile',
    signed_in: null,
    hidden: false,
    created_at: null,
    ...overrides,
  };
}

export function makeUsageAccounts(
  accounts: Account[] = [makeAccount()],
  overrides: Partial<UsageAccounts> = {},
): UsageAccounts {
  return {
    version: 1,
    kind: 'usage_accounts',
    accounts,
    providers: makeProviderSetups(),
    ...overrides,
  };
}

export function makeAccountOutcome(
  overrides: Partial<UsageAccountOutcome> = {},
): UsageAccountOutcome {
  return {
    version: 1,
    kind: 'usage_account',
    status: 'ok',
    account: makeAccount(),
    code: 'ok',
    message: 'done',
    ...overrides,
  };
}

export function makeUsageLocal(overrides: Partial<UsageLocal> = {}): UsageLocal {
  return {
    version: 1,
    kind: 'usage_local',
    since: '2026-11-22',
    until: null,
    sources: ['claude', 'codex'],
    total_tokens: 1917,
    total_cost: 1.25,
    cost_partial: false,
    by: 'project',
    per_day: { '2026-11-27': 670, '2026-11-28': 1247 },
    rows: [
      { key: 'alpha', tokens: 1340, records: 2, cost: 0.9 },
      { key: 'beta', tokens: 577, records: 1, cost: 0.35 },
    ],
    ...overrides,
  };
}

export function makeSubscriptionData(overrides: Partial<SubscriptionData> = {}): SubscriptionData {
  return {
    plan: null,
    account_label: null,
    windows: [
      {
        key: 'five_hour',
        label: '5-hour',
        used_percent: 42,
        duration_minutes: 300,
        resets_at: '2026-11-28T13:00:00+00:00',
      },
      {
        key: 'seven_day',
        label: 'Weekly',
        used_percent: 10,
        duration_minutes: 10080,
        resets_at: '2026-12-02T09:00:00+00:00',
      },
    ],
    ...overrides,
  };
}

export function makeResult(
  account: Account = makeAccount(),
  overrides: Partial<ProviderResult> = {},
): ProviderResult {
  return {
    provider: account.provider,
    scope: 'subscription',
    account: accountRef(account),
    identity: null,
    status: 'ok',
    fetched_at: '2026-11-28T11:59:30+00:00',
    cached: true,
    stale: false,
    data: makeSubscriptionData(),
    diagnostic: null,
    ...overrides,
  };
}

export function makeReport(
  account: Account = makeAccount(),
  results: ProviderResult[] = [makeResult(account)],
  overrides: Partial<RemoteReport> = {},
): RemoteReport {
  return {
    version: 1,
    kind: account.scope === 'token' ? 'token' : 'subscription',
    account: accountRef(account),
    diagnostic: null,
    results,
    ...overrides,
  };
}

export function makeDiagnostic(
  code: string,
  extra: Partial<UsageDiagnostic> = {},
): UsageDiagnostic {
  return { code, message: `${code} message`, retry_at: null, ...extra };
}
