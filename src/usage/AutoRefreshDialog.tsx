import { useState, type FormEvent, type ReactElement } from 'react';
import type { Account } from '../api/types';
import { quote } from '../lib/text';
import { DialogActions, DialogFrame } from './accountDialog';
import type { AutoRefresh } from './autoRefresh';
import { AutoRefreshChoices } from './controls';

export interface AutoRefreshDialogProps {
  readonly account: Account;
  readonly initial: AutoRefresh;
  readonly onSave: (every: AutoRefresh) => void;
  readonly onClose: () => void;
}

export function AutoRefreshDialog({
  account,
  initial,
  onSave,
  onClose,
}: AutoRefreshDialogProps): ReactElement {
  const [every, setEvery] = useState(initial);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSave(every);
    onClose();
  };
  return (
    <DialogFrame title={`Auto-refresh for ${quote(account.label)}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <p className="text-sm opacity-80">
          While Circus is open, it checks this account’s usage on this schedule, even when the
          window is in the background.
        </p>
        <AutoRefreshChoices value={every} onChange={setEvery} />
        <DialogActions label="Save" onCancel={onClose} />
      </form>
    </DialogFrame>
  );
}
