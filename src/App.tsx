import { useCallback, useMemo, useState } from 'react';
import type { CircusApi } from './api/client';
import type { CircusError } from './api/types';
import { FinishingOverlay } from './inbox/FinishingOverlay';
import { availableSplits } from './inbox/derive';
import { InboxView } from './inbox/InboxView';
import { presenceOffToast } from './inbox/messages';
import { errorDetail } from './lib/text';
import { Toasts } from './inbox/Toasts';
import { useInbox } from './inbox/useInbox';
import { SetupScreen } from './setup/SetupScreen';
import { UpdateBanner } from './setup/UpdateBanner';
import { needsSetup, offersUpdate, usageUpdate, useSetup } from './setup/useSetup';
import { CommandPalette } from './palette/CommandPalette';
import { appContext, isModalOpen } from './shortcuts/contexts';
import { UsageView } from './usage/UsageView';
import {
  isQueueDestination,
  NOT_BUILT,
  PARKED_SPLIT,
  type WorkspaceDestination,
  type WorkspaceLocation,
} from './workspace';

import { useRegistry, useShortcutContext } from '@shortcutkit/react';

type AppAction = (typeof appContext.actionIds)[number];

const DESTINATION_FOR_ACTION: Readonly<Partial<Record<AppAction, WorkspaceDestination>>> = {
  goInbox: 'Inbox',
  goArchive: 'Archive',
  goHarvests: 'Harvests',
  goUsage: 'Usage',
  goOverview: 'Overview',
};

const SECONDARY_DESTINATIONS = ['Archive', 'Harvests', 'Usage'] as const;

export function App({ api }: { readonly api: CircusApi }) {
  const controller = useInbox(api);
  const setup = useSetup(api);
  const [updateLater, setUpdateLater] = useState(false);
  const showSetup = needsSetup(setup.status, setup.prefs, controller.loadError?.kind ?? null);
  const { refresh, rescan, notify } = controller;
  const onSetupDone = useCallback(
    (presenceError: CircusError | null) => {
      if (presenceError !== null) notify(presenceOffToast(errorDetail(presenceError)));
      refresh();
      rescan();
    },
    [notify, refresh, rescan],
  );
  const onUpdateLater = useCallback(() => setUpdateLater(true), []);
  const registry = useRegistry();
  const [location, setLocation] = useState<WorkspaceLocation>({
    destination: 'Inbox',
    queue: 'Inbox',
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  if ((showSetup || controller.closing) && paletteOpen) setPaletteOpen(false);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const splits = availableSplits(controller.list);
  const { queue } = location;
  if (queue !== 'Inbox' && !splits.includes(PARKED_SPLIT[queue])) {
    setLocation({
      destination: location.destination === queue ? 'Inbox' : location.destination,
      queue: 'Inbox',
    });
  }
  const onDestination = useCallback(
    (destination: WorkspaceDestination, source?: 'navigation-drawer') => {
      if (
        showSetup ||
        controller.closing ||
        isModalOpen(registry.getSnapshot(), source === 'navigation-drawer')
      )
        return;
      if (
        (destination === 'Snoozed' || destination === 'Kept') &&
        !splits.includes(PARKED_SPLIT[destination])
      )
        return;
      setLocation((current) =>
        current.destination === destination
          ? current
          : {
              destination,
              queue: isQueueDestination(destination) ? destination : current.queue,
            },
      );
    },
    [showSetup, controller.closing, registry, splits],
  );
  const update = useMemo(
    () => usageUpdate(setup.status, setup.busy, setup.failure, setup.installRingleader),
    [setup.status, setup.busy, setup.failure, setup.installRingleader],
  );
  useShortcutContext(
    appContext,
    (action) => {
      if (controller.closing || isModalOpen(registry.getSnapshot())) return;
      if (action === 'openPalette') {
        setPaletteOpen(true);
        return;
      }
      const destination = DESTINATION_FOR_ACTION[action];
      if (destination !== undefined) {
        setPaletteOpen(false);
        onDestination(destination);
      }
    },
    { enabled: !showSetup && !controller.closing },
  );
  if (showSetup) {
    return (
      <div className="flex h-screen flex-col bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
        <div className="flex min-h-0 flex-1 flex-col" inert={controller.closing}>
          <SetupScreen setup={setup} onDone={onSetupDone} />
          <Toasts controller={controller} />
        </div>
        <FinishingOverlay controller={controller} />
      </div>
    );
  }
  return (
    <div className="flex h-screen flex-col bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div className="flex min-h-0 flex-1 flex-col" inert={controller.closing}>
        <InboxView
          controller={controller}
          api={api}
          location={location}
          onDestination={onDestination}
          updateBanner={
            offersUpdate(setup.status, setup.prefs) &&
            !updateLater && (
              <UpdateBanner
                status={setup.status}
                updating={setup.busy === 'ringleader'}
                disabled={setup.busy !== null}
                error={setup.failure?.step === 'ringleader' ? setup.failure.error : null}
                onUpdate={setup.installRingleader}
                onLater={onUpdateLater}
                onStopAsking={setup.stopPrompting}
              />
            )
          }
          secondaryContent={
            <>
              {SECONDARY_DESTINATIONS.map((destination) => (
                <section
                  key={destination}
                  aria-label={destination}
                  id={`workspace-${destination}`}
                  hidden={location.destination !== destination}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  {destination === 'Usage' ? (
                    <UsageView
                      api={api}
                      visible={location.destination === destination}
                      prefetch={controller.list !== null}
                      installedVersion={setup.status?.installed ?? null}
                      update={update}
                    />
                  ) : (
                    <div className="max-w-prose space-y-2 p-6">
                      <h1 className="text-lg font-semibold">{destination}</h1>
                      {NOT_BUILT.has(destination) && (
                        <p className="text-sm opacity-70">Not built yet</p>
                      )}
                      {destination === 'Archive' && (
                        <p className="text-sm opacity-70">
                          To restore an archived session now, find its id with{' '}
                          <code className="font-mono text-xs">
                            rl session search --archived &lt;name&gt;
                          </code>
                          , then run{' '}
                          <code className="font-mono text-xs">rl session unarchive &lt;id&gt;</code>
                          .
                        </p>
                      )}
                    </div>
                  )}
                </section>
              ))}
              <CommandPalette open={paletteOpen} onClose={closePalette} />
            </>
          }
        />
      </div>
      <FinishingOverlay controller={controller} />
    </div>
  );
}
