import {
  memo,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { CircusApi } from '../api/client';
import { toCircusError, type CircusError } from '../api/types';
import { errorDetail } from '../lib/text';
import type { UsageUpdate } from '../setup/useSetup';
import { readStored, writeStored } from '../storage';
import { AccountsSection } from './AccountsSection';
import { LocalSection } from './LocalSection';
import { parseSection, SectionTabs, SECTIONS, type Section } from './SectionTabs';
import { ACTION_CLASS, Details } from './controls';
import type { AccountsSnapshot } from './accountStore';
import { useAccountStore } from './useAccountStore';
import { useLocalUsage } from './useLocalUsage';

const SECTION_KEY = 'circus.usage.section';

export interface UsageViewProps {
  readonly api: CircusApi;
  readonly visible: boolean;
  readonly prefetch: boolean;
  readonly installedVersion: string | null;
  readonly update: UsageUpdate | null;
}

type Probe =
  | { readonly state: 'supported' | 'unsupported' }
  | { readonly state: 'failed'; readonly error: CircusError };

interface ProbeResult {
  readonly token: string;
  readonly probe: Probe;
}

function useUsageSupport(api: CircusApi, enabled: boolean, installedVersion: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const token = `${installedVersion ?? ''}#${attempt}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.usageSupported().then(
      (supported) => {
        if (live) setResult({ token, probe: { state: supported ? 'supported' : 'unsupported' } });
      },
      (raw: unknown) => {
        if (live) setResult({ token, probe: { state: 'failed', error: toCircusError(raw) } });
      },
    );
    return () => {
      live = false;
    };
  }, [api, enabled, token]);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { probe: result?.token === token ? result.probe : null, retry };
}

function Notice({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-3 text-center text-sm">
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </div>
  );
}

function UpdatePrompt({ update }: { readonly update: UsageUpdate | null }): ReactElement {
  return (
    <Notice title="Usage needs an update">
      <p className="opacity-80">
        {update === null
          ? 'Circus’s companion tools need an update before Usage can show anything. A newer version of Circus will bring it.'
          : 'Circus’s companion tools need an update before Usage can show anything.'}
      </p>
      {update !== null && (
        <button
          type="button"
          disabled={update.disabled}
          onClick={update.onUpdate}
          className="rounded border border-blue-300 px-3 py-1 text-sm disabled:opacity-50 dark:border-blue-800"
        >
          {update.updating ? 'Updating…' : 'Update'}
        </button>
      )}
      {update !== null && update.error !== null && (
        <div role="alert" className="text-red-700 dark:text-red-400">
          <p>Couldn’t update</p>
          <Details text={errorDetail(update.error)} />
        </div>
      )}
    </Notice>
  );
}

function ProbeFailed({
  error,
  onRetry,
}: {
  readonly error: CircusError;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <Notice title="Couldn’t open Usage">
      <div role="alert">
        <Details text={errorDetail(error)} />
      </div>
      <button type="button" onClick={onRetry} className={ACTION_CLASS}>
        Retry
      </button>
    </Notice>
  );
}

function isTooOld(error: CircusError | null | undefined): boolean {
  return error?.kind === 'rl_too_old';
}

const accountsTooOld = (snapshot: AccountsSnapshot): boolean =>
  isTooOld(snapshot.listError) || [...snapshot.cards.values()].some((card) => isTooOld(card.error));

interface UsageSectionsProps {
  readonly api: CircusApi;
  readonly visible: boolean;
  readonly section: Section;
  readonly onSection: (next: Section) => void;
  readonly update: UsageUpdate | null;
}

function UsageSections({
  api,
  visible,
  section,
  onSection,
  update,
}: UsageSectionsProps): ReactElement {
  const local = useLocalUsage(api);
  const store = useAccountStore(api);
  const tooOld = useSyncExternalStore(store.subscribe, () => accountsTooOld(store.getSnapshot()));
  if (tooOld || isTooOld(local.entry?.error)) {
    return <UpdatePrompt update={update} />;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-neutral-200 px-4 py-2 dark:border-neutral-800">
        <SectionTabs section={section} onSection={onSection} />
      </div>
      {SECTIONS.map((candidate) => (
        <div
          key={candidate}
          role="tabpanel"
          id={`usage-panel-${candidate}`}
          aria-labelledby={`usage-tab-${candidate}`}
          hidden={candidate !== section}
          className="min-h-0 flex-1 overflow-y-auto p-4"
        >
          {candidate !== section ? null : candidate === 'Local' ? (
            <LocalSection local={local} />
          ) : (
            <AccountsSection
              kind={candidate === 'Subscription' ? 'subscription' : 'token'}
              api={api}
              store={store}
              visible={visible}
            />
          )}
        </div>
      ))}
    </div>
  );
}

export const UsageView = memo(function UsageView({
  api,
  visible,
  prefetch,
  installedVersion,
  update,
}: UsageViewProps): ReactElement {
  const [seen, setSeen] = useState(visible || prefetch);
  if ((visible || prefetch) && !seen) setSeen(true);
  const [section, setSection] = useState<Section>(() => parseSection(readStored(SECTION_KEY)));
  const { probe, retry } = useUsageSupport(api, seen, installedVersion);
  const chooseSection = useCallback((next: Section) => {
    setSection(next);
    writeStored(SECTION_KEY, next);
  }, []);

  if (probe === null) {
    return seen ? (
      <p role="status" className="p-6 text-center text-sm opacity-60">
        Loading usage…
      </p>
    ) : (
      <></>
    );
  }
  if (probe.state === 'unsupported') return <UpdatePrompt update={update} />;
  if (probe.state === 'failed') return <ProbeFailed error={probe.error} onRetry={retry} />;
  return (
    <UsageSections
      api={api}
      visible={visible}
      section={section}
      onSection={chooseSection}
      update={update}
    />
  );
});
