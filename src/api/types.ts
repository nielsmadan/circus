export const TAIL_MAX_IDS = 16;
export const TAIL_CHARS = 50_000;

export type DecisionAction =
  'harvest' | 'archive' | 'delete' | 'snooze' | 'keep' | 'keep_going' | 'unkeep' | 'wake';
export type OutcomeStatus = 'ok' | 'refused' | 'empty' | 'failed';
export type OutcomeCode =
  | 'changed'
  | 'no_fingerprint'
  | 'gone'
  | 'transcript_missing'
  | 'running'
  | 'presence_unknown'
  | 'lifecycle_blocked'
  | 'until_invalid'
  | 'until_naive'
  | 'until_past'
  | 'no_harvest_model'
  | 'harvest_failed'
  | 'failed'
  | 'other';
export type PresenceCode = 'not_installed' | 'failed';
export type Badge =
  'filtered' | 'snoozed' | 'kept' | 'finishing' | 'harvested' | 'abandoned' | 'drifted';

export interface SessionRow {
  id: string;
  source: string;
  agent: string;
  session_id: string;
  label: string;
  project: string | null;
  project_short: string;
  project_key: string;
  project_label: string;
  git_project_key: string | null;
  git_project_label: string | null;
  git_branch: string | null;
  last_prompt: string | null;
  what_it_is: string | null;
  status: string;
  mtime: string;
  age_days: number;
  age_human: string;
  size_bytes: number | null;
  size_human: string;
  message_count: number;
  file: string | null;
  decision: string | null;
  reviewed_at_mtime: string | null;
  snoozed_at: string | null;
  snoozed_until: string | null;
  kept_at: string | null;
  finish_on_exit: boolean;
  file_fingerprint: string | null;
  running: boolean | null;
  in_recent: boolean;
  woke: boolean;
  lifecycle_block: string | null;
  badges: Badge[];
}

export type NextStepKind = 'roundup' | 'woke' | 'recent' | 'publish' | 'project' | 'resume';

interface NextStepFlags {
  deletes: boolean;
  costs_model: boolean;
}

export type NextStep = NextStepFlags &
  (
    | { kind: 'roundup'; count: null; project_key: null; id: null }
    | { kind: 'woke' | 'recent' | 'publish'; count: number; project_key: null; id: null }
    | { kind: 'project'; count: number; project_key: string; id: null }
    | { kind: 'resume'; count: null; project_key: null; id: string }
  );

export interface HomeProject {
  key: string;
  label: string;
  pending: number;
  unclassified: number;
  oldest_mtime: string;
  newest_mtime: string;
}

export interface HomeCounts {
  triage_total: number;
  live: number;
  unclassified: number;
  blocked: number;
  stale: number;
  kept: number;
  projects: number;
  spread_projects: number;
}

export interface Home {
  counts: HomeCounts;
  pending_harvests: number;
  projects: HomeProject[];
  waking_soon: string[];
  in_flight: string[];
  rows: SessionRow[];
  next_steps: NextStep[];
}

export interface AgentInfo {
  source: string;
  agent: string;
  installed: boolean;
}

export interface ListResponse {
  version: 1;
  kind: 'list';
  agents?: AgentInfo[];
  home?: Home;
  generated_at: string;
  registry: string;
  recent_days: number;
  presence: { state: 'ok' | 'unknown'; problem: string | null; code?: PresenceCode | null };
  roundup: {
    last_at: string | null;
    age_human: string | null;
    stale: boolean;
    stale_hours: number;
  };
  scan?: ScanSummary | null;
  sessions: SessionRow[];
  kept?: SessionRow[];
  snoozed?: SessionRow[];
}

export interface ScanSummary {
  scanned_at: string;
  added: number;
  removed: number;
  unavailable_sources: string[];
}

export interface TailItem {
  id: string;
  text: string;
  max_chars: number;
  truncated: boolean;
  unavailable: string | null;
  mtime: string | null;
  file_fingerprint: string | null;
}

export interface TailsResponse {
  version: 1;
  kind: 'tails';
  items: TailItem[];
}

export interface DecideOutcome {
  version: 1;
  kind: 'outcome';
  action: DecisionAction;
  id: string;
  status: OutcomeStatus;
  code: OutcomeCode | null;
  reason: string | null;
  message: string;
  wrote: boolean;
  path: string | null;
  warnings: string[];
}

export const SESSION_ROW_KEYS = [
  'age_days',
  'age_human',
  'agent',
  'badges',
  'decision',
  'file',
  'file_fingerprint',
  'finish_on_exit',
  'git_branch',
  'git_project_key',
  'git_project_label',
  'id',
  'in_recent',
  'kept_at',
  'label',
  'last_prompt',
  'lifecycle_block',
  'message_count',
  'mtime',
  'project',
  'project_key',
  'project_label',
  'project_short',
  'reviewed_at_mtime',
  'running',
  'session_id',
  'size_bytes',
  'size_human',
  'snoozed_at',
  'snoozed_until',
  'source',
  'status',
  'what_it_is',
  'woke',
] as const satisfies readonly (keyof SessionRow)[];

export const LIST_RESPONSE_KEYS = [
  'agents',
  'generated_at',
  'home',
  'kept',
  'kind',
  'presence',
  'recent_days',
  'registry',
  'roundup',
  'scan',
  'sessions',
  'snoozed',
  'version',
] as const satisfies readonly (keyof ListResponse)[];

export const HOME_KEYS = [
  'counts',
  'in_flight',
  'next_steps',
  'pending_harvests',
  'projects',
  'rows',
  'waking_soon',
] as const satisfies readonly (keyof Home)[];

export const HOME_COUNT_KEYS = [
  'blocked',
  'kept',
  'live',
  'projects',
  'spread_projects',
  'stale',
  'triage_total',
  'unclassified',
] as const satisfies readonly (keyof HomeCounts)[];

export const HOME_PROJECT_KEYS = [
  'key',
  'label',
  'newest_mtime',
  'oldest_mtime',
  'pending',
  'unclassified',
] as const satisfies readonly (keyof HomeProject)[];

export const NEXT_STEP_KEYS = [
  'costs_model',
  'count',
  'deletes',
  'id',
  'kind',
  'project_key',
] as const satisfies readonly (keyof NextStep)[];

export const AGENT_INFO_KEYS = [
  'agent',
  'installed',
  'source',
] as const satisfies readonly (keyof AgentInfo)[];

export type HandoffCode = 'nothing_to_triage' | 'agent_not_installed';

interface HandoffDocument {
  version: 1;
  kind: 'handoff';
  purpose: 'triage';
  source: string;
  agent: string;
  project_key: string;
}

export type HandoffResponse = HandoffDocument &
  (
    | { status: 'ok'; code: null; reason: null; cwd: string; argv: string[] }
    | { status: 'refused'; code: HandoffCode; reason: string; cwd: null; argv: null }
  );

export const HANDOFF_RESPONSE_KEYS = [
  'agent',
  'argv',
  'code',
  'cwd',
  'kind',
  'project_key',
  'purpose',
  'reason',
  'source',
  'status',
  'version',
] as const satisfies readonly (keyof HandoffResponse)[];

export interface HandoffRequest {
  project_key: string;
  agent: string;
}

export const DECIDE_OUTCOME_KEYS = [
  'action',
  'code',
  'id',
  'kind',
  'message',
  'path',
  'reason',
  'status',
  'version',
  'warnings',
  'wrote',
] as const satisfies readonly (keyof DecideOutcome)[];

export const TAILS_RESPONSE_KEYS = [
  'items',
  'kind',
  'version',
] as const satisfies readonly (keyof TailsResponse)[];

export const TAIL_ITEM_KEYS = [
  'file_fingerprint',
  'id',
  'max_chars',
  'mtime',
  'text',
  'truncated',
  'unavailable',
] as const satisfies readonly (keyof TailItem)[];

export type CircusErrorKind =
  | 'rl_not_found'
  | 'rl_too_old'
  | 'timeout'
  | 'failed'
  | 'rl_error'
  | 'bad_output'
  | 'invalid_argument'
  | 'launch';

export interface CircusError {
  kind: CircusErrorKind;
  message: string;
  exit_code: number | null;
  stderr_tail: string | null;
}

export interface DecideRequest {
  action: DecisionAction;
  id: string;
  mtime: string;
  fingerprint: string | null;
  until: string | null;
}

export type TerminalKind = 'iterm2' | 'custom';

export interface TerminalLaunch {
  command: string;
  launched: boolean;
  via: TerminalKind;
}

export type InstallState = 'missing' | 'too_old' | 'outdated' | 'current';

interface SetupRequirements {
  minimum: string;
  latest: string;
  latest_supports_usage: boolean;
  uv_available: boolean;
  can_install: boolean;
}

export type InstalledStatus = SetupRequirements & {
  state: Exclude<InstallState, 'missing'>;
  installed: string;
};

export type SetupStatus =
  (SetupRequirements & { state: 'missing'; installed: null }) | InstalledStatus;

export interface SetupPrefs {
  onboarded: boolean;
  prompt_updates: boolean;
}

export type RlSource = 'env' | 'settings' | 'installed' | 'login_shell' | 'fallback' | 'missing';

export interface AppInfo {
  rl_command: string[];
  rl_source: RlSource;
  shell_probe: 'ok' | 'timed_out' | 'failed' | 'skipped';
  environment_label: string | null;
  world_root: string | null;
  resume_dry_run: boolean;
  terminal: TerminalKind;
  settings_path: string;
  home_dir: string;
}

const ERROR_KINDS: ReadonlySet<string> = new Set<CircusErrorKind>([
  'rl_not_found',
  'rl_too_old',
  'timeout',
  'failed',
  'rl_error',
  'bad_output',
  'invalid_argument',
  'launch',
]);

export function isCircusError(value: unknown): value is CircusError {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.kind === 'string' &&
    ERROR_KINDS.has(record.kind) &&
    typeof record.message === 'string' &&
    (record.exit_code === null || typeof record.exit_code === 'number') &&
    (record.stderr_tail === null || typeof record.stderr_tail === 'string')
  );
}

export function toCircusError(value: unknown): CircusError {
  if (isCircusError(value)) return value;
  return { kind: 'failed', message: String(value), exit_code: null, stderr_tail: null };
}

export type Open<T extends string> = T | (string & {});

export type UsageGrouping = 'project' | 'repo' | 'model' | 'day' | 'session' | 'source';
export type ReportMode = 'cached' | 'default' | 'refresh';
export type TokenReport = 'all' | 'key' | 'activity' | 'credits';

const KNOWN_PROVIDERS = [
  'claude',
  'codex',
  'droid',
  'opencode-go',
  'vercel-token-pass',
  'openrouter',
] as const;
export type KnownProvider = (typeof KNOWN_PROVIDERS)[number];
const KNOWN_CREDENTIALS = ['claude_profile', 'codex_home', 'token', 'environment'] as const;
export type KnownCredential = (typeof KNOWN_CREDENTIALS)[number];

const DIAGNOSTIC_CODES = [
  'cache_miss',
  'no_capture',
  'capture_invalid',
  'not_signed_in',
  'opt_in_required',
  'missing_key',
  'busy',
  'credential_unreadable',
  'credential_store_unavailable',
  'credential_store_failed',
  'auth_denied',
  'scope_denied',
  'rate_limited',
  'service_unavailable',
  'backoff',
  'http_error',
  'http_timeout',
  'http_size',
  'http_redirect',
  'http_endpoint',
  'http_protocol',
  'invalid_payload',
  'unknown_account',
  'invalid_account_id',
  'list_unreadable',
  'list_failed',
  'wrong_scope',
  'invalid_config',
  'period_changed',
  'not_configured',
  'unsupported_version',
  'unsupported_method',
  'codex_timeout',
  'codex_output_limit',
  'codex_protocol',
  'codex_error',
  'cache_invalid',
  'cache_repaired',
  'cache_version',
  'cache_read',
  'cache_future',
  'cache_busy',
  'cache_write',
] as const;
export type KnownDiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

const ACCOUNT_CODES = [
  'ok',
  'unknown_provider',
  'invalid_label',
  'duplicate_label',
  'invalid_input',
  'input_too_large',
  'invalid_secret',
  'missing_secret',
  'invalid_account_id',
  'unknown_account',
  'not_updatable',
  'busy',
  'credential_store_unavailable',
  'credential_store_failed',
  'credential_unreadable',
  'list_failed',
  'list_unreadable',
] as const;
export type KnownAccountCode = (typeof ACCOUNT_CODES)[number];

const knownMember =
  <T extends string>(known: readonly T[]) =>
  (value: string): value is T =>
    (known as readonly string[]).includes(value);

export const isKnownProvider = knownMember(KNOWN_PROVIDERS);
export const isKnownCredential = knownMember(KNOWN_CREDENTIALS);
export const isKnownDiagnosticCode = knownMember(DIAGNOSTIC_CODES);
export const isKnownAccountCode = knownMember(ACCOUNT_CODES);

export type Provider = Open<KnownProvider>;
export type AccountOrigin = Open<'added' | 'detected'>;
export type AccountScope = Open<'subscription' | 'token'>;
export type AccountCredential = Open<KnownCredential>;
export type ResultScope = Open<'subscription' | 'key' | 'activity' | 'credits'>;
export type ResultStatus = Open<'ok' | 'not_configured' | 'uncached' | 'error'>;
export type DiagnosticCode = Open<KnownDiagnosticCode>;
export type UsageAccountCode = Open<KnownAccountCode>;

export interface UsageLocalRow {
  key: string;
  tokens: number;
  records: number;
  cost?: number;
  cost_partial?: boolean;
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  reasoning?: number;
}

export interface UsageLocal {
  version: number;
  kind: 'usage_local';
  since: string | null;
  until: string | null;
  sources: string[];
  total_tokens: number;
  total_cost: number | null;
  cost_partial: boolean;
  by: Open<UsageGrouping>;
  per_day: Record<string, number>;
  rows: UsageLocalRow[];
}

export interface AccountRef {
  id: string;
  label: string;
  provider: Provider;
  origin: AccountOrigin;
}

export interface Account extends AccountRef {
  scope: AccountScope;
  credential: AccountCredential;
  signed_in: boolean | null;
  hidden: boolean;
  created_at: string | null;
}

export interface SetupField {
  name: string;
  label: string;
  optional: boolean;
}

export interface ProviderSetup {
  provider: Provider;
  scope: AccountScope;
  display_name: string;
  credential: AccountCredential;
  fields: SetupField[];
  url: string | null;
}

export interface UsageAccounts {
  version: number;
  kind: 'usage_accounts';
  accounts: Account[];
  providers: ProviderSetup[];
}

export interface UsageAccountOutcome {
  version: number;
  kind: 'usage_account';
  status: Open<'ok' | 'refused'>;
  account: Account | null;
  code: UsageAccountCode;
  message: string;
}

export interface UsageDiagnostic {
  code: DiagnosticCode;
  message: string;
  retry_at: string | null;
}

export interface QuotaWindow {
  key: string;
  label: string;
  used_percent: number | null;
  duration_minutes: number | null;
  resets_at: string | null;
}

export interface SubscriptionData {
  plan: string | null;
  account_label: string | null;
  windows: QuotaWindow[];
}

export interface KeySpendData {
  usage_usd: number;
  usage_daily_usd: number;
  usage_weekly_usd: number;
  usage_monthly_usd: number;
  byok_usage_usd: number;
  byok_usage_daily_usd: number;
  byok_usage_weekly_usd: number;
  byok_usage_monthly_usd: number;
  limit_usd: number | null;
  limit_remaining_usd: number | null;
  limit_reset: string | null;
  include_byok_in_limit: boolean;
}

export interface ActivityRow {
  date: string;
  model: string;
  model_permaslug: string;
  provider_name: string;
  endpoint_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  reasoning_tokens: number;
  requests: number;
  usage_usd: number;
  byok_usage_usd: number;
}

export interface ActivityData {
  since: string;
  until: string;
  timezone: string;
  account_scope: string;
  rows: ActivityRow[];
}

export interface CreditsData {
  total_credits_usd: number;
  total_usage_usd: number;
  balance_usd: number;
}

export type ResultData = SubscriptionData | KeySpendData | ActivityData | CreditsData;

export interface ProviderResult {
  provider: Provider;
  scope: ResultScope;
  account: AccountRef;
  identity: string | null;
  status: ResultStatus;
  fetched_at: string | null;
  cached: boolean;
  stale: boolean;
  data: ResultData | null;
  diagnostic: UsageDiagnostic | null;
}

export interface RemoteReport {
  version: number;
  kind: 'subscription' | 'token';
  account: AccountRef | null;
  diagnostic: UsageDiagnostic | null;
  results: ProviderResult[];
}

export interface UsageLocalRequest {
  since: string | null;
  by: UsageGrouping;
}

export interface UsageSubscriptionRequest {
  account: string;
  mode?: ReportMode;
}

export interface UsageTokenRequest {
  account: string;
  mode?: ReportMode;
  report?: TokenReport;
  days?: number;
}

export interface UsageAccountsRequest {
  all?: boolean;
}

export interface UsageAccountAddRequest {
  provider: string;
  label: string;
  secrets: Record<string, string>;
}

export interface UsageAccountUpdateRequest {
  id: string;
  secrets: Record<string, string>;
}

export const USAGE_LOCAL_KEYS = [
  'by',
  'cost_partial',
  'kind',
  'per_day',
  'rows',
  'since',
  'sources',
  'total_cost',
  'total_tokens',
  'until',
  'version',
] as const satisfies readonly (keyof UsageLocal)[];

export const USAGE_LOCAL_ROW_KEYS = [
  'cache_read',
  'cache_write',
  'cost',
  'cost_partial',
  'input',
  'key',
  'output',
  'reasoning',
  'records',
  'tokens',
] as const satisfies readonly (keyof UsageLocalRow)[];

export const ACCOUNT_REF_KEYS = [
  'id',
  'label',
  'origin',
  'provider',
] as const satisfies readonly (keyof AccountRef)[];

export const ACCOUNT_KEYS = [
  'created_at',
  'credential',
  'hidden',
  'id',
  'label',
  'origin',
  'provider',
  'scope',
  'signed_in',
] as const satisfies readonly (keyof Account)[];

export const SETUP_FIELD_KEYS = [
  'label',
  'name',
  'optional',
] as const satisfies readonly (keyof SetupField)[];

export const PROVIDER_SETUP_KEYS = [
  'credential',
  'display_name',
  'fields',
  'provider',
  'scope',
  'url',
] as const satisfies readonly (keyof ProviderSetup)[];

export const USAGE_ACCOUNTS_KEYS = [
  'accounts',
  'kind',
  'providers',
  'version',
] as const satisfies readonly (keyof UsageAccounts)[];

export const USAGE_ACCOUNT_OUTCOME_KEYS = [
  'account',
  'code',
  'kind',
  'message',
  'status',
  'version',
] as const satisfies readonly (keyof UsageAccountOutcome)[];

export const REMOTE_REPORT_KEYS = [
  'account',
  'diagnostic',
  'kind',
  'results',
  'version',
] as const satisfies readonly (keyof RemoteReport)[];

export const PROVIDER_RESULT_KEYS = [
  'account',
  'cached',
  'data',
  'diagnostic',
  'fetched_at',
  'identity',
  'provider',
  'scope',
  'stale',
  'status',
] as const satisfies readonly (keyof ProviderResult)[];

export const USAGE_DIAGNOSTIC_KEYS = [
  'code',
  'message',
  'retry_at',
] as const satisfies readonly (keyof UsageDiagnostic)[];

export const SUBSCRIPTION_DATA_KEYS = [
  'account_label',
  'plan',
  'windows',
] as const satisfies readonly (keyof SubscriptionData)[];

export const QUOTA_WINDOW_KEYS = [
  'duration_minutes',
  'key',
  'label',
  'resets_at',
  'used_percent',
] as const satisfies readonly (keyof QuotaWindow)[];

export const KEY_SPEND_KEYS = [
  'byok_usage_daily_usd',
  'byok_usage_monthly_usd',
  'byok_usage_usd',
  'byok_usage_weekly_usd',
  'include_byok_in_limit',
  'limit_remaining_usd',
  'limit_reset',
  'limit_usd',
  'usage_daily_usd',
  'usage_monthly_usd',
  'usage_usd',
  'usage_weekly_usd',
] as const satisfies readonly (keyof KeySpendData)[];

export const ACTIVITY_DATA_KEYS = [
  'account_scope',
  'rows',
  'since',
  'timezone',
  'until',
] as const satisfies readonly (keyof ActivityData)[];

export const ACTIVITY_ROW_KEYS = [
  'byok_usage_usd',
  'cached_tokens',
  'completion_tokens',
  'date',
  'endpoint_id',
  'model',
  'model_permaslug',
  'prompt_tokens',
  'provider_name',
  'reasoning_tokens',
  'requests',
  'usage_usd',
] as const satisfies readonly (keyof ActivityRow)[];

export const CREDITS_DATA_KEYS = [
  'balance_usd',
  'total_credits_usd',
  'total_usage_usd',
] as const satisfies readonly (keyof CreditsData)[];
