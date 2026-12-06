import {
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { useShortcutContext } from '@shortcutkit/react';
import {
  isKnownProvider,
  toCircusError,
  type Account,
  type KnownProvider,
  type ProviderSetup,
  type SetupField,
  type UsageAccountAddRequest,
  type UsageAccountOutcome,
} from '../api/types';
import { errorDetail, quote } from '../lib/text';
import { accountDialogContext } from '../shortcuts/contexts';
import { Modal } from '../ui/Modal';
import {
  failureText,
  isValidLabel,
  KEYCHAIN_NOTE,
  LABEL_RULE,
  refusalText,
  type AccountVerb,
  type KeyMode,
} from './diagnostics';
import { ACTION_CLASS, Choices, Details } from './controls';

interface DialogProblem {
  readonly text: string;
  readonly detail: string | null;
}

type OpenConsole = (url: string) => Promise<void>;
type Secrets = Readonly<Record<string, string>>;

const INPUT_CLASS =
  'mt-1 block w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700';
const PRIMARY_CLASS = 'rounded bg-blue-600 px-3 py-1 text-sm text-white disabled:opacity-40';
const SECONDARY_CLASS = 'rounded px-3 py-1 text-sm';
const FALLBACK_FIELDS: readonly SetupField[] = [
  { name: 'api_key', label: 'API key', optional: false },
];

const CONSOLE_STEPS: Readonly<Partial<Record<KnownProvider, string>>> = {
  droid: 'Open Factory’s console and create an API key. It starts with fk-.',
  'opencode-go': 'Open the OpenCode console and create an API key.',
  openrouter:
    'Open OpenRouter’s key settings. An API key shows what that key spent; a management key also shows your account’s activity and credits. Add either or both.',
};

const FIELD_STEPS: Readonly<Record<string, string>> = {
  'openrouter:api_key':
    'Open OpenRouter’s key settings and create an API key. Its card shows what that key spent.',
  'openrouter:management_key':
    'Open OpenRouter’s key settings and create a management key. Its card shows your account’s credits and activity.',
};

interface AddChoice {
  readonly id: string;
  readonly label: string;
  readonly setup: ProviderSetup;
  readonly step: string | undefined;
}

const keyName = (label: string): string =>
  /^[A-Z][a-z]/.test(label) ? `${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;

const eitherKey = (setup: ProviderSetup): boolean =>
  setup.fields.length > 1 && setup.fields.every((field) => field.optional);

const addChoices = (providers: readonly ProviderSetup[]): AddChoice[] =>
  providers.flatMap((setup) =>
    eitherKey(setup)
      ? setup.fields.map((field): AddChoice => {
          const id = `${setup.provider}:${field.name}`;
          return {
            id,
            label: `${setup.display_name} ${keyName(field.label)}`,
            setup: { ...setup, fields: [{ ...field, optional: false }] },
            step: FIELD_STEPS[id],
          };
        })
      : [
          {
            id: setup.provider,
            label: setup.display_name,
            setup,
            step: undefined,
          } satisfies AddChoice,
        ],
  );

function consoleStep(setup: ProviderSetup): string {
  const known = isKnownProvider(setup.provider) ? CONSOLE_STEPS[setup.provider] : undefined;
  return (
    known ??
    (setup.url === null
      ? `Create a key for ${setup.display_name}.`
      : `Open ${setup.display_name}’s console and create a key.`)
  );
}

const SIGN_IN_PROMPT = 'Choose Sign in and a terminal window opens to sign in to Codex.';

const CODEX_STEPS: readonly string[] = [
  'Circus sets up a separate Codex profile for this account, so your usual Codex sign-in stays as it is.',
  `After you add it: ${SIGN_IN_PROMPT}`,
  'When you’re done, come back to Circus. The card checks again when you return, or choose Check sign-in.',
];

function ProblemNote({ problem }: { readonly problem: DialogProblem }): ReactElement {
  return (
    <div role="alert" className="text-sm text-red-700 dark:text-red-400">
      <p>{problem.text}</p>
      {problem.detail !== null && <Details text={problem.detail} />}
    </div>
  );
}

function useConsole(onOpenConsole: OpenConsole) {
  const [problem, setProblem] = useState<DialogProblem | null>(null);
  const open = (url: string) => {
    setProblem(null);
    onOpenConsole(url).then(
      () => undefined,
      (raw: unknown) =>
        setProblem({ text: 'Couldn’t open the browser.', detail: errorDetail(toCircusError(raw)) }),
    );
  };
  return { problem, open };
}

function Steps({
  setup,
  step,
  onOpenConsole,
}: {
  readonly setup: ProviderSetup;
  readonly step?: string | undefined;
  readonly onOpenConsole: OpenConsole;
}): ReactElement {
  const browser = useConsole(onOpenConsole);
  const keyed = setup.credential !== 'codex_home';
  const url = setup.url;
  const steps = keyed
    ? [step ?? consoleStep(setup), `Paste it below. ${KEYCHAIN_NOTE}`]
    : CODEX_STEPS;
  return (
    <div className="flex flex-col gap-2">
      <ol className="list-decimal space-y-1 pl-5 text-sm opacity-80">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {keyed && url !== null && (
        <div>
          <button type="button" onClick={() => browser.open(url)} className={ACTION_CLASS}>
            Open console
          </button>
        </div>
      )}
      {browser.problem !== null && <ProblemNote problem={browser.problem} />}
    </div>
  );
}

function SecretInputs({
  fields,
  values,
  allOptional,
  firstRef,
  onChange,
}: {
  readonly fields: readonly SetupField[];
  readonly values: Secrets;
  readonly allOptional: boolean;
  readonly firstRef?: RefObject<HTMLInputElement | null>;
  readonly onChange: (name: string, value: string) => void;
}): ReactElement {
  return (
    <>
      {fields.map((field, index) => (
        <label key={field.name} className="block text-sm">
          {field.label}
          {(field.optional || allOptional) && fields.length > 1 && (
            <span className="ml-1 text-xs opacity-60">(optional)</span>
          )}
          <input
            ref={index === 0 ? firstRef : undefined}
            type="password"
            name={field.name}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={values[field.name] ?? ''}
            onChange={(event) => onChange(field.name, event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
      ))}
    </>
  );
}

const filled = (values: Secrets, fields: readonly SetupField[]) =>
  Object.fromEntries(
    fields
      .map((field): [string, string] => [field.name, values[field.name] ?? ''])
      .filter(([, value]) => value !== ''),
  );

function DialogFrame({
  title,
  initialFocus,
  onClose,
  children,
}: {
  readonly title: string;
  readonly initialFocus?: RefObject<HTMLElement | null> | undefined;
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactElement {
  useShortcutContext(accountDialogContext, () => onClose());
  return (
    <Modal
      labelledBy="account-dialog-title"
      panelClassName="w-[30rem] max-w-[calc(100vw-2rem)]"
      {...(initialFocus === undefined ? {} : { initialFocus })}
    >
      <h2 id="account-dialog-title" className="mb-3 text-base font-medium">
        {title}
      </h2>
      {children}
    </Modal>
  );
}

function DialogActions({
  busy,
  ready,
  label,
  onCancel,
}: {
  readonly busy: boolean;
  readonly ready: boolean;
  readonly label: string;
  readonly onCancel: () => void;
}): ReactElement {
  return (
    <div className="flex justify-end gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={onCancel}
        className={`${SECONDARY_CLASS} disabled:opacity-40`}
      >
        Cancel
      </button>
      <button type="submit" disabled={!ready || busy} className={PRIMARY_CLASS}>
        {label}
      </button>
    </div>
  );
}

function useKeyForm(verb: AccountVerb, providerName: string) {
  const [values, setValues] = useState<Secrets>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<DialogProblem | null>(null);
  const run = async (
    send: () => Promise<UsageAccountOutcome>,
    onOk: (outcome: UsageAccountOutcome) => void,
  ) => {
    setBusy(true);
    setProblem(null);
    try {
      const outcome = await send();
      if (outcome.status === 'ok') {
        setValues({});
        onOk(outcome);
      } else
        setProblem({
          text: refusalText(outcome.code, verb, providerName),
          detail: outcome.message,
        });
    } catch (raw) {
      setProblem({ text: failureText(verb), detail: errorDetail(toCircusError(raw)) });
    } finally {
      setBusy(false);
    }
  };
  return {
    values,
    busy,
    problem,
    run,
    setValue: (name: string, value: string) =>
      setValues((current) => ({ ...current, [name]: value })),
    reset: () => {
      setValues({});
      setProblem(null);
    },
    refuse: (text: string) => setProblem({ text, detail: null }),
  };
}

export interface AddAccountDialogProps {
  readonly providers: readonly ProviderSetup[];
  readonly onAdd: (request: UsageAccountAddRequest) => Promise<UsageAccountOutcome>;
  readonly onOpenConsole: OpenConsole;
  readonly onSignIn: (account: Account) => void;
  readonly onClose: () => void;
}

export function AddAccountDialog(props: AddAccountDialogProps): ReactElement {
  const { providers, onAdd, onOpenConsole, onSignIn, onClose } = props;
  const choices = addChoices(providers);
  const [choiceId, setChoiceId] = useState(choices[0]?.id ?? '');
  const [label, setLabel] = useState('');
  const [added, setAdded] = useState<Account | null>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const choice = choices.find((candidate) => candidate.id === choiceId) ?? null;
  const setup = choice?.setup ?? null;
  const form = useKeyForm('add', setup?.display_name ?? choiceId);
  const signInRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    if (!form.busy) onClose();
  };

  if (added !== null) {
    return (
      <DialogFrame title="Sign in to Codex" initialFocus={signInRef} onClose={onClose}>
        <p className="text-sm opacity-80">
          Added {quote(added.label)}. {SIGN_IN_PROMPT} Its card updates when you come back to
          Circus.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={SECONDARY_CLASS}>
            Later
          </button>
          <button
            ref={signInRef}
            type="button"
            onClick={() => {
              onSignIn(added);
              onClose();
            }}
            className={PRIMARY_CLASS}
          >
            Sign in
          </button>
        </div>
      </DialogFrame>
    );
  }

  if (choice === null || setup === null) {
    return (
      <DialogFrame title="Add an account" onClose={onClose}>
        <p className="text-sm opacity-80">No accounts of this kind can be added yet.</p>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className={SECONDARY_CLASS}>
            Close
          </button>
        </div>
      </DialogFrame>
    );
  }

  const fields = setup.fields;
  const required = fields.filter((field) => !field.optional);
  const secrets = filled(form.values, fields);
  const trimmed = label.trim();
  const ready =
    trimmed !== '' &&
    required.every((field) => (form.values[field.name] ?? '') !== '') &&
    (fields.length === 0 || Object.keys(secrets).length > 0);

  const chooseProvider = (next: string) => {
    setChoiceId(next);
    form.reset();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || form.busy) return;
    if (!isValidLabel(trimmed)) {
      form.refuse(LABEL_RULE);
      return;
    }
    void form.run(
      () => onAdd({ provider: setup.provider, label: trimmed, secrets }),
      (outcome) => {
        if (outcome.account !== null && outcome.account.credential === 'codex_home') {
          setAdded(outcome.account);
        } else {
          onClose();
        }
      },
    );
  };

  const labels = Object.fromEntries(choices.map((candidate) => [candidate.id, candidate.label]));

  return (
    <DialogFrame title="Add an account" initialFocus={labelRef} onClose={close}>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Choices<string>
          label="Provider"
          options={choices.map((candidate) => candidate.id)}
          labels={labels}
          value={choice.id}
          onChange={chooseProvider}
        />
        <label className="block text-sm">
          Label
          <input
            ref={labelRef}
            type="text"
            autoComplete="off"
            placeholder="Work, Personal…"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <Steps setup={setup} step={choice.step} onOpenConsole={onOpenConsole} />
        <SecretInputs
          fields={fields}
          values={form.values}
          allOptional={false}
          onChange={form.setValue}
        />
        {form.problem !== null && <ProblemNote problem={form.problem} />}
        <DialogActions
          busy={form.busy}
          ready={ready}
          label={form.busy ? 'Adding…' : 'Add'}
          onCancel={close}
        />
      </form>
    </DialogFrame>
  );
}

const REPLACE_LABELS: Readonly<Record<KeyMode, { readonly idle: string; readonly busy: string }>> =
  {
    replace: { idle: 'Replace key', busy: 'Replacing…' },
    add_first: { idle: 'Add key', busy: 'Adding…' },
  };

export interface ReplaceKeyDialogProps {
  readonly account: Account;
  readonly mode: KeyMode;
  readonly setup: ProviderSetup | null;
  readonly onReplace: (secrets: Record<string, string>) => Promise<UsageAccountOutcome>;
  readonly onOpenConsole: OpenConsole;
  readonly onClose: () => void;
}

export function ReplaceKeyDialog(props: ReplaceKeyDialogProps): ReactElement {
  const { account, mode, setup, onReplace, onOpenConsole, onClose } = props;
  const keyRef = useRef<HTMLInputElement>(null);
  const fields = setup === null || setup.fields.length === 0 ? FALLBACK_FIELDS : setup.fields;
  const form = useKeyForm('update', setup?.display_name ?? account.provider);
  const secrets = filled(form.values, fields);
  const ready = Object.keys(secrets).length > 0;
  const close = () => {
    if (!form.busy) onClose();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || form.busy) return;
    void form.run(() => onReplace(secrets), onClose);
  };

  return (
    <DialogFrame
      title={
        mode === 'replace'
          ? `Replace the key for ${quote(account.label)}`
          : `Add a key for ${quote(account.label)}`
      }
      initialFocus={keyRef}
      onClose={close}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        {setup !== null && <Steps setup={setup} onOpenConsole={onOpenConsole} />}
        {fields.length > 1 && mode !== 'add_first' && (
          <p className="text-sm opacity-80">Leave a field empty to keep its current key.</p>
        )}
        <SecretInputs
          fields={fields}
          values={form.values}
          allOptional
          firstRef={keyRef}
          onChange={form.setValue}
        />
        {form.problem !== null && <ProblemNote problem={form.problem} />}
        <DialogActions
          busy={form.busy}
          ready={ready}
          label={form.busy ? REPLACE_LABELS[mode].busy : REPLACE_LABELS[mode].idle}
          onCancel={close}
        />
      </form>
    </DialogFrame>
  );
}
