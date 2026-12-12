import { useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import { captureFocusReturn, useModalFocus } from './useModalFocus';

export interface ModalProps {
  readonly role?: 'dialog' | 'alertdialog';
  readonly labelledBy: string;
  readonly panelClassName: string;
  readonly initialFocus?: RefObject<HTMLElement | null>;
  readonly onDismiss?: () => void;
  readonly children: ReactNode;
}

export function Modal({
  role = 'dialog',
  labelledBy,
  panelClassName,
  initialFocus,
  onDismiss,
  children,
}: ModalProps): ReactElement {
  const [opener] = useState(() => captureFocusReturn(document.activeElement));
  const panelRef = useRef<HTMLDivElement>(null);
  const trapTab = useModalFocus(panelRef, true, opener, initialFocus);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[min(6rem,10dvh)] pb-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss?.();
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={`max-h-full overflow-y-auto overscroll-contain rounded-lg border border-neutral-200 bg-white p-4 shadow-xl dark:border-neutral-700 dark:bg-neutral-900 ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
