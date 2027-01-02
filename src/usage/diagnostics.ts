import {
  isKnownAccountCode,
  isKnownCredential,
  isKnownDiagnosticCode,
  isKnownProvider,
  type Account,
  type KnownCredential,
  type KnownDiagnosticCode,
  type KnownProvider,
  type ProviderResult,
  type ProviderSetup,
  type QuotaWindow,
  type RemoteReport,
  type UsageAccountCode,
  type UsageDiagnostic,
} from '../api/types';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const DISPLAY_NAMES: Readonly<Record<KnownProvider, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  droid: 'Droid (Factory)',
  'opencode-go': 'OpenCode Go',
  'vercel-token-pass': 'Vercel Token Pass',
  openrouter: 'OpenRouter',
};

const SERVICE_NAMES: Readonly<Record<KnownProvider, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  droid: 'Factory',
  'opencode-go': 'OpenCode',
  'vercel-token-pass': 'Vercel',
  openrouter: 'OpenRouter',
};

export const CLAUDE_REFRESH = 'Claude’s numbers refresh after your next Claude Code reply.';
export const KEYCHAIN_NOTE = 'Circus stores it in the macOS Keychain and never shows it again.';

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const DAY_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export type KnownAccount = Account & {
  readonly provider: KnownProvider;
  readonly credential: KnownCredential;
};

export const isKnownAccount = (account: Account): account is KnownAccount =>
  isKnownProvider(account.provider) && isKnownCredential(account.credential);

export const canReplaceKey = (account: Account): boolean =>
  account.origin === 'added' && account.credential === 'token';

export const isUnsigned = (account: Account): boolean =>
  account.credential === 'codex_home' && account.signed_in === false;

export function displayName(provider: string, providers: readonly ProviderSetup[]): string {
  return (
    providers.find((setup) => setup.provider === provider)?.display_name ??
    (isKnownProvider(provider) ? DISPLAY_NAMES[provider] : provider)
  );
}

const serviceName = (provider: string): string =>
  isKnownProvider(provider) ? SERVICE_NAMES[provider] : 'The provider';

const sameLocalDay = (a: number, b: number): boolean =>
  new Date(a).toDateString() === new Date(b).toDateString();

export function momentText(at: string | number, nowMs: number): string {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  if (Number.isNaN(ms)) return String(at);
  return (sameLocalDay(ms, nowMs) ? TIME_FORMAT : DAY_TIME_FORMAT).format(ms);
}

function untilText(atMs: number, nowMs: number): string {
  const ms = atMs - nowMs;
  if (ms < MINUTE_MS) return 'in under a minute';
  if (ms < HOUR_MS) return `in ${Math.floor(ms / MINUTE_MS)}m`;
  if (ms < DAY_MS) {
    const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
    return `in ${Math.floor(ms / HOUR_MS)}h${minutes === 0 ? '' : ` ${minutes}m`}`;
  }
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  return `in ${Math.floor(ms / DAY_MS)}d${hours === 0 ? '' : ` ${hours}h`}`;
}

type WindowReset =
  | { readonly state: 'none' }
  | { readonly state: 'elapsed'; readonly at: string }
  | { readonly state: 'pending'; readonly at: string; readonly countdown: string };

export function windowReset(window: QuotaWindow, nowMs: number): WindowReset {
  if (window.resets_at === null) return { state: 'none' };
  const ms = Date.parse(window.resets_at);
  if (Number.isNaN(ms)) return { state: 'none' };
  if (ms <= nowMs) return { state: 'elapsed', at: momentText(ms, nowMs) };
  return { state: 'pending', at: momentText(ms, nowMs), countdown: untilText(ms, nowMs) };
}

export const clampPercent = (percent: number): number => Math.min(100, Math.max(0, percent));

export function planText(plan: string | null): string | null {
  if (plan === null || plan === '') return null;
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

export function newestFetch(report: RemoteReport | null): number | null {
  const times = (report?.results ?? [])
    .map((result) => (result.fetched_at === null ? NaN : Date.parse(result.fetched_at)))
    .filter((ms) => !Number.isNaN(ms));
  return times.length === 0 ? null : Math.max(...times);
}

type CardAction = 'sign_in' | 'replace_key' | 'refresh';

export interface Problem {
  readonly text: string;
  readonly action: CardAction | null;
  readonly detail: string | null;
}

const detailOf = (diagnostic: UsageDiagnostic): string =>
  diagnostic.message === '' ? diagnostic.code : `${diagnostic.message} (${diagnostic.code})`;

const retryText = (diagnostic: UsageDiagnostic, nowMs: number): string =>
  diagnostic.retry_at === null ? '' : ` Try again after ${momentText(diagnostic.retry_at, nowMs)}.`;

const CACHE_CODES: ReadonlySet<string> = new Set([
  'cache_invalid',
  'cache_repaired',
  'cache_version',
  'cache_read',
  'cache_future',
  'cache_busy',
  'cache_write',
] satisfies readonly KnownDiagnosticCode[]);

const GONE = 'This account no longer exists.';
const NOT_SIGNED_IN = 'This Codex profile isn’t signed in.';

export const UNSIGNED_PROBLEM: Problem = { text: NOT_SIGNED_IN, action: 'sign_in', detail: null };
const LIST_UNREADABLE = 'Couldn’t read your accounts.';

function knownProblem(
  code: KnownDiagnosticCode,
  diagnostic: UsageDiagnostic,
  account: Account,
  nowMs: number,
): Omit<Problem, 'detail'> | null {
  const service = serviceName(account.provider);
  const keyAction: CardAction | null = canReplaceKey(account) ? 'replace_key' : null;
  switch (code) {
    case 'cache_miss':
      return { text: 'No usage fetched yet.', action: 'refresh' };
    case 'no_capture':
      return {
        text: 'Claude’s limits show up here after your next Claude Code reply.',
        action: null,
      };
    case 'capture_invalid':
      return { text: `Couldn’t read Claude’s latest limits. ${CLAUDE_REFRESH}`, action: null };
    case 'not_signed_in':
      return { text: NOT_SIGNED_IN, action: 'sign_in' };
    case 'opt_in_required':
      return {
        text: 'Usage for your default Codex sign-in is turned off, and that setting lives outside Circus. You can add a separate Codex profile with + instead.',
        action: null,
      };
    case 'missing_key':
      return { text: 'This account has no key for this report.', action: keyAction };
    case 'busy':
      return {
        text: `${service} is busy with another check. Try again in a moment.`,
        action: null,
      };
    case 'credential_unreadable':
      return { text: 'Couldn’t read the stored key from the Keychain.', action: keyAction };
    case 'credential_store_unavailable':
      return { text: 'The macOS Keychain isn’t available.', action: null };
    case 'credential_store_failed':
      return {
        text: 'The macOS Keychain couldn’t be read. Try again in a moment.',
        action: 'refresh',
      };
    case 'unknown_account':
      return { text: GONE, action: null };
    case 'list_unreadable':
      return { text: LIST_UNREADABLE, action: null };
    case 'list_failed':
      return {
        text: 'Circus couldn’t save account data on this Mac. Try again.',
        action: 'refresh',
      };
    case 'auth_denied':
      return { text: `${service} didn’t accept this key.`, action: keyAction };
    case 'scope_denied':
      return { text: 'This key isn’t allowed to read usage.', action: keyAction };
    case 'rate_limited':
      return {
        text: `${service} asked Circus to slow down.${retryText(diagnostic, nowMs)}`,
        action: null,
      };
    case 'service_unavailable':
      return {
        text: `${service} is unavailable right now.${retryText(diagnostic, nowMs)}`,
        action: null,
      };
    case 'backoff':
      return {
        text: `Waiting before asking ${service} again.${retryText(diagnostic, nowMs)}`,
        action: null,
      };
    case 'http_timeout':
      return { text: `${service} took too long to answer.`, action: 'refresh' };
    case 'period_changed':
      return { text: 'The day changed while fetching.', action: 'refresh' };
    case 'invalid_payload':
      return { text: `${service} sent usage Circus couldn’t read.`, action: null };
    case 'not_configured':
      return { text: 'Codex isn’t installed on this Mac.', action: null };
    case 'http_error':
    case 'http_size':
    case 'http_redirect':
    case 'http_endpoint':
    case 'http_protocol':
      return { text: `Couldn’t reach ${service}.`, action: 'refresh' };
    case 'unsupported_version':
    case 'unsupported_method':
    case 'codex_timeout':
    case 'codex_output_limit':
    case 'codex_protocol':
    case 'codex_error':
      return { text: 'Codex couldn’t report its limits.', action: 'refresh' };
    case 'cache_invalid':
    case 'cache_repaired':
    case 'cache_version':
    case 'cache_read':
    case 'cache_future':
    case 'cache_busy':
    case 'cache_write':
      return { text: 'Saved usage couldn’t be read.', action: 'refresh' };
    case 'invalid_account_id':
    case 'wrong_scope':
    case 'invalid_config':
      return null;
  }
}

export function resultProblem(
  diagnostic: UsageDiagnostic,
  account: Account,
  nowMs: number,
): Problem {
  const known = isKnownDiagnosticCode(diagnostic.code)
    ? knownProblem(diagnostic.code, diagnostic, account, nowMs)
    : null;
  return known === null
    ? {
        text: 'Couldn’t get usage for this account.',
        action: 'refresh',
        detail: detailOf(diagnostic),
      }
    : { ...known, detail: diagnostic.code === 'cache_miss' ? null : detailOf(diagnostic) };
}

export type TokenPart = 'key' | 'activity' | 'credits';

const PART_NOT_SET_UP: Readonly<Record<TokenPart, string>> = {
  key: 'Not set up. Add an API key to see what this key spends.',
  activity: 'Not set up. Add a management key to see your account’s activity.',
  credits: 'Not set up. Add a management key to see your credits and balance.',
};

const PART_SCOPE_DENIED: Readonly<Record<TokenPart, string>> = {
  key: 'This key isn’t allowed to read its own usage.',
  activity: 'This key isn’t a management key, so it can’t read your account’s activity.',
  credits: 'This key isn’t a management key, so it can’t read your credits.',
};

export function tokenPartProblem(
  part: TokenPart,
  diagnostic: UsageDiagnostic,
  account: Account,
  nowMs: number,
): Problem {
  const keyAction: CardAction | null = canReplaceKey(account) ? 'replace_key' : null;
  if (diagnostic.code === 'missing_key') {
    return { text: PART_NOT_SET_UP[part], action: keyAction, detail: null };
  }
  if (diagnostic.code === 'scope_denied') {
    return { text: PART_SCOPE_DENIED[part], action: keyAction, detail: detailOf(diagnostic) };
  }
  return resultProblem(diagnostic, account, nowMs);
}

function reportText(code: string): string {
  switch (code) {
    case 'unknown_account':
    case 'invalid_account_id':
      return GONE;
    case 'list_unreadable':
      return LIST_UNREADABLE;
    case 'wrong_scope':
      return 'This account doesn’t report this kind of usage.';
    case 'invalid_config':
      return 'Usage settings outside Circus couldn’t be read.';
    default:
      return 'Couldn’t get usage for this account.';
  }
}

export function reportProblem(diagnostic: UsageDiagnostic): Problem {
  return { text: reportText(diagnostic.code), action: null, detail: detailOf(diagnostic) };
}

const isWarning = (result: ProviderResult): boolean =>
  result.status === 'ok' && result.diagnostic !== null && CACHE_CODES.has(result.diagnostic.code);

export function shownDiagnostic(result: ProviderResult): UsageDiagnostic | null {
  return isWarning(result) ? null : result.diagnostic;
}

export const LABEL_RULE =
  'Use 1 to 64 characters for the label, with no leading “-” and no spaces at either end.';

const LABEL_MAX_CHARS = 64;
const CONTROL = /\p{Cc}/u;

export const isValidLabel = (label: string): boolean =>
  [...label].length >= 1 &&
  [...label].length <= LABEL_MAX_CHARS &&
  !label.startsWith('-') &&
  label.trim() === label &&
  !CONTROL.test(label);

export const refreshFailed = (result: ProviderResult): boolean =>
  result.stale && result.status === 'error';

export type KeyMode = 'replace' | 'add_first';

export type AccountVerb = 'add' | 'update' | 'remove' | 'unhide';

const VERB_TEXT: Readonly<Record<AccountVerb, string>> = {
  add: 'Couldn’t add the account.',
  update: 'Couldn’t replace the key.',
  remove: 'Couldn’t remove the account.',
  unhide: 'Couldn’t show the account again.',
};

export function refusalText(
  code: UsageAccountCode,
  verb: AccountVerb,
  providerName: string,
): string {
  if (!isKnownAccountCode(code)) return VERB_TEXT[verb];
  switch (code) {
    case 'unknown_provider':
      return 'Circus can’t add accounts for this provider.';
    case 'invalid_label':
      return LABEL_RULE;
    case 'duplicate_label':
      return `Another ${providerName} account already has that label.`;
    case 'invalid_input':
      return `${providerName} doesn’t take those key fields.`;
    case 'input_too_large':
      return 'That key is too long.';
    case 'invalid_secret':
      return 'That doesn’t look like a key. Keys have no spaces, quotes or backslashes.';
    case 'missing_secret':
      return verb === 'update' ? 'Enter a new key.' : 'Enter a key.';
    case 'invalid_account_id':
    case 'unknown_account':
      return GONE;
    case 'not_updatable':
      return 'This account’s key can’t be replaced.';
    case 'busy':
      return 'Another change to your accounts is in progress. Try again in a moment.';
    case 'credential_store_unavailable':
      return 'The macOS Keychain isn’t available.';
    case 'credential_store_failed':
      return verb === 'remove'
        ? 'The account is gone, but some of its stored data couldn’t be deleted. Circus will try again.'
        : 'The Keychain didn’t accept the key.';
    case 'credential_unreadable':
      return 'Circus couldn’t read the key back from the Keychain.';
    case 'list_failed':
      return 'Couldn’t save your accounts.';
    case 'list_unreadable':
      return LIST_UNREADABLE;
    case 'ok':
      return VERB_TEXT[verb];
  }
}

export const failureText = (verb: AccountVerb): string => VERB_TEXT[verb];
