import { useRef, type ReactElement } from 'react';
import { confirmDialogContext } from '../shortcuts/contexts';
import { useShortcutContext } from '@shortcutkit/react';
import { Modal } from './Modal';
import { DESTRUCTIVE_FILL, FOCUS_RING, PRIMARY_FILL, SECONDARY_OUTLINE } from './colors';

export interface ConfirmDialogProps {
  readonly title: string;
  readonly detail: string | null;
  readonly confirmLabel: string;
  readonly tone: 'destructive' | 'normal';
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

const CONFIRM_CLASS: Readonly<Record<ConfirmDialogProps['tone'], string>> = {
  destructive: DESTRUCTIVE_FILL,
  normal: PRIMARY_FILL,
};

export function ConfirmDialog(props: ConfirmDialogProps): ReactElement {
  const { title, detail, confirmLabel, tone, onConfirm, onClose } = props;
  const cancelRef = useRef<HTMLButtonElement>(null);
  useShortcutContext(confirmDialogContext, () => onClose());
  return (
    <Modal
      role="alertdialog"
      labelledBy="confirm-title"
      panelClassName="w-96"
      initialFocus={cancelRef}
    >
      <h2 id="confirm-title" className="text-sm font-semibold">
        {title}
      </h2>
      {detail !== null && <p className="mt-1 text-sm opacity-70">{detail}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          ref={cancelRef}
          onClick={onClose}
          className={`rounded px-3 py-1 text-sm ${SECONDARY_OUTLINE} ${FOCUS_RING}`}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`rounded px-3 py-1 text-sm ${FOCUS_RING} ${CONFIRM_CLASS[tone]}`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
