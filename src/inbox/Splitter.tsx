import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_STEP,
  clampWidth,
  shownWidth,
  WIDE_WORKSPACE_WIDTH,
  widthCap,
} from './sidebarWidth';

export interface SplitterProps {
  readonly width: number;
  readonly viewport: number;
  readonly onPreview: (width: number | null) => void;
  readonly onCommit: (width: number) => void;
}

interface Drag {
  readonly handle: HTMLDivElement;
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  last: number;
}

const KEY_DELTA: ReadonlyMap<string, number> = new Map([
  ['ArrowLeft', -SIDEBAR_STEP],
  ['ArrowRight', SIDEBAR_STEP],
]);

const RESIZING = 'circus-resizing';

function release(drag: Drag): void {
  document.body.classList.remove(RESIZING);
  if (drag.handle.hasPointerCapture(drag.pointerId)) {
    drag.handle.releasePointerCapture(drag.pointerId);
  }
}

export const Splitter = memo(function Splitter({
  width,
  viewport,
  onPreview,
  onCommit,
}: SplitterProps): ReactElement {
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const shown = shownWidth(width, viewport);
  const wide = viewport >= WIDE_WORKSPACE_WIDTH;

  useLayoutEffect(() => {
    if (drag.current === null) setPreview(null);
    return () => {
      const current = drag.current;
      if (current === null) return;
      drag.current = null;
      release(current);
      onPreview(null);
    };
  }, [viewport, onPreview]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!wide || event.button !== 0 || drag.current !== null) return;
    event.preventDefault();
    drag.current = {
      handle: event.currentTarget,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: shown,
      last: shown,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add(RESIZING);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const next = shownWidth(
      clampWidth(current.startWidth + event.clientX - current.startX),
      viewport,
    );
    if (next === current.last) return;
    current.last = next;
    onPreview(next);
    setPreview(next);
  };

  const finish = (event: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    drag.current = null;
    release(current);
    onPreview(null);
    setPreview(null);
    if (commit && window.innerWidth === viewport && current.last !== current.startWidth) {
      onCommit(current.last);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = KEY_DELTA.get(event.key);
    if (!wide || delta === undefined || drag.current !== null) return;
    event.preventDefault();
    const next = shownWidth(clampWidth(shown + delta), viewport);
    if (next !== shown) onCommit(next);
  };

  return (
    <div
      role="separator"
      hidden={!wide}
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={preview ?? shown}
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      aria-valuemax={widthCap(viewport)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        if (wide && drag.current === null) onCommit(DEFAULT_SIDEBAR_WIDTH);
      }}
      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-[#63846f]/30 focus-visible:bg-[#63846f]/50 dark:hover:bg-[#9bbca7]/30 dark:focus-visible:bg-[#9bbca7]/50"
    />
  );
});
