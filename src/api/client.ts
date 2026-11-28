import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';
import {
  TAIL_CHARS,
  TAIL_MAX_IDS,
  toCircusError,
  type AppInfo,
  type CircusError,
  type DecideOutcome,
  type DecideRequest,
  type HandoffRequest,
  type HandoffResponse,
  type ListResponse,
  type RemoteReport,
  type SetupPrefs,
  type SetupStatus,
  type TailsResponse,
  type TerminalLaunch,
  type UsageAccountAddRequest,
  type UsageAccountOutcome,
  type UsageAccountUpdateRequest,
  type UsageAccounts,
  type UsageAccountsRequest,
  type UsageLocal,
  type UsageLocalRequest,
  type UsageSubscriptionRequest,
  type UsageTokenRequest,
} from './types';

const CLOSE_REQUESTED_EVENT = 'circus://close-requested';

const TEXT_DECODER = new TextDecoder();

function circusError(kind: CircusError['kind'], message: string): CircusError {
  return { kind, message, exit_code: null, stderr_tail: null };
}

// a tag check, because instanceof fails for buffers from another realm
function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

export function decodeDocument(raw: unknown): unknown {
  if (!isArrayBuffer(raw) && !ArrayBuffer.isView(raw)) {
    throw circusError('bad_output', 'The response was not raw bytes');
  }
  if (raw.byteLength === 0) return null;
  try {
    return JSON.parse(TEXT_DECODER.decode(raw)) as unknown;
  } catch (error) {
    throw circusError('bad_output', `The response was not JSON: ${String(error)}`);
  }
}

export interface CircusApi {
  list(): Promise<ListResponse>;
  scan(): Promise<ListResponse>;
  tails(ids: readonly string[]): Promise<TailsResponse>;
  cachedList(): Promise<ListResponse | null>;
  decide(request: DecideRequest): Promise<DecideOutcome>;
  resume(id: string): Promise<TerminalLaunch>;
  previewHandoff(request: HandoffRequest): Promise<HandoffResponse>;
  launchHandoff(request: HandoffRequest): Promise<TerminalLaunch>;
  usageSupported(): Promise<boolean>;
  usageLocal(request: UsageLocalRequest): Promise<UsageLocal>;
  usageSubscription(request: UsageSubscriptionRequest): Promise<RemoteReport>;
  usageToken(request: UsageTokenRequest): Promise<RemoteReport>;
  usageAccounts(request?: UsageAccountsRequest): Promise<UsageAccounts>;
  addUsageAccount(request: UsageAccountAddRequest): Promise<UsageAccountOutcome>;
  updateUsageAccount(request: UsageAccountUpdateRequest): Promise<UsageAccountOutcome>;
  removeUsageAccount(id: string): Promise<UsageAccountOutcome>;
  unhideUsageAccount(id: string): Promise<UsageAccountOutcome>;
  launchUsageSignIn(id: string): Promise<TerminalLaunch>;
  openUrl(url: string): Promise<void>;
  appInfo(): Promise<AppInfo>;
  setupStatus(): Promise<SetupStatus>;
  installRingleader(): Promise<SetupStatus>;
  installUv(): Promise<SetupStatus>;
  setupPrefs(): Promise<SetupPrefs>;
  saveSetupPrefs(prefs: SetupPrefs): Promise<void>;
  installPresence(): Promise<void>;
  installAgentExtras(): Promise<void>;
  setPending(count: number): Promise<void>;
  closeAck(): Promise<void>;
  closeCancel(): Promise<void>;
  exit(): Promise<void>;
  onCloseRequested(handler: (finishInMs: number | null) => void): Promise<() => void>;
}

export type InvokeFn = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
export type ListenFn = (event: string, handler: (payload: unknown) => void) => Promise<() => void>;

const defaultInvoke: InvokeFn = (command, args) => tauriInvoke(command, args);
const defaultListen: ListenFn = (event, handler) =>
  tauriListen(event, (received) => handler(received.payload));

export function finishInMs(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as Record<string, unknown>).finish_in_ms;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function createCircusApi(
  invoke: InvokeFn = defaultInvoke,
  listen: ListenFn = defaultListen,
): CircusApi {
  async function call(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      return await invoke(command, args);
    } catch (error) {
      throw toCircusError(error);
    }
  }

  async function documentOrNull(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      return decodeDocument(await invoke(command, args));
    } catch (error) {
      throw toCircusError(error);
    }
  }

  async function document(command: string, args: Record<string, unknown>): Promise<unknown> {
    const doc = await documentOrNull(command, args);
    if (doc === null) throw circusError('bad_output', `${command} returned no document`);
    return doc;
  }

  return {
    list: async () => (await document('rl_list', {})) as ListResponse,
    scan: async () => (await document('rl_scan', {})) as ListResponse,
    tails: async (ids) => {
      if (ids.length === 0 || ids.length > TAIL_MAX_IDS) {
        throw circusError('invalid_argument', `tails takes 1 to ${TAIL_MAX_IDS} ids`);
      }
      return (await document('rl_tails', {
        request: { ids, max_chars: TAIL_CHARS },
      })) as TailsResponse;
    },
    cachedList: async () => (await documentOrNull('cached_list', {})) as ListResponse | null,
    decide: async (request) => (await document('rl_decide', { request })) as DecideOutcome,
    resume: async (id) => (await call('resume_session', { request: { id } })) as TerminalLaunch,
    previewHandoff: async (request) =>
      (await document('rl_handoff_preview', { request })) as HandoffResponse,
    launchHandoff: async (request) => (await call('launch_handoff', { request })) as TerminalLaunch,
    usageSupported: async () => (await call('usage_supported', {})) as boolean,
    usageLocal: async (request) => (await document('rl_usage_local', { request })) as UsageLocal,
    usageSubscription: async (request) =>
      (await document('rl_usage_subscription', { request })) as RemoteReport,
    usageToken: async (request) => (await document('rl_usage_token', { request })) as RemoteReport,
    usageAccounts: async (request = {}) =>
      (await document('rl_usage_accounts', { request })) as UsageAccounts,
    addUsageAccount: async (request) =>
      (await document('rl_usage_account_add', { request })) as UsageAccountOutcome,
    updateUsageAccount: async (request) =>
      (await document('rl_usage_account_update', { request })) as UsageAccountOutcome,
    removeUsageAccount: async (id) =>
      (await document('rl_usage_account_remove', { request: { id } })) as UsageAccountOutcome,
    unhideUsageAccount: async (id) =>
      (await document('rl_usage_account_unhide', { request: { id } })) as UsageAccountOutcome,
    launchUsageSignIn: async (id) =>
      (await call('launch_usage_sign_in', { request: { id } })) as TerminalLaunch,
    openUrl: async (url) => {
      await call('open_url', { url });
    },
    appInfo: async () => (await call('app_info', {})) as AppInfo,
    setupStatus: async () => (await call('setup_status', {})) as SetupStatus,
    installRingleader: async () => (await call('install_ringleader', {})) as SetupStatus,
    installUv: async () => (await call('install_uv', {})) as SetupStatus,
    setupPrefs: async () => (await call('setup_prefs', {})) as SetupPrefs,
    saveSetupPrefs: async (prefs) => {
      await call('save_setup_prefs', { prefs });
    },
    installPresence: async () => {
      await call('install_presence', {});
    },
    installAgentExtras: async () => {
      await call('install_agent_extras', {});
    },
    setPending: async (count) => {
      await call('set_pending', { count });
    },
    closeAck: async () => {
      await call('close_ack', {});
    },
    closeCancel: async () => {
      await call('close_cancel', {});
    },
    exit: async () => {
      await call('app_exit', {});
    },
    onCloseRequested: async (handler) => {
      try {
        return await listen(CLOSE_REQUESTED_EVENT, (payload) => handler(finishInMs(payload)));
      } catch (error) {
        throw toCircusError(error);
      }
    },
  };
}
