import type { ReactElement, ReactNode, RefObject } from 'react';
import { useShortcutContext } from '@shortcutkit/react';
import { accountDialogContext } from '../shortcuts/contexts';
import { Modal } from '../ui/Modal';
import { PRIMARY_FILL } from '../ui/colors';

export const PRIMARY_CLASS = `rounded px-3 py-1 text-sm disabled:opacity-40 ${PRIMARY_FILL}`;
export const SECONDARY_CLASS = 'rounded px-3 py-1 text-sm';

export function DialogFrame({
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

export function DialogActions({
  busy = false,
  ready = true,
  label,
  onCancel,
}: {
  readonly busy?: boolean;
  readonly ready?: boolean;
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
