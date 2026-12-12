import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { CircusApi } from '../api/client';
import { toCircusError, type Account, type UsageAccountOutcome } from '../api/types';
import { errorDetail, launchedText, quote } from '../lib/text';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { AccountCard, type CardActions } from './AccountCard';
import {
  hiddenAccounts,
  shownAccounts,
  type AccountsKind,
  type AccountStore,
} from './accountStore';
import { AddAccountDialog, ReplaceKeyDialog } from './AddAccountDialog';
import { autoRefreshFor } from './autoRefresh';
import { AutoRefreshDialog } from './AutoRefreshDialog';
import {
  displayName,
  failureText,
  isUnsigned,
  refusalText,
  type AccountVerb,
  type KeyMode,
} from './diagnostics';
import { TokenCard } from './TokenCard';
import { ACTION_CLASS, Details, ErrorBanner } from './controls';

export const NOW_TICK_MS = 30_000;
export const FOCUS_CHECK_MS = 300;

const GRID_CLASS: Readonly<Record<AccountsKind, string>> = {
  subscription: 'grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]',
  token: 'grid-cols-[repeat(auto-fill,minmax(24rem,1fr))]',
};

const ADD_LABELS: Readonly<
  Record<AccountsKind, { readonly first: string; readonly title: string; readonly more: string }>
> = {
  subscription: {
    first: 'Add a subscription account',
    title: 'Add an account',
    more: 'Add account',
  },
  token: { first: 'Add a key', title: 'Add a key', more: 'Add key' },
};

type Dialog =
  | { readonly kind: 'add' }
  | { readonly kind: 'replace'; readonly account: Account; readonly mode: KeyMode }
  | { readonly kind: 'remove'; readonly account: Account }
  | { readonly kind: 'autoRefresh'; readonly account: Account };

interface StatusNotice {
  readonly tone: 'info' | 'warning' | 'error';
  readonly text: string;
  readonly detail: string | null;
}

const NOTICE_CLASS: Readonly<Record<StatusNotice['tone'], string>> = {
  info: 'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950',
  warning: 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950',
  error: 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950',
};

const SIGN_IN = 'the Codex sign-in';

type SectionApi = Pick<CircusApi, 'launchUsageSignIn' | 'openUrl'>;

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const catchUp = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => {
      window.clearTimeout(catchUp);
      window.clearInterval(timer);
    };
  }, [running]);
  return now;
}

function useSignInRecheck(store: AccountStore, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let timer: number | undefined;
    const onFocus = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void store.recheckSignIns(), FOCUS_CHECK_MS);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearTimeout(timer);
    };
  }, [store, active]);
}

function useFocusKeeper() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (request === 0) return;
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) {
      rootRef.current?.focus();
    }
  }, [request]);
  return { rootRef, keepFocus: () => setRequest((count) => count + 1) };
}

function NoticeBanner({
  notice,
  onDismiss,
}: {
  readonly notice: StatusNotice;
  readonly onDismiss: () => void;
}): ReactElement {
  return (
    <div
      role={notice.tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded border px-3 py-2 text-sm ${NOTICE_CLASS[notice.tone]}`}
    >
      <div className="flex-1">
        <p>{notice.text}</p>
        {notice.detail !== null && <Details text={notice.detail} />}
      </div>
      <button type="button" onClick={onDismiss} className={ACTION_CLASS}>
        Dismiss
      </button>
    </div>
  );
}

const removeText = (account: Account) =>
  account.origin === 'detected'
    ? {
        title: `Hide ${quote(account.label)}?`,
        detail: 'Circus stops showing its usage. Show hidden brings it back.',
        confirmLabel: 'Hide',
        tone: 'normal' as const,
      }
    : {
        title: `Remove ${quote(account.label)}?`,
        detail:
          account.credential === 'codex_home'
            ? 'Circus deletes the Codex profile it set up for this account, which signs it out.'
            : 'Circus deletes its key from the Keychain and stops showing its usage.',
        confirmLabel: 'Remove',
        tone: 'destructive' as const,
      };

function useAccountActions(
  api: SectionApi,
  store: AccountStore,
  nameOf: (account: Account) => string,
  keepFocus: () => void,
) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<StatusNotice | null>(null);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());

  const clearError = () => setNotice((current) => (current?.tone === 'error' ? null : current));

  const clearingErrorOnOk = (pending: Promise<UsageAccountOutcome>): Promise<UsageAccountOutcome> =>
    pending.then((outcome) => {
      if (outcome.status === 'ok') clearError();
      return outcome;
    });

  function settle(
    verb: AccountVerb,
    account: Account,
    pending: Promise<UsageAccountOutcome>,
    onOk: () => void,
  ): void {
    pending.then(
      (outcome) => {
        if (outcome.status === 'ok') {
          clearError();
          onOk();
        } else
          setNotice({
            tone: outcome.code === 'credential_store_failed' ? 'warning' : 'error',
            text: refusalText(outcome.code, verb, nameOf(account)),
            detail: outcome.message,
          });
      },
      (raw: unknown) =>
        setNotice({
          tone: 'error',
          text: failureText(verb),
          detail: errorDetail(toCircusError(raw)),
        }),
    );
  }

  const signIn = (account: Account) => {
    api.launchUsageSignIn(account.id).then(
      (launch) => {
        if (launch.launched) store.startedSignIn(account.id);
        setNotice({
          tone: 'info',
          text: launch.launched
            ? `${launchedText(launch, SIGN_IN)}. Circus checks again when you come back.`
            : launchedText(launch, SIGN_IN),
          detail: launch.launched ? null : launch.command,
        });
      },
      (raw: unknown) =>
        setNotice({
          tone: 'error',
          text: 'Couldn’t open the Codex sign-in.',
          detail: errorDetail(toCircusError(raw)),
        }),
    );
  };

  const remove = (account: Account) => {
    setDialog(null);
    const pending = store.remove(account.id);
    const done = () =>
      setRemoving((current) => new Set([...current].filter((id) => id !== account.id)));
    setRemoving((current) => new Set([...current, account.id]));
    pending.then(done, done);
    settle('remove', account, pending, () => {
      keepFocus();
      setNotice(
        account.origin === 'detected'
          ? {
              tone: 'info',
              text: `Hid ${quote(account.label)}. Show hidden brings it back.`,
              detail: null,
            }
          : null,
      );
    });
  };

  const unhide = (account: Account) =>
    settle('unhide', account, store.unhide(account.id), () => {
      keepFocus();
      setNotice(null);
    });

  const actions: CardActions = {
    onRefresh: (account) => store.refresh(account.id),
    onReplaceKey: (account, mode) => setDialog({ kind: 'replace', account, mode }),
    onRemove: (account) => setDialog({ kind: 'remove', account }),
    onSignIn: signIn,
    onCheckSignIn: (account) => void store.checkSignIn(account.id),
    onAutoRefresh: (account) => setDialog({ kind: 'autoRefresh', account }),
  };

  return {
    dialog,
    notice,
    removing,
    actions,
    openAdd: () => setDialog({ kind: 'add' }),
    closeDialog: () => setDialog(null),
    dismissNotice: () => setNotice(null),
    clearingErrorOnOk,
    remove,
    unhide,
  };
}

function HiddenAccounts({
  accounts,
  nameOf,
  onUnhide,
}: {
  readonly accounts: readonly Account[];
  readonly nameOf: (account: Account) => string;
  readonly onUnhide: (account: Account) => void;
}): ReactElement {
  return (
    <section aria-label="Hidden accounts" className="flex flex-col gap-1 text-sm">
      {accounts.map((account) => (
        <div key={account.id} className="flex items-center gap-2">
          <span className="truncate">{account.label}</span>
          <span className="text-xs opacity-60">{nameOf(account)}</span>
          <button
            type="button"
            aria-label={`Show ${account.label} again`}
            onClick={() => onUnhide(account)}
            className={ACTION_CLASS}
          >
            Show
          </button>
        </div>
      ))}
    </section>
  );
}

export interface AccountsSectionProps {
  readonly kind: AccountsKind;
  readonly api: SectionApi;
  readonly store: AccountStore;
  readonly visible: boolean;
}

export function AccountsSection({ kind, api, store, visible }: AccountsSectionProps): ReactElement {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const nowMs = useNow(visible);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const { rootRef, keepFocus } = useFocusKeeper();
  const list = snapshot.list;
  const Card = kind === 'token' ? TokenCard : AccountCard;
  const providers = list?.providers ?? [];
  const shown = shownAccounts(list, kind);
  const hidden = hiddenAccounts(list, kind);
  const addable = providers.filter((setup) => setup.scope === kind);
  const anyLoading = shown.some((account) => snapshot.loading.has(account.id));
  const nameOf = (account: Account) => displayName(account.provider, providers);
  const act = useAccountActions(api, store, nameOf, keepFocus);
  const dialog = act.dialog;
  useSignInRecheck(store, visible && (shown.some(isUnsigned) || snapshot.signingIn.size > 0));

  return (
    <div ref={rootRef} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1" />
        {hidden.length > 0 && (
          <button
            type="button"
            aria-expanded={hiddenOpen}
            onClick={() => setHiddenOpen((open) => !open)}
            className={ACTION_CLASS}
          >
            Show hidden ({hidden.length})
          </button>
        )}
        <button
          type="button"
          disabled={shown.length === 0 || anyLoading}
          onClick={() => store.refreshAll(kind)}
          className={ACTION_CLASS}
        >
          {anyLoading ? 'Refreshing…' : 'Refresh all'}
        </button>
      </div>
      {act.notice !== null && <NoticeBanner notice={act.notice} onDismiss={act.dismissNotice} />}
      {snapshot.listError !== null && (
        <ErrorBanner
          text="Couldn’t load your accounts"
          detail={errorDetail(snapshot.listError)}
          retryDisabled={snapshot.listLoading}
          onRetry={() => void store.reload()}
        />
      )}
      {hiddenOpen && hidden.length > 0 && (
        <HiddenAccounts accounts={hidden} nameOf={nameOf} onUnhide={act.unhide} />
      )}
      {list === null ? (
        snapshot.listLoading && (
          <p role="status" className="p-6 text-center text-sm opacity-60">
            Loading accounts…
          </p>
        )
      ) : (
        <div className={`grid ${GRID_CLASS[kind]} items-start gap-3`}>
          {shown.map((account) => (
            <Card
              key={account.id}
              account={account}
              entry={snapshot.cards.get(account.id) ?? null}
              loading={snapshot.loading.has(account.id)}
              removing={act.removing.has(account.id)}
              providers={providers}
              nowMs={nowMs}
              autoRefresh={autoRefreshFor(snapshot.chosenAutoRefresh, account.id)}
              actions={act.actions}
            />
          ))}
          {addable.length > 0 && (
            <button
              type="button"
              onClick={act.openAdd}
              className="flex min-h-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-neutral-300 text-sm opacity-80 hover:bg-neutral-500/5 dark:border-neutral-700"
            >
              <span aria-hidden="true" className="text-2xl leading-none">
                +
              </span>
              <span>{shown.length === 0 ? ADD_LABELS[kind].first : ADD_LABELS[kind].more}</span>
            </button>
          )}
        </div>
      )}
      {dialog?.kind === 'add' && (
        <AddAccountDialog
          title={ADD_LABELS[kind].title}
          providers={addable}
          onAdd={(request, every) => act.clearingErrorOnOk(store.add(request, every))}
          onOpenConsole={api.openUrl}
          onSignIn={act.actions.onSignIn}
          onClose={act.closeDialog}
        />
      )}
      {dialog?.kind === 'replace' && (
        <ReplaceKeyDialog
          account={dialog.account}
          mode={dialog.mode}
          setup={providers.find((setup) => setup.provider === dialog.account.provider) ?? null}
          onReplace={(secrets) =>
            act.clearingErrorOnOk(store.replaceKey({ id: dialog.account.id, secrets }))
          }
          onOpenConsole={api.openUrl}
          onClose={act.closeDialog}
        />
      )}
      {dialog?.kind === 'autoRefresh' && (
        <AutoRefreshDialog
          account={dialog.account}
          initial={autoRefreshFor(snapshot.chosenAutoRefresh, dialog.account.id)}
          onSave={(every) => store.setAutoRefresh(dialog.account.id, every)}
          onClose={act.closeDialog}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          {...removeText(dialog.account)}
          onConfirm={() => act.remove(dialog.account)}
          onClose={act.closeDialog}
        />
      )}
    </div>
  );
}
